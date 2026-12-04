import type { Progress } from './progress'
import type { ProgressStore } from './ProgressStore'

/**
 * Fortschritt eines Kontos: Der Server führt den Stand, der Browser hält eine Kopie. Jeder Abgleich
 * schickt die Kopie und erhält den zusammengeführten Stand zurück. Ist der Server nicht erreichbar,
 * läuft das Üben mit der Kopie weiter; der nächste Abgleich holt das Verpasste nach.
 */
export class SyncedStore implements ProgressStore {
  private readonly local: ProgressStore
  private readonly sync: (progress: Progress) => Promise<Progress>

  constructor(local: ProgressStore, sync: (progress: Progress) => Promise<Progress>) {
    this.local = local
    this.sync = sync
  }

  async load(): Promise<Progress> {
    const local = await this.local.load()
    try {
      const merged = await this.sync(local)
      await this.local.save(merged)
      return merged
    } catch {
      return local
    }
  }

  async save(progress: Progress): Promise<void> {
    await this.local.save(progress)
    try {
      await this.sync(progress)
    } catch {
      // Bleibt in der lokalen Kopie und geht beim nächsten Laden an den Server.
    }
  }
}
