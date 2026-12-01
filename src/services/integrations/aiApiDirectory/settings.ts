import { z } from "zod"

import {
  AI_API_DIRECTORY_SETTINGS_KEY,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { getExtensionVersion } from "~/utils/browser/runtime"
import { getLocalStorageValues, setLocalStorage } from "~/utils/browser/storage"
import { isRecord } from "~/utils/core/object"

import {
  closedDirectoryGate,
  createDirectoryFlagClient,
  type DirectoryFlagOptions,
} from "./featureFlags"
import { isDirectoryHttpsUrl } from "./publicUrl"

export interface DirectorySettings {
  baseUrl: string
  localOptIn: boolean
  observationConsentAcceptedAt: string | null
}

type DirectorySettingsPatch = Partial<
  Pick<DirectorySettings, "baseUrl" | "localOptIn">
> & { observationOptIn?: boolean }

const consentTimestamp = z.iso.datetime()

/** Read errors propagate so an unknown stored preference cannot be overwritten. */
export async function getDirectorySettings(): Promise<DirectorySettings> {
  const values = await getLocalStorageValues(AI_API_DIRECTORY_SETTINGS_KEY)
  const raw = values[AI_API_DIRECTORY_SETTINGS_KEY]
  const consent = consentTimestamp.safeParse(
    isRecord(raw) ? raw.observationConsentAcceptedAt : undefined,
  )
  return {
    baseUrl:
      isRecord(raw) && typeof raw.baseUrl === "string" ? raw.baseUrl : "",
    localOptIn: isRecord(raw) && raw.localOptIn === true,
    observationConsentAcceptedAt: consent.success ? consent.data : null,
  }
}

/** Patch only the requested fields under the shared extension lock. */
export async function updateDirectorySettings(
  patch: DirectorySettingsPatch,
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
      const { observationOptIn, ...fields } = patch
      const next = { ...current, ...fields }
      if (next.baseUrl !== current.baseUrl || observationOptIn === false) {
        next.observationConsentAcceptedAt = null
      } else if (observationOptIn === true && next.baseUrl) {
        next.observationConsentAcceptedAt ??= new Date().toISOString()
      }
      await setLocalStorage({ [AI_API_DIRECTORY_SETTINGS_KEY]: next })
      return next
    },
  )
}

const flags = createDirectoryFlagClient({
  fetch: (...args) => globalThis.fetch(...args),
})

/** Read local intent each time; a remote outage never changes that intent. */
export async function checkDirectoryGate(
  force = false,
  feature: DirectoryFlagOptions["feature"] = "import",
) {
  try {
    const settings = await getDirectorySettings()
    const observation = feature === "observation"
    const gate = await flags.check({
      baseUrl: settings.baseUrl,
      localOptIn: observation
        ? settings.observationConsentAcceptedAt !== null
        : settings.localOptIn,
      extensionVersion: getExtensionVersion(""),
      feature,
      force,
    })
    const current = await getDirectorySettings()
    if (
      current.baseUrl !== settings.baseUrl ||
      (observation
        ? current.observationConsentAcceptedAt !==
          settings.observationConsentAcceptedAt
        : current.localOptIn !== settings.localOptIn)
    )
      return closedDirectoryGate()
    return gate
  } catch {
    return closedDirectoryGate()
  }
}
