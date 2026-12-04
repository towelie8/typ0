import { isLessonProgress, type Progress } from './progress'
import type { ProgressStore } from './ProgressStore'

/** Fortschritt im Browser. Fehlender oder kaputter Inhalt ergibt leeren Fortschritt. */
export class LocalStorageStore implements ProgressStore {
  /** Versioniert, damit ein späteres Format den alten Stand nicht falsch liest. */
  static readonly KEY = 'typ0.progress.v1'

  private readonly storage: Storage
  private readonly key: string

  /** `key` trennt die Stände mehrerer Konten im selben Browser. */
  constructor(storage: Storage = window.localStorage, key: string = LocalStorageStore.KEY) {
    this.storage = storage
    this.key = key
  }

  async load(): Promise<Progress> {
    try {
      const parsed: unknown = JSON.parse(this.storage.getItem(this.key) ?? '{}')
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
      return Object.fromEntries(Object.entries(parsed).filter(([, v]) => isLessonProgress(v)))
    } catch {
      return {}
    }
  }

  async save(progress: Progress): Promise<void> {
    try {
      this.storage.setItem(this.key, JSON.stringify(progress))
    } catch {
      // Privater Modus oder voller Speicher: Üben geht weiter, nur ohne Speichern.
    }
  }
}
