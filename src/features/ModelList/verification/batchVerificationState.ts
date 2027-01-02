import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import {
  getBatchVerifyOrigin,
  MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES,
  resolveBatchVerifyApiType,
  type BatchVerifyApiTypeMode,
  type BatchVerifyModelItem,
} from "~/features/ModelList/verification/batchVerification"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { type ProductAnalyticsErrorCategory } from "~/services/productAnalytics/contracts"
import {
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
  getProbesForModality,
  resolveModelTestModality,
  type ApiVerificationApiType,
  type ApiVerificationProbeId,
  type ApiVerificationProbeResult,
  type ModelTestModality,
} from "~/services/verification/aiApiVerification"

export const BATCH_VERIFY_ROW_STATUSES = {
  PENDING: "pending",
  RUNNING: "running",
  PASS: "pass",
  FAIL: "fail",
  STOPPED: "stopped",
  SKIPPED: "skipped",
} as const

export type BatchVerifyRowStatus =
  (typeof BATCH_VERIFY_ROW_STATUSES)[keyof typeof BATCH_VERIFY_ROW_STATUSES]

export const BATCH_VERIFY_ROW_SUMMARIES = {
  Pending: "pending",
  Running: "running",
  NoKey: "no-key",
  SecretUnavailable: "secret-unavailable",
  NoProbes: "no-probes",
  InventoryOnly: "inventory-only",
  Results: "results",
  Failed: "failed",
  Stopped: "stopped",
  NotSelected: "not-selected",
  Duplicate: "duplicate",
} as const

export const BATCH_PREFLIGHT_STATUSES = {
  Ready: "ready",
  Deferred: "deferred",
  Unknown: "unknown",
  NoKey: BATCH_VERIFY_ROW_SUMMARIES.NoKey,
  SecretUnavailable: BATCH_VERIFY_ROW_SUMMARIES.SecretUnavailable,
} as const

type PreflightStatus =
  (typeof BATCH_PREFLIGHT_STATUSES)[keyof typeof BATCH_PREFLIGHT_STATUSES]
export type BatchPreflight =
  | {
      status: typeof BATCH_PREFLIGHT_STATUSES.Ready
      key: { id: string; baseUrl: string }
    }
  | {
      status: Exclude<PreflightStatus, typeof BATCH_PREFLIGHT_STATUSES.Ready>
      key?: never
    }

export type BatchVerifyRowSummary =
  | (typeof BATCH_VERIFY_ROW_SUMMARIES)[keyof typeof BATCH_VERIFY_ROW_SUMMARIES]
  | (string & {})

export type BatchVerifyRow = {
  item: BatchVerifyModelItem
  status: BatchVerifyRowStatus
  latencyMs: number
  summary: BatchVerifyRowSummary
  results: ApiVerificationProbeResult[]
  runtimeKeyName?: string
  errorCategory?: ProductAnalyticsErrorCategory
}

export type AccountBatchVerifyModelItem = BatchVerifyModelItem & {
  source: Extract<
    BatchVerifyModelItem["source"],
    { kind: typeof MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT }
  >
}

/** Normalize optional secrets before passing them to shared redaction. */
export function filterRedactions(values: Array<string | undefined>): string[] {
  return values.filter((value): value is string => Boolean(value))
}

/** Build the initial row state for the current batch item snapshot. */
export function buildRows(items: BatchVerifyModelItem[]): BatchVerifyRow[] {
  return items.map((item) => ({
    item,
    status: BATCH_VERIFY_ROW_STATUSES.PENDING,
    latencyMs: 0,
    summary: BATCH_VERIFY_ROW_SUMMARIES.Pending,
    results: [],
  }))
}

/** Resolve the initial API type mode from the first profile-backed item. */
export function getDefaultApiTypeMode(
  items: BatchVerifyModelItem[],
): BatchVerifyApiTypeMode {
  const profileItem = items.find(
    (
      item,
    ): item is BatchVerifyModelItem & {
      source: Extract<
        BatchVerifyModelItem["source"],
        { kind: typeof MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE }
      >
    } => item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
  )
  return (
    profileItem?.source.profile.apiType ??
    MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO
  )
}

/** Narrow a batch row to account-backed sources before token lookup. */
export function isAccountBatchVerifyModelItem(
  item: BatchVerifyModelItem,
): item is AccountBatchVerifyModelItem {
  return item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
}

/** Sites that verify models individually use the list probe only for inventory. */
export function isBatchModelProbe(
  item: BatchVerifyModelItem,
  id: ApiVerificationProbeId,
) {
  return (
    id !== API_VERIFICATION_PROBE_IDS.Models ||
    !isAccountBatchVerifyModelItem(item) ||
    !getSiteTypeCapabilities(item.source.account.siteType).account
      ?.verifyCatalogModelsIndividually
  )
}

/** Check whether a row status is terminal for progress accounting. */
export function isCompletedStatus(status: BatchVerifyRowStatus) {
  return (
    status === BATCH_VERIFY_ROW_STATUSES.STOPPED ||
    status === BATCH_VERIFY_ROW_STATUSES.PASS ||
    status === BATCH_VERIFY_ROW_STATUSES.FAIL ||
    status === BATCH_VERIFY_ROW_STATUSES.SKIPPED
  )
}

/** Collapse probe results into the row status shown in the batch table. */
export function deriveBatchVerifyRowStatus(
  results: ApiVerificationProbeResult[],
): BatchVerifyRowStatus {
  if (results.length === 0) return BATCH_VERIFY_ROW_STATUSES.SKIPPED
  if (
    results.some(
      (result) => result.status === API_VERIFICATION_PROBE_STATUSES.Fail,
    )
  ) {
    return BATCH_VERIFY_ROW_STATUSES.FAIL
  }
  if (
    results.some(
      (result) => result.status === API_VERIFICATION_PROBE_STATUSES.Pass,
    )
  ) {
    return BATCH_VERIFY_ROW_STATUSES.PASS
  }
  return BATCH_VERIFY_ROW_STATUSES.SKIPPED
}

/** Extract stable identifiers for failure logs without exposing secrets. */
export function getBatchVerifyFailureLogIds(item: BatchVerifyModelItem) {
  return {
    accountId:
      item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
        ? item.source.account.id
        : undefined,
    profileId:
      item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
        ? item.source.profile.id
        : undefined,
  }
}

/** Sum the latencies reported by all completed probes for a row. */
export function getRowLatency(results: ApiVerificationProbeResult[]) {
  return results.reduce((total, result) => total + (result.latencyMs || 0), 0)
}

/** Pick a valid probe id for synthetic failure records. */
export function getFirstApplicableProbeId(
  apiType: ApiVerificationApiType,
  selectedProbeIds: ApiVerificationProbeId[],
  modality?: ModelTestModality,
): ApiVerificationProbeId {
  const probeDefinitions = getProbesForModality(modality, apiType)
  const availableProbeIds = new Set(probeDefinitions.map((probe) => probe.id))
  return (
    selectedProbeIds.find((probeId) => availableProbeIds.has(probeId)) ??
    probeDefinitions[0]?.id ??
    API_VERIFICATION_PROBE_IDS.TextGeneration
  )
}

/** Select non-media inference probes in the opening snapshot. */
export function getDefaultSelectedProbeIds(
  items: BatchVerifyModelItem[],
): ApiVerificationProbeId[] {
  return [
    ...new Set(
      items
        .map((item) => {
          const modality = resolveModelTestModality({
            modelId: item.modelId,
            supportedEndpointTypes: item.supportedEndpointTypes,
          })
          return (
            getProbesForModality(modality).find(
              (probe) => probe.requiresModelId,
            )?.id ?? API_VERIFICATION_PROBE_IDS.TextGeneration
          )
        })
        .filter(
          (id) =>
            id !== API_VERIFICATION_PROBE_IDS.ImageGeneration &&
            id !== API_VERIFICATION_PROBE_IDS.VideoGeneration,
        ),
    ),
  ]
}

/** Use identical protocol and modality matching for estimates and execution. */
export function planBatchProbes(
  item: BatchVerifyModelItem,
  mode: BatchVerifyApiTypeMode,
  ids: ApiVerificationProbeId[],
) {
  const apiType = resolveBatchVerifyApiType(mode, item.modelId, {
    supportedEndpointTypes: item.supportedEndpointTypes,
    apiType:
      item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
        ? item.source.profile.apiType
        : undefined,
  })
  const modality = resolveModelTestModality({
    modelId: item.modelId,
    supportedEndpointTypes: item.supportedEndpointTypes,
  })
  const probesToRun = () =>
    getProbesForModality(modality, apiType).filter(
      (probe) =>
        ids.includes(probe.id) &&
        (!probe.requiresModelId || item.modelId.trim()),
    )
  return { apiType, modality, probesToRun }
}

/** One set per plan or run. Mode is shared by the whole batch. Never use key material here. */
export function claimBatchRequest(
  seen: Set<string>,
  item: AccountBatchVerifyModelItem,
  key: { id: string; baseUrl: string },
  apiType: ApiVerificationApiType,
  probes: { id: ApiVerificationProbeId }[],
) {
  const account = item.source.account
  const signature = JSON.stringify([
    account.id,
    item.sourceIdentity?.id ?? account.id,
    item.modelId,
    key.id,
    key.baseUrl || account.baseUrl,
    apiType,
    probes.map((probe) => probe.id),
  ])
  if (seen.has(signature)) return false
  seen.add(signature)
  return true
}

/**
 * Count the current selection only. A rerun reads fresh keys, so its upper
 * bound must include rows which are missing or duplicates in this preflight.
 */
export function summarizeBatchPreflight(
  items: BatchVerifyModelItem[],
  mode: BatchVerifyApiTypeMode,
  ids: ApiVerificationProbeId[],
  checks: ReadonlyMap<string, BatchPreflight>,
) {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  const origins = new Set<string>()
  const counts = {
    ready: 0,
    missing: 0,
    unreadable: 0,
    deferred: 0,
    unknown: 0,
    pending: 0,
    inapplicable: 0,
  }
  let estimate = 0
  let requestLimit = 0
  for (const item of items) {
    const plan = planBatchProbes(item, mode, ids)
    const probes = plan.probesToRun()
    if (!probes.length) {
      counts.inapplicable++
      continue
    }
    requestLimit += probes.length
    if (isAccountBatchVerifyModelItem(item)) {
      const check = checks.get(item.key)
      switch (check?.status) {
        case BATCH_PREFLIGHT_STATUSES.NoKey:
          counts.missing++
          continue
        case BATCH_PREFLIGHT_STATUSES.SecretUnavailable:
          counts.unreadable++
          continue
        case BATCH_PREFLIGHT_STATUSES.Deferred:
          counts.deferred++
          break
        case BATCH_PREFLIGHT_STATUSES.Unknown:
          counts.unknown++
          break
        case BATCH_PREFLIGHT_STATUSES.Ready:
          if (!claimBatchRequest(seen, item, check.key, plan.apiType, probes)) {
            duplicates.add(item.key)
            continue
          }
          counts.ready++
          origins.add(
            getBatchVerifyOrigin(
              item,
              check.key.baseUrl || item.source.account.baseUrl,
            ),
          )
          break
        default:
          counts.pending++
      }
    } else if (item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE) {
      counts.ready++
      origins.add(getBatchVerifyOrigin(item, item.source.profile.baseUrl))
    }
    // Pending and deferred keys can still yield calls when Start is pressed.
    estimate += probes.length
  }
  return {
    estimate,
    requestLimit,
    duplicates,
    counts,
    originCount: origins.size,
  }
}
