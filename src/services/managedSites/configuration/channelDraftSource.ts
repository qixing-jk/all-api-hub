import { normalizeAccountSiteProfileUrlForManagedChannel } from "~/services/accounts/accountSiteProfile/urls"
import {
  isAccountKeyResourceRuntimeKey,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import type { ManagedSiteChannelDraftSource } from "~/types/managedSiteChannelDraft"

/** Keeps the existing account/key name and automatic-import suffix. */
const buildDraftName = (sourceName: string, keyName?: string): string => {
  const name = (
    keyName === undefined ? sourceName : `${sourceName} | ${keyName}`
  ).trim()
  return name.endsWith("(auto)") ? name : `${name} (auto)`
}

/** Projects a selected runtime key into the values needed by a destination. */
export function buildManagedSiteChannelDraftSource(
  runtimeKey: AccountRuntimeKey,
): ManagedSiteChannelDraftSource {
  return {
    name: buildDraftName(runtimeKey.accountName, runtimeKey.label),
    baseUrl:
      isAccountKeyResourceRuntimeKey(runtimeKey) &&
      runtimeKey.baseUrl.trim() === runtimeKey.account.baseUrl.trim()
        ? normalizeAccountSiteProfileUrlForManagedChannel({
            siteType: runtimeKey.siteType,
            url: runtimeKey.baseUrl.trim(),
          })
        : runtimeKey.baseUrl.trim() || runtimeKey.account.baseUrl,
    apiKey: runtimeKey.secret,
    modelHints: [...runtimeKey.modelAccess.suggestedModelIds],
  }
}

export const CREDENTIAL_DRAFT_MODES = {
  SINGLE: "single",
  BATCH: "batch",
} as const

/** Preserves the explicit endpoint of a raw credential without account policies. */
export function buildManagedSiteCredentialDraftSource(
  credentials: Pick<
    ManagedSiteChannelDraftSource,
    "name" | "baseUrl" | "apiKey" | "apiType"
  >,
  mode: (typeof CREDENTIAL_DRAFT_MODES)[keyof typeof CREDENTIAL_DRAFT_MODES] = CREDENTIAL_DRAFT_MODES.SINGLE,
): ManagedSiteChannelDraftSource {
  return {
    name: buildDraftName(
      credentials.name,
      mode === CREDENTIAL_DRAFT_MODES.BATCH ? undefined : credentials.name,
    ),
    baseUrl: credentials.baseUrl.trim(),
    apiKey: credentials.apiKey,
    ...(credentials.apiType ? { apiType: credentials.apiType } : {}),
    ...(mode === CREDENTIAL_DRAFT_MODES.BATCH
      ? { isBatchCredential: true }
      : {}),
    modelHints: [],
  }
}
