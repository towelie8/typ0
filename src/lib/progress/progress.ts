import { isPassed } from '../stats'

export interface LessonProgress {
  attempts: number
  bestAccuracy: number
  /** Beste Anschläge pro Minute. */
  bestCpm: number
  /** Mindestens einmal mit der Mindestgenauigkeit abgeschlossen. */
  passed: boolean
}

/** Fortschritt je Lektions-ID. */
export type Progress = Record<string, LessonProgress>

/** Die erste Lektion ist immer offen, jede weitere nach Bestehen der vorigen. */
export function isUnlocked(lessons: { id: string }[], progress: Progress, index: number): boolean {
  return index === 0 || progress[lessons[index - 1].id]?.passed === true
}

export function recordResult(
  progress: Progress,
  lessonId: string,
  result: { accuracy: number; cpm: number },
  minAccuracy: number,
): Progress {
  const old = progress[lessonId]
  return {
    ...progress,
    [lessonId]: {
      attempts: (old?.attempts ?? 0) + 1,
      bestAccuracy: Math.max(old?.bestAccuracy ?? 0, result.accuracy),
      bestCpm: Math.max(old?.bestCpm ?? 0, result.cpm),
      passed: (old?.passed ?? false) || isPassed(result.accuracy, minAccuracy),
    },
  }
}

/** Führt zwei Stände zusammen (z. B. Browser und Konto): je Lektion gilt der bessere Wert. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  const merged: Progress = { ...a }
  for (const [id, other] of Object.entries(b)) {
    const own = merged[id]
    merged[id] = own
      ? {
          attempts: Math.max(own.attempts, other.attempts),
          bestAccuracy: Math.max(own.bestAccuracy, other.bestAccuracy),
          bestCpm: Math.max(own.bestCpm, other.bestCpm),
          passed: own.passed || other.passed,
        }
      : other
  }
  return merged
}

export function isLessonProgress(value: unknown): value is LessonProgress {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v.attempts === 'number' &&
    typeof v.bestAccuracy === 'number' &&
    typeof v.bestCpm === 'number' &&
    typeof v.passed === 'boolean'
  )
}
