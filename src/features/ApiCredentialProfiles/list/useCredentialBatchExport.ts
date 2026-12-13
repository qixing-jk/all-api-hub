import type { TFunction } from "i18next"
import { useMemo, useState } from "react"

import { useBatchSelection } from "~/features/KeyManagement/inventory/useBatchSelection"
import { areCredentialSourcesCurrent } from "~/services/managedSites/batchImport/credentialSources"
import { getApiVerificationApiTypeLabel } from "~/services/verification/aiApiVerification/i18n"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import {
  MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS,
  type CredentialBatchExportItemInput,
} from "~/types/managedSiteTokenBatchExport"

/** The name appears in the exported provider and request headers affect discovery. */
function matchesKiloProfile(
  source: ApiCredentialProfile,
  current: ApiCredentialProfile,
) {
  const headers = Object.entries(source.requestHeaders ?? {})
  return (
    current.name === source.name &&
    headers.length === Object.keys(current.requestHeaders ?? {}).length &&
    headers.every(([key, value]) => current.requestHeaders?.[key] === value)
  )
}

/**
 * Number same-endpoint names across the whole library, independent of filtering,
 * selection order and last edit time. Never derive visible labels from a key.
 */
function createDisplayNameResolver(profiles: ApiCredentialProfile[]) {
  const groups = new Map<string, ApiCredentialProfile[]>()
  for (const profile of profiles) {
    const key = JSON.stringify([profile.baseUrl, profile.name])
    const group = groups.get(key)
    if (group) group.push(profile)
    else groups.set(key, [profile])
  }
  const labels = new Map<string, string>()
  const reserved = new Set(profiles.map((profile) => profile.name))
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => a.id.localeCompare(b.id))
    let ordinal = 1
    for (const { id, name } of group) {
      while (reserved.has(name + " #" + ordinal)) ordinal++
      labels.set(id, name + " #" + ordinal++)
    }
  }
  return (profile: ApiCredentialProfile) =>
    labels.get(profile.id) ?? profile.name
}

/** Freeze selected profiles for preview, then invalidate the session if their sources change. */
export function useCredentialBatchExport(
  profiles: ApiCredentialProfile[],
  visibleProfiles: ApiCredentialProfile[],
  t: TFunction,
) {
  const getDisplayName = useMemo(
    () => createDisplayNameResolver(profiles),
    [profiles],
  )
  const selection = useBatchSelection(profiles, visibleProfiles)
  const [batchItems, setBatchItems] = useState<
    CredentialBatchExportItemInput[]
  >([])

  const [kiloProfiles, setKiloProfiles] = useState<ApiCredentialProfile[]>([])
  if (
    kiloProfiles.length &&
    !areCredentialSourcesCurrent(kiloProfiles, profiles, matchesKiloProfile)
  ) {
    setKiloProfiles([])
  }

  // Discard the whole session, including confirmation, refresh and retry snapshots.
  if (batchItems.length && !areCredentialSourcesCurrent(batchItems, profiles)) {
    setBatchItems([])
  }

  const openBatchExportDialog = () => {
    setBatchItems(
      selection.selectedEntries.map(
        ({ id, name, baseUrl, apiKey, apiType }) => ({
          kind: MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS.CREDENTIAL,
          id,
          name,
          baseUrl,
          apiKey,
          apiType,
          apiTypeLabel: getApiVerificationApiTypeLabel(t, apiType),
        }),
      ),
    )
  }

  return {
    selection,
    getDisplayName,
    kiloProfiles,
    openKiloExport: () => setKiloProfiles(selection.selectedEntries),
    closeKiloExport: () => setKiloProfiles([]),
    batchItems,
    openBatchExportDialog,
    closeBatchExportDialog: () => setBatchItems([]),
  }
}
