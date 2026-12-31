import {
  applyNormalizedModelsToPreviewItem,
  countPreviewItems,
  shouldSelectPreviewItemByDefault,
} from "~/features/KeyManagement/batchExport/managedSiteTokenBatchExportPreview"
import type { ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"
import { getManagedSiteCapabilities } from "~/services/apiAdapters/registry"
import { skipManagedSiteBatchDuplicates } from "~/services/managedSites/batchImport/tokenBatchImportDuplicates"
import { planManagedSiteTokenBatchImport } from "~/services/managedSites/batchImport/tokenBatchImportPlan"
import { getManagedResourceRefKey } from "~/services/managedSites/managedResourceIdentity"
import {
  MANAGED_SITE_MODEL_SOURCES,
  type ManagedSiteModelSource,
} from "~/types/managedSiteChannelDraft"
import type {
  ManagedSiteBatchImportIntent,
  ManagedSiteTokenBatchExportExecutionResult,
  ManagedSiteTokenBatchExportItemInput,
  ManagedSiteTokenBatchExportPreview,
  ManagedSiteTokenBatchExportPreviewItem,
  ManagedSiteTokenBatchImportMode,
} from "~/types/managedSiteTokenBatchExport"
import {
  isExecutableManagedSiteTokenBatchExportPreviewItem,
  isResolvedManagedSiteTokenBatchExportItemInput,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_MODES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS,
} from "~/types/managedSiteTokenBatchExport"

export const MANAGED_SITE_BATCH_EXECUTION_FAILURE_KINDS = {
  TARGET_CHANGED: "target-changed",
  VERIFICATION: "verification",
  UPSTREAM: "upstream",
} as const

export type ManagedSiteBatchExecutionFailure =
  | { kind: typeof MANAGED_SITE_BATCH_EXECUTION_FAILURE_KINDS.TARGET_CHANGED }
  | {
      kind:
        | typeof MANAGED_SITE_BATCH_EXECUTION_FAILURE_KINDS.VERIFICATION
        | typeof MANAGED_SITE_BATCH_EXECUTION_FAILURE_KINDS.UPSTREAM
      message: string
    }

export const shouldConfirmManagedSiteTokenBatchExport = (
  intent: ManagedSiteBatchImportIntent,
) =>
  intent.verification === MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.COMPLETE

export const getManagedSiteTokenBatchExportRetryItemIds = (
  result: ManagedSiteTokenBatchExportExecutionResult,
) =>
  result.items
    .filter(
      (item) =>
        item.result ===
          MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.FAILED ||
        item.result ===
          MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.SKIPPED,
    )
    .map((item) => item.id)

/** Restricts retry preparation to failed or undispatched inputs while leaving normal refreshes intact. */
export const selectManagedSiteTokenBatchPreviewInputs = (
  inputs: ManagedSiteTokenBatchExportItemInput[],
  retryItemIds: ReadonlySet<string> | null,
) =>
  retryItemIds
    ? inputs.filter((input) =>
        retryItemIds.has(
          isResolvedManagedSiteTokenBatchExportItemInput(input)
            ? input.runtimeKey.id
            : input.id,
        ),
      )
    : inputs

/** Keeps untouched history and its order when a fresh retry preview covers only failed rows. */
export const mergeManagedSiteTokenBatchRetryPreview = (
  previous: ManagedSiteTokenBatchExportPreview | null,
  next: ManagedSiteTokenBatchExportPreview,
  retryItemIds: ReadonlySet<string> | null,
): ManagedSiteTokenBatchExportPreview => {
  if (!retryItemIds || !previous) return next
  const nextItemsById = new Map(next.items.map((item) => [item.id, item]))
  return {
    ...next,
    items: previous.items.map((item) =>
      retryItemIds.has(item.id) ? (nextItemsById.get(item.id) ?? item) : item,
    ),
    totalCount: previous.items.length,
  }
}

export const mergeManagedSiteTokenBatchExportExecutionResults = (
  previous: ManagedSiteTokenBatchExportExecutionResult | null,
  next: ManagedSiteTokenBatchExportExecutionResult,
  retriedItemIds: ReadonlySet<string> = new Set(),
): ManagedSiteTokenBatchExportExecutionResult => {
  if (!previous) return next

  const itemsById = new Map(previous.items.map((item) => [item.id, item]))
  for (const retriedItemId of retriedItemIds) {
    itemsById.delete(retriedItemId)
  }
  for (const item of next.items) {
    itemsById.set(item.id, item)
  }

  const items = Array.from(itemsById.values())
  const createdCount = items.filter(
    (item) =>
      item.result === MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.CREATED,
  ).length
  const failedCount = items.filter(
    (item) =>
      item.result === MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.FAILED,
  ).length
  const uncertainCount = items.filter(
    (item) =>
      item.result ===
      MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.UNCERTAIN,
  ).length
  const retriedSkips = previous.items.filter(
    (item) => item.skipped && retriedItemIds.has(item.id),
  ).length
  const skippedCount = previous.skippedCount - retriedSkips + next.skippedCount
  const attemptedCount = createdCount + failedCount + uncertainCount

  return {
    totalSelected: attemptedCount + skippedCount,
    attemptedCount,
    createdCount,
    failedCount,
    uncertainCount,
    skippedCount,
    items,
  }
}

const shouldSelectNewPreviewItem = (
  preview: ManagedSiteTokenBatchExportPreview,
  item: ManagedSiteTokenBatchExportPreview["items"][number],
) =>
  preview.intent.verification ===
  MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.TRUSTED_NEW
    ? isExecutableManagedSiteTokenBatchExportPreviewItem(item)
    : shouldSelectPreviewItemByDefault(item)

const matchRiskCodes = [
  MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.EXACT_VERIFICATION_UNAVAILABLE,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.MATCH_REQUIRES_CONFIRMATION,
] as const

export interface BatchImportOptions {
  mode: ManagedSiteTokenBatchImportMode
  targetsByGroupId: Readonly<Record<string, ManagedResourceRef | null>>
}

export interface BatchRowEdit {
  source?: ManagedSiteModelSource
  /** Undefined follows suggestions. An empty list is an explicit edit. */
  acceptedModels?: string[]
  selected?: boolean
}

interface BatchRow extends BatchRowEdit {
  suggested: ManagedSiteTokenBatchExportPreviewItem
  selected: boolean
  confirmation?: {
    target: string | null
    item: ManagedSiteTokenBatchExportPreviewItem
  }
}

export interface BatchPreviewState {
  rows: Map<string, BatchRow>
  preview: ManagedSiteTokenBatchExportPreview
  selectedIds: Set<string>
}

const matchRefs = (item: ManagedSiteTokenBatchExportPreviewItem) =>
  [
    item.verificationCandidate?.ref,
    item.matchedChannel?.ref,
    item.assessment?.url.channel?.ref,
    item.assessment?.key.channel?.ref,
    item.assessment?.models.channel?.ref,
  ].flatMap((ref) => (ref ? [getManagedResourceRefKey(ref)] : []))

/** A concrete append destination supersedes incidental search summary matches. */
function hasNewMatchRisk(
  confirmation: NonNullable<BatchRow["confirmation"]>,
  item: ManagedSiteTokenBatchExportPreviewItem,
  target: string | null,
) {
  if (confirmation.target !== target) return true
  if (
    matchRiskCodes.some(
      (code) =>
        item.warningCodes.includes(code) &&
        !confirmation.item.warningCodes.includes(code),
    )
  )
    return true
  if (target) return false
  const previous = matchRefs(confirmation.item)
  return matchRefs(item).some((ref) => !previous.includes(ref))
}

/** Rebuild from raw suggestions, never from a previous group or a cleared UI. */
export function reconcileManagedSiteTokenBatchExportPreview(params: {
  previous?: BatchPreviewState | null
  nextPreview: ManagedSiteTokenBatchExportPreview
  edits?: ReadonlyMap<string, BatchRowEdit>
  options?: BatchImportOptions
  retryIds?: ReadonlySet<string> | null
  confirmedGroup?: readonly string[]
}): BatchPreviewState {
  const { nextPreview, options } = params
  const previousRows =
    params.previous &&
    params.previous.preview.targetFingerprint === nextPreview.targetFingerprint
      ? params.previous.rows
      : undefined
  const managedSite = getManagedSiteCapabilities(nextPreview.siteType)
  const originalItems = skipManagedSiteBatchDuplicates(
    nextPreview.items,
    managedSite,
    new Set(),
  )
  const rows = new Map<string, BatchRow>()
  const selectedIds = new Set<string>()
  const editedItems = originalItems.map((suggested) => {
    const { id, draft } = suggested
    const old = previousRows?.get(id)
    const edit = params.edits?.get(id)
    const source = edit?.source ?? old?.source ?? draft?.modelSource
    let acceptedModels = edit?.acceptedModels ?? old?.acceptedModels
    // Switching to explicit accepts visible suggestions even on unchecked rows.
    if (
      edit?.source === MANAGED_SITE_MODEL_SOURCES.EXPLICIT &&
      draft?.models.length
    )
      acceptedModels ??= draft.models
    const item =
      draft && (source || acceptedModels)
        ? applyNormalizedModelsToPreviewItem(
            { ...suggested, draft: { ...draft, modelSource: source } },
            acceptedModels ?? draft.models,
          )
        : suggested
    const executable = isExecutableManagedSiteTokenBatchExportPreviewItem(item)
    const modelBlocked =
      source &&
      item.blockingReasonCode ===
        MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.MODELS_REQUIRED
    const selected = Boolean(
      (executable || modelBlocked) &&
      (!params.retryIds || params.retryIds.has(id)) &&
      (edit?.selected ??
        old?.selected ??
        (modelBlocked
          ? !matchRiskCodes.some((code) => item.warningCodes.includes(code))
          : shouldSelectNewPreviewItem(nextPreview, item))),
    )
    rows.set(id, {
      suggested,
      source,
      acceptedModels,
      selected,
      confirmation:
        selected && !params.confirmedGroup?.includes(id)
          ? old?.confirmation
          : undefined,
    })
    if (selected && executable) selectedIds.add(id)
    return item
  })

  // Removing a confirmation can change the first member (and target) of a
  // group. Replan only on removal, so each pass strictly shrinks the selection.
  let items
  let removed
  do {
    removed = false
    items = skipManagedSiteBatchDuplicates(
      editedItems,
      managedSite,
      selectedIds,
    )
    const selected = items
      .filter(isExecutableManagedSiteTokenBatchExportPreviewItem)
      .filter((item) => selectedIds.has(item.id))
    const targets = new Map<string, string>()
    if (options?.mode === MANAGED_SITE_TOKEN_BATCH_IMPORT_MODES.REUSE) {
      for (const group of planManagedSiteTokenBatchImport(
        nextPreview.siteType,
        selected,
        options.mode,
        options.targetsByGroupId,
      )) {
        if (group.target)
          for (const id of group.itemIds)
            targets.set(id, getManagedResourceRefKey(group.target.ref))
      }
    }
    for (const item of items) {
      if (!selectedIds.has(item.id)) continue
      const row = rows.get(item.id)!
      const target = targets.get(item.id) ?? null
      const risk =
        row.source &&
        matchRiskCodes.some((code) => item.warningCodes.includes(code))
      const newlyRiskySelection = Boolean(
        risk &&
        row.selected &&
        !row.confirmation &&
        !params.confirmedGroup?.includes(item.id) &&
        params.edits?.get(item.id)?.selected !== true,
      )
      if (
        !isExecutableManagedSiteTokenBatchExportPreviewItem(item) ||
        newlyRiskySelection ||
        (risk &&
          row.confirmation &&
          hasNewMatchRisk(row.confirmation, item, target))
      ) {
        row.selected = false
        row.confirmation = undefined
        selectedIds.delete(item.id)
        removed = true
      }
    }
    if (!removed)
      for (const item of selected) {
        const row = rows.get(item.id)!
        if (row.source)
          row.confirmation = { item, target: targets.get(item.id) ?? null }
        else row.confirmation = undefined
        // Suggestions can also arrive after switching with an empty list.
        if (
          row.source === MANAGED_SITE_MODEL_SOURCES.EXPLICIT &&
          item.draft.models.length
        )
          row.acceptedModels ??= item.draft.models
      }
  } while (removed)
  return {
    rows,
    selectedIds,
    preview: { ...nextPreview, items, ...countPreviewItems(items) },
  }
}
