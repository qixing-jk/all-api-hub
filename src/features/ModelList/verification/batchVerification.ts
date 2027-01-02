import {
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementAccountSource,
  type ModelManagementItemSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  MODEL_GROUP_ACCESS_STATES,
  modelActionGroups,
  type ModelActionGroups,
} from "~/features/ModelList/groups/groupContext"
import {
  createModelOfferGroupLabel,
  getModelItemKey,
  getModelListSourceIdentityKey,
  getModelOfferKey,
  hasModelAccountActions,
  type CalculatedModelItem,
} from "~/features/ModelList/presentation/modelListItems"
import {
  isAccountKeyResourceRuntimeKey,
  MODEL_KEY_ACTIONS,
  selectRuntimeKeysForModelAction,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  MODEL_LIST_SOURCE_IDENTITY_KINDS,
  type ModelListSourceIdentity,
} from "~/services/modelCatalog/sourceIdentity"
import {
  resolveVerificationApiType,
  type ApiVerificationApiType,
  type VerificationApiTypeContext,
} from "~/services/verification/aiApiVerification"
import { normalizeHttpUrl } from "~/utils/core/url"

export const MODEL_LIST_BATCH_VERIFY_CONCURRENCY = 2

/** Group scheduling by endpoint origin while retaining a stable fallback. */
export function getBatchVerifyOrigin(
  item: Pick<BatchVerifyModelItem, "source" | "sourceIdentity">,
  baseUrl: string,
) {
  const source = item.source
  try {
    const { origin } = new URL(normalizeHttpUrl(baseUrl) ?? baseUrl)
    if (origin !== "null") return origin
  } catch {
    // Missing or relative URLs have no origin.
  }
  return source.kind + ":" + getModelListSourceIdentityKey(item)
}

export const BATCH_VERIFY_SCOPES = {
  Display: "display",
  Selection: "selection",
} as const
type BatchVerifyScope =
  (typeof BATCH_VERIFY_SCOPES)[keyof typeof BATCH_VERIFY_SCOPES]

/**
 * Models verified between two persistence flushes.
 *
 * Each flush costs one read-modify-write of the whole verification store, so
 * writing once per model would rewrite the store once per model. The buffer is
 * also flushed when the run ends or is cancelled, so completed results are never
 * lost to an abort.
 */
export const MODEL_LIST_BATCH_VERIFY_PERSIST_FLUSH_SIZE = 25

export const MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES = {
  AUTO: "auto",
} as const

export type BatchVerifyApiTypeMode =
  | (typeof MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES)[keyof typeof MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES]
  | ApiVerificationApiType

export type BatchVerifyModelItem = {
  key: string
  modelId: string
  comparisonGroup?: string
  keyRecovery?: { groups?: ModelActionGroups }
  enableGroups: string[] | null
  source: ModelManagementItemSource
  sourceIdentity?: ModelListSourceIdentity
  supportedEndpointTypes?: string[]
  /** A favorite can be verified before a catalog has been selected. */
  favorite?: {
    offerId: string
    group?: string
    quotedAt?: number
    chooseFrom?: ModelManagementAccountSource[]
    providerName?: string
  }
}

/**
 * A selection may contain different offers from the same folded card.
 */
export function createBatchVerifyModelItems(
  models: CalculatedModelItem[],
  scope: BatchVerifyScope = BATCH_VERIFY_SCOPES.Display,
): BatchVerifyModelItem[] {
  const seenKeys = new Set<string>()
  const items: BatchVerifyModelItem[] = []
  const selection = scope === BATCH_VERIFY_SCOPES.Selection
  const groupLabel = selection ? createModelOfferGroupLabel(models) : undefined

  for (const item of models) {
    if (
      item.source.capabilities.supportsBatchCredentialVerification === false
    ) {
      continue
    }

    const modelId = item.model.model_name?.trim()
    if (!modelId) continue

    const key = selection ? getModelOfferKey(item) : getModelItemKey(item)
    if (seenKeys.has(key)) continue
    seenKeys.add(key)

    items.push({
      key,
      modelId,
      comparisonGroup: groupLabel?.(item) ?? item.comparisonGroup,
      keyRecovery:
        item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
        item.source.capabilities.supportsTokenCompatibility &&
        hasModelAccountActions(item.source, item.sourceIdentity)
          ? {
              groups: modelActionGroups(
                item.groupContext,
                item.activeGroupContext,
              ),
            }
          : undefined,
      enableGroups:
        item.groupContext.accessState ===
        MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE
          ? null
          : item.activeGroupContext.actionGroups,
      source: item.source,
      sourceIdentity: item.sourceIdentity,
      supportedEndpointTypes: item.model.supported_endpoint_types,
    })
  }

  return items
}

/**
 * Resolve a batch row from its configured protocol and endpoint facts first.
 */
export function resolveBatchVerifyApiType(
  mode: BatchVerifyApiTypeMode,
  modelId: string,
  context: VerificationApiTypeContext = {},
): ApiVerificationApiType {
  if (mode !== MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO) return mode

  return resolveVerificationApiType({ ...context, modelId })
}

/**
 * Pick the deterministic runtime key used to verify a model for an account
 * source. Runtime-key scoped rows must match their source identity exactly.
 */
export function selectBatchVerifyRuntimeKeys(
  runtimeKeys: AccountRuntimeKey[],
  item: Pick<
    BatchVerifyModelItem,
    "modelId" | "enableGroups" | "sourceIdentity"
  >,
) {
  const source = item.sourceIdentity
  let candidates = runtimeKeys
  if (source?.kind === MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN) {
    const exact = runtimeKeys.find(
      (key) =>
        isAccountKeyResourceRuntimeKey(key) &&
        key.legacyTokenId === source.tokenId,
    )
    candidates = exact ? [exact] : []
  } else if (
    source?.kind === MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY
  ) {
    const exact = runtimeKeys.find((key) => key.id === source.runtimeKeyId)
    candidates = exact ? [exact] : []
  }
  return selectRuntimeKeysForModelAction(
    candidates,
    { id: item.modelId, enableGroups: item.enableGroups },
    MODEL_KEY_ACTIONS.Verify,
  )
}
