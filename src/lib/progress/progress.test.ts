import { describe, expect, it } from 'vitest'
import { LocalStorageStore } from './LocalStorageStore'
import { isUnlocked, mergeProgress, recordResult, type Progress } from './progress'
import { SyncedStore } from './SyncedStore'

const lessons = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

/** Minimaler Storage-Ersatz, damit die Tests nicht vom globalen localStorage abhängen. */
function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() { return data.size },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  }
}

describe('isUnlocked', () => {
  it('schaltet die erste Lektion immer frei', () => {
    expect(isUnlocked(lessons, {}, 0)).toBe(true)
    expect(isUnlocked(lessons, {}, 1)).toBe(false)
  })

  it('schaltet die nächste Lektion frei, wenn die vorige bestanden ist', () => {
    const progress: Progress = { a: { attempts: 1, bestAccuracy: 96, bestCpm: 50, passed: true } }
    expect(isUnlocked(lessons, progress, 1)).toBe(true)
    expect(isUnlocked(lessons, progress, 2)).toBe(false)
  })
})

describe('recordResult', () => {
  it('merkt Bestwerte und Bestehen, ohne Verschlechterung', () => {
    let p = recordResult({}, 'a', { accuracy: 97, cpm: 80 }, 95)
    p = recordResult(p, 'a', { accuracy: 90, cpm: 100 }, 95)
    expect(p.a).toEqual({ attempts: 2, bestAccuracy: 97, bestCpm: 100, passed: true })
  })

  it('besteht nicht unter der Mindestgenauigkeit', () => {
    expect(recordResult({}, 'a', { accuracy: 94.9, cpm: 80 }, 95).a.passed).toBe(false)
  })
})

describe('LocalStorageStore', () => {
  it('speichert und lädt den Fortschritt', async () => {
    const storage = memoryStorage()
    const progress = recordResult({}, 'a', { accuracy: 100, cpm: 60 }, 95)
    await new LocalStorageStore(storage).save(progress)
    expect(await new LocalStorageStore(storage).load()).toEqual(progress)
  })

  it('startet leer, wenn nichts oder Unsinn gespeichert ist', async () => {
    const storage = memoryStorage()
    expect(await new LocalStorageStore(storage).load()).toEqual({})
    storage.setItem(LocalStorageStore.KEY, '{kaputt')
    expect(await new LocalStorageStore(storage).load()).toEqual({})
    storage.setItem(LocalStorageStore.KEY, '[1,2]')
    expect(await new LocalStorageStore(storage).load()).toEqual({})
  })
})

describe('mergeProgress', () => {
  it('nimmt je Lektion den besseren Wert und behält Lektionen, die nur eine Seite kennt', () => {
    const browser: Progress = {
      a: { attempts: 5, bestAccuracy: 96, bestCpm: 70, passed: true },
      b: { attempts: 1, bestAccuracy: 80, bestCpm: 40, passed: false },
    }
    const account: Progress = {
      a: { attempts: 2, bestAccuracy: 99, bestCpm: 60, passed: false },
      c: { attempts: 1, bestAccuracy: 97, bestCpm: 90, passed: true },
    }
    expect(mergeProgress(browser, account)).toEqual({
      a: { attempts: 5, bestAccuracy: 99, bestCpm: 70, passed: true },
      b: browser.b,
      c: account.c,
    })
  })
})

describe('SyncedStore', () => {
  const browser: Progress = { a: { attempts: 1, bestAccuracy: 96, bestCpm: 50, passed: true } }
  const account: Progress = { b: { attempts: 2, bestAccuracy: 97, bestCpm: 60, passed: true } }
  /** Server-Ersatz: führt zusammen wie die API und merkt sich den Stand. */
  function server(initial: Progress) {
    let stored = initial
    return {
      sync: async (p: Progress) => (stored = mergeProgress(stored, p)),
      get stored() { return stored },
    }
  }

  it('führt beim Laden Browser und Konto zusammen und speichert das Ergebnis auf beiden Seiten', async () => {
    const storage = memoryStorage()
    await new LocalStorageStore(storage).save(browser)
    const remote = server(account)
    const merged = await new SyncedStore(new LocalStorageStore(storage), remote.sync).load()
    expect(merged).toEqual({ ...browser, ...account })
    expect(remote.stored).toEqual(merged)
    expect(await new LocalStorageStore(storage).load()).toEqual(merged)
  })

  it('arbeitet ohne Server mit der Kopie im Browser weiter und holt den Abgleich nach', async () => {
    const storage = memoryStorage()
    const offline = new SyncedStore(new LocalStorageStore(storage), async () => { throw new Error('offline') })
    await offline.save(browser)
    expect(await offline.load()).toEqual(browser)

    const remote = server(account)
    expect(await new SyncedStore(new LocalStorageStore(storage), remote.sync).load()).toEqual({ ...browser, ...account })
  })

  it('trennt die Stände mehrerer Konten im selben Browser', async () => {
    const storage = memoryStorage()
    await new LocalStorageStore(storage, 'typ0.progress.v1.user.mia').save(browser)
    expect(await new LocalStorageStore(storage, 'typ0.progress.v1.user.jonas').load()).toEqual({})
    expect(await new LocalStorageStore(storage).load()).toEqual({})
  })
})
