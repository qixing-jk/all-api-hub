import type { ApiVerificationApiType } from "~/services/verification/aiApiVerification"

/** Model membership policies understood by managed-site native editors. */
export const MANAGED_SITE_MODEL_SOURCES = {
  PROVIDER_CATALOG: "provider-catalog",
  LATEST_PER_FAMILY: "latest-per-family",
  EXPLICIT: "explicit",
} as const

export type ManagedSiteModelSource =
  (typeof MANAGED_SITE_MODEL_SOURCES)[keyof typeof MANAGED_SITE_MODEL_SOURCES]

/** Automatic sources can be saved even when discovery returns no suggestions. */
export const isAutomaticModelSource = (source?: ManagedSiteModelSource) =>
  source === MANAGED_SITE_MODEL_SOURCES.PROVIDER_CATALOG ||
  source === MANAGED_SITE_MODEL_SOURCES.LATEST_PER_FAMILY

/** Resolved credential values needed to prepare a managed-resource import. */
export interface ManagedSiteChannelDraftSource {
  name: string
  baseUrl: string
  apiKey: string
  apiType?: ApiVerificationApiType
  /** Batch imports create channels without a per-credential editor. */
  isBatchCredential?: true
  /** Existing source model hints; each destination decides whether to use them. */
  modelHints: readonly string[]
}

/** Product-owned input for importing a credential into a native resource editor. */
export interface ManagedSiteChannelDraft {
  name: string
  type: string | number
  key: string
  /** Explicit native multi-key creation; the gateway owns scheduling. */
  credentials?: readonly string[]
  base_url: string
  models: string[]
  /** Optional native policy. Empty models alone is insufficient for policies such as Magpie's family newest mode. */
  modelSource?: ManagedSiteModelSource
  modelPrefillFetchFailed?: boolean
  groups: string[]
  enabled: boolean
  /** Provider-native notes carried by import drafts when supported. */
  notes?: string
}

/** Shared import defaults; each provider owns its native payload conversion. */
export type ManagedSiteChannelDraftDefaults = Pick<
  ManagedSiteChannelDraft,
  "enabled" | "groups" | "models"
>
