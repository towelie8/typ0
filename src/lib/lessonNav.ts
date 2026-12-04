import { isUnlocked, type Progress } from './progress/progress'

/** Lektion, die beim Öffnen des Lernpfads den Fokus bekommt: die erste offene, noch nicht bestandene. */
export function suggestedLesson(lessons: { id: string }[], progress: Progress): number {
  const open = lessons.findIndex((l, i) => isUnlocked(lessons, progress, i) && !progress[l.id]?.passed)
  return open === -1 ? lessons.length - 1 : open
}

/**
 * Ziel der Pfeiltasten im Lernpfad-Raster (`columns` Spalten). Liefert `null`, wenn die Taste nichts
 * bewegt: andere Taste, Rand erreicht oder Ziel gesperrt.
 */
export function lessonFocusTarget(
  index: number,
  key: string,
  columns: number,
  count: number,
  enabled: (index: number) => boolean,
): number | null {
  const open = [...Array(count).keys()].filter(enabled)
  let target: number
  switch (key) {
    case 'ArrowLeft': target = index - 1; break
    case 'ArrowRight': target = index + 1; break
    case 'ArrowUp': target = index - columns; break
    case 'ArrowDown': target = index + columns; break
    case 'Home': target = open[0]; break
    case 'End': target = open[open.length - 1]; break
    default: return null
  }
  if (target === undefined || target < 0 || target >= count || target === index || !enabled(target)) return null
  return target
}
