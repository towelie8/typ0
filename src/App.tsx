import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccountPanel } from './components/AccountPanel'
import { FingerHint } from './components/FingerHint'
import { FingerLegend } from './components/FingerLegend'
import { Keyboard } from './components/Keyboard'
import { KeyboardNotice } from './components/KeyboardNotice'
import { Leaderboard } from './components/Leaderboard'
import { LessonPath } from './components/LessonPath'
import { Trainer } from './components/Trainer'
import { LESSONS } from './data/lessons'
import { useAccount } from './hooks/useAccount'
import { useKeyState } from './hooks/useKeyState'
import { usePhysicalKeyboard } from './hooks/usePhysicalKeyboard'
import { useProgress } from './hooks/useProgress'
import { ApiError, api } from './lib/api'
import type { KeyStroke, RunResult } from './lib/apiTypes'
import { suggestedLesson } from './lib/lessonNav'
import { LocalStorageStore } from './lib/progress/LocalStorageStore'
import type { ProgressStore } from './lib/progress/ProgressStore'
import { SyncedStore } from './lib/progress/SyncedStore'
import { accuracy, charsPerMinute, isPassed } from './lib/stats'
import { strokesForChar } from './lib/strokes'
import { generateExercise } from './lib/textgen'
import { createTrainer, trainerReducer, type TrainerState } from './lib/trainer'

/** Fortschritt ohne Konto. */
const anonymousStore = new LocalStorageStore()

const FOCUS = 'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-600'
/** Obergrenze der mitgeschriebenen Anschläge; der Server nimmt nicht mehr an. */
const MAX_LOGGED_KEYS = 5000

type View = 'learn' | 'ranking' | 'account'

/** Laufende Übung; `run` unterscheidet Wiederholungen derselben Lektion. */
interface Session {
  index: number
  run: number
  trainer: TrainerState
  /** Alle Anschläge der Übung; daraus rechnet der Server das Ergebnis für die Rangliste nach. */
  keys: KeyStroke[]
  /** Kennung des beim Server angemeldeten Durchlaufs; `null` ohne Konto oder wenn der Server nicht antwortet. */
  runId: string | null
}

/** Antwort des Servers auf den Durchlauf `run`. */
type Ranked = { run: number } & ({ state: 'pending' } | { state: 'done'; result: RunResult } | { state: 'failed'; message: string })

function rankNote(ranked: Ranked): ReactNode {
  if (ranked.state === 'pending') return 'Das Ergebnis wird für die Rangliste geprüft …'
  if (ranked.state === 'failed') return ranked.message
  const { result } = ranked
  if (!result.passed || !result.me) return null
  return result.improved
    ? `Rangliste: Platz ${result.me.rank} mit ${result.me.cpm} Anschlägen pro Minute. Das ist deine neue Bestleistung.`
    : `Rangliste: Du bleibst auf Platz ${result.me.rank}. Deine Bestleistung sind ${result.me.cpm} Anschläge pro Minute.`
}

export default function App() {
  const account = useAccount(api)
  const store = useMemo<ProgressStore>(
    () =>
      account.name === null
        ? anonymousStore
        : new SyncedStore(
            new LocalStorageStore(window.localStorage, `${LocalStorageStore.KEY}.user.${account.name.toLowerCase()}`),
            api.syncProgress,
          ),
    [account.name],
  )
  const { progress, record } = useProgress(store)
  const [view, setView] = useState<View>('learn')
  const [session, setSession] = useState<Session | null>(null)
  const [ranked, setRanked] = useState<Ranked | null>(null)
  // Zuletzt geöffnete Lektion: bekommt nach dem Verlassen wieder den Fokus im Lernpfad.
  const [lastIndex, setLastIndex] = useState<number | null>(null)

  const onKey = useCallback((code: string, shift: boolean) => {
    const time = performance.now()
    setSession((s) => {
      if (!s) return s
      const log = s.trainer.finishedAt === null && s.keys.length < MAX_LOGGED_KEYS
      return {
        ...s,
        trainer: trainerReducer(s.trainer, { type: 'key', code, shift, time }),
        keys: log ? [...s.keys, [code, shift, time]] : s.keys,
      }
    })
  }, [])
  const { pressed, active, shiftAdvice, presses, press, release } = useKeyState(onKey)
  const hasKeyboard = usePhysicalKeyboard()

  // Zählt über die ganze Sitzung weiter, auch nach dem Verlassen einer Lektion: Sonst trüge der nächste
  // Durchlauf wieder die Nummer 1 und sein Ergebnis gälte als schon gespeichert.
  const runCounter = useRef(0)
  // Macht einen noch ausstehenden Start ungültig, wenn inzwischen etwas anderes gewählt wurde.
  const startToken = useRef(0)
  const start = (index: number) => {
    // Sonst bliebe der geklickte Button fokussiert und Enter würde die Lektion neu starten.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    const token = ++startToken.current
    const begin = (text: string, runId: string | null) => {
      if (token !== startToken.current) return
      setLastIndex(index)
      setSession({ index, run: ++runCounter.current, trainer: createTrainer(text), keys: [], runId })
    }
    if (account.status !== 'user') {
      begin(generateExercise(LESSONS, index), null)
      return
    }
    // Mit Konto gibt der Server den Text vor und kennt den Durchlauf von Beginn an; nur so kann er das
    // Ergebnis prüfen. Antwortet er nicht, läuft die Übung mit eigenem Text und ohne Rangliste.
    api.startRun(LESSONS[index].id).then(
      (run) => begin(run.text, run.id),
      () => begin(generateExercise(LESSONS, index), null),
    )
  }

  const show = (next: View) => {
    startToken.current++
    setSession(null)
    setView(next)
  }

  // Esc verlässt die Lektion (auch das Ergebnis) bzw. führt von Rangliste und Konto zurück zum Lernpfad.
  // Escape ist keine Layout-Taste, useKeyState lässt sie durch.
  const escapable = session !== null || view !== 'learn'
  useEffect(() => {
    if (!escapable) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setSession(null)
      setView('learn')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [escapable])

  // Ergebnis genau einmal je Durchlauf speichern und, mit Konto, für die Rangliste einreichen.
  const recorded = useRef(0)
  useEffect(() => {
    if (!session || session.trainer.finishedAt === null || recorded.current === session.run) return
    recorded.current = session.run
    const { trainer, run, runId, keys } = session
    const lesson = LESSONS[session.index]
    record(
      lesson.id,
      {
        accuracy: accuracy(trainer.text.length, trainer.errors),
        cpm: charsPerMinute(trainer.text.length, trainer.finishedAt! - trainer.startedAt!),
      },
      lesson.minAccuracy,
    )
    if (account.status !== 'user') return
    const failed = (error?: unknown) =>
      setRanked({
        run,
        state: 'failed',
        // Nur Texte des Servers zeigen (z. B. „zu schnell“), sonst eine allgemeine Meldung.
        message:
          error instanceof ApiError
            ? error.message
            : 'Das Ergebnis konnte nicht an die Rangliste übermittelt werden. Dein Fortschritt ist trotzdem gespeichert.',
      })
    if (runId === null) {
      failed()
      return
    }
    setRanked({ run, state: 'pending' })
    api.finishRun(runId, keys).then((result) => setRanked({ run, state: 'done', result }), failed)
  }, [session, record, account.status])

  const running = session && session.trainer.finishedAt === null
  const guide = running ? strokesForChar(session.trainer.text[session.trainer.pos]).map((s) => s.code) : undefined

  let note: ReactNode = null
  if (session && session.trainer.finishedAt !== null) {
    if (ranked?.run === session.run) note = rankNote(ranked)
    else if (
      account.status === 'anonymous' &&
      isPassed(accuracy(session.trainer.text.length, session.trainer.errors), LESSONS[session.index].minAccuracy)
    ) {
      note = 'Mit einem Konto erscheinen deine Ergebnisse in der Rangliste.'
    }
  }

  const hasBackend = account.status === 'anonymous' || account.status === 'user'
  const navButton = (target: View, label: string, testId: string) => (
    <button
      type="button"
      onClick={() => show(target)}
      aria-current={view === target ? 'page' : undefined}
      data-testid={testId}
      className={`rounded-md px-3 py-1.5 font-medium ${FOCUS} ${
        view === target ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-200'
      }`}
    >
      {label}
    </button>
  )

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-3xl font-bold">typ0</h1>
          <p className="text-slate-600">10-Finger-Schreiben auf der deutschen Tastatur lernen</p>
        </div>
        {/* Ohne Backend (reine statische Auslieferung) bleibt die Seite wie ohne Konten. */}
        {hasBackend && (
          <nav aria-label="Bereiche" className="flex flex-wrap gap-1">
            {navButton('learn', 'Lernpfad', 'nav-learn')}
            {navButton('ranking', 'Rangliste', 'nav-ranking')}
            {navButton('account', account.name === null ? 'Anmelden' : `Konto (${account.name})`, 'nav-account')}
          </nav>
        )}
      </header>

      {view === 'ranking' && (
        <Leaderboard
          api={api}
          lessons={LESSONS}
          initialLessonId={LESSONS[lastIndex ?? suggestedLesson(LESSONS, progress ?? {})].id}
          accountName={account.name}
          onSignIn={() => show('account')}
        />
      )}

      {view === 'account' && (
        <AccountPanel
          account={account}
          onRegistered={async () => {
            await api.syncProgress(await anonymousStore.load())
          }}
          onDone={() => {
            // Im anderen Konto kann die zuletzt geöffnete Lektion gesperrt sein.
            setLastIndex(null)
            show('learn')
          }}
        />
      )}

      {view === 'learn' && (
        <>
          {!hasKeyboard && <KeyboardNotice />}
          {/* Während der Übung ausgeblendet, damit Text und Tastatur auch auf kleinen Bildschirmen passen. */}
          {progress && account.status !== 'loading' && !running && (
            <section aria-labelledby="path-title" className="flex flex-col gap-3">
              <div data-testid="path-intro">
                <h2 id="path-title" className="text-xl font-semibold">Lernpfad</h2>
                <p className="text-slate-600">
                  Wähle eine Lektion und tippe den angezeigten Text ab. Ab 95 % Genauigkeit wird die nächste
                  Lektion freigeschaltet. Beginne mit Lektion 1.
                </p>
                <p className="text-sm text-slate-500" data-testid="path-keys">
                  Ohne Maus: <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> wählen, <kbd>Enter</kbd> startet,{' '}
                  <kbd>Esc</kbd> verlässt die Lektion.
                </p>
              </div>
              <LessonPath
                lessons={LESSONS}
                progress={progress}
                current={session?.index ?? null}
                focusIndex={session ? null : (lastIndex ?? suggestedLesson(LESSONS, progress))}
                onSelect={start}
              />
            </section>
          )}
          {session ? (
            <Trainer
              key={session.run}
              lesson={LESSONS[session.index]}
              state={session.trainer}
              hasNext={session.index + 1 < LESSONS.length}
              rankNote={note}
              onRestart={() => start(session.index)}
              onNext={() => start(session.index + 1)}
              onClose={() => setSession(null)}
            />
          ) : (
            <FingerHint code={active} shiftAdvice={shiftAdvice} />
          )}
          <Keyboard pressed={pressed} activeCode={active} guide={guide} presses={presses} onPress={press} onRelease={release} />
          <FingerLegend />
        </>
      )}
    </main>
  )
}
