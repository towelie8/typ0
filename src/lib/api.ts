import type { Account, ApiErrorBody, KeyStroke, Leaderboard, RunResult, RunStart } from './apiTypes'
import type { Progress } from './progress/progress'

/** Antwort des Servers mit Fehlerstatus; `message` ist der deutsche Text für die Anzeige. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** Der Server ist nicht erreichbar oder antwortet nicht mit JSON (z. B. Seite ohne Backend ausgeliefert). */
export class ApiUnavailable extends Error {
  constructor() {
    super('Der Server ist gerade nicht erreichbar.')
  }
}

const TIMEOUT_MS = 8000
/** Der Start einer Lektion wartet auf den Text des Servers; antwortet er nicht zügig, geht es ohne ihn weiter. */
const RUN_START_TIMEOUT_MS = 2500

async function call<T>(method: string, path: string, body?: unknown, timeoutMs = TIMEOUT_MS): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new ApiUnavailable()
  }
  if (response.status === 204) return undefined as T
  // Ohne Backend liefert der Webserver für /api die index.html oder einen Proxy-Fehler.
  if (!response.headers.get('content-type')?.startsWith('application/json')) throw new ApiUnavailable()
  const data: unknown = await response.json().catch(() => {
    throw new ApiUnavailable()
  })
  if (!response.ok) {
    const { error, message } = data as ApiErrorBody
    throw new ApiError(response.status, error, message)
  }
  return data as T
}

export const api = {
  /** Das angemeldete Konto oder `null`; wirft `ApiUnavailable`, wenn es kein Backend gibt. */
  async me(): Promise<Account | null> {
    try {
      return await call<Account>('GET', '/me')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  },
  register: (name: string, password: string) => call<Account>('POST', '/register', { name, password }),
  login: (name: string, password: string) => call<Account>('POST', '/login', { name, password }),
  logout: () => call<void>('POST', '/logout', {}),
  deleteAccount: (password: string) => call<void>('POST', '/account/delete', { password }),
  /** Schickt den Stand des Browsers und erhält den mit dem Konto zusammengeführten Stand. */
  syncProgress: (progress: Progress) => call<Progress>('PUT', '/progress', progress),
  /** Meldet einen Durchlauf an; der Server gibt den Übungstext vor. */
  startRun: (lessonId: string) => call<RunStart>('POST', '/runs', { lessonId }, RUN_START_TIMEOUT_MS),
  finishRun: (id: string, keys: KeyStroke[]) => call<RunResult>('POST', `/runs/${id}/result`, { keys }),
  leaderboard: (lessonId: string) => call<Leaderboard>('GET', `/leaderboard?lesson=${encodeURIComponent(lessonId)}`),
}

export type Api = typeof api
