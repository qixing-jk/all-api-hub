import {
  isAccountKeyResourceRuntimeKey,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { resolveDisplayAccountRuntimeKeySecret } from "~/services/accounts/utils/apiServiceRequest"
import {
  MANAGED_SITE_CHANNEL_DRAFT_PURPOSES,
  type ManagedSiteCapabilities,
} from "~/services/apiAdapters/contracts/managedSiteCapabilities"
import {
  supportsNativeManagedChannelExistingImport,
  validateNativeManagedChannelImportDraft,
} from "~/services/apiAdapters/managedResources/channelImport"
import { getManagedSiteCapabilities } from "~/services/apiAdapters/registry"
import { mapBatchImportWithFairSourceConcurrency } from "~/services/managedSites/batchImport/tokenBatchImportConcurrency"
import { skipManagedSiteBatchDuplicates } from "~/services/managedSites/batchImport/tokenBatchImportDuplicates"
import {
  createManagedSiteTokenBatchImportTarget,
  type ManagedSiteTokenBatchImportTarget,
} from "~/services/managedSites/batchImport/tokenBatchImportTarget"
import {
  buildManagedSiteChannelDraftSource,
  buildManagedSiteCredentialDraftSource,
  CREDENTIAL_DRAFT_MODES,
} from "~/services/managedSites/configuration/channelDraftSource"
import {
  getCurrentManagedSiteRuntimeConfig,
  getCurrentManagedSiteType,
  type ManagedSiteRuntimeConfigValue,
} from "~/services/managedSites/configuration/runtimeConfig"
import {
  getManagedSiteChannelExactMatch,
  getRecoverableManagedSiteChannelCandidate,
  type ManagedSiteChannelMatchInspection,
} from "~/services/managedSites/matching/channelMatch"
import { prepareManagedSiteChannelMatch } from "~/services/managedSites/matching/prepareChannelMatch"
import {
  toManagedSiteAssessmentChannel,
  toManagedSiteVerifiedKeyAssessment,
} from "~/services/managedSites/matching/verifiedChannelKeyAssessment"
import {
  createManagedSiteOperationContext,
  type ManagedSiteOperationContext,
} from "~/services/managedSites/operationContext"
import { normalizeManagedSiteChannelBaseUrl } from "~/services/managedSites/utils/channelMatching"
import { supportsManagedSiteBaseUrlChannelLookup } from "~/services/managedSites/utils/managedSite"
import {
  collectManagedResourceSecrets,
  mergeManagedResourceSecretCollections,
} from "~/services/managedSites/utils/resourceSecrets"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { toSanitizedErrorSummary } from "~/services/verification/aiApiVerification/utils"
import {
  isAutomaticModelSource,
  type ManagedSiteChannelDraft,
  type ManagedSiteChannelDraftSource,
} from "~/types/managedSiteChannelDraft"
import {
  countPreviewItems,
  isResolvedManagedSiteTokenBatchExportItemInput,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS,
  type BlockedManagedSiteTokenBatchExportItemInput,
  type CredentialBatchExportItemInput,
  type ManagedSiteBatchImportIntent,
  type ManagedSiteTokenBatchExportBlockedReasonCode,
  type ManagedSiteTokenBatchExportItemInput,
  type ManagedSiteTokenBatchExportPreview,
  type ManagedSiteTokenBatchExportPreviewItem,
  type ManagedSiteTokenBatchExportWarningCode,
  type ResolvedManagedSiteTokenBatchExportItemInput,
} from "~/types/managedSiteTokenBatchExport"
import { createLogger } from "~/utils/core/logger"
import { normalizeUrlForOriginKey } from "~/utils/core/urlParsing"

const logger = createLogger("ManagedSiteTokenBatchExport")

const FALLBACK_BLOCKING_MESSAGE = "Failed to prepare this key for batch import"

const getPreviewInputSourceKey = (
  input: ManagedSiteTokenBatchExportItemInput,
): string => {
  if (input.kind === MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS.CREDENTIAL) {
    return normalizeUrlForOriginKey(input.baseUrl, { lowerCase: true })
  }
  if (
    input.kind === MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS.BLOCKED_REFERENCE
  ) {
    return `blocked:${input.id}`
  }
  return normalizeUrlForOriginKey(
    input.runtimeKey.baseUrl || input.account.baseUrl,
    { lowerCase: true },
  )
}

export const DEFAULT_MANAGED_SITE_TOKEN_BATCH_IMPORT_INTENT: ManagedSiteBatchImportIntent =
  {
    source: MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES.MANUAL_SELECTION,
    verification: MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.COMPLETE,
  }

const getVerificationCandidate = (
  managedSite: ManagedSiteCapabilities,
  resolution: ManagedSiteChannelMatchInspection,
) => {
  if (!managedSite.matching.secretVerification) {
    return undefined
  }

  const candidate = getRecoverableManagedSiteChannelCandidate({
    url: {
      channel: resolution.url.channel,
      candidateCount: resolution.url.candidateCount,
    },
    models: {
      channel: resolution.models.channel,
      reason: resolution.models.reason,
    },
  })

  return candidate ? toManagedSiteAssessmentChannel(candidate) : undefined
}

type PreviewInput =
  ResolvedManagedSiteTokenBatchExportItemInput | CredentialBatchExportItemInput

const buildBasePreviewItem = (
  input: PreviewInput,
): Pick<
  ManagedSiteTokenBatchExportPreviewItem,
  | "id"
  | "accountId"
  | "accountName"
  | "runtimeKeyId"
  | "runtimeKeyName"
  | "credentialSource"
> =>
  input.kind === MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS.CREDENTIAL
    ? {
        id: input.id,
        credentialSource: { baseUrl: input.baseUrl, apiType: input.apiType },
        accountId: input.id,
        accountName: input.name,
        runtimeKeyId: input.id,
        runtimeKeyName: input.apiTypeLabel,
      }
    : {
        id: input.runtimeKey.id,
        accountId: input.account.id,
        accountName:
          input.account.name ||
          input.runtimeKey.accountName ||
          input.account.id,
        runtimeKeyId: input.runtimeKey.id,
        runtimeKeyName: input.runtimeKey.label,
      }

const buildBlockedPreviewItem = (
  base: ReturnType<typeof buildBasePreviewItem>,
  reason: ManagedSiteTokenBatchExportBlockedReasonCode,
  blockingMessage?: string,
): ManagedSiteTokenBatchExportPreviewItem => ({
  ...base,
  draft: null,
  status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
  warningCodes: [],
  blockingReasonCode: reason,
  blockingMessage,
})

const buildExplicitBlockedPreviewItem = (
  input: BlockedManagedSiteTokenBatchExportItemInput,
): ManagedSiteTokenBatchExportPreviewItem => ({
  id: input.id,
  accountId: input.id,
  accountName: input.accountLabel,
  runtimeKeyId: input.id,
  runtimeKeyName: input.keyLabel,
  draft: null,
  status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
  warningCodes: [],
  blockingReasonCode: input.blockingReasonCode,
  blockingDetailCode: input.blockingDetailCode,
})

const uniqueWarningCodes = (
  warnings: ManagedSiteTokenBatchExportWarningCode[],
) => Array.from(new Set(warnings))

const buildExecutableWarningState = (
  warnings: ManagedSiteTokenBatchExportWarningCode[],
) => ({
  status:
    warnings.length > 0
      ? MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.WARNING
      : MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.READY,
  warningCodes: uniqueWarningCodes(warnings),
})

const isExactVerificationUnavailable = (
  resolution: ManagedSiteChannelMatchInspection,
) => resolution.url.matched && !resolution.key.comparable

const getDraftBlockedReason = (
  managedSite: ManagedSiteCapabilities,
  draft: ManagedSiteChannelDraft,
): ManagedSiteTokenBatchExportBlockedReasonCode | null => {
  if (
    draft.modelPrefillFetchFailed &&
    draft.models.length === 0 &&
    !isAutomaticModelSource(draft.modelSource)
  ) {
    return MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.MODELS_REQUIRED
  }
  const validation = validateNativeManagedChannelImportDraft(
    managedSite.siteType,
    draft,
  )
  if (validation.valid) return null

  const invalidFields = new Set(validation.issues.map((issue) => issue.fieldId))
  if (invalidFields.has("name") && !draft.name.trim()) {
    return MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.NAME_REQUIRED
  }
  if (invalidFields.has("credential")) {
    return draft.key.trim()
      ? MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.REAL_KEY_REQUIRED
      : MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.KEY_REQUIRED
  }
  if (invalidFields.has("baseUrl") && !draft.base_url.trim()) {
    return MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.BASE_URL_REQUIRED
  }
  if (
    !isAutomaticModelSource(draft.modelSource) &&
    invalidFields.has("models") &&
    draft.models.length === 0
  ) {
    return MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.MODELS_REQUIRED
  }
  return MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.INPUT_PREPARATION_FAILED
}

type ManagedResourceSecretCollection = ReturnType<
  typeof collectManagedResourceSecrets
>

const toSafePreviewDiagnostic = (
  error: unknown,
  secretCollection: ManagedResourceSecretCollection,
) =>
  secretCollection.complete
    ? toSanitizedErrorSummary(error, [...secretCollection.knownSecrets])
    : ""

const resolveInputRuntimeKeyForManagedSiteExport = async (
  input: ResolvedManagedSiteTokenBatchExportItemInput,
  protectionBypassExecution?: ProtectionBypassExecution,
  signal?: AbortSignal,
): Promise<AccountRuntimeKey> => {
  if (!isAccountKeyResourceRuntimeKey(input.runtimeKey)) {
    return input.runtimeKey
  }

  return resolveDisplayAccountRuntimeKeySecret(
    input.account,
    input.runtimeKey,
    {
      protectionBypassExecution,
      ...(signal ? { abortSignal: signal } : {}),
    },
  )
}

const buildInputDraftSource = (
  input: ResolvedManagedSiteTokenBatchExportItemInput,
  runtimeKey: AccountRuntimeKey,
) => {
  const runtimeKeyBaseUrl = runtimeKey.baseUrl.trim()
  const baseUrl =
    isAccountKeyResourceRuntimeKey(runtimeKey) &&
    runtimeKeyBaseUrl === input.account.baseUrl.trim()
      ? normalizeManagedSiteChannelBaseUrl(
          runtimeKeyBaseUrl || input.account.baseUrl,
        )
      : runtimeKeyBaseUrl ||
        normalizeManagedSiteChannelBaseUrl(input.account.baseUrl)

  return buildManagedSiteChannelDraftSource({
    ...runtimeKey,
    baseUrl,
  })
}

const preparePreviewItem = async (params: {
  input: PreviewInput
  managedSite: ManagedSiteCapabilities
  managedConfig: ManagedSiteRuntimeConfigValue
  verification: ManagedSiteBatchImportIntent["verification"]
  resolvedChannelKeysByItemId?: Record<string, Record<string, string>>
  operationContext?: ManagedSiteOperationContext
  protectionBypassExecution?: ProtectionBypassExecution
  signal?: AbortSignal
}): Promise<ManagedSiteTokenBatchExportPreviewItem> => {
  params.signal?.throwIfAborted()
  const { input, managedSite, managedConfig } = params
  let secretCollection = collectManagedResourceSecrets(input, managedConfig)

  const base = buildBasePreviewItem(input)
  const resolvedChannelKeysByResourceKey =
    params.resolvedChannelKeysByItemId?.[base.id]
  const logContext = {
    accountId: base.accountId,
    runtimeKeyId: base.runtimeKeyId,
    runtimeKeySource: isResolvedManagedSiteTokenBatchExportItemInput(input)
      ? input.runtimeKey.source
      : input.kind,
    siteType: managedSite.siteType,
  }
  let buildSource: () => ManagedSiteChannelDraftSource
  if (isResolvedManagedSiteTokenBatchExportItemInput(input)) {
    try {
      const resolvedRuntimeKey =
        await resolveInputRuntimeKeyForManagedSiteExport(
          input,
          params.protectionBypassExecution,
          params.signal,
        )
      params.signal?.throwIfAborted()
      secretCollection = mergeManagedResourceSecretCollections(
        secretCollection,
        collectManagedResourceSecrets(resolvedRuntimeKey),
      )
      buildSource = () => buildInputDraftSource(input, resolvedRuntimeKey)
    } catch (error) {
      params.signal?.throwIfAborted()
      const diagnostic = toSafePreviewDiagnostic(error, secretCollection)
      logger.warn("Managed-site token batch secret resolution failed", {
        ...logContext,
        diagnostic,
      })

      return buildBlockedPreviewItem(
        base,
        MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.SECRET_RESOLUTION_FAILED,
        diagnostic || FALLBACK_BLOCKING_MESSAGE,
      )
    }
  } else {
    buildSource = () =>
      buildManagedSiteCredentialDraftSource(input, CREDENTIAL_DRAFT_MODES.BATCH)
  }

  try {
    const { draft, resolution, creationSkipped } =
      await prepareManagedSiteChannelMatch({
        source: buildSource(),
        managedSite,
        managedConfig,
        purpose: MANAGED_SITE_CHANNEL_DRAFT_PURPOSES.NATIVE_EDITOR,
        includeUrlCandidates: supportsNativeManagedChannelExistingImport(
          managedSite.siteType,
        ),
        verifyExisting:
          params.verification ===
          MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.COMPLETE,
        resolvedChannelKeysByResourceKey,
        operationContext: params.operationContext,
        protectionBypassExecution: params.protectionBypassExecution,
        signal: params.signal,
        onDraftPrepared: (preparedDraft) => {
          secretCollection = mergeManagedResourceSecretCollections(
            secretCollection,
            collectManagedResourceSecrets(preparedDraft),
          )
        },
      })
    params.signal?.throwIfAborted()
    if (resolution && creationSkipped) {
      const exactMatch = getManagedSiteChannelExactMatch(
        resolution,
        managedSite.matching,
      )!
      return {
        ...base,
        draft: null,
        status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.SKIPPED,
        warningCodes: [],
        matchedChannel: toManagedSiteAssessmentChannel(exactMatch),
        assessment: toManagedSiteVerifiedKeyAssessment(resolution),
      }
    }
    const blockedReason = getDraftBlockedReason(managedSite, draft)

    if (blockedReason) {
      return {
        ...base,
        draft,
        status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
        warningCodes: [],
        blockingReasonCode: blockedReason,
      }
    }

    const warningCodes: ManagedSiteTokenBatchExportWarningCode[] = []
    if (draft.modelPrefillFetchFailed) {
      warningCodes.push(
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.MODEL_PREFILL_FAILED,
      )
    }

    if (
      params.verification ===
      MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.TRUSTED_NEW
    ) {
      return {
        ...base,
        draft,
        ...buildExecutableWarningState(warningCodes),
      }
    }

    if (!supportsManagedSiteBaseUrlChannelLookup(managedSite.siteType)) {
      warningCodes.push(
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.DEDUPE_UNSUPPORTED,
      )

      return {
        ...base,
        draft,
        ...buildExecutableWarningState(warningCodes),
      }
    }

    if (!resolution) throw new Error("Missing managed-site match evidence")
    const exactMatch = getManagedSiteChannelExactMatch(
      resolution,
      managedSite.matching,
    )
    const assessment = toManagedSiteVerifiedKeyAssessment(resolution)
    const verificationCandidate = getVerificationCandidate(
      managedSite,
      resolution,
    )
    const exactVerificationUnavailable =
      isExactVerificationUnavailable(resolution)

    if (exactMatch) {
      return {
        ...base,
        draft,
        status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.SKIPPED,
        warningCodes: uniqueWarningCodes(warningCodes),
        matchedChannel: toManagedSiteAssessmentChannel(exactMatch),
        assessment,
      }
    }

    if (!resolution.searchCompleted) {
      warningCodes.push(
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.BACKEND_SEARCH_FAILED,
      )
    } else if (exactVerificationUnavailable) {
      warningCodes.push(
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.EXACT_VERIFICATION_UNAVAILABLE,
      )
    } else if (
      resolution.url.matched ||
      resolution.key.matched ||
      resolution.models.matched
    ) {
      warningCodes.push(
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.MATCH_REQUIRES_CONFIRMATION,
      )
    }

    return {
      ...base,
      draft,
      ...buildExecutableWarningState(warningCodes),
      assessment,
      ...(supportsNativeManagedChannelExistingImport(managedSite.siteType)
        ? {
            existingImportTargets: (resolution.urlCandidates ?? [])
              .filter(
                (candidate) => String(candidate.type) === String(draft.type),
              )
              .map(toManagedSiteAssessmentChannel),
          }
        : {}),
      ...(verificationCandidate ? { verificationCandidate } : {}),
    }
  } catch (error) {
    params.signal?.throwIfAborted()
    const diagnostic = toSafePreviewDiagnostic(error, secretCollection)
    logger.warn("Managed-site token batch preview item failed", {
      ...logContext,
      diagnostic,
    })

    return buildBlockedPreviewItem(
      base,
      MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.INPUT_PREPARATION_FAILED,
      diagnostic || FALLBACK_BLOCKING_MESSAGE,
    )
  }
}

const buildPreview = (
  params: {
    intent: ManagedSiteBatchImportIntent
    siteType: ManagedSiteCapabilities["siteType"]
    target: ManagedSiteTokenBatchImportTarget | null
  },
  items: ManagedSiteTokenBatchExportPreviewItem[],
): ManagedSiteTokenBatchExportPreview => {
  return {
    intent: params.intent,
    siteType: params.siteType,
    targetFingerprint: params.target?.targetFingerprint ?? null,
    targetSummary: params.target?.targetSummary ?? null,
    items,
    totalCount: items.length,
    ...countPreviewItems(items),
  }
}

/**
 * Builds a non-mutating preview for creating selected keys as
 * channels in the currently selected managed site.
 */
export async function prepareManagedSiteTokenBatchExportPreview(params: {
  items: ManagedSiteTokenBatchExportItemInput[]
  intent?: ManagedSiteBatchImportIntent
  resolvedChannelKeysByItemId?: Record<string, Record<string, string>>
  protectionBypassExecution?: ProtectionBypassExecution
  signal?: AbortSignal
}): Promise<ManagedSiteTokenBatchExportPreview> {
  params.signal?.throwIfAborted()
  const intent = params.intent ?? DEFAULT_MANAGED_SITE_TOKEN_BATCH_IMPORT_INTENT
  const runtimeConfig = await getCurrentManagedSiteRuntimeConfig()
  params.signal?.throwIfAborted()

  if (!runtimeConfig) {
    const siteType = await getCurrentManagedSiteType()
    params.signal?.throwIfAborted()
    const managedSite = getManagedSiteCapabilities(siteType)
    return buildPreview(
      { intent, siteType: managedSite.siteType, target: null },
      params.items.map((input) =>
        input.kind !==
        MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS.BLOCKED_REFERENCE
          ? buildBlockedPreviewItem(
              buildBasePreviewItem(input),
              MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.CONFIG_MISSING,
            )
          : buildExplicitBlockedPreviewItem(input),
      ),
    )
  }

  const target = await createManagedSiteTokenBatchImportTarget(runtimeConfig)
  params.signal?.throwIfAborted()
  const operationContext = createManagedSiteOperationContext({
    freshChannelSearches: true,
  })
  const items = await mapBatchImportWithFairSourceConcurrency(
    params.items,
    (input) => {
      if (
        input.kind ===
        MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS.BLOCKED_REFERENCE
      ) {
        return Promise.resolve(buildExplicitBlockedPreviewItem(input))
      }

      return preparePreviewItem({
        input,
        managedSite: target.managedSite,
        managedConfig: target.config,
        verification: intent.verification,
        resolvedChannelKeysByItemId: params.resolvedChannelKeysByItemId,
        operationContext,
        protectionBypassExecution: params.protectionBypassExecution,
        signal: params.signal,
      })
    },
    { signal: params.signal, sourceKey: getPreviewInputSourceKey },
  )

  return buildPreview(
    { intent, siteType: target.managedSite.siteType, target },
    skipManagedSiteBatchDuplicates(items, target.managedSite),
  )
}
