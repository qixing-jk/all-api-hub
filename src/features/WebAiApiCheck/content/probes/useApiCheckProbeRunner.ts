import type { TFunction } from "i18next"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import type { CliRetry } from "~/features/Verification/api/cliRetry"
import type { ApiCheckOpenModalDetail } from "~/features/WebAiApiCheck/content/events"
import {
  buildApiCheckAnalyticsInsights,
  contentApiCheckAnalyticsScope,
  getProbeAnalyticsResult,
} from "~/features/WebAiApiCheck/content/modal/apiCheckModalAnalytics"
import { API_CHECK_VALIDATION_ERRORS } from "~/features/WebAiApiCheck/content/modal/apiCheckModalTypes"
import type {
  ApiCheckValidationError,
  ProbeItemState,
} from "~/features/WebAiApiCheck/content/modal/apiCheckModalTypes"
import {
  createApiCheckProbeSession,
  getApiCheckProbeContextKey,
} from "~/features/WebAiApiCheck/content/probes/apiCheckProbeSession"
import { useModelMetadataLookup } from "~/hooks/verification/useModelMetadataLookup"
import { useVerificationConcurrency } from "~/hooks/verification/useVerificationConcurrency"
import {
  resolveProductAnalyticsErrorCategoryFromError,
  startProductAnalyticsAction,
} from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FAILURE_REASONS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import { resolveProductAnalyticsErrorCategoryFromProbeResult } from "~/services/productAnalytics/facts/verification"
import {
  API_VERIFICATION_PROBE_STATUSES,
  getProbesForModality,
  resolveModelTestModality,
  type ApiVerificationApiType,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
  type ApiVerificationProbePromptOverrides,
  type ApiVerificationProbeResult,
  type ApiVerificationRequestProfile,
} from "~/services/verification/aiApiVerification"
import { getVerificationRequestProfileOptions } from "~/services/verification/aiApiVerification/requestProfiles"
import { API_VERIFICATION_REQUEST_PROFILES } from "~/services/verification/aiApiVerification/types"
import { VERIFICATION_CONCURRENCY_KINDS } from "~/services/verification/concurrency"
import { subscribeGenerationProgress } from "~/services/verification/webAiApiCheck/generationProgress"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"
import { safeRandomUUID } from "~/utils/core/identifier"

import { runApiCheckProbeBatch } from "./apiCheckProbeBatch"
import {
  API_CHECK_TEST_STOP_PHASES,
  buildFailedProbeResult,
  buildMissingModelResult,
  buildProbeState,
  markProbeStopped,
  type ApiCheckProbeResultWithAnalyticsCategory,
  type ApiCheckRunProbeOptions,
  type ApiCheckTestStopPhase,
} from "./apiCheckProbeState"

type UseApiCheckProbeRunnerOptions = {
  getProbePromptOverrides?: () => ApiVerificationProbePromptOverrides
  t: TFunction<["webAiApiCheck", "common", "aiApiVerification"]>
  apiType: ApiVerificationApiType
  verificationMode: ApiVerificationMode
  requestProfileEnhanced?: boolean
  requestProfile?: ApiVerificationRequestProfile
  trigger: ApiCheckOpenModalDetail["trigger"]
  baseUrl: string
  apiKey: string
  modelId: string
  setValidationError: (error: ApiCheckValidationError | null) => void
  recordBaseUrlHistory: (baseUrl: string) => void
}

type ScopedProbe = ProbeItemState & { contextKey?: string }

/**
 * Keep Stop available while credentials are edited, but only show output
 * and retry state for the inputs used by this probe.
 */
function visibleProbe(
  { contextKey, ...probe }: ScopedProbe,
  currentKey: string,
): ProbeItemState {
  if (contextKey === currentKey) return probe
  return {
    id: probe.id,
    requiresModelId: probe.requiresModelId,
    isRunning: probe.isRunning,
    attempts: 0,
    result: null,
  }
}

interface VerificationResultsSnapshot {
  apiType: ApiVerificationApiType
  baseUrl: string
  apiKey: string
  modelId?: string
  results: ApiVerificationProbeResult[]
}

/**
 * Owns the API verification probe state machine, cancellation, and probe analytics.
 */
export function useApiCheckProbeRunner({
  getProbePromptOverrides,
  t,
  apiType,
  verificationMode,
  requestProfile = API_VERIFICATION_REQUEST_PROFILES.Default,
  requestProfileEnhanced = false,
  trigger,
  baseUrl,
  apiKey,
  modelId,
  setValidationError,
  recordBaseUrlHistory,
}: UseApiCheckProbeRunnerOptions) {
  const concurrency = useVerificationConcurrency(
    VERIFICATION_CONCURRENCY_KINDS.Routine,
  )
  const [batchCompleted, setBatchCompleted] = useState(0)
  const [batchTotal, setBatchTotal] = useState(0)
  const isRunningAll = batchTotal > 0
  const [runningProbeIds, setRunningProbeIds] = useState<
    ApiVerificationProbeId[]
  >([])
  const probeContextKey = useCallback(
    (probe: ProbeItemState) =>
      getApiCheckProbeContextKey({
        apiType,
        baseUrl,
        apiKey,
        modelId: probe.requiresModelId ? modelId : "",
      }),
    [apiType, baseUrl, apiKey, modelId],
  )
  const [probeStates, setProbes] = useState<ScopedProbe[]>(() =>
    buildProbeState(apiType, resolveModelTestModality({ modelId })),
  )
  const isAnyProbeRunning = runningProbeIds.length > 0
  const metadataLookup = useModelMetadataLookup(
    !isRunningAll && !isAnyProbeRunning,
  )
  const modelModality = useMemo(
    () => resolveModelTestModality({ modelId }, metadataLookup),
    [modelId, metadataLookup],
  )

  const probeDefinitions = useMemo(
    () => getProbesForModality(modelModality, apiType),
    [apiType, modelModality],
  )

  // Keep one row per probe for this session, including results for other modalities.
  // Only active definitions participate in rendering and batch execution.
  useEffect(() => {
    setProbes((prev) => {
      const rows = new Map(prev.map((probe) => [probe.id, probe]))
      for (const probe of buildProbeState(apiType, modelModality)) {
        if (!rows.has(probe.id)) rows.set(probe.id, probe)
      }
      return Array.from(rows.values())
    })
  }, [apiType, modelModality])
  const probes = useMemo(() => {
    const rows = new Map(probeStates.map((probe) => [probe.id, probe]))
    return probeDefinitions.flatMap(({ id }) => {
      const probe = rows.get(id)
      return probe ? [visibleProbe(probe, probeContextKey(probe))] : []
    })
  }, [probeDefinitions, probeStates, probeContextKey])
  const [isStoppingRunAll, setIsStoppingRunAll] = useState(false)
  const [testStopPhase, setTestStopPhase] =
    useState<ApiCheckTestStopPhase | null>(null)
  const testStoppedMessage =
    testStopPhase === API_CHECK_TEST_STOP_PHASES.Stopping
      ? t("webAiApiCheck:modal.messages.stoppingTest")
      : testStopPhase === API_CHECK_TEST_STOP_PHASES.Stopped
        ? t("webAiApiCheck:modal.messages.testStopped")
        : null
  const [session] = useState(() =>
    createApiCheckProbeSession({
      onRunningChange: setRunningProbeIds,
      cancelRun: (runId) =>
        sendWebAiApiCheckMessage(WebAiApiCheckMessageTypes.CancelRunProbe, {
          runId,
        }),
    }),
  )
  useEffect(() => () => session.reset(), [session])

  const modelModalityRef = useRef(modelModality)
  modelModalityRef.current = modelModality

  const hasAnyResult = useMemo(
    () => probes.some((probe) => probe.result !== null),
    [probes],
  )

  const resetProbeState = useCallback(
    (nextApiType: ApiVerificationApiType) => {
      session.reset()
      setProbes(buildProbeState(nextApiType, modelModalityRef.current))
      setTestStopPhase(null)
      setBatchTotal(0)
      setIsStoppingRunAll(false)
    },
    [session],
  )

  const startAttempt = useCallback(
    (
      id: ApiVerificationProbeId,
      fallback?: ApiVerificationProbeResult,
      cliRetry?: CliRetry,
    ) => {
      const startedAt = fallback ? undefined : Date.now()
      setProbes((prev) =>
        prev.map((probe) => {
          if (probe.id !== id) return probe
          const contextKey = probeContextKey(probe)
          const current = visibleProbe(probe, contextKey)
          return {
            ...current,
            cliRetry,
            contextKey,
            attempts: current.attempts + 1,
            isRunning: !fallback,
            startedAt,
            progress: undefined,
            result: fallback ?? current.result,
          }
        }),
      )
    },
    [probeContextKey],
  )

  const updateProbeResult = useCallback(
    (
      probeId: ApiVerificationProbeId,
      result: ApiVerificationProbeResult,
      acceptResult: (result: ApiVerificationProbeResult) => boolean,
    ) => {
      if (!acceptResult(result)) return false
      // Use the request's inputs even if the user has switched models.
      setProbes((prev) =>
        prev.map((probe) =>
          probe.id === probeId
            ? {
                ...probe,
                contextKey: probeContextKey(probe),
                attempts: Math.max(1, probe.attempts),
                isRunning: false,
                result,
                progress:
                  result.status === API_VERIFICATION_PROBE_STATUSES.Pass
                    ? undefined
                    : probe.progress,
              }
            : probe,
        ),
      )
      return true
    },
    [probeContextKey],
  )

  const getCurrentVerificationResultsSnapshot =
    useCallback((): VerificationResultsSnapshot | null => {
      const results = session.resultsForContext({
        apiType,
        baseUrl,
        apiKey,
        modelId,
      })
      if (results.length === 0) return null

      const trimmedModelId = modelId.trim()
      return {
        apiType,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        ...(trimmedModelId ? { modelId: trimmedModelId } : {}),
        results,
      }
    }, [apiKey, apiType, baseUrl, modelId, session])

  const runProbe = useCallback(
    async (
      probeId: ApiVerificationProbeId,
      options: ApiCheckRunProbeOptions = {},
    ): Promise<ApiCheckProbeResultWithAnalyticsCategory | null> => {
      const requestApiType = options.cliRetry?.request.apiType ?? apiType
      const requestMode = options.cliRetry?.request.mode ?? verificationMode
      const shouldTrack = options.trackIndividual !== false
      const tracker = shouldTrack
        ? startProductAnalyticsAction({
            ...contentApiCheckAnalyticsScope,
            actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunApiCredentialProbe,
          })
        : null

      setValidationError(null)

      const trimmedBaseUrl = baseUrl.trim()
      const trimmedApiKey = apiKey.trim()

      if (!trimmedBaseUrl || !trimmedApiKey) {
        setValidationError(API_CHECK_VALIDATION_ERRORS.MissingCredentials)
        tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Skipped, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
          insights: buildApiCheckAnalyticsInsights(requestApiType, trigger, {
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          }),
        })
        return null
      }
      if (options.recordHistory !== false) {
        recordBaseUrlHistory(trimmedBaseUrl)
      }

      const probeDefinition = probeDefinitions.find(
        (definition) => definition.id === probeId,
      )
      if (probeDefinition?.requiresModelId && !modelId.trim()) {
        const fallback = buildMissingModelResult(
          requestApiType,
          trimmedBaseUrl,
          probeId,
          requestMode,
        )
        setValidationError(API_CHECK_VALIDATION_ERRORS.MissingModel)
        startAttempt(probeId, fallback)
        tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Skipped, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
          insights: buildApiCheckAnalyticsInsights(requestApiType, trigger, {
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          }),
        })
        return fallback
      }

      startAttempt(probeId, undefined, options.cliRetry)

      const runId =
        options.runId ?? safeRandomUUID(`web-ai-api-check-${probeId}`)
      const run = session.beginProbe(
        probeId,
        runId,
        tracker,
        {
          apiType,
          baseUrl,
          apiKey,
          modelId,
        },
        { comparison: Boolean(options.cliRetry) },
      )
      const unsubscribe = subscribeGenerationProgress(runId, (progress) => {
        if (run.shouldIgnoreResult() || options.shouldIgnoreResult?.()) return
        setProbes((prev) =>
          prev.map((probe) =>
            probe.id === probeId && probe.isRunning
              ? { ...probe, progress }
              : probe,
          ),
        )
      })
      const acceptResult = (result: ApiVerificationProbeResult) => {
        if (run.shouldIgnoreResult() || options.shouldIgnoreResult?.()) {
          if (run.isCurrent()) {
            setProbes((prev) =>
              markProbeStopped(prev, probeId, verificationMode),
            )
          }
          return false
        }
        return updateProbeResult(probeId, result, run.acceptResult)
      }
      try {
        const response = await sendWebAiApiCheckMessage(
          WebAiApiCheckMessageTypes.RunProbe,
          {
            runId,
            baseUrl: trimmedBaseUrl,
            apiKey: trimmedApiKey,
            probeId,
            ...(options.cliRetry?.request ?? {
              apiType,
              mode: verificationMode,
              modelId: modelId.trim() || undefined,
              probePromptOverrides: getProbePromptOverrides?.(),
              ...getVerificationRequestProfileOptions(
                requestProfile,
                requestProfileEnhanced,
              ),
            }),
          },
        )

        if (response.success && response.result) {
          const result =
            response.result as ApiCheckProbeResultWithAnalyticsCategory
          if (!acceptResult(result)) return null
          const analyticsResult = getProbeAnalyticsResult(result)
          tracker?.complete(analyticsResult, {
            ...(analyticsResult === PRODUCT_ANALYTICS_RESULTS.Failure
              ? {
                  errorCategory:
                    resolveProductAnalyticsErrorCategoryFromProbeResult(result),
                }
              : {}),
            insights: buildApiCheckAnalyticsInsights(requestApiType, trigger, {
              mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
            }),
          })
          return result
        }

        const failedResponse = response.success ? undefined : response
        const message = failedResponse?.error

        const fallback = buildFailedProbeResult(
          requestApiType,
          trimmedBaseUrl,
          probeId,
          requestMode,
          failedResponse?.errorCategory,
          message,
        )

        if (!acceptResult(fallback)) return null
        tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory:
            failedResponse?.errorCategory ??
            PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          insights: buildApiCheckAnalyticsInsights(requestApiType, trigger, {
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          }),
        })
        return fallback
      } catch (error) {
        const errorCategory =
          resolveProductAnalyticsErrorCategoryFromError(error)
        const fallback = buildFailedProbeResult(
          requestApiType,
          trimmedBaseUrl,
          probeId,
          requestMode,
          errorCategory,
        )

        if (!acceptResult(fallback)) return null
        tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory,
          insights: buildApiCheckAnalyticsInsights(requestApiType, trigger, {
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          }),
        })
        return fallback
      } finally {
        unsubscribe()
        run.finish()
      }
    },
    [
      apiKey,
      apiType,
      baseUrl,
      modelId,
      probeDefinitions,
      recordBaseUrlHistory,
      setValidationError,
      trigger,
      startAttempt,
      updateProbeResult,
      getProbePromptOverrides,
      session,
      verificationMode,
      requestProfile,
      requestProfileEnhanced,
    ],
  )

  const stopProbe = useCallback(
    (probeId: ApiVerificationProbeId) => {
      if (
        !session.stopProbe(probeId, {
          insights: buildApiCheckAnalyticsInsights(apiType, trigger, {
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
            failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.CancelledByUser,
          }),
        })
      )
        return

      setProbes((prev) => markProbeStopped(prev, probeId, verificationMode))
    },
    [apiType, trigger, session, verificationMode],
  )

  const stopRunAll = useCallback(() => {
    if (!session.stopBatch()) return
    setIsStoppingRunAll(true)
    setTestStopPhase(API_CHECK_TEST_STOP_PHASES.Stopping)
  }, [session])

  const runAll = useCallback(
    () =>
      runApiCheckProbeBatch({
        apiKey,
        apiType,
        baseUrl,
        modelId,
        probeDefinitions,
        recordBaseUrlHistory,
        runProbe,
        concurrency: concurrency.value,
        setValidationError,
        trigger,
        verificationMode,
        session,
        recordMissingModel: startAttempt,
        onProgress: setBatchCompleted,
        onStart: () => {
          setBatchCompleted(0)
          setIsStoppingRunAll(false)
          setTestStopPhase(null)
          setBatchTotal(probeDefinitions.length)
        },
        onStopped: () => setTestStopPhase(API_CHECK_TEST_STOP_PHASES.Stopped),
        onFinish: () => {
          setBatchTotal(0)
          setIsStoppingRunAll(false)
        },
      }),
    [
      apiKey,
      apiType,
      baseUrl,
      modelId,
      probeDefinitions,
      recordBaseUrlHistory,
      runProbe,
      startAttempt,
      concurrency.value,
      setValidationError,
      trigger,
      verificationMode,
      session,
    ],
  )

  return {
    concurrency,
    modelModality,
    probes,
    // Closing considers hidden rows too. Rendering and history remain target-scoped.
    draftProbes: probeStates,
    isRunningAll,
    batchCompleted,
    batchTotal,
    isStoppingRunAll,
    testStoppedMessage,
    hasAnyResult,
    // Local validation and stopped results exist only in the row state.
    hasSessionResult:
      session.hasAcceptedResult() ||
      probeStates.some((probe) => probe.result !== null),
    isAnyProbeRunning,
    getCurrentVerificationResultsSnapshot,
    resetProbeState,
    runProbe: (probeId: ApiVerificationProbeId, cliRetry?: CliRetry) => {
      void runProbe(probeId, { cliRetry })
    },
    stopProbe,
    stopRunningProbes: () => runningProbeIds.forEach(stopProbe),
    runAll: () => {
      void runAll()
    },
    stopRunAll,
  }
}
