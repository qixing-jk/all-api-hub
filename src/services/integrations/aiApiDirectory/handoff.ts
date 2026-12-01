import { normalizeAddAccountPrefill } from "~/features/AccountManagement/sponsors/addAccountPrefill"
import type { DirectoryAddAccountPrefill } from "~/features/AccountManagement/sponsors/types"
import { STORAGE_LOCKS } from "~/services/core/storageKeys"
import { createUiHandoffChannel } from "~/services/uiHandoff"
import { isRecord } from "~/utils/core/object"

import { directorySiteSchema, type DirectorySite } from "./contracts"

/** Public page requests have their own channel and never masquerade as sponsor intents. */
export const directoryImportChannel = createUiHandoffChannel<{
  source: "ai-api-directory"
  site: DirectorySite
}>({
  draftPrefix: "aiApiDirectory:preview:",
  pendingPrefix: "aiApiDirectory:pending:",
  lockName: STORAGE_LOCKS.AI_API_DIRECTORY,
  ttlMs: 5 * 60_000,
  normalize(value) {
    if (!isRecord(value) || value.source !== "ai-api-directory") return null
    const result = directorySiteSchema.safeParse(value.site)
    return result.success
      ? { source: "ai-api-directory", site: result.data }
      : null
  },
})

/** A confirmed directory selection is delivered to the ordinary account dialog. */
export const directoryAccountChannel =
  createUiHandoffChannel<DirectoryAddAccountPrefill>({
    draftPrefix: "aiApiDirectory:account:",
    pendingPrefix: "aiApiDirectory:accountPending:",
    lockName: STORAGE_LOCKS.AI_API_DIRECTORY,
    ttlMs: 5 * 60_000,
    normalize(value) {
      const prefill = normalizeAddAccountPrefill(value)
      return prefill?.source === "ai-api-directory" ? prefill : null
    },
  })
