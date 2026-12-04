import { useState, type FormEvent } from 'react'
import type { AccountApi } from '../hooks/useAccount'
import { NAME_MAX, NAME_MIN, PASSWORD_MIN } from '../lib/apiTypes'

const FOCUS = 'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-600'
const INPUT = `w-full rounded-md border border-slate-400 bg-white px-3 py-2 ${FOCUS}`
const PRIMARY = `rounded-md bg-slate-900 px-4 py-2 text-white hover:bg-slate-700 disabled:opacity-60 ${FOCUS}`
const SECONDARY = `rounded-md border border-slate-400 bg-white px-4 py-2 hover:bg-slate-50 disabled:opacity-60 ${FOCUS}`

interface AccountPanelProps {
  account: AccountApi
  /** Bisheriger Fortschritt dieses Browsers ins neue Konto übernehmen. */
  onRegistered: () => Promise<void>
  /** Nach erfolgreichem An- oder Abmelden. */
  onDone: () => void
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Das hat nicht geklappt.')

function SignIn({ account, onRegistered, onDone }: AccountPanelProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const registering = mode === 'register'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (registering && password !== repeat) {
      setError('Die beiden Passwörter stimmen nicht überein.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (registering) await account.register(name, password, onRegistered)
      else await account.login(name, password)
      onDone()
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  const tab = (value: typeof mode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === value}
      onClick={() => {
        setMode(value)
        setError(null)
      }}
      className={`rounded-md px-3 py-1.5 font-medium ${FOCUS} ${mode === value ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
    >
      {label}
    </button>
  )

  return (
    <>
      <div role="tablist" aria-label="Anmelden oder Konto erstellen" className="flex gap-1">
        {tab('login', 'Anmelden')}
        {tab('register', 'Konto erstellen')}
      </div>
      <form onSubmit={submit} className="flex flex-col gap-3" data-testid="account-form">
        {/* Die Hinweise hängen per aria-describedby am Feld, damit sein Name kurz bleibt. */}
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Name</span>
            <input
              name="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              required
              minLength={NAME_MIN}
              maxLength={NAME_MAX}
              aria-describedby={registering ? 'name-hint' : undefined}
              className={INPUT}
            />
          </label>
          {registering && (
            <span id="name-hint" className="text-sm text-slate-600">
              {NAME_MIN} bis {NAME_MAX} Zeichen: Buchstaben, Ziffern, Bindestrich, Unterstrich. Der Name steht öffentlich in der
              Rangliste, nimm also besser nicht deinen vollen Namen.
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Passwort</span>
            <input
              name="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={registering ? 'new-password' : 'current-password'}
              required
              minLength={registering ? PASSWORD_MIN : undefined}
              aria-describedby={registering ? 'password-hint' : undefined}
              className={INPUT}
            />
          </label>
          {registering && (
            <span id="password-hint" className="text-sm text-slate-600">
              Mindestens {PASSWORD_MIN} Zeichen.
            </span>
          )}
        </div>
        {registering && (
          <label className="flex flex-col gap-1">
            <span className="font-medium">Passwort wiederholen</span>
            <input
              name="repeat"
              type="password"
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
              autoComplete="new-password"
              required
              className={INPUT}
            />
          </label>
        )}
        {error && (
          <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-red-800">
            {error}
          </p>
        )}
        <div>
          <button type="submit" disabled={busy} className={PRIMARY}>
            {registering ? 'Konto erstellen' : 'Anmelden'}
          </button>
        </div>
      </form>
      {registering ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700" data-testid="account-privacy">
          <p className="font-semibold">Was gespeichert wird</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>Dein Name, dein Passwort (nur als nicht umkehrbarer Hash), dein Lernfortschritt und deine Bestleistung je Lektion.</li>
            <li>Keine E-Mail-Adresse. Deshalb lässt sich ein vergessenes Passwort nicht zurücksetzen.</li>
            <li>Ein Cookie hält dich 30 Tage angemeldet. Es dient nur der Anmeldung.</li>
            <li>Dein bisheriger Fortschritt in diesem Browser wird ins Konto übernommen. Das Konto kannst du jederzeit samt allen Daten löschen.</li>
          </ul>
        </div>
      ) : (
        <p className="text-sm text-slate-600">
          Ohne Konto funktioniert alles wie bisher, dein Fortschritt bleibt dann in diesem Browser. Mit Konto nimmst du ihn auf
          andere Geräte mit und erscheinst in der Rangliste.
        </p>
      )}
    </>
  )
}

function SignedIn({ account, onDone, name }: AccountPanelProps & { name: string }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      onDone()
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <>
      <p>
        Angemeldet als <strong data-testid="account-name">{name}</strong>. Dein Fortschritt wird im Konto gespeichert, bestandene
        Lektionen zählen für die Rangliste.
      </p>
      <div>
        <button type="button" disabled={busy} onClick={() => run(account.logout)} className={SECONDARY}>
          Abmelden
        </button>
      </div>
      <details className="rounded-lg border border-slate-200 p-3">
        <summary className={`cursor-pointer font-medium ${FOCUS}`}>Konto löschen</summary>
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => account.remove(password))
          }}
        >
          <p className="text-sm text-slate-700">
            Löscht dein Konto, deinen Fortschritt auf dem Server und deine Einträge in der Rangliste. Das lässt sich nicht
            rückgängig machen.
          </p>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Passwort zur Bestätigung</span>
            <input
              name="delete-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              className={INPUT}
            />
          </label>
          <div>
            <button type="submit" disabled={busy} className={`rounded-md bg-red-700 px-4 py-2 text-white hover:bg-red-800 disabled:opacity-60 ${FOCUS}`}>
              Konto endgültig löschen
            </button>
          </div>
        </form>
      </details>
      {error && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-red-800">
          {error}
        </p>
      )}
    </>
  )
}

/** Anmelden und Konto erstellen bzw. Abmelden und Konto löschen. */
export function AccountPanel(props: AccountPanelProps) {
  const { account } = props
  return (
    <section aria-labelledby="account-title" className="flex max-w-xl flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 id="account-title" className="text-xl font-semibold">Konto</h2>
      {account.status === 'user' ? <SignedIn {...props} name={account.name} /> : <SignIn {...props} />}
    </section>
  )
}
