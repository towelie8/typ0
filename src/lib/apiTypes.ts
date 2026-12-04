/** Formate, die Browser und Server über `/api` austauschen. */

/** Ein Anschlag: `KeyboardEvent.code`, Shift gehalten, Zeitpunkt in ms (Uhr des Browsers). */
export type KeyStroke = [code: string, shift: boolean, time: number]

export interface Account {
  name: string
}

export interface RankEntry {
  rank: number
  name: string
  /** Anschläge pro Minute. */
  cpm: number
  accuracy: number
  /** Zeitpunkt der Bestleistung, ms seit 1970. */
  achievedAt: number
}

export interface Leaderboard {
  /** Die besten Einträge, höchstens `LEADERBOARD_SIZE`. */
  entries: RankEntry[]
  /** Anzahl aller Personen mit einem Eintrag in dieser Lektion. */
  total: number
  /** Eigener Eintrag, falls angemeldet und vorhanden; kann außerhalb von `entries` liegen. */
  me: RankEntry | null
}

/** Ein beim Server angemeldeter Durchlauf mit dem Übungstext, den der Server dafür vorgibt. */
export interface RunStart {
  id: string
  text: string
}

export interface RunResult {
  accuracy: number
  cpm: number
  passed: boolean
  /** Der Durchlauf hat den eigenen Ranglisten-Eintrag verbessert oder erstmals angelegt. */
  improved: boolean
  /** Eigener Eintrag nach diesem Durchlauf; `null`, solange die Lektion nie bestanden wurde. */
  me: RankEntry | null
}

export interface ApiErrorBody {
  error: string
  /** Deutscher Text für die Anzeige. */
  message: string
}

export const LEADERBOARD_SIZE = 20
/** Mehr schafft kein Mensch über eine ganze Übung; schnellere Ergebnisse gelten als nicht getippt. */
export const MAX_CPM = 1200
export const NAME_MIN = 3
export const NAME_MAX = 20
export const PASSWORD_MIN = 8
