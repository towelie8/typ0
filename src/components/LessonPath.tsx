import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { Lesson } from '../data/lessons'
import { lessonFocusTarget } from '../lib/lessonNav'
import { isUnlocked, type Progress } from '../lib/progress/progress'

interface LessonPathProps {
  lessons: Lesson[]
  progress: Progress
  current: number | null
  /** Lektion, die den Fokus bekommen soll; bei jeder Änderung neu fokussiert, `null` = Fokus nicht anfassen. */
  focusIndex: number | null
  onSelect: (index: number) => void
}

/** Übersicht des Lernpfads; gesperrte Lektionen sind nicht wählbar. Pfeiltasten, Pos1 und Ende wechseln die Lektion. */
export function LessonPath({ lessons, progress, current, focusIndex, onSelect }: LessonPathProps) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (focusIndex !== null) buttons.current[focusIndex]?.focus()
  }, [focusIndex])

  const onKeyDown = (e: KeyboardEvent) => {
    const index = buttons.current.findIndex((b) => b === document.activeElement)
    if (index === -1) return
    // Spalten des responsiven Rasters: alle Buttons auf der Höhe des ersten.
    const tops = buttons.current.map((b) => b?.getBoundingClientRect().top)
    const columns = tops.filter((t) => t === tops[0]).length
    const target = lessonFocusTarget(index, e.key, columns, lessons.length, (i) => isUnlocked(lessons, progress, i))
    if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') e.preventDefault()
    if (target !== null) buttons.current[target]?.focus()
  }

  return (
    <nav aria-label="Lernpfad" onKeyDown={onKeyDown}>
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {lessons.map((lesson, index) => {
          const unlocked = isUnlocked(lessons, progress, index)
          const p = progress[lesson.id]
          let status = 'gesperrt'
          if (p?.passed) status = `bestanden · ${p.bestAccuracy.toLocaleString('de-DE')} %`
          else if (unlocked) status = p ? `beste Genauigkeit ${p.bestAccuracy.toLocaleString('de-DE')} %` : 'offen'
          return (
            <li key={lesson.id}>
              <button
                type="button"
                ref={(el) => { buttons.current[index] = el }}
                disabled={!unlocked}
                aria-current={index === current ? 'step' : undefined}
                data-lesson={lesson.id}
                data-passed={p?.passed || undefined}
                onClick={() => onSelect(index)}
                className={[
                  'flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors',
                  'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-600',
                  'disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400',
                  index === current ? 'border-slate-900 bg-white ring-2 ring-slate-900' : 'border-slate-300 bg-white hover:border-slate-500',
                ].join(' ')}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                    p?.passed ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {p?.passed ? '✓' : index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{lesson.title}</span>
                  <span className="block text-sm text-slate-500">{status}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
