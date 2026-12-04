import { useCallback, useEffect, useState } from 'react'
import { ApiUnavailable, type Api } from '../lib/api'

/**
 * `loading` bis zur ersten Antwort, `unavailable` ohne Backend (dann bleibt die App wie ohne Konten),
 * sonst abgemeldet (`anonymous`) oder angemeldet (`user`).
 */
export type AccountState =
  | { status: 'loading' | 'unavailable' | 'anonymous'; name: null }
  | { status: 'user'; name: string }

export function useAccount(api: Api) {
  const [state, setState] = useState<AccountState>({ status: 'loading', name: null })

  useEffect(() => {
    let cancelled = false
    api.me().then(
      (account) => {
        if (!cancelled) setState(account ? { status: 'user', name: account.name } : { status: 'anonymous', name: null })
      },
      (error) => {
        // Ein unerwarteter Serverfehler soll das Üben nicht blockieren.
        if (!cancelled) setState({ status: error instanceof ApiUnavailable ? 'unavailable' : 'anonymous', name: null })
      },
    )
    return () => {
      cancelled = true
    }
  }, [api])

  const login = useCallback(
    async (name: string, password: string) => {
      const account = await api.login(name, password)
      setState({ status: 'user', name: account.name })
    },
    [api],
  )

  /** `afterCreate` läuft mit dem neuen Konto, bevor die App umschaltet (Übernahme des bisherigen Fortschritts). */
  const register = useCallback(
    async (name: string, password: string, afterCreate?: () => Promise<void>) => {
      const account = await api.register(name, password)
      await afterCreate?.().catch(() => {})
      setState({ status: 'user', name: account.name })
    },
    [api],
  )

  const logout = useCallback(async () => {
    await api.logout()
    setState({ status: 'anonymous', name: null })
  }, [api])

  const remove = useCallback(
    async (password: string) => {
      await api.deleteAccount(password)
      setState({ status: 'anonymous', name: null })
    },
    [api],
  )

  return { ...state, login, register, logout, remove }
}

export type AccountApi = ReturnType<typeof useAccount>
