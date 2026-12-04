// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { LESSONS } from '../src/data/lessons'
import { MAX_CPM, type KeyStroke, type Leaderboard, type RunResult } from '../src/lib/apiTypes'
import { allowedChars, generateExercise } from '../src/lib/textgen'
import { expectedStroke } from '../src/lib/trainer'
import { createApp, type App } from './app'
import { openDb } from './db'

const ORIGIN = 'http://typ0.test'
const LESSON = LESSONS[0]
/** Fester „Zufall“: Der Server gibt in den Tests für eine Lektion immer denselben Text aus. */
const RANDOM = () => 0.5
const TEXT = generateExercise(LESSONS, 0, RANDOM)

/** Fehlerfreie Anschläge für `text`, gleichmäßig über `durationMs` verteilt. */
function strokes(text: string, durationMs: number, wrongAt: number[] = []): KeyStroke[] {
  const step = durationMs / (text.length - 1)
  return [...text].flatMap((ch, i): KeyStroke[] => {
    const { code, shift } = expectedStroke(ch)
    const right: KeyStroke = [code, shift, 1000 + i * step]
    // Eine Taste, die an dieser Stelle sicher falsch ist.
    const wrong: KeyStroke = [code === 'KeyA' ? 'KeyS' : 'KeyA', false, 1000 + i * step]
    return wrongAt.includes(i) ? [wrong, right] : [right]
  })
}

/** Ein Browser: merkt sich das Sitzungs-Cookie zwischen den Anfragen. */
function client(app: App, ip = '203.0.113.1') {
  let cookie = ''
  return async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await app(
      new Request(ORIGIN + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(cookie ? { cookie } : {}),
          ...(method === 'GET' ? {} : { origin: ORIGIN }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      ip,
    )
    const setCookie = response.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0].endsWith('=') ? '' : setCookie.split(';')[0]
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null, setCookie }
  }
}

let time: number
let app: App

beforeEach(() => {
  time = 1_000_000
  app = createApp({ db: openDb(':memory:'), now: () => time, random: RANDOM })
})

async function registered(name: string, ip?: string) {
  const call = client(app, ip)
  expect((await call('POST', '/api/register', { name, password: 'geheim-123' })).status).toBe(201)
  return call
}

/** Meldet einen Durchlauf an, lässt `durationMs` vergehen und reicht die Anschläge ein. */
async function play(call: ReturnType<typeof client>, durationMs: number, wrongAt: number[] = []) {
  const run = await call('POST', '/api/runs', { lessonId: LESSON.id })
  expect(run.status).toBe(201)
  expect(run.body.text).toBe(TEXT)
  time += durationMs
  return call('POST', `/api/runs/${run.body.id}/result`, { keys: strokes(TEXT, durationMs, wrongAt) })
}

describe('Konto', () => {
  it('registriert, meldet ab und wieder an', async () => {
    const call = client(app)
    expect((await call('GET', '/api/me')).status).toBe(401)

    const created = await call('POST', '/api/register', { name: ' Mia ', password: 'geheim-123' })
    expect(created.status).toBe(201)
    expect(created.body).toEqual({ name: 'Mia' })
    expect(created.setCookie).toMatch(/HttpOnly; SameSite=Strict/)
    expect((await call('GET', '/api/me')).body).toEqual({ name: 'Mia' })

    expect((await call('POST', '/api/logout', {})).status).toBe(204)
    expect((await call('GET', '/api/me')).status).toBe(401)

    // Groß-/Kleinschreibung des Namens ist beim Anmelden egal.
    expect((await call('POST', '/api/login', { name: 'mia', password: 'geheim-123' })).body).toEqual({ name: 'Mia' })
    expect((await call('GET', '/api/me')).status).toBe(200)
  })

  it('setzt Secure nur hinter HTTPS', async () => {
    const call = client(app)
    const response = await call('POST', '/api/register', { name: 'Mia', password: 'geheim-123' }, { 'x-forwarded-proto': 'https' })
    expect(response.setCookie).toMatch(/; Secure$/)
  })

  it('lehnt vergebene und ungültige Namen sowie kurze Passwörter ab', async () => {
    await registered('Mia')
    const call = client(app)
    expect((await call('POST', '/api/register', { name: 'MIA', password: 'geheim-123' })).status).toBe(409)
    expect((await call('POST', '/api/register', { name: 'ab', password: 'geheim-123' })).status).toBe(400)
    expect((await call('POST', '/api/register', { name: 'mit leer', password: 'geheim-123' })).status).toBe(400)
    const short = await call('POST', '/api/register', { name: 'Jonas', password: 'kurz' })
    expect(short.status).toBe(400)
    expect(short.body.message).toContain('mindestens 8 Zeichen')
  })

  it('verrät beim Anmelden nicht, ob es den Namen gibt', async () => {
    await registered('Mia')
    const call = client(app)
    const wrongPassword = await call('POST', '/api/login', { name: 'Mia', password: 'falsch-123' })
    const unknownName = await call('POST', '/api/login', { name: 'Niemand', password: 'geheim-123' })
    expect(wrongPassword.status).toBe(401)
    expect(unknownName.body).toEqual(wrongPassword.body)
  })

  it('lässt eine abgelaufene Sitzung nicht mehr zu', async () => {
    const call = await registered('Mia')
    time += 31 * 24 * 60 * 60 * 1000
    expect((await call('GET', '/api/me')).status).toBe(401)
  })

  it('bremst wiederholte Fehlversuche', async () => {
    await registered('Mia')
    const call = client(app)
    for (let i = 0; i < 10; i++) {
      expect((await call('POST', '/api/login', { name: 'Mia', password: 'falsch-123' })).status).toBe(401)
    }
    const blocked = await call('POST', '/api/login', { name: 'Mia', password: 'geheim-123' })
    expect(blocked.status).toBe(429)
    // Wer von woanders kommt, ist davon nicht betroffen: Fremde können ein Konto nicht aussperren.
    const elsewhere = client(app, '198.51.100.7')
    expect((await elsewhere('POST', '/api/login', { name: 'Mia', password: 'geheim-123' })).status).toBe(200)
    time += 11 * 60 * 1000
    expect((await call('POST', '/api/login', { name: 'Mia', password: 'geheim-123' })).status).toBe(200)
  })

  it('weist Anfragen fremder Seiten und ohne JSON-Typ ab', async () => {
    const call = client(app)
    const foreign = await call('POST', '/api/register', { name: 'Mia', password: 'geheim-123' }, { origin: 'https://boese.example' })
    expect(foreign.status).toBe(403)
    // Hinter dem Proxy heißt der Server anders als die Seite; maßgeblich ist der weitergereichte Name.
    const proxied = { origin: 'https://typ0.example', 'x-forwarded-host': 'typ0.example' }
    expect((await call('POST', '/api/register', { name: 'Jonas', password: 'geheim-123' }, proxied)).status).toBe(201)
    const form = await call('POST', '/api/register', { name: 'Mia', password: 'geheim-123' }, { 'content-type': 'text/plain' })
    expect(form.status).toBe(415)
  })

  it('löscht das Konto mit allen Daten nur mit dem richtigen Passwort', async () => {
    const mia = await registered('Mia')
    expect((await play(mia, 20_000)).status).toBe(200)
    expect((await mia('POST', '/api/account/delete', { password: 'falsch-123' })).status).toBe(401)
    expect((await mia('POST', '/api/account/delete', { password: 'geheim-123' })).status).toBe(204)

    expect((await mia('GET', '/api/me')).status).toBe(401)
    const board: Leaderboard = (await client(app)('GET', `/api/leaderboard?lesson=${LESSON.id}`)).body
    expect(board.entries).toEqual([])
    // Der Name ist danach wieder frei.
    await registered('Mia')
  })
})

describe('Fortschritt', () => {
  it('führt den Stand des Browsers mit dem des Kontos zusammen', async () => {
    const call = await registered('Mia')
    expect((await call('GET', '/api/progress')).body).toEqual({})

    const first = { grundstellung: { attempts: 3, bestAccuracy: 96, bestCpm: 80, passed: true } }
    expect((await call('PUT', '/api/progress', first)).body).toEqual(first)

    const second = {
      grundstellung: { attempts: 1, bestAccuracy: 99, bestCpm: 60, passed: false },
      grundreihe: { attempts: 1, bestAccuracy: 90, bestCpm: 50, passed: false },
    }
    const merged = {
      grundstellung: { attempts: 3, bestAccuracy: 99, bestCpm: 80, passed: true },
      grundreihe: second.grundreihe,
    }
    expect((await call('PUT', '/api/progress', second)).body).toEqual(merged)
    expect((await call('GET', '/api/progress')).body).toEqual(merged)
  })

  it('verwirft unbekannte Lektionen und begrenzt unmögliche Werte', async () => {
    const call = await registered('Mia')
    const response = await call('PUT', '/api/progress', {
      erfunden: { attempts: 1, bestAccuracy: 100, bestCpm: 100, passed: true },
      grundstellung: { attempts: 2.7, bestAccuracy: 250, bestCpm: 99_999, passed: true },
      grundreihe: 'kaputt',
    })
    expect(response.body).toEqual({ grundstellung: { attempts: 2, bestAccuracy: 100, bestCpm: MAX_CPM, passed: true } })
  })

  it('gibt ohne Anmeldung nichts heraus', async () => {
    expect((await client(app)('GET', '/api/progress')).status).toBe(401)
    expect((await client(app)('PUT', '/api/progress', {})).status).toBe(401)
  })
})

describe('Durchläufe und Rangliste', () => {
  it('rechnet das Ergebnis aus den Anschlägen aus und trägt es in die Rangliste ein', async () => {
    const mia = await registered('Mia')
    const response = await play(mia, 30_000)
    const result: RunResult = response.body
    expect(response.status).toBe(200)
    expect(result).toMatchObject({ accuracy: 100, passed: true, improved: true })
    expect(result.cpm).toBe(Math.round((TEXT.length * 60_000) / 30_000))
    expect(result.me).toMatchObject({ rank: 1, name: 'Mia', cpm: result.cpm })
  })

  it('ordnet nach Tempo und zeigt jede Person nur mit ihrer Bestleistung', async () => {
    const mia = await registered('Mia', '203.0.113.1')
    const jonas = await registered('Jonas', '203.0.113.2')
    await play(mia, 40_000)
    await play(jonas, 30_000)
    const slower: RunResult = (await play(jonas, 60_000)).body
    expect(slower.improved).toBe(false)
    expect(slower.me?.rank).toBe(1)

    const board: Leaderboard = (await mia('GET', `/api/leaderboard?lesson=${LESSON.id}`)).body
    expect(board.entries.map((e) => [e.rank, e.name])).toEqual([[1, 'Jonas'], [2, 'Mia']])
    expect(board.total).toBe(2)
    expect(board.me).toMatchObject({ rank: 2, name: 'Mia' })

    const faster: RunResult = (await play(mia, 20_000)).body
    expect(faster).toMatchObject({ improved: true, me: { rank: 1 } })
    // Ohne Anmeldung ist die Rangliste lesbar, aber ohne eigenen Eintrag.
    const open: Leaderboard = (await client(app)('GET', `/api/leaderboard?lesson=${LESSON.id}`)).body
    expect(open.entries.map((e) => e.name)).toEqual(['Mia', 'Jonas'])
    expect(open.me).toBeNull()
  })

  it('nimmt nicht bestandene Durchläufe nicht in die Rangliste auf', async () => {
    const mia = await registered('Mia')
    // Jeder zehnte Anschlag falsch: deutlich unter 95 %.
    const wrongAt = [...TEXT].map((_, i) => i).filter((i) => i % 10 === 0)
    const result: RunResult = (await play(mia, 30_000, wrongAt)).body
    expect(result.passed).toBe(false)
    expect(result.accuracy).toBeLessThan(LESSON.minAccuracy)
    expect(result.me).toBeNull()
  })

  it('glaubt keine Dauer, die kürzer ist als die auf dem Server vergangene Zeit', async () => {
    const mia = await registered('Mia')
    const run = await mia('POST', '/api/runs', { lessonId: LESSON.id })
    time += 5_000
    // Behauptet 60 s Tippzeit, obwohl seit der Anmeldung des Durchlaufs erst 5 s vergangen sind …
    const tooLong = await mia('POST', `/api/runs/${run.body.id}/result`, { keys: strokes(TEXT, 60_000) })
    expect(tooLong.status).toBe(422)
    expect(tooLong.body.error).toBe('clock')
  })

  it('lehnt unmenschliches Tempo, unfertige und doppelt eingereichte Durchläufe ab', async () => {
    const mia = await registered('Mia')
    const instant = await play(mia, 500)
    expect(instant.status).toBe(422)
    expect(instant.body.error).toBe('too-fast')

    const run = await mia('POST', '/api/runs', { lessonId: LESSON.id })
    time += 30_000
    const half = strokes(TEXT, 30_000).slice(0, 10)
    expect((await mia('POST', `/api/runs/${run.body.id}/result`, { keys: half })).body.error).toBe('unfinished')
    // Der Durchlauf ist damit verbraucht.
    expect((await mia('POST', `/api/runs/${run.body.id}/result`, { keys: strokes(TEXT, 30_000) })).status).toBe(404)
  })

  it('nimmt keinen fremden Durchlauf an', async () => {
    const mia = await registered('Mia', '203.0.113.1')
    const jonas = await registered('Jonas', '203.0.113.2')
    const run = await mia('POST', '/api/runs', { lessonId: LESSON.id })
    time += 30_000
    expect((await jonas('POST', `/api/runs/${run.body.id}/result`, { keys: strokes(TEXT, 30_000) })).status).toBe(404)
    expect((await mia('POST', '/api/runs', { lessonId: 'erfunden' })).status).toBe(400)
    expect((await client(app)('POST', '/api/runs', { lessonId: LESSON.id })).status).toBe(401)
  })

  it('gibt den Übungstext selbst vor und lässt sich keinen unterschieben', async () => {
    const mia = await registered('Mia')
    const easy = 'a'.repeat(60)
    const run = await mia('POST', '/api/runs', { lessonId: LESSON.id, text: easy })
    expect(run.body.text).not.toBe(easy)
    const allowed = allowedChars(LESSONS, 0)
    expect([...run.body.text].every((ch) => allowed.has(ch))).toBe(true)
    // Anschläge für den leichten Text passen nicht zum Text des Servers: Der Durchlauf wird nicht fertig.
    time += 30_000
    const response = await mia('POST', `/api/runs/${run.body.id}/result`, { keys: strokes(easy, 30_000) })
    expect(response.body.error).toBe('unfinished')
  })

  it('kennt nur vorhandene Lektionen', async () => {
    expect((await client(app)('GET', '/api/leaderboard?lesson=erfunden')).status).toBe(404)
    expect((await client(app)('GET', '/api/gibt-es-nicht')).status).toBe(404)
  })
})
