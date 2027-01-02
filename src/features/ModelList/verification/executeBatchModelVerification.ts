import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import {
  selectBatchVerifyRuntimeKeys,
  type BatchVerifyApiTypeMode,
  type BatchVerifyModelItem,
} from "~/features/ModelList/verification/batchVerification"
import {
  BATCH_VERIFY_ROW_STATUSES,
  BATCH_VERIFY_ROW_SUMMARIES,
  claimBatchRequest,
  deriveBatchVerifyRowStatus,
  filterRedactions,
  getBatchVerifyFailureLogIds,
  getFirstApplicableProbeId,
  getRowLatency,
  isAccountBatchVerifyModelItem,
  isBatchModelProbe,
  planBatchProbes,
  type BatchVerifyRow,
  type BatchVerifyRowStatus,
} from "~/features/ModelList/verification/batchVerificationState"
import type { AccountBatchVerifyModelItem } from "~/features/ModelList/verification/batchVerificationState"
import { collectAccountRuntimeKeySecrets } from "~/services/accounts/keys/accountRuntimeKeys"
import type { AccountRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { AccountRuntimeKeySecretUnavailableError } from "~/services/accounts/utils/apiServiceRequest"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import { resolveProductAnalyticsErrorCategoryFromError } from "~/services/productAnalytics/actions"
import { type ProductAnalyticsErrorCategory } from "~/services/productAnalytics/contracts"
import { resolveProductAnalyticsErrorCategoryFromProbeResult } from "~/services/productAnalytics/facts/verification"
import {
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"
import type { ApiVerificationApiType } from "~/services/verification/aiApiVerification"
import {
  buildSafeProbeFailureDiagnostics,
  toSanitizedErrorSummary,
} from "~/services/verification/aiApiVerification/utils"
import { runApiVerificationProbe } from "~/services/verification/lazyRunners"
import { createLogger } from "~/utils/core/logger"

type Schedule = <T>(key: string, task: () => Promise<T>) => Promise<T>

const runImmediately: Schedule = (_, task) => task()

type ExecutionContext = {
  prepare?: Schedule
  scheduleProbes?: Schedule
  apiTypeMode: BatchVerifyApiTypeMode
  verificationMode: ApiVerificationMode
  selectedProbeIds: ApiVerificationProbeId[]
  claimedRequests?: Set<string>
  abortSignal: AbortSignal
  shouldStop: () => boolean
  getAccountRuntimeKeys: (
    item: AccountBatchVerifyModelItem,
  ) => Promise<AccountRuntimeKey[]>
  getResolvedRuntimeKey: (
    item: AccountBatchVerifyModelItem,
    key: AccountRuntimeKey,
    signal?: AbortSignal,
  ) => Promise<AccountRuntimeKey>
  persistResult: (
    item: BatchVerifyModelItem,
    apiType: ApiVerificationApiType,
    results: ApiVerificationProbeResult[],
  ) => Promise<void>
  onProbeStart?: () => void
  recordFailureCategory: (
    category: ProductAnalyticsErrorCategory | undefined,
  ) => void
  publish: (patch: Partial<Omit<BatchVerifyRow, "item">>) => void
}

const logger = createLogger("BatchVerifyModelsDialog")

/** Execute one model against its source, accepting only complete, uncancelled results. */
export async function executeBatchModelVerification(
  item: BatchVerifyModelItem,
  {
    apiTypeMode,
    verificationMode,
    selectedProbeIds,
    abortSignal,
    claimedRequests,
    prepare = runImmediately,
    scheduleProbes = runImmediately,
    shouldStop,
    getAccountRuntimeKeys,
    getResolvedRuntimeKey,
    persistResult,
    onProbeStart,
    recordFailureCategory,
    publish,
  }: ExecutionContext,
): Promise<BatchVerifyRowStatus | undefined> {
  const isStopped = () => shouldStop() || abortSignal.aborted
  if (isStopped()) return undefined

  const startedAt = Date.now()
  const accountRuntimeKeySecretsToRedact: string[] = []
  let credentials: {
    baseUrl: string
    apiKey: string
    requestHeaders?: Record<string, string>
    runtimeKeyId?: string
    runtimeKeyName?: string
  } | null = null
  const {
    apiType,
    modality,
    probesToRun: getProbes,
  } = planBatchProbes(item, apiTypeMode, selectedProbeIds)
  const countsForModel = (id: ApiVerificationProbeId) =>
    isBatchModelProbe(item, id)
  try {
    credentials =
      item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
        ? {
            baseUrl: item.source.profile.baseUrl,
            apiKey: item.source.profile.apiKey,
            requestHeaders: item.source.profile.requestHeaders,
            runtimeKeyName: undefined,
          }
        : await prepare(item.source.account.id, async () => {
            if (isStopped() || !isAccountBatchVerifyModelItem(item)) return null
            const account = item.source.account
            const runtimeKeys = await getAccountRuntimeKeys(item)
            if (isStopped()) return null

            const { compatibleRuntimeKeys, hasUnreadableMatch } =
              selectBatchVerifyRuntimeKeys(runtimeKeys, item)
            const canTryAnotherKey =
              item.sourceIdentity?.kind ===
                MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG &&
              item.sourceIdentity.hasSelectedAccount === true
            for (const runtimeKey of compatibleRuntimeKeys) {
              if (isStopped()) return null
              accountRuntimeKeySecretsToRedact.push(
                ...collectAccountRuntimeKeySecrets([runtimeKey]),
              )
              try {
                const resolved = await getResolvedRuntimeKey(
                  item,
                  runtimeKey,
                  abortSignal,
                )
                if (isStopped()) return null
                accountRuntimeKeySecretsToRedact.push(
                  ...collectAccountRuntimeKeySecrets([resolved]),
                )
                return {
                  baseUrl: resolved.baseUrl || account.baseUrl,
                  apiKey: resolved.secret,
                  runtimeKeyId: resolved.id,
                  runtimeKeyName: runtimeKey.label,
                }
              } catch (error) {
                if (
                  !canTryAnotherKey ||
                  !(error instanceof AccountRuntimeKeySecretUnavailableError)
                )
                  throw error
              }
            }
            if (isStopped()) return null
            publish({
              status: BATCH_VERIFY_ROW_STATUSES.SKIPPED,
              latencyMs: 0,
              summary:
                hasUnreadableMatch || compatibleRuntimeKeys.length > 0
                  ? BATCH_VERIFY_ROW_SUMMARIES.SecretUnavailable
                  : BATCH_VERIFY_ROW_SUMMARIES.NoKey,
              results: [],
            })
            return null
          })

    if (!credentials || isStopped()) {
      return isStopped() ? undefined : BATCH_VERIFY_ROW_STATUSES.SKIPPED
    }

    const probesToRun = getProbes()
    if (probesToRun.length === 0) {
      publish({
        status: BATCH_VERIFY_ROW_STATUSES.SKIPPED,
        latencyMs: 0,
        summary: BATCH_VERIFY_ROW_SUMMARIES.NoProbes,
        results: [],
        runtimeKeyName: credentials.runtimeKeyName,
      })
      return BATCH_VERIFY_ROW_STATUSES.SKIPPED
    }

    // Preflight can be pending, deferred or choose a different key on fallback.
    // Claim only after resolution, before the first asynchronous probe.
    if (
      claimedRequests &&
      credentials.runtimeKeyId &&
      isAccountBatchVerifyModelItem(item) &&
      !claimBatchRequest(
        claimedRequests,
        item,
        { id: credentials.runtimeKeyId, baseUrl: credentials.baseUrl },
        apiType,
        probesToRun,
      )
    ) {
      publish({
        status: BATCH_VERIFY_ROW_STATUSES.SKIPPED,
        summary: BATCH_VERIFY_ROW_SUMMARIES.Duplicate,
      })
      return BATCH_VERIFY_ROW_STATUSES.SKIPPED
    }

    const resolved = credentials
    return await scheduleProbes(resolved.baseUrl, async () => {
      if (isStopped()) return undefined
      publish({
        status: BATCH_VERIFY_ROW_STATUSES.RUNNING,
        latencyMs: 0,
        summary: BATCH_VERIFY_ROW_SUMMARIES.Running,
        results: [],
        runtimeKeyName: undefined,
        errorCategory: undefined,
      })

      const results: ApiVerificationProbeResult[] = []
      let stoppedBeforeCompletingProbes = false
      for (const probe of probesToRun) {
        if (isStopped()) {
          stoppedBeforeCompletingProbes = true
          break
        }

        try {
          onProbeStart?.()
          const result = await runApiVerificationProbe({
            baseUrl: resolved.baseUrl,
            apiKey: resolved.apiKey,
            requestHeaders:
              item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
                ? item.source.profile.requestHeaders
                : undefined,
            apiType,
            mode: verificationMode,
            modelId: item.modelId,
            probeId: probe.id,
            abortSignal,
          })
          if (isStopped()) {
            stoppedBeforeCompletingProbes = true
            break
          }
          results.push(result)
          publish({
            results: [...results],
            latencyMs: getRowLatency(results),
          })

          if (
            countsForModel(result.id) &&
            result.status === API_VERIFICATION_PROBE_STATUSES.Fail
          ) {
            const category =
              resolveProductAnalyticsErrorCategoryFromProbeResult(result)
            recordFailureCategory(category)
          }
        } catch (probeError) {
          if (isStopped()) {
            stoppedBeforeCompletingProbes = true
            break
          }

          const redactions =
            item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
              ? [
                  resolved.apiKey,
                  ...Object.values(item.source.profile.requestHeaders ?? {}),
                ]
              : filterRedactions([
                  item.source.account.token,
                  item.source.account.cookieAuthSessionCookie,
                  ...accountRuntimeKeySecretsToRedact,
                ])
          const message = toSanitizedErrorSummary(probeError, redactions)

          logger.error("Batch model verification probe failed", {
            ...getBatchVerifyFailureLogIds(item),
            modelId: item.modelId,
            probeId: probe.id,
            message,
          })

          const diagnostics = buildSafeProbeFailureDiagnostics(
            probeError,
            message,
          )
          const failureResult: ApiVerificationProbeResult = {
            id: probe.id,
            mode:
              probe.id === API_VERIFICATION_PROBE_IDS.Models
                ? undefined
                : verificationMode,
            status: API_VERIFICATION_PROBE_STATUSES.Fail,
            latencyMs: 0,
            summary: message || "Unexpected error",
            ...diagnostics,
            summaryKey:
              diagnostics.summaryKey ??
              (message ? undefined : "verifyDialog.errors.unexpected"),
          }
          results.push(failureResult)
          publish({
            results: [...results],
            latencyMs: getRowLatency(results),
          })

          if (countsForModel(probe.id)) {
            const category =
              resolveProductAnalyticsErrorCategoryFromError(probeError)
            recordFailureCategory(category)
          }
        }
      }

      if (stoppedBeforeCompletingProbes || isStopped()) {
        return undefined
      }

      // Every probe stays visible, but the verdict, totals and stored history
      // use the same model-level evidence.
      const modelResults = results.filter((result) => countsForModel(result.id))
      const status = deriveBatchVerifyRowStatus(modelResults)
      const latencyMs = getRowLatency(results)

      publish({
        status,
        latencyMs,
        summary: modelResults.length
          ? BATCH_VERIFY_ROW_SUMMARIES.Results
          : BATCH_VERIFY_ROW_SUMMARIES.InventoryOnly,
        results,
        runtimeKeyName: resolved.runtimeKeyName,
      })

      await persistResult(item, apiType, modelResults).catch((error) => {
        logger.error("Failed to persist batch verification result", {
          modelId: item.modelId,
          error,
        })
      })

      return status
    })
  } catch (error) {
    if (isStopped()) return undefined

    const redactions =
      item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
        ? [
            item.source.profile.apiKey,
            ...Object.values(item.source.profile.requestHeaders ?? {}),
          ]
        : filterRedactions([
            item.source.account.token,
            item.source.account.cookieAuthSessionCookie,
            ...accountRuntimeKeySecretsToRedact,
          ])
    const message = toSanitizedErrorSummary(error, redactions)

    logger.error("Batch model verification failed", {
      ...getBatchVerifyFailureLogIds(item),
      modelId: item.modelId,
      message,
    })

    const diagnostics = buildSafeProbeFailureDiagnostics(error, message)
    // A setup error precedes every probe. Prefer a selected model check
    // regardless of when the user picked the independent inventory request.
    const probeId = getFirstApplicableProbeId(
      apiType,
      selectedProbeIds.filter(countsForModel),
      modality,
    )
    const result: ApiVerificationProbeResult = {
      id: probeId,
      mode:
        probeId === API_VERIFICATION_PROBE_IDS.Models
          ? undefined
          : verificationMode,
      status: API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: Date.now() - startedAt,
      summary: message || "Unexpected error",
      ...diagnostics,
      summaryKey:
        diagnostics.summaryKey ??
        (message ? undefined : "verifyDialog.errors.unexpected"),
    }
    if (!countsForModel(probeId)) {
      publish({
        status: BATCH_VERIFY_ROW_STATUSES.SKIPPED,
        latencyMs: result.latencyMs,
        summary: BATCH_VERIFY_ROW_SUMMARIES.InventoryOnly,
        results: [result],
      })
      return BATCH_VERIFY_ROW_STATUSES.SKIPPED
    }
    const errorCategory = resolveProductAnalyticsErrorCategoryFromError(error)
    recordFailureCategory(errorCategory)
    await persistResult(item, apiType, [result]).catch((persistError) => {
      logger.error("Failed to persist batch verification failure", {
        modelId: item.modelId,
        error: persistError,
      })
    })

    publish({
      status: BATCH_VERIFY_ROW_STATUSES.FAIL,
      latencyMs: Date.now() - startedAt,
      summary: message || BATCH_VERIFY_ROW_SUMMARIES.Failed,
      results: [result],
      runtimeKeyName: credentials?.runtimeKeyName,
      errorCategory,
    })

    return BATCH_VERIFY_ROW_STATUSES.FAIL
  }
}
