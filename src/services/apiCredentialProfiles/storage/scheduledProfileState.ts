import { Storage } from "@plasmohq/storage"

import { STORAGE_LOCKS } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"

type ProfileEntry = { profileId: string }

/** The two scheduler stores share the v1 envelope and lock, with independent entry codecs and keys. */
export class ScheduledProfileState<Entry extends ProfileEntry> {
  private readonly storage = new Storage({ area: "local" })

  constructor(
    private readonly key: string,
    private readonly decode: (key: string, raw: unknown) => Entry | null,
  ) {}

  private async readEntries(): Promise<Record<string, Entry>> {
    const raw: unknown = await this.storage.get(this.key)
    const entries: Record<string, Entry> = {}
    if (!raw || typeof raw !== "object" || !("entries" in raw)) return entries
    const values = raw.entries
    if (values && typeof values === "object") {
      for (const [key, value] of Object.entries(values)) {
        const entry = this.decode(key, value)
        if (entry) entries[key] = entry
      }
    }
    return entries
  }

  /** Read one record without exposing mutable store state. */
  async get(key: string): Promise<Entry | undefined> {
    return (await this.readEntries())[key]
  }

  /** Derive the replacement from the most recent record under the profile lock. */
  async update(
    key: string,
    next: (current: Entry | undefined) => Entry,
    isCurrent?: () => Promise<boolean>,
  ) {
    await withExtensionStorageWriteLock(
      STORAGE_LOCKS.API_CREDENTIAL_PROFILES,
      async () => {
        const entries = await this.readEntries()
        if (isCurrent && !(await isCurrent())) return
        entries[key] = next(entries[key])
        await this.storage.set(this.key, { version: 1, entries })
      },
    )
  }

  /** Skip the write lock if nothing is stale. Always re-read inside it before pruning. */
  async prune(liveIds: ReadonlySet<string>): Promise<{ removed: number }> {
    const stale = (entry: Entry) => !liveIds.has(entry.profileId)
    if (!Object.values(await this.readEntries()).some(stale))
      return { removed: 0 }
    return withExtensionStorageWriteLock(
      STORAGE_LOCKS.API_CREDENTIAL_PROFILES,
      async () => {
        const entries = await this.readEntries()
        let removed = 0
        for (const [key, entry] of Object.entries(entries)) {
          if (stale(entry)) {
            delete entries[key]
            removed++
          }
        }
        if (removed > 0)
          await this.storage.set(this.key, { version: 1, entries })
        return { removed }
      },
    )
  }
}
