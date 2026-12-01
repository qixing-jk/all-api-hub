import {
  AI_API_DIRECTORY_SETTINGS_KEY,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { getExtensionVersion } from "~/utils/browser/runtime"
import { getLocalStorageValues, setLocalStorage } from "~/utils/browser/storage"
import { isRecord } from "~/utils/core/object"

import { closedDirectoryGate, createDirectoryFlagClient } from "./featureFlags"
import { isDirectoryHttpsUrl } from "./publicUrl"

export interface DirectorySettings {
  baseUrl: string
  localOptIn: boolean
}

/** Read errors propagate so an unknown stored preference cannot be overwritten. */
export async function getDirectorySettings(): Promise<DirectorySettings> {
  const values = await getLocalStorageValues(AI_API_DIRECTORY_SETTINGS_KEY)
  const raw = values[AI_API_DIRECTORY_SETTINGS_KEY]
  return {
    baseUrl:
      isRecord(raw) && typeof raw.baseUrl === "string" ? raw.baseUrl : "",
    localOptIn: isRecord(raw) && raw.localOptIn === true,
  }
}

/** Patch only the requested fields under the shared extension lock. */
export async function updateDirectorySettings(
  patch: Partial<DirectorySettings>,
): Promise<DirectorySettings> {
  if (
    patch.baseUrl !== undefined &&
    patch.baseUrl !== "" &&
    !isDirectoryHttpsUrl(patch.baseUrl)
  )
    throw new Error("invalidDirectoryUrl")
  return withExtensionStorageWriteLock(
    STORAGE_LOCKS.AI_API_DIRECTORY,
    async () => {
      const current = await getDirectorySettings()
      const next = { ...current, ...patch }
      await setLocalStorage({ [AI_API_DIRECTORY_SETTINGS_KEY]: next })
      return next
    },
  )
}

const flags = createDirectoryFlagClient({
  fetch: (...args) => globalThis.fetch(...args),
})

/** Read local intent each time; a remote outage never changes that intent. */
export async function checkDirectoryGate(force = false) {
  try {
    const settings = await getDirectorySettings()
    const gate = await flags.check({
      ...settings,
      extensionVersion: getExtensionVersion(""),
      force,
    })
    const current = await getDirectorySettings()
    if (
      current.baseUrl !== settings.baseUrl ||
      current.localOptIn !== settings.localOptIn
    )
      return closedDirectoryGate()
    return gate
  } catch {
    return closedDirectoryGate()
  }
}
