import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { resolveProfileProbeSuiteReport } from "~/features/ApiCredentialProfiles/verification/profileProbeSuiteReport"
import { useProfileModelDiscovery } from "~/features/ApiCredentialProfiles/verification/useProfileModelDiscovery"
import { useProfileVerificationHistory } from "~/features/ApiCredentialProfiles/verification/useProfileVerificationHistory"
import type { CliRetry } from "~/features/Verification/api/cliRetry"
import { executeDialogProbe } from "~/features/Verification/api/probeExecution"
import {
  buildProbeState,
  withUnfinishedProbesStopped,
} from "~/features/Verification/api/probeState"
import type { ProbeItemState } from "~/features/Verification/api/types"
import { useCliEnhancement } from "~/features/Verification/api/useCliEnhancement"
import { useVerificationModelSwitch } from "~/features/Verification/api/useVerificationModelSwitch"
import { useVerificationTools } from "~/features/Verification/api/useVerificationTools"
import { type VerificationToolRequestParams } from "~/features/Verification/api/verificationToolRequestTypes"
import { useModelMetadataLookup } from "~/hooks/verification/useModelMetadataLookup"
import { useVerificationConcurrency } from "~/hooks/verification/useVerificationConcurrency"
import { useVerificationRunLifecycle } from "~/hooks/verification/useVerificationRunLifecycle"
import {
  resolveProductAnalyticsErrorCategoryFromError,
  startProductAnalyticsAction,
} from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { resolveProductAnalyticsErrorCategoryFromProbeResult } from "~/services/productAnalytics/facts/verification"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
  getVerificationRequestProfileApiType,
  MODEL_TEST_MODALITIES,
  resolveModelTestModality,
  type ApiVerificationApiType,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
  type ApiVerificationProbeResult,
  type ApiVerificationRequestProfile,
  type ModelTestModality,
} from "~/services/verification/aiApiVerification"
import { getApiVerificationApiTypeLabel } from "~/services/verification/aiApiVerification/i18n"
import { readModelsProbeOutput } from "~/services/verification/aiApiVerification/modelsProbeOutput"
import { getVerificationRequestProfileOptions } from "~/services/verification/aiApiVerification/requestProfiles"
import { API_VERIFICATION_REQUEST_PROFILES } from "~/services/verification/aiApiVerification/types"
import { toSanitizedErrorSummary } from "~/services/verification/aiApiVerification/utils"
import { VERIFICATION_CONCURRENCY_KINDS } from "~/services/verification/concurrency"
import {
  runApiVerificationProbe,
  runContextCapacity,
  runIdentityProbe,
  runPelicanTest,
  runQuestionAnswerTest,
} from "~/services/verification/lazyRunners"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { createLogger } from "~/utils/core/logger"

/**
 * Unified logger scoped to API credential profile verification dialog.
 */
const logger = createLogger("VerifyApiCredentialProfileDialog")

const analyticsContext = {
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
  surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesDialog,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
}

export interface VerifyApiCredentialProfileDialogProps {
  isOpen: boolean
  onClose: () => void
  profile: ApiCredentialProfile | null
  initialRequestProfile?: ApiVerificationRequestProfile
  initialModelId?: string
  initialSupportedEndpointTypes?: string[]
}

/** Reads suggestions for the credential editor, which trims user-selectable IDs. */
function extractModelsProbeOutput(result: ApiVerificationProbeResult) {
  if (
    result.id !== API_VERIFICATION_PROBE_IDS.Models ||
    !result.output ||
    typeof result.output !== "object"
  )
    return null
  const output = readModelsProbeOutput(result.output)
  return {
    incomplete: output.incomplete,
    suggestedModelId: output.suggestedModelId?.trim() || undefined,
    modelIds: output.models.map(({ id }) => id.trim()).filter(Boolean),
    firstPreviewId: output.modelIdsPreview.map((id) => id.trim()).find(Boolean),
    failureKind: output.failureKind,
  }
}

/** Own the feature state and user-command lifecycle consumed by the view. */
export function useProfileVerification({
  isOpen,
  profile,
  initialModelId,
  initialRequestProfile,
  initialSupportedEndpointTypes,
}: VerifyApiCredentialProfileDialogProps) {
  const { t } = useTranslation(["aiApiVerification", "apiCredentialProfiles"])

  const {
    isRunning,
    isStopped,
    isCurrent,
    reset,
    runSuite,
    runProbe: runProbeTask,
    runProbes,
    stopProbe: abortProbe,
    stopAll: stopRun,
  } = useVerificationRunLifecycle()
  const concurrency = useVerificationConcurrency(
    VERIFICATION_CONCURRENCY_KINDS.Routine,
  )
  const [apiType, setApiType] = useState<ApiVerificationApiType>(
    profile?.apiType ?? API_TYPES.OPENAI_COMPATIBLE,
  )
  const [modelId, setModelId] = useState("")
  const [verificationMode, setVerificationMode] = useState<ApiVerificationMode>(
    API_VERIFICATION_MODES.Streaming,
  )
  const [requestProfile, setRequestProfile] =
    useState<ApiVerificationRequestProfile>(
      API_VERIFICATION_REQUEST_PROFILES.Default,
    )
  const { requestProfileEnhanced, setRequestProfileEnhanced } =
    useCliEnhancement(requestProfile)
  const [showRequestProfileHint, setShowRequestProfileHint] = useState(false)
  const requestedModelId = modelId.trim() || initialModelId?.trim() || ""
  const metadataLookup = useModelMetadataLookup(isOpen && !isRunning, () =>
    probesRef.current.some((probe) => probe.isRunning),
  )
  const modelModality: ModelTestModality = useMemo(
    () =>
      resolveModelTestModality(
        {
          modelId: requestedModelId,
          supportedEndpointTypes:
            requestedModelId === initialModelId?.trim()
              ? initialSupportedEndpointTypes
              : undefined,
        },
        metadataLookup,
      ),
    [
      requestedModelId,
      initialModelId,
      initialSupportedEndpointTypes,
      metadataLookup,
    ],
  )
  const [isPersisting, setIsPersisting] = useState(false)
  const persistenceLeases = useRef(new Set<symbol>())
  const [activeProbeIds, setActiveProbeIds] = useState(
    new Set<ApiVerificationProbeId>(),
  )

  const apiTypeRef = useRef(apiType)
  const {
    probes,
    setProbes: replaceProbes,
    probesRef,
    persistedSummary,
    setPersistedSummary,
    persistCurrentResults,
    clearVerificationHistory,
    historyTarget,
    getHistoryTargetForModel,
    preserveCurrentProbeStateForModel,
    beginHistoryContext,
    resetHistoryContext,
    restoreHistory,
  } = useProfileVerificationHistory({
    profile,
    apiType,
    modelId,
    setModelId,
    isOpen,
    isRunning,
    isPersisting,
    modelModality,
  })

  const isAnyProbeRunning = probes.some((p) => p.isRunning)

  const resolveToolRequest =
    useCallback(async (): Promise<VerificationToolRequestParams | null> => {
      if (!profile) return null
      const requestedToolModelId =
        modelId.trim() || initialModelId?.trim() || ""
      if (!requestedToolModelId) return null

      return {
        baseUrl: profile.baseUrl,
        apiKey: profile.apiKey,
        apiType,
        modelId: requestedToolModelId,
        mode: verificationMode,
        requestProfile,
        requestProfileEnhanced,
        requestHeaders: profile.requestHeaders,
        secrets: [
          profile.apiKey,
          ...Object.values(profile.requestHeaders ?? {}),
          profile.baseUrl,
        ],
      }
    }, [
      apiType,
      initialModelId,
      modelId,
      profile,
      requestProfile,
      requestProfileEnhanced,
      verificationMode,
    ])
  const tools = useVerificationTools({
    runPelicanRequest: runPelicanTest,
    runContextCapacityRequest: runContextCapacity,
    runIdentityRequest: runIdentityProbe,
    runQuestionAnswerRequest: runQuestionAnswerTest,
    modelId: requestedModelId,
    enableContextCapacity: isOpen,
    contextCapacityKey: JSON.stringify([
      isOpen,
      requestedModelId,
      apiType,
      verificationMode,
      requestProfile,
      requestProfileEnhanced,
      profile?.id,
      profile?.baseUrl,
      profile?.apiKey,
      profile?.requestHeaders,
    ]),
    historyTarget: getHistoryTargetForModel(requestedModelId),
    historyApiType: apiType,
    resolveRequest: resolveToolRequest,
    isSupported: modelModality === MODEL_TEST_MODALITIES.Text,
    isBlocked: !profile || !requestedModelId.trim(),
  })

  const hasAnyResult = probes.some((p) => p.result !== null)
  const { modelSwitch, recordSwitch, resetModelSwitch } =
    useVerificationModelSwitch(
      apiType,
      modelId,
      hasAnyResult,
      requestProfileEnhanced,
    )
  const canClose =
    !isRunning && !isAnyProbeRunning && !isPersisting && !tools.isRunning

  useEffect(() => {
    apiTypeRef.current = apiType
  }, [apiType])

  const hasApiTypeOverride = Boolean(profile && apiType !== profile.apiType)
  const savedApiTypeLabel = profile
    ? getApiVerificationApiTypeLabel(t, profile.apiType)
    : ""

  const {
    catalogIds,
    simulatedIds,
    simulatedIncomplete,
    simulatedFailed,
    simulatedEmpty,
    hasSimulatedResult,
    modelOptions,
    incompleteCatalog,
    acceptProbeModels,
    clearSimulatedCatalog,
    isFetchingModels,
    fetchModelsError,
    fetchedModelCount,
    fetchModels,
    cancelModelDiscovery,
    resetModelDiscovery,
  } = useProfileModelDiscovery({
    profile,
    setModelId,
    probesRef,
    apiTypeRef,
    preserveCurrentProbeStateForModel,
  })

  useEffect(() => {
    reset()
    resetModelSwitch()
    setActiveProbeIds(new Set())
    persistenceLeases.current.clear()
    setIsPersisting(false)
    if (!isOpen || !profile) {
      cancelModelDiscovery()
      resetHistoryContext()
      return
    }

    const nextApiType =
      (initialRequestProfile &&
        getVerificationRequestProfileApiType(initialRequestProfile)) ||
      profile.apiType
    const nextModelId = initialModelId?.trim() ?? ""
    beginHistoryContext(nextApiType, nextModelId)

    setApiType(nextApiType)
    setModelId(nextModelId)
    setVerificationMode(API_VERIFICATION_MODES.Streaming)
    setRequestProfile(
      initialRequestProfile ?? API_VERIFICATION_REQUEST_PROFILES.Default,
    )
    setShowRequestProfileHint(
      !!initialRequestProfile &&
        initialRequestProfile !== API_VERIFICATION_REQUEST_PROFILES.Default,
    )
    setRequestProfileEnhanced(undefined)
    resetModelDiscovery()
    setPersistedSummary(null)
    replaceProbes(
      buildProbeState(
        nextApiType,
        null,
        resolveModelTestModality({
          modelId: nextModelId,
          supportedEndpointTypes: initialSupportedEndpointTypes,
        }),
      ),
    )
    void fetchModels(nextApiType)
  }, [
    beginHistoryContext,
    resetHistoryContext,
    resetModelSwitch,
    setRequestProfileEnhanced,
    fetchModels,
    cancelModelDiscovery,
    resetModelDiscovery,
    initialModelId,
    initialRequestProfile,
    isOpen,
    initialSupportedEndpointTypes,
    profile,
    replaceProbes,
    setPersistedSummary,
    reset,
  ])

  // Restore after the opening effect has initialized the active context.
  useEffect(restoreHistory, [restoreHistory])

  const persistProbeResults = useCallback(
    async (
      nextProbes: ProbeItemState[],
      isCurrentRun: () => boolean,
      modelIdOverride?: string,
    ) => {
      if (!isCurrentRun()) return
      const lease = Symbol("verification-history-save")
      persistenceLeases.current.add(lease)
      const modelForProbe = (modelIdOverride ?? modelId).trim()
      setIsPersisting(true)

      try {
        await persistCurrentResults(
          apiType,
          nextProbes,
          modelForProbe || initialModelId?.trim(),
          getHistoryTargetForModel(modelForProbe),
        )
      } catch (error) {
        logger.error("Failed to persist verification history", { error })
      } finally {
        persistenceLeases.current.delete(lease)
        if (isCurrentRun()) setIsPersisting(persistenceLeases.current.size > 0)
      }
    },
    [
      apiType,
      getHistoryTargetForModel,
      initialModelId,
      modelId,
      persistCurrentResults,
    ],
  )

  const runProbe = async (
    probeId: ApiVerificationProbeId,
    modelIdOverride?: string,
    trackAnalytics = true,
    abortSignal?: AbortSignal,
    cliRetry?: CliRetry,
  ): Promise<ApiVerificationProbeResult | null> => {
    if (!profile) return null
    const tracker = trackAnalytics
      ? startProductAnalyticsAction({
          ...analyticsContext,
          actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunApiCredentialProbe,
        })
      : null
    const { result, error } = await executeDialogProbe({
      probeId,
      cliRetry,
      mode: cliRetry?.request.mode ?? verificationMode,
      signal: abortSignal,
      isStopped: () => isStopped(abortSignal),
      isCurrent: () => isCurrent(abortSignal),
      readProbes: () => probesRef.current,
      replaceProbes,
      execute: (onProgress) =>
        runApiVerificationProbe({
          ...getVerificationRequestProfileOptions(
            requestProfile,
            requestProfileEnhanced,
          ),
          baseUrl: profile.baseUrl,
          apiKey: profile.apiKey,
          requestHeaders: profile.requestHeaders,
          apiType,
          mode: verificationMode,
          modelId: (modelIdOverride ?? modelId).trim() || undefined,
          probeId,
          probePromptOverrides: tools.promptDraft,
          ...cliRetry?.request,
          onProgress,
          abortSignal,
        }),
      acceptResult: async (nextProbes, probeResult) => {
        if (cliRetry) return
        const modelsOutput = extractModelsProbeOutput(probeResult)
        const usesSimulatedClient =
          requestProfile !== API_VERIFICATION_REQUEST_PROFILES.Default
        if (
          probeId === API_VERIFICATION_PROBE_IDS.Models &&
          usesSimulatedClient
        ) {
          acceptProbeModels(
            modelsOutput?.modelIds ?? [],
            modelsOutput?.incomplete ?? false,
            true,
            probeResult.status !== API_VERIFICATION_PROBE_STATUSES.Pass,
            modelsOutput?.failureKind,
          )
        }
        if (modelsOutput) {
          const discoveredModels = modelsOutput.modelIds
          if (
            probeResult.status === API_VERIFICATION_PROBE_STATUSES.Pass &&
            !usesSimulatedClient
          ) {
            acceptProbeModels(
              discoveredModels,
              modelsOutput.incomplete,
              false,
              false,
            )
          }
          const suggested = modelsOutput.suggestedModelId ?? discoveredModels[0]
          if (suggested) {
            setModelId((current) => {
              if (current.trim()) return current
              preserveCurrentProbeStateForModel(suggested, apiType)
              return suggested
            })
          }
        }
        await persistProbeResults(
          nextProbes,
          () => isCurrent(abortSignal),
          modelIdOverride,
        )
      },
      failure: {
        secrets: () => [
          profile.apiKey,
          ...Object.values(profile.requestHeaders ?? {}),
          profile.baseUrl,
        ],
        summary: t("aiApiVerification:verifyDialog.errors.unexpected"),
        report: (message) => logger.error("Probe failed", { probeId, message }),
      },
    })
    if (!result) {
      tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Cancelled)
    } else if (error !== undefined) {
      tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: resolveProductAnalyticsErrorCategoryFromError(error),
      })
    } else if (result.status === API_VERIFICATION_PROBE_STATUSES.Pass) {
      tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Success)
    } else if (result.status === API_VERIFICATION_PROBE_STATUSES.Unsupported) {
      tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Skipped)
    } else {
      tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory:
          resolveProductAnalyticsErrorCategoryFromProbeResult(result),
      })
    }
    return result
  }

  const clearHistory = async () => {
    const targetToClear = persistedSummary?.target ?? historyTarget
    if (!targetToClear) return

    try {
      await clearVerificationHistory(apiType, targetToClear)
      tools.clearPelicanHistory?.()
      tools.clearContextCapacityHistory?.(targetToClear)
    } catch (error) {
      logger.error("Failed to clear verification history", { error })
    }
  }

  const runSingleProbe = async (
    probeId: ApiVerificationProbeId,
    cliRetry?: CliRetry,
  ) => {
    await runProbeTask(probeId, async (signal) => {
      setActiveProbeIds((current) => new Set(current).add(probeId))
      try {
        await runProbe(probeId, undefined, true, signal, cliRetry)
      } finally {
        if (isCurrent(signal))
          setActiveProbeIds((current) => {
            const next = new Set(current)
            next.delete(probeId)
            return next
          })
      }
    })
  }

  const stopProbe = (probeId: ApiVerificationProbeId) => {
    abortProbe(probeId)
  }

  const runAll = async () => {
    if (!profile) return
    return runSuite(async (signal) => {
      const tracker = startProductAnalyticsAction({
        ...analyticsContext,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunApiCredentialProbeSuite,
      })
      const results: ApiVerificationProbeResult[] = []
      setPersistedSummary(null)

      try {
        replaceProbes(buildProbeState(apiType, null, modelModality))
        let modelIdForSuite = modelId.trim()

        await runProbes(
          apiType,
          async (probe) => {
            if (probe.id === API_VERIFICATION_PROBE_IDS.Models) {
              const result = await runProbe(
                API_VERIFICATION_PROBE_IDS.Models,
                undefined,
                false,
                signal,
              )
              if (result) results.push(result)
              if (!modelIdForSuite && result) {
                const modelsOutput = extractModelsProbeOutput(result)
                const suggested =
                  modelsOutput?.suggestedModelId ?? modelsOutput?.firstPreviewId
                if (suggested) {
                  modelIdForSuite = suggested
                  setModelId((current) => {
                    if (current.trim()) return current
                    preserveCurrentProbeStateForModel(suggested, apiType)
                    return suggested
                  })
                }
              }
              return
            }

            if (probe.requiresModelId && !modelIdForSuite) return
            const result = await runProbe(
              probe.id,
              modelIdForSuite,
              false,
              signal,
            )
            if (result) results.push(result)
          },
          signal,
          modelModality,
          concurrency.value,
          !modelId.trim(),
        )

        const stopped = isStopped(signal)
        if (stopped && isCurrent(signal))
          replaceProbes(withUnfinishedProbesStopped(probesRef.current))
        const report = resolveProfileProbeSuiteReport(results, stopped)
        if (report.details) tracker.complete(report.result, report.details)
        else tracker.complete(report.result)
      } catch (error) {
        logger.error("Probe suite failed", {
          message: toSanitizedErrorSummary(error, [
            profile.apiKey,
            ...Object.values(profile.requestHeaders ?? {}),
            profile.baseUrl,
          ]),
        })
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: resolveProductAnalyticsErrorCategoryFromError(error),
        })
      }
    })
  }

  return {
    concurrency,
    isRunning,
    apiType,
    modelSwitch,
    setApiType: (next: ApiVerificationApiType) => {
      recordSwitch(next)
      setShowRequestProfileHint(false)
      setApiType(next)
    },
    requestProfile,
    showRequestProfileHint,
    requestProfileEnhanced,
    setRequestProfileEnhanced: (next: boolean) => {
      if (
        !canClose ||
        requestProfile === API_VERIFICATION_REQUEST_PROFILES.Default
      )
        return
      clearSimulatedCatalog()
      setRequestProfileEnhanced(next)
      setPersistedSummary(null)
      replaceProbes(buildProbeState(apiType, null, modelModality))
    },
    setRequestProfile: (next: ApiVerificationRequestProfile) => {
      if (!canClose) return
      setShowRequestProfileHint(false)
      const nextApiType = getVerificationRequestProfileApiType(next) ?? apiType
      clearSimulatedCatalog()
      recordSwitch(nextApiType, next)
      if (nextApiType !== apiType) {
        resetModelDiscovery()
        void fetchModels(nextApiType)
      }
      setApiType(nextApiType)
      setRequestProfile(next)
      setPersistedSummary(null)
      replaceProbes(buildProbeState(nextApiType, null, modelModality))
    },
    modelId,
    setModelId,
    verificationMode,
    setVerificationMode,
    catalogIds,
    simulatedIds,
    simulatedIncomplete,
    simulatedFailed,
    simulatedEmpty,
    hasSimulatedResult,
    modelOptions,
    incompleteCatalog,
    resetModelDiscovery,
    isFetchingModels,
    fetchModelsError,
    fetchedModelCount,
    isPersisting,
    activeProbeIds,
    historyTarget,
    probes,
    replaceProbes,
    persistedSummary,
    setPersistedSummary,
    isAnyProbeRunning,
    canClose,
    hasAnyResult,
    hasApiTypeOverride,
    savedApiTypeLabel,
    fetchModels,
    clearHistory,
    runSingleProbe,
    stopProbe,
    stopRun,
    runAll,
    modelModality,
    tools,
  }
}
