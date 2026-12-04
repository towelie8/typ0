import { randomUUID } from 'node:crypto'
import { LESSONS as DEFAULT_LESSONS, type Lesson } from '../src/data/lessons'
import {
  LEADERBOARD_SIZE,
  MAX_CPM,
  type Account,
  type ApiErrorBody,
  type Leaderboard,
  type RankEntry,
  type RunResult,
  type RunStart,
} from '../src/lib/apiTypes'
import { isLessonProgress, mergeProgress, type Progress } from '../src/lib/progress/progress'
import { isPassed } from '../src/lib/stats'
import { generateExercise, type Random } from '../src/lib/textgen'
import {
  cleanName,
  hashPassword,
  nameKey,
  nameProblem,
  newSessionToken,
  passwordProblem,
  tokenHash,
  verifyPassword,
} from './auth'
import type { Db } from './db'
import { isKeyStrokes, verifyRun, type Verdict } from './runs'

const COOKIE = 'typ0_session'
const SESSION_MS = 30 * 24 * 60 * 60 * 1000
const RUN_MAX_AGE_MS = 30 * 60 * 1000
const RUNS_PER_USER = 10
const MINUTE = 60 * 1000

export interface AppOptions {
  db: Db
  lessons?: Lesson[]
  now?: () => number
  /** Zufall für die Übungstexte; in Tests fest. */
  random?: Random
  /** Begrenzung von Anmelde- und Registrierversuchen; in E2E-Tests aus. */
  rateLimit?: boolean
}

export type App = (request: Request, ip: string) => Promise<Response>

interface User {
  id: number
  name: string
}

interface PendingRun {
  userId: number
  lessonIndex: number
  text: string
  createdAt: number
}

class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const REJECTIONS: Record<Extract<Verdict, { ok: false }>['reason'], string> = {
  unfinished: 'Der Durchlauf ist unvollständig und zählt nicht für die Rangliste.',
  'time-order': 'Die Zeiten der Anschläge passen nicht zusammen. Das Ergebnis zählt nicht für die Rangliste.',
  clock: 'Die gemeldete Dauer passt nicht zur Zeit auf dem Server. Das Ergebnis zählt nicht für die Rangliste.',
  'too-fast': `Mehr als ${MAX_CPM} Anschläge pro Minute zählen nicht für die Rangliste.`,
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Zählt Versuche je Schlüssel in einem festen Zeitfenster; lebt nur im Speicher des Prozesses. */
function createLimiter(now: () => number) {
  const windows = new Map<string, { count: number; resetAt: number }>()
  return (key: string, max: number, windowMs: number) => {
    const t = now()
    if (windows.size > 10_000) for (const [k, w] of windows) if (w.resetAt <= t) windows.delete(k)
    const current = windows.get(key)
    if (!current || current.resetAt <= t) {
      windows.set(key, { count: 1, resetAt: t + windowMs })
      return
    }
    if (++current.count > max) {
      const minutes = Math.ceil((current.resetAt - t) / MINUTE)
      throw new HttpError(429, 'rate-limit', `Zu viele Versuche. Bitte in ${minutes} Minute${minutes === 1 ? '' : 'n'} erneut probieren.`)
    }
  }
}

export function createApp({ db, lessons = DEFAULT_LESSONS, now = Date.now, random = Math.random, rateLimit = true }: AppOptions): App {
  // Vergleichswert für unbekannte Namen: Die Anmeldung dauert dann so lange wie mit falschem Passwort
  // und verrät über die Antwortzeit nicht, ob es den Namen gibt.
  let dummyHash: Promise<string> | null = null
  const limiter = createLimiter(now)
  const limit = (key: string, max: number, windowMs: number) => {
    if (rateLimit) limiter(key, max, windowMs)
  }
  const pendingRuns = new Map<string, PendingRun>()
  const lessonIndex = (id: unknown) => lessons.findIndex((l) => l.id === id)

  const q = {
    userByKey: db.prepare('select id, name, password_hash from users where name_key = ?'),
    userById: db.prepare('select id, name, password_hash from users where id = ?'),
    insertUser: db.prepare('insert into users (name, name_key, password_hash, created_at) values (?, ?, ?, ?)'),
    deleteUser: db.prepare('delete from users where id = ?'),
    insertSession: db.prepare('insert into sessions (token_hash, user_id, expires_at) values (?, ?, ?)'),
    sessionUser: db.prepare(
      'select u.id, u.name from sessions s join users u on u.id = s.user_id where s.token_hash = ? and s.expires_at > ?',
    ),
    deleteSession: db.prepare('delete from sessions where token_hash = ?'),
    deleteExpiredSessions: db.prepare('delete from sessions where expires_at <= ?'),
    progress: db.prepare('select lesson_id, attempts, best_accuracy, best_cpm, passed from progress where user_id = ?'),
    upsertProgress: db.prepare(
      `insert into progress (user_id, lesson_id, attempts, best_accuracy, best_cpm, passed) values (?, ?, ?, ?, ?, ?)
       on conflict (user_id, lesson_id) do update set
         attempts = excluded.attempts, best_accuracy = excluded.best_accuracy,
         best_cpm = excluded.best_cpm, passed = excluded.passed`,
    ),
    record: db.prepare('select cpm, accuracy from records where user_id = ? and lesson_id = ?'),
    upsertRecord: db.prepare(
      `insert into records (user_id, lesson_id, cpm, accuracy, achieved_at) values (?, ?, ?, ?, ?)
       on conflict (user_id, lesson_id) do update set
         cpm = excluded.cpm, accuracy = excluded.accuracy, achieved_at = excluded.achieved_at`,
    ),
    // Reihenfolge der Rangliste: Tempo, dann Genauigkeit, dann wer es zuerst geschafft hat.
    ranking: db.prepare(
      `select r.user_id, u.name, r.cpm, r.accuracy, r.achieved_at
       from records r join users u on u.id = r.user_id
       where r.lesson_id = ?
       order by r.cpm desc, r.accuracy desc, r.achieved_at asc, r.user_id asc`,
    ),
  }

  function cookieValue(request: Request): string | null {
    for (const part of (request.headers.get('cookie') ?? '').split(';')) {
      const [name, ...rest] = part.trim().split('=')
      if (name === COOKIE) return rest.join('=')
    }
    return null
  }

  /** `Secure` nur hinter HTTPS, sonst nähme der Browser das Cookie in der lokalen Entwicklung nicht an. */
  function sessionCookie(request: Request, token: string, maxAgeSeconds: number): string {
    const secure = request.headers.get('x-forwarded-proto') === 'https' ? '; Secure' : ''
    return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`
  }

  function currentUser(request: Request): User | null {
    const token = cookieValue(request)
    if (!token) return null
    const row = q.sessionUser.get(tokenHash(token), now())
    return row ? { id: Number(row.id), name: String(row.name) } : null
  }

  function requireUser(request: Request): User {
    const user = currentUser(request)
    if (!user) throw new HttpError(401, 'unauthenticated', 'Bitte zuerst anmelden.')
    return user
  }

  async function body(request: Request): Promise<Record<string, unknown>> {
    let parsed: unknown
    try {
      parsed = await request.json()
    } catch {
      throw new HttpError(400, 'bad-json', 'Die Anfrage ist kein gültiges JSON.')
    }
    if (!isRecord(parsed)) throw new HttpError(400, 'bad-json', 'Die Anfrage ist kein JSON-Objekt.')
    return parsed
  }

  function credentials(data: Record<string, unknown>): { name: string; password: string } {
    if (typeof data.name !== 'string' || typeof data.password !== 'string') {
      throw new HttpError(400, 'bad-request', 'Name und Passwort fehlen.')
    }
    return { name: data.name, password: data.password }
  }

  function startSession(request: Request, user: User, status: number): Response {
    const token = newSessionToken()
    q.deleteExpiredSessions.run(now())
    q.insertSession.run(tokenHash(token), user.id, now() + SESSION_MS)
    const account: Account = { name: user.name }
    return json(status, account, { 'set-cookie': sessionCookie(request, token, SESSION_MS / 1000) })
  }

  function loadProgress(userId: number): Progress {
    const progress: Progress = {}
    for (const row of q.progress.all(userId)) {
      progress[String(row.lesson_id)] = {
        attempts: Number(row.attempts),
        bestAccuracy: Number(row.best_accuracy),
        bestCpm: Number(row.best_cpm),
        passed: row.passed === 1,
      }
    }
    return progress
  }

  /** Nur bekannte Lektionen und Werte im möglichen Bereich; der Rest wird verworfen. */
  function cleanProgress(data: Record<string, unknown>): Progress {
    const progress: Progress = {}
    for (const [id, value] of Object.entries(data)) {
      if (lessonIndex(id) === -1 || !isLessonProgress(value)) continue
      const { attempts, bestAccuracy, bestCpm, passed } = value
      if (![attempts, bestAccuracy, bestCpm].every(Number.isFinite)) continue
      progress[id] = {
        attempts: Math.min(Math.max(Math.trunc(attempts), 0), 1_000_000),
        bestAccuracy: Math.min(Math.max(bestAccuracy, 0), 100),
        bestCpm: Math.min(Math.max(Math.round(bestCpm), 0), MAX_CPM),
        passed,
      }
    }
    return progress
  }

  function ranking(lessonId: string, userId: number | null): Leaderboard {
    const rows = q.ranking.all(lessonId)
    const entries: RankEntry[] = rows.map((row, i) => ({
      rank: i + 1,
      name: String(row.name),
      cpm: Number(row.cpm),
      accuracy: Number(row.accuracy),
      achievedAt: Number(row.achieved_at),
    }))
    const mine = userId === null ? -1 : rows.findIndex((row) => Number(row.user_id) === userId)
    return { entries: entries.slice(0, LEADERBOARD_SIZE), total: entries.length, me: entries[mine] ?? null }
  }

  async function route(request: Request, ip: string): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '')
    const method = request.method
    const is = (m: string, p: string) => method === m && path === p

    if (method !== 'GET' && method !== 'HEAD') {
      // Zusammen mit SameSite=Strict: Fremde Seiten können keine Aktion im Namen der Person auslösen.
      // Hinter einem Proxy steht der Name, den der Browser aufgerufen hat, in X-Forwarded-Host.
      const host = request.headers.get('x-forwarded-host') ?? url.host
      const origin = request.headers.get('origin')
      if (origin !== null && URL.parse(origin)?.host !== host) {
        throw new HttpError(403, 'bad-origin', 'Anfrage von einer fremden Seite abgelehnt.')
      }
      if (!request.headers.get('content-type')?.startsWith('application/json')) {
        throw new HttpError(415, 'bad-content-type', 'Erwartet wird application/json.')
      }
    }

    if (is('GET', '/api/health')) return json(200, { ok: true })

    if (is('GET', '/api/me')) {
      const user = requireUser(request)
      const account: Account = { name: user.name }
      return json(200, account)
    }

    if (is('POST', '/api/register')) {
      limit(`register:${ip}`, 5, 60 * MINUTE)
      const { name, password } = credentials(await body(request))
      const problem = nameProblem(name) ?? passwordProblem(password)
      if (problem) throw new HttpError(400, 'invalid', problem)
      if (q.userByKey.get(nameKey(name))) throw new HttpError(409, 'name-taken', 'Dieser Name ist schon vergeben.')
      const hash = await hashPassword(password)
      let id: number
      try {
        id = Number(q.insertUser.run(cleanName(name), nameKey(name), hash, now()).lastInsertRowid)
      } catch {
        // Zwei gleichzeitige Registrierungen mit demselben Namen: die zweite scheitert am unique-Index.
        throw new HttpError(409, 'name-taken', 'Dieser Name ist schon vergeben.')
      }
      return startSession(request, { id, name: cleanName(name) }, 201)
    }

    if (is('POST', '/api/login')) {
      const { name, password } = credentials(await body(request))
      limit(`login:${ip}`, 30, 10 * MINUTE)
      // Je Absender und Name, nicht je Name allein: Sonst könnte jeder ein fremdes Konto aussperren.
      limit(`login:${ip}:${nameKey(name)}`, 10, 10 * MINUTE)
      // Obergrenze je Name über alle Absender hinweg, gegen verteiltes Durchprobieren. Bewusst hoch:
      // Eine niedrige Grenze je Name wäre selbst ein Mittel, jemanden auszusperren.
      limit(`login-name:${nameKey(name)}`, 100, 60 * MINUTE)
      const row = q.userByKey.get(nameKey(name))
      const hash = row ? String(row.password_hash) : await (dummyHash ??= hashPassword(newSessionToken()))
      const matches = await verifyPassword(password, hash)
      if (!row || !matches) {
        throw new HttpError(401, 'bad-credentials', 'Name oder Passwort stimmt nicht.')
      }
      return startSession(request, { id: Number(row.id), name: String(row.name) }, 200)
    }

    if (is('POST', '/api/logout')) {
      const token = cookieValue(request)
      if (token) q.deleteSession.run(tokenHash(token))
      return json(204, null, { 'set-cookie': sessionCookie(request, '', 0) })
    }

    if (is('POST', '/api/account/delete')) {
      const user = requireUser(request)
      limit(`delete:${user.id}`, 10, 10 * MINUTE)
      const data = await body(request)
      const row = q.userById.get(user.id)
      if (typeof data.password !== 'string' || !row || !(await verifyPassword(data.password, String(row.password_hash)))) {
        throw new HttpError(401, 'bad-credentials', 'Das Passwort stimmt nicht.')
      }
      // Sitzungen, Fortschritt und Ranglisten-Einträge hängen per `on delete cascade` am Konto.
      q.deleteUser.run(user.id)
      for (const [id, run] of pendingRuns) if (run.userId === user.id) pendingRuns.delete(id)
      return json(204, null, { 'set-cookie': sessionCookie(request, '', 0) })
    }

    if (is('GET', '/api/progress')) return json(200, loadProgress(requireUser(request).id))

    if (is('PUT', '/api/progress')) {
      const user = requireUser(request)
      const merged = mergeProgress(loadProgress(user.id), cleanProgress(await body(request)))
      for (const [id, p] of Object.entries(merged)) {
        q.upsertProgress.run(user.id, id, p.attempts, p.bestAccuracy, p.bestCpm, p.passed ? 1 : 0)
      }
      return json(200, merged)
    }

    if (is('POST', '/api/runs')) {
      const user = requireUser(request)
      const data = await body(request)
      const index = lessonIndex(data.lessonId)
      if (index === -1) throw new HttpError(400, 'bad-run', 'Diese Lektion gibt es nicht.')
      // Den Text gibt der Server vor: Ein selbst gewählter, besonders leichter Text wäre sonst ein Vorteil.
      const t = now()
      const own: string[] = []
      for (const [id, run] of pendingRuns) {
        if (t - run.createdAt > RUN_MAX_AGE_MS) pendingRuns.delete(id)
        else if (run.userId === user.id) own.push(id)
      }
      // Map behält die Einfügereihenfolge: die ältesten offenen Durchläufe fallen zuerst weg.
      for (const id of own.slice(0, Math.max(0, own.length - RUNS_PER_USER + 1))) pendingRuns.delete(id)
      const id = randomUUID()
      const text = generateExercise(lessons, index, random)
      pendingRuns.set(id, { userId: user.id, lessonIndex: index, text, createdAt: t })
      const started: RunStart = { id, text }
      return json(201, started)
    }

    const runMatch = method === 'POST' ? /^\/api\/runs\/([0-9a-f-]{36})\/result$/.exec(path) : null
    if (runMatch) {
      const user = requireUser(request)
      const data = await body(request)
      const run = pendingRuns.get(runMatch[1])
      if (!run || run.userId !== user.id) {
        throw new HttpError(404, 'unknown-run', 'Dieser Durchlauf ist dem Server nicht (mehr) bekannt.')
      }
      if (!isKeyStrokes(data.keys)) throw new HttpError(400, 'bad-keys', 'Die Anschläge sind ungültig.')
      // Jeder Durchlauf zählt höchstens einmal.
      pendingRuns.delete(runMatch[1])
      const verdict = verifyRun(run.text, data.keys, now() - run.createdAt)
      if (!verdict.ok) throw new HttpError(422, verdict.reason, REJECTIONS[verdict.reason])

      const lesson = lessons[run.lessonIndex]
      const passed = isPassed(verdict.accuracy, lesson.minAccuracy)
      let improved = false
      if (passed) {
        const old = q.record.get(user.id, lesson.id)
        improved =
          !old || verdict.cpm > Number(old.cpm) || (verdict.cpm === Number(old.cpm) && verdict.accuracy > Number(old.accuracy))
        if (improved) q.upsertRecord.run(user.id, lesson.id, verdict.cpm, verdict.accuracy, now())
      }
      const result: RunResult = {
        accuracy: verdict.accuracy,
        cpm: verdict.cpm,
        passed,
        improved,
        me: ranking(lesson.id, user.id).me,
      }
      return json(200, result)
    }

    if (is('GET', '/api/leaderboard')) {
      const lessonId = url.searchParams.get('lesson')
      if (lessonIndex(lessonId) === -1) throw new HttpError(404, 'unknown-lesson', 'Diese Lektion gibt es nicht.')
      return json(200, ranking(lessonId!, currentUser(request)?.id ?? null))
    }

    throw new HttpError(404, 'not-found', 'Diese Adresse gibt es nicht.')
  }

  return async (request, ip) => {
    try {
      return await route(request, ip)
    } catch (error) {
      if (error instanceof HttpError) {
        const errorBody: ApiErrorBody = { error: error.code, message: error.message }
        return json(error.status, errorBody)
      }
      console.error(error)
      const errorBody: ApiErrorBody = { error: 'internal', message: 'Auf dem Server ist ein Fehler aufgetreten.' }
      return json(500, errorBody)
    }
  }
}
