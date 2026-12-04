import { MAX_CPM, type KeyStroke } from '../src/lib/apiTypes'
import type { Lesson } from '../src/data/lessons'
import { accuracy, charsPerMinute } from '../src/lib/stats'
import { allowedChars } from '../src/lib/textgen'
import { createTrainer, trainerReducer } from '../src/lib/trainer'

/** Der Textgenerator liefert mindestens 24 Silbenzeichen plus Leerzeichen; kürzer ist kein echter Übungstext. */
const TEXT_MIN = 30
const TEXT_MAX = 600
export const KEYS_MAX = 5000
/** Die Anmeldung des Durchlaufs kann nach dem ersten Anschlag ankommen (Netzlaufzeit). */
const CLOCK_TOLERANCE_MS = 2000

/** Passt der Text zur Lektion? Nur gelernte Zeichen, einzelne Leerzeichen, übliche Länge. */
export function isExerciseText(lessons: Lesson[], index: number, text: string): boolean {
  if (text.length < TEXT_MIN || text.length > TEXT_MAX) return false
  if (text !== text.trim() || text.includes('  ')) return false
  const allowed = allowedChars(lessons, index)
  return [...text].every((ch) => ch === ' ' || allowed.has(ch))
}

export function isKeyStrokes(value: unknown): value is KeyStroke[] {
  return (
    Array.isArray(value) &&
    value.length <= KEYS_MAX &&
    value.every(
      (k) =>
        Array.isArray(k) &&
        k.length === 3 &&
        typeof k[0] === 'string' &&
        k[0].length <= 20 &&
        typeof k[1] === 'boolean' &&
        typeof k[2] === 'number' &&
        Number.isFinite(k[2]),
    )
  )
}

export type Verdict =
  | { ok: true; accuracy: number; cpm: number; errors: number }
  | { ok: false; reason: 'unfinished' | 'time-order' | 'too-fast' | 'clock' }

/**
 * Spielt die Anschläge mit demselben Reducer nach, den der Browser benutzt, und rechnet das Ergebnis
 * selbst aus. Der Browser meldet also keine Zahlen, nur Tasten und Zeiten. Die behauptete Dauer kann
 * nicht kürzer sein als die Zeit, die seit der Anmeldung des Durchlaufs auf dem Server vergangen ist:
 * Wer ein Tempo vortäuschen will, muss mindestens so lange warten, wie ein echter Durchlauf dauert.
 */
export function verifyRun(text: string, keys: KeyStroke[], serverElapsedMs: number): Verdict {
  let state = createTrainer(text)
  let last = -Infinity
  for (const [code, shift, time] of keys) {
    if (time < last) return { ok: false, reason: 'time-order' }
    last = time
    state = trainerReducer(state, { type: 'key', code, shift, time })
  }
  if (state.finishedAt === null || state.startedAt === null) return { ok: false, reason: 'unfinished' }
  const duration = state.finishedAt - state.startedAt
  if (duration > serverElapsedMs + CLOCK_TOLERANCE_MS) return { ok: false, reason: 'clock' }
  const cpm = charsPerMinute(text.length, duration)
  if (duration <= 0 || cpm > MAX_CPM) return { ok: false, reason: 'too-fast' }
  return { ok: true, accuracy: accuracy(text.length, state.errors), cpm, errors: state.errors }
}
