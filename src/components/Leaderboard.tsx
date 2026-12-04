import { useEffect, useState } from 'react'
import type { Lesson } from '../data/lessons'
import type { Api } from '../lib/api'
import type { Leaderboard as LeaderboardData, RankEntry } from '../lib/apiTypes'

const FOCUS = 'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-600'

interface LeaderboardProps {
  api: Api
  lessons: Lesson[]
  /** Lektion, deren Rangliste zuerst erscheint. */
  initialLessonId: string
  /** Name des angemeldeten Kontos; ändert er sich, wird neu geladen. */
  accountName: string | null
  onSignIn: () => void
}

type Loaded = { lessonId: string; account: string | null; data: LeaderboardData | null }

const date = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' })

function Row({ entry, own }: { entry: RankEntry; own: boolean }) {
  return (
    <tr data-rank={entry.rank} data-own={own || undefined} className={own ? 'bg-sky-50 font-semibold' : undefined}>
      <td className="px-2 py-2 sm:px-3 tabular-nums">{entry.rank}.</td>
      <td className="px-2 py-2 break-all sm:px-3">
        {entry.name}
        {own && <span className="ml-2 text-sm font-normal text-slate-600">(du)</span>}
      </td>
      <td className="px-2 py-2 sm:px-3 text-right tabular-nums">{entry.cpm}</td>
      <td className="px-2 py-2 sm:px-3 text-right tabular-nums">{entry.accuracy.toLocaleString('de-DE')} %</td>
      <td className="hidden px-2 py-2 sm:px-3 text-right text-slate-600 sm:table-cell">{date.format(entry.achievedAt)}</td>
    </tr>
  )
}

/** Rangliste einer Lektion: je Person die schnellste bestandene Übung. */
export function Leaderboard({ api, lessons, initialLessonId, accountName, onSignIn }: LeaderboardProps) {
  const [lessonId, setLessonId] = useState(initialLessonId)
  // Das Ergebnis merkt sich, wofür es geladen wurde: ein veraltetes wird so nicht angezeigt.
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    let cancelled = false
    api.leaderboard(lessonId).then(
      (data) => !cancelled && setLoaded({ lessonId, account: accountName, data }),
      () => !cancelled && setLoaded({ lessonId, account: accountName, data: null }),
    )
    return () => {
      cancelled = true
    }
  }, [api, lessonId, accountName])

  const current = loaded?.lessonId === lessonId && loaded.account === accountName ? loaded : null
  const board = current?.data
  const meBelow = board?.me && !board.entries.some((e) => e.rank === board.me!.rank) ? board.me : null

  return (
    <section aria-labelledby="ranking-title" className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <h2 id="ranking-title" className="text-xl font-semibold">Rangliste</h2>
        <p className="text-slate-600">
          Je Lektion zählt deine schnellste bestandene Übung, gemessen in Anschlägen pro Minute. Bei gleichem Tempo
          entscheidet die Genauigkeit.
        </p>
      </div>
      <label className="flex flex-col gap-1 sm:max-w-sm">
        <span className="font-medium">Lektion</span>
        <select
          value={lessonId}
          onChange={(e) => setLessonId(e.target.value)}
          data-testid="ranking-lesson"
          className={`rounded-md border border-slate-400 bg-white px-3 py-2 ${FOCUS}`}
        >
          {lessons.map((lesson, i) => (
            <option key={lesson.id} value={lesson.id}>
              {i + 1}. {lesson.title}
            </option>
          ))}
        </select>
      </label>

      <div aria-live="polite" data-testid="ranking" data-state={current ? (board ? 'ready' : 'error') : 'loading'}>
        {!current && <p className="text-slate-600">Rangliste wird geladen …</p>}
        {current && !board && (
          <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-2 py-2 sm:px-3">
            Die Rangliste konnte nicht geladen werden. Bitte später noch einmal versuchen.
          </p>
        )}
        {board && board.entries.length === 0 && (
          <p className="text-slate-700">Für diese Lektion gibt es noch keinen Eintrag. Der erste Platz ist frei.</p>
        )}
        {board && board.entries.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-300 text-sm text-slate-600">
                  <th scope="col" className="px-2 py-2 sm:px-3 font-medium">Platz</th>
                  <th scope="col" className="px-2 py-2 sm:px-3 font-medium">Name</th>
                  <th scope="col" className="px-2 py-2 sm:px-3 text-right font-medium">
                    {/* Schmale Bildschirme: Kurzform, der Satz oben erklärt die Einheit. */}
                    <abbr title="Anschläge pro Minute" className="no-underline sm:hidden">A/Min.</abbr>
                    <span className="hidden sm:inline">Anschläge/Min.</span>
                  </th>
                  <th scope="col" className="px-2 py-2 sm:px-3 text-right font-medium">Genauigkeit</th>
                  <th scope="col" className="hidden px-2 py-2 sm:px-3 text-right font-medium sm:table-cell">Datum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {board.entries.map((entry) => (
                  <Row key={entry.rank} entry={entry} own={entry.rank === board.me?.rank} />
                ))}
                {meBelow && (
                  <>
                    <tr aria-hidden="true">
                      <td colSpan={5} className="px-3 py-1 text-center text-slate-400">…</td>
                    </tr>
                    <Row entry={meBelow} own />
                  </>
                )}
              </tbody>
            </table>
          </div>
        )}
        {board && board.total > board.entries.length && (
          <p className="mt-2 text-sm text-slate-600">
            Gezeigt werden die besten {board.entries.length} von {board.total}.
          </p>
        )}
      </div>

      {accountName === null ? (
        <p className="text-slate-700">
          Du übst gerade ohne Konto.{' '}
          <button type="button" onClick={onSignIn} className={`rounded-sm font-semibold text-sky-800 underline ${FOCUS}`}>
            Melde dich an
          </button>
          , damit deine Ergebnisse hier erscheinen.
        </p>
      ) : (
        board && !board.me && <p className="text-slate-700">Du hast in dieser Lektion noch keinen Eintrag. Bestehe sie, um dabei zu sein.</p>
      )}
    </section>
  )
}
