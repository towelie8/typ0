import { useCallback, useEffect, useState } from 'react'
import { recordResult, type Progress } from '../lib/progress/progress'
import type { ProgressStore } from '../lib/progress/ProgressStore'

/** Lädt den Fortschritt aus dem Store; `null`, solange er noch lädt (auch nach einem Wechsel des Stores). */
export function useProgress(store: ProgressStore) {
  // Der Stand merkt sich seinen Store: Nach An- oder Abmelden erscheint nie der Fortschritt des anderen Kontos.
  const [loaded, setLoaded] = useState<{ store: ProgressStore; progress: Progress } | null>(null)
  const progress = loaded?.store === store ? loaded.progress : null

  useEffect(() => {
    let cancelled = false
    store.load().then((p) => {
      if (!cancelled) setLoaded({ store, progress: p })
    })
    return () => {
      cancelled = true
    }
  }, [store])

  const record = useCallback(
    (lessonId: string, result: { accuracy: number; cpm: number }, minAccuracy: number) => {
      const next = recordResult(progress ?? {}, lessonId, result, minAccuracy)
      setLoaded({ store, progress: next })
      void store.save(next)
    },
    [progress, store],
  )

  return { progress, record }
}
