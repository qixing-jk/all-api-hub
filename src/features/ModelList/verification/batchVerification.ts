import {
  MODEL_LIST_GROUP_SEMANTICS,
  type ModelManagementItemSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  getPublishedModelActionGroups,
  MODEL_GROUP_ACCESS_STATES,
} from "~/features/ModelList/groups/groupContext"
import {
  getModelItemKey,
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

export const MODEL_LIST_BATCH_VERIFY_CONCURRENCY = 5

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
  enableGroups: string[] | null
  source: ModelManagementItemSource
  sourceIdentity?: ModelListSourceIdentity
  supportedEndpointTypes?: string[]
}

/**
 * Build a stable, de-duplicated snapshot of the currently displayed model rows.
 */
export function createBatchVerifyModelItems(
  models: CalculatedModelItem[],
): BatchVerifyModelItem[] {
  const seenKeys = new Set<string>()
  const items: BatchVerifyModelItem[] = []

  for (const item of models) {
    if (
      item.source.capabilities.supportsBatchCredentialVerification === false
    ) {
      continue
    }

    const modelId = item.model.model_name?.trim()
    if (!modelId) continue

    const key = getModelItemKey(item)
    if (seenKeys.has(key)) continue
    seenKeys.add(key)

    items.push({
      key,
      modelId,
      enableGroups:
        item.source.groupSemantics ===
        MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG
          ? getPublishedModelActionGroups(
              item.groupContext.supportedGroups,
              item.publishedGroupSelection,
            )
          : item.groupContext.accessState ===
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
