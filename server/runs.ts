import { MAX_CPM, type KeyStroke } from '../src/lib/apiTypes'
import { accuracy, charsPerMinute } from '../src/lib/stats'
import { createTrainer, trainerReducer } from '../src/lib/trainer'

export const KEYS_MAX = 5000
/** Spielraum für Uhren, die leicht unterschiedlich schnell laufen. */
const CLOCK_TOLERANCE_MS = 500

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
 * nicht länger sein als die Zeit, die seit der Ausgabe des Übungstextes auf dem Server vergangen ist:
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
