import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { pendingCatalogClear } from "~/features/Verification/api/catalogHistoryClears"
import type { CliRetry } from "~/features/Verification/api/cliRetry"
import { executeDialogProbe } from "~/features/Verification/api/probeExecution"
import {
  buildProbeState,
  createIdleProbe,
  projectAccountProbes,
  withUnfinishedProbesStopped,
} from "~/features/Verification/api/probeState"
import type { VerifyApiDialogProps } from "~/features/Verification/api/types"
import { useAccountVerificationRuntimeKeys } from "~/features/Verification/api/useAccountVerificationRuntimeKeys"
import { useCliEnhancement } from "~/features/Verification/api/useCliEnhancement"
import { MASKED_CONTEXT_HISTORY_REQUEST } from "~/features/Verification/api/useContextCapacity"
import { useVerificationDialogState } from "~/features/Verification/api/useVerificationDialogState"
import { useVerificationModelSwitch } from "~/features/Verification/api/useVerificationModelSwitch"
import { useVerificationTools } from "~/features/Verification/api/useVerificationTools"
import { type VerificationToolRequestParams } from "~/features/Verification/api/verificationToolRequestTypes"
import {
  filterVerificationRedactions as filterRedactions,
  isVerificationAbortError,
} from "~/features/Verification/verificationDialogUtils"
import { useModelMetadataLookup } from "~/hooks/verification/useModelMetadataLookup"
import { useVerificationConcurrency } from "~/hooks/verification/useVerificationConcurrency"
import { useVerificationRunLifecycle } from "~/hooks/verification/useVerificationRunLifecycle"
import { resolveAccountKeyForUserCommand } from "~/services/accounts/keys/accountKeyCommands"
import {
  collectAccountRuntimeKeySecrets,
  formatAccountRuntimeKeySecretForSite,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import {
  resolveProductAnalyticsErrorCategoryFromError,
  startProductAnalyticsAction,
} from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FAILURE_STAGES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { resolveProductAnalyticsErrorCategoryFromProbeResult } from "~/services/productAnalytics/facts/verification"
import type {
  ApiVerificationApiType,
  ApiVerificationMode,
  ApiVerificationProbeId,
  ApiVerificationProbeResult,
  ApiVerificationRequestProfile,
  ModelProbeScope,
} from "~/services/verification/aiApiVerification"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
  getVerificationRequestProfileApiType,
  MODEL_TEST_MODALITIES,
  MODELS_ONLY,
  pickDefaultVerificationModelId,
  resolveModelTestModality,
  resolveVerificationApiType,
} from "~/services/verification/aiApiVerification"
import { readModelsProbeOutput } from "~/services/verification/aiApiVerification/modelsProbeOutput"
import { getVerificationRequestProfileOptions } from "~/services/verification/aiApiVerification/requestProfiles"
import { API_VERIFICATION_REQUEST_PROFILES } from "~/services/verification/aiApiVerification/types"
import { VERIFICATION_CONCURRENCY_KINDS } from "~/services/verification/concurrency"
import {
  runApiVerificationProbe,
  runContextCapacity,
  runIdentityProbe,
  runPelicanTest,
  runQuestionAnswerTest,
} from "~/services/verification/lazyRunners"
import {
  createAccountModelVerificationHistoryTarget,
  serializeVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"
import { createLogger } from "~/utils/core/logger"

/**
 * Unified logger scoped to the API verification dialog.
 */
const logger = createLogger("VerifyApiDialog")

/** Recognize media probes that cannot simulate a text client. */
function isMedia(modality: ModelProbeScope) {
  return (
    modality === MODEL_TEST_MODALITIES.Image ||
    modality === MODEL_TEST_MODALITIES.Video
  )
}

/**
 * Owns runtime-key preparation and verification runs while reusing history state.
 */
export function useVerifyApiDialogViewModel({
  isOpen,
  account,
  initialModelId,
  initialRequestProfile,
  initialSupportedEndpointTypes,
  initialModelsOnly,
  modelCatalog,
  modelEnableGroups,
}: Pick<
  VerifyApiDialogProps,
  | "isOpen"
  | "account"
  | "initialRequestProfile"
  | "initialModelId"
  | "initialSupportedEndpointTypes"
  | "initialModelsOnly"
  | "modelCatalog"
  | "modelEnableGroups"
>) {
  const { t } = useTranslation("aiApiVerification")
  const {
    isRunning,
    isStopped,
    isCurrent,
    captureContext,
    runSuite,
    runProbe: runProbeTask,
    runProbes,
    stopSuite: stopRun,
    stopProbe,
    reset,
  } = useVerificationRunLifecycle()
  const concurrency = useVerificationConcurrency(
    VERIFICATION_CONCURRENCY_KINDS.Routine,
  )
  const openingModelId = initialModelId?.trim()
  const findCatalogModel = (id: string) =>
    modelCatalog?.find((model) => model.model_name === id)
  const openingModel = findCatalogModel(openingModelId ?? "")
  const hasCatalog = modelCatalog !== undefined
  /** Prefer the catalog capability and infer media only for unlisted IDs. */
  function requiresDefaultProfile(id: string, row = findCatalogModel(id)) {
    if (row) return row.verification?.supportsCliVerification === false
    return (
      hasCatalog &&
      Boolean(id) &&
      isMedia(resolveModelTestModality({ modelId: id }))
    )
  }
  const openingRequiresDefault =
    initialModelsOnly ||
    requiresDefaultProfile(openingModelId ?? "", openingModel)
  const openingProfile = openingRequiresDefault
    ? API_VERIFICATION_REQUEST_PROFILES.Default
    : (initialRequestProfile ?? API_VERIFICATION_REQUEST_PROFILES.Default)

  /** Prefer the requested client protocol, then the opening catalog row. */
  function resolveInitialApiType() {
    return (
      getVerificationRequestProfileApiType(openingProfile) ||
      ((openingRequiresDefault || openingModel?.verification?.modelsOnly) &&
        API_TYPES.OPENAI_COMPATIBLE) ||
      resolveVerificationApiType({
        modelId: openingModelId ?? "",
        supportedEndpointTypes:
          openingModel?.supported_endpoint_types ??
          initialSupportedEndpointTypes,
      })
    )
  }
  // A placeholder protocol would invalidate the opening history read on mount.
  const [apiType, setApiType] = useState(resolveInitialApiType)
  const [modelId, setModelId] = useState<string>(openingModelId ?? "")
  const [modelsProbeKeyId, setModelsProbeKeyId] = useState<string>()
  const [verificationMode, setVerificationMode] = useState<ApiVerificationMode>(
    API_VERIFICATION_MODES.Streaming,
  )
  const [showRequestProfileHint, setShowRequestProfileHint] = useState(false)
  const [selectedRequestProfile, setRequestProfile] =
    useState<ApiVerificationRequestProfile>(
      API_VERIFICATION_REQUEST_PROFILES.Default,
    )
  const requestedModelId =
    modelId.trim() || (modelCatalog ? "" : (openingModelId ?? ""))
  const isInitialModel = requestedModelId === openingModelId
  const catalogModel = isInitialModel
    ? openingModel
    : findCatalogModel(requestedModelId)
  const {
    isLoadingRuntimeKeys,
    runtimeKeysLoadFailed,
    accountRuntimeKeys,
    selectedRuntimeKeyId,
    setSelectedRuntimeKeyId,
    selectedRuntimeKey,
    compatibleRuntimeKeyIds,
    selectedRuntimeKeyIsCompatible,
    runtimeKeyCompatibilityHint,
    tokenModelHint,
    loadRuntimeKeys,
    resetRuntimeKeys,
  } = useAccountVerificationRuntimeKeys({
    account,
    requestedModelId,
    modelEnableGroups:
      !modelCatalog || isInitialModel
        ? modelEnableGroups
        : catalogModel?.enable_groups.length
          ? catalogModel.enable_groups
          : undefined,
    captureContext,
  })

  // Clearing the field without a key hint disables model-dependent probes.
  // For eligible requests the original target still takes precedence over hints.
  const hasProbeModel = Boolean(modelId.trim() || tokenModelHint)
  const effectiveModelId = requestedModelId || tokenModelHint?.trim()
  const selection = { apiType, selectedRuntimeKeyId, effectiveModelId }
  const activeSelection = useRef(selection)
  activeSelection.current = selection

  const metadataLookup = useModelMetadataLookup(isOpen && !isRunning, () =>
    probesRef.current.some((probe) => probe.isRunning),
  )
  const activeModelId =
    requestedModelId || (modelCatalog && tokenModelHint) || ""
  const activeModel = requestedModelId
    ? catalogModel
    : findCatalogModel(activeModelId)
  const modelModality: ModelProbeScope = useMemo(() => {
    if (
      activeModel?.verification?.modelsOnly ||
      (initialModelsOnly && isInitialModel)
    )
      return MODELS_ONLY
    const modality = resolveModelTestModality(
      {
        modelId: activeModelId,
        supportedEndpointTypes:
          activeModel?.supported_endpoint_types ??
          (isInitialModel ? initialSupportedEndpointTypes : undefined),
      },
      metadataLookup,
    )
    // The APIONE catalog's video endpoint has no compatible generation probe,
    // including when the key advertises an ID absent from the public square.
    return hasCatalog && modality === MODEL_TEST_MODALITIES.Video
      ? MODELS_ONLY
      : modality
  }, [
    hasCatalog,
    activeModelId,
    activeModel,
    isInitialModel,
    initialSupportedEndpointTypes,
    initialModelsOnly,
    metadataLookup,
  ])
  // Catalog updates and automatic model discovery can bypass manual selection.
  const supportsRequestProfile =
    modelModality !== MODELS_ONLY &&
    !(hasCatalog && !activeModel && isMedia(modelModality)) &&
    activeModel?.verification?.supportsCliVerification !== false
  const requestProfile = supportsRequestProfile
    ? selectedRequestProfile
    : API_VERIFICATION_REQUEST_PROFILES.Default
  const { requestProfileEnhanced, setRequestProfileEnhanced } =
    useCliEnhancement(requestProfile)
  const historyModelId =
    modelModality === MODELS_ONLY
      ? undefined
      : modelCatalog
        ? activeModelId
        : openingModelId && effectiveModelId
  const historyTarget = useMemo(() => {
    return historyModelId
      ? createAccountModelVerificationHistoryTarget(account.id, historyModelId)
      : null
  }, [account.id, historyModelId])
  const {
    isClearingHistory,
    isRecoveringHistory,
    currentInventory,
    probes: storedProbes,
    setProbes: replaceProbes,
    probesRef,
    persistedSummary: saved,
    resetRequestResults,
    setPersistedSummary: applyPersistedSummary,
    persistCurrentResults,
    clearVerificationHistory,
    loadVerificationHistory,
  } = useVerificationDialogState(historyTarget, modelModality, {
    apiType,
    isOpen,
    separateInventory: hasCatalog,
    editableModel: !hasCatalog,
  })

  const probeTargetKey = JSON.stringify([
    account.id,
    selectedRuntimeKeyId,
    selectedRuntimeKey?.baseUrl,
    effectiveModelId,
  ])

  const persistedSummary =
    saved?.apiType === apiType &&
    historyTarget &&
    saved.targetKey === serializeVerificationHistoryTarget(historyTarget)
      ? saved
      : null
  const probes = projectAccountProbes({
    storedProbes,
    rows: hasCatalog
      ? storedProbes
      : buildProbeState(apiType, persistedSummary, modelModality),
    probeTargetKey,
    effectiveModelId,
    modelsProbeKeyId,
    selectedRuntimeKeyId,
  })
  const isAnyProbeRunning = probes.some((p) => p.isRunning)

  /** Resolves the same credentials the probe suite would use for one action. */
  const resolveToolRequest = useCallback(
    async (
      signal: AbortSignal,
    ): Promise<VerificationToolRequestParams | null> => {
      if (!selectedRuntimeKey || !selectedRuntimeKeyIsCompatible) return null

      const resolvedRuntimeKey = await resolveAccountKeyForUserCommand(
        account,
        selectedRuntimeKey,
        {
          abortSignal: signal,
        },
      )
      const requestedQualityModelId =
        requestedModelId ||
        pickDefaultVerificationModelId(
          resolvedRuntimeKey.modelAccess.suggestedModelIds,
        ) ||
        ""
      if (!requestedQualityModelId) return null

      return {
        baseUrl: resolvedRuntimeKey.baseUrl,
        apiKey: resolvedRuntimeKey.secret,
        apiType,
        modelId: requestedQualityModelId,
        mode: verificationMode,
        requestProfile,
        requestProfileEnhanced,
        secrets: filterRedactions([
          account.token,
          account.cookieAuthSessionCookie,
          ...collectAccountRuntimeKeySecrets([
            selectedRuntimeKey,
            resolvedRuntimeKey,
          ]),
        ]),
      }
    },
    [
      account,
      apiType,
      requestProfile,
      requestProfileEnhanced,
      requestedModelId,
      selectedRuntimeKey,
      selectedRuntimeKeyIsCompatible,
      verificationMode,
    ],
  )

  const tools = useVerificationTools({
    isClearingHistory,
    runPelicanRequest: runPelicanTest,
    runContextCapacityRequest: runContextCapacity,
    runIdentityRequest: runIdentityProbe,
    runQuestionAnswerRequest: runQuestionAnswerTest,
    modelId: effectiveModelId || "",
    enableContextCapacity: isOpen,
    contextCapacityKey: JSON.stringify([
      isOpen,
      selectedRuntimeKeyId,
      selectedRuntimeKey?.baseUrl,
      selectedRuntimeKey?.secret,
      selectedRuntimeKey?.keyMask,
      selectedRuntimeKey?.createdAt,
      selectedRuntimeKey?.siteType,
      selectedRuntimeKeyIsCompatible,
      tokenModelHint,
      account.baseUrl,
      account.token,
      account.cookieAuthSessionCookie,
      requestedModelId,
      apiType,
      verificationMode,
      requestProfile,
      requestProfileEnhanced,
    ]),
    historyTarget: effectiveModelId
      ? createAccountModelVerificationHistoryTarget(
          account.id,
          effectiveModelId,
        )
      : null,
    historyApiType: apiType,
    resolveRequest: resolveToolRequest,
    // History may use an already available secret; opening the dialog must not
    // fetch a hidden credential just to restore a capacity observation.
    resolveContextHistoryRequest: async () => {
      const clearing = historyTarget && pendingCatalogClear(historyTarget)
      if (clearing) await clearing
      if (
        !selectedRuntimeKey ||
        !selectedRuntimeKeyIsCompatible ||
        !effectiveModelId
      )
        return null
      if (!hasUsableApiTokenKey(selectedRuntimeKey.secret))
        return MASKED_CONTEXT_HISTORY_REQUEST
      return {
        baseUrl: selectedRuntimeKey.baseUrl,
        apiKey: formatAccountRuntimeKeySecretForSite(selectedRuntimeKey).secret,
        apiType,
        modelId: effectiveModelId,
        mode: verificationMode,
        requestProfile,
        requestProfileEnhanced,
        secrets: [],
      }
    },
    isSupported: modelModality === MODEL_TEST_MODALITIES.Text,
    isBlocked:
      isLoadingRuntimeKeys ||
      !selectedRuntimeKey ||
      !selectedRuntimeKeyIsCompatible ||
      !effectiveModelId,
  })

  const currentTools = useRef({ historyTarget, tools })
  currentTools.current = { historyTarget, tools }

  const hasAnyResult = probes.some((p) => p.result !== null)
  const { modelSwitch, recordSwitch, resetModelSwitch } =
    useVerificationModelSwitch(
      apiType,
      modelId,
      hasAnyResult,
      requestProfileEnhanced,
    )
  const canClose = !isRunning && !isAnyProbeRunning && !tools.isRunning
  const canChangeRequestProfile = canClose && supportsRequestProfile
  // Catalog target changes rebuild the probe list, including any in-flight row.
  const targetLocked = hasCatalog && !canClose

  const resetMediaProfile = useCallback(() => {
    setApiType(API_TYPES.OPENAI_COMPATIBLE)
    // Ordinary requests already disable enhancement. Keep the user's CLI choice.
    setRequestProfile(API_VERIFICATION_REQUEST_PROFILES.Default)
    setShowRequestProfileHint(false)
  }, [])

  // A key hint can become the effective model without changing the input.
  useEffect(() => {
    if (
      hasCatalog &&
      !requestedModelId &&
      activeModelId &&
      !supportsRequestProfile
    ) {
      resetMediaProfile()
    }
  }, [
    hasCatalog,
    requestedModelId,
    activeModelId,
    supportsRequestProfile,
    resetMediaProfile,
  ])

  /** Apply the same media protocol to manual choices and discovered defaults. */
  function selectModel(value: string) {
    const nextId = value.trim()
    if (nextId !== requestedModelId && requiresDefaultProfile(nextId)) {
      resetMediaProfile()
    }
    setModelId(value)
  }

  const analyticsContext = {
    featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
    actionId: PRODUCT_ANALYTICS_ACTION_IDS.VerifyModelApi,
    surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListRowActions,
    entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
  } as const

  const runProbe = async (
    probeId: ApiVerificationProbeId,
    abortSignal?: AbortSignal,
    cliRetry?: CliRetry,
    suite = false,
  ) => {
    if (isStopped(abortSignal)) return null
    if (!selectedRuntimeKey || !selectedRuntimeKeyIsCompatible) return null
    if (probeId === API_VERIFICATION_PROBE_IDS.Models) {
      setModelsProbeKeyId(selectedRuntimeKey.id)
    }
    let resolvedRuntimeKey = selectedRuntimeKey
    const requestMode = cliRetry?.request.mode ?? verificationMode
    let executedMode: ApiVerificationMode | undefined
    const inventoryOnly =
      hasCatalog && probeId === API_VERIFICATION_PROBE_IDS.Models
    const { result } = await executeDialogProbe({
      probeId,
      targetKey: probeTargetKey,
      targetModelId: effectiveModelId,
      cliRetry,
      mode: requestMode,
      signal: abortSignal,
      isStopped: () => isStopped(abortSignal),
      isCurrent: () =>
        activeSelection.current.apiType === apiType && isCurrent(abortSignal),
      isAbortFailure: (error) => isVerificationAbortError(error, abortSignal),
      stoppedMode: () => executedMode,
      readProbes: () => probesRef.current,
      replaceProbes: (next) =>
        replaceProbes(next, hasCatalog && !inventoryOnly),
      execute: async (onProgress) => {
        resolvedRuntimeKey = await resolveAccountKeyForUserCommand(
          account,
          selectedRuntimeKey,
          {
            abortSignal,
          },
        )
        if (isStopped(abortSignal))
          throw new DOMException("Aborted", "AbortError")
        executedMode = requestMode
        return runApiVerificationProbe({
          ...getVerificationRequestProfileOptions(
            requestProfile,
            requestProfileEnhanced,
          ),
          baseUrl: resolvedRuntimeKey.baseUrl,
          apiKey: resolvedRuntimeKey.secret,
          apiType,
          mode: executedMode,
          modelId: requestedModelId || undefined,
          fallbackModelId: pickDefaultVerificationModelId(
            resolvedRuntimeKey.modelAccess.suggestedModelIds,
          ),
          probeId,
          probePromptOverrides: tools.promptDraft,
          ...cliRetry?.request,
          onProgress,
          abortSignal,
        })
      },
      acceptResult: async (nextProbes, result) => {
        if (cliRetry) return
        const current = activeSelection.current
        let selected = effectiveModelId
        if (
          current.selectedRuntimeKeyId === selectedRuntimeKey.id &&
          result.id === API_VERIFICATION_PROBE_IDS.Models &&
          result.status === API_VERIFICATION_PROBE_STATUSES.Pass
        ) {
          // Catalog requests are independent of the model typed while they run.
          selected = suite ? effectiveModelId : current.effectiveModelId
          if (!selected) {
            const { models } = readModelsProbeOutput(result.output)
            selected = pickDefaultVerificationModelId(
              models.map(({ id }) => id),
            )
            if (selected) selectModel(selected)
          }
        }
        // A key inventory read must not refresh a prior model verdict or its latency.
        if (inventoryOnly) return
        return persistCurrentResults(
          apiType,
          modelCatalog
            ? nextProbes.filter((p) => p.definition.requiresModelId)
            : nextProbes,
          selected,
          historyTarget && selected !== effectiveModelId && selected
            ? createAccountModelVerificationHistoryTarget(account.id, selected)
            : historyTarget,
          suite && !hasCatalog ? undefined : result.id,
        )
      },
      failure: {
        secrets: () =>
          filterRedactions([
            account.token,
            account.cookieAuthSessionCookie,
            ...collectAccountRuntimeKeySecrets([
              selectedRuntimeKey,
              resolvedRuntimeKey,
            ]),
          ]),
        summary: t("verifyDialog.errors.unexpected"),
        report: (message) => logger.error("Probe failed", { probeId, message }),
      },
    })
    return result
  }

  const clearHistory = async () => {
    if (!historyTarget || isClearingHistory || isRecoveringHistory) return
    await clearVerificationHistory(apiType)
    const latest = currentTools.current
    if (
      latest.historyTarget?.accountId !== historyTarget.accountId ||
      latest.historyTarget.modelId !== historyTarget.modelId
    )
      return
    const owner = hasCatalog ? latest.tools : tools
    owner.clearPelicanHistory?.()
    owner.clearContextCapacityHistory?.(historyTarget)
  }

  // The suite can always run the models probe without a model id.
  const canRunAll = !!selectedRuntimeKey && selectedRuntimeKeyIsCompatible

  const runAll = async () => {
    if (!canRunAll) return

    return runSuite(async (signal) => {
      const tracker = startProductAnalyticsAction(analyticsContext)
      let successCount = 0
      let failureCount = 0
      let hasExecutedProbe = false
      let failedProbeResult: ApiVerificationProbeResult | undefined
      replaceProbes(
        buildProbeState(apiType, null, modelModality).map((row) => ({
          ...row,
          targetKey: probeTargetKey,
          targetModelId: effectiveModelId,
        })),
      )
      try {
        await runProbes(
          apiType,
          async (probe) => {
            if (probe.requiresModelId && !hasProbeModel) return

            const result = await runProbe(probe.id, signal, undefined, true)
            if (!result) return
            if (result.status === API_VERIFICATION_PROBE_STATUSES.Pass) {
              hasExecutedProbe = true
              successCount += 1
            } else if (result.status === API_VERIFICATION_PROBE_STATUSES.Fail) {
              hasExecutedProbe = true
              failureCount += 1
              failedProbeResult ??= result
            }
          },
          signal,
          modelModality,
          concurrency.value,
        )
        if (isStopped(signal)) {
          if (isCurrent(signal))
            replaceProbes(withUnfinishedProbesStopped(probesRef.current))
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Cancelled, {
            insights: {
              successCount,
              failureCount,
            },
          })
          return
        }

        const completionResult =
          failureCount > 0
            ? PRODUCT_ANALYTICS_RESULTS.Failure
            : hasExecutedProbe
              ? PRODUCT_ANALYTICS_RESULTS.Success
              : PRODUCT_ANALYTICS_RESULTS.Skipped
        tracker.complete(completionResult, {
          ...(completionResult === PRODUCT_ANALYTICS_RESULTS.Failure
            ? {
                errorCategory:
                  resolveProductAnalyticsErrorCategoryFromProbeResult(
                    failedProbeResult,
                  ),
              }
            : {}),
          insights: {
            failureStage:
              completionResult === PRODUCT_ANALYTICS_RESULTS.Failure
                ? PRODUCT_ANALYTICS_FAILURE_STAGES.Execute
                : undefined,
            successCount,
            failureCount,
          },
        })
      } catch (error) {
        if (isCurrent(signal))
          replaceProbes(withUnfinishedProbesStopped(probesRef.current))
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: resolveProductAnalyticsErrorCategoryFromError(error),
          insights: {
            failureStage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
            successCount,
            failureCount,
          },
        })
      }
    })
  }

  useEffect(() => {
    reset()
    resetModelSwitch()
    if (!isOpen) return

    resetRuntimeKeys()
    setModelId(openingModelId ?? "")
    setVerificationMode(API_VERIFICATION_MODES.Streaming)
    setRequestProfileEnhanced(undefined)
    setRequestProfile(openingProfile)
    setShowRequestProfileHint(
      openingProfile !== API_VERIFICATION_REQUEST_PROFILES.Default,
    )
    applyPersistedSummary(null)

    const initialApiType = resolveInitialApiType()

    setApiType(initialApiType)
    replaceProbes(buildProbeState(initialApiType, null, modelModality))

    void loadRuntimeKeys()

    return () => {
      reset()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    account.id,
    initialModelId,
    initialRequestProfile,
    initialSupportedEndpointTypes,
    initialModelsOnly,
    isOpen,
  ])

  // A key reload can change the selection without a user event. Drop only the
  // old key's inventory, including when both models have no history target.
  useEffect(() => {
    const inventory = currentInventory()
    if (!inventory?.result) return
    replaceProbes(
      probesRef.current.map((probe) =>
        probe === inventory ? createIdleProbe(probe.definition) : probe,
      ),
      false,
    )
  }, [
    currentInventory,
    selectedRuntimeKeyId,
    selectedRuntimeKey?.baseUrl,
    probesRef,
    replaceProbes,
  ])

  // Changing the model must not reset the chosen key, the input or the whole dialog.
  useEffect(() => {
    if (!isOpen) return
    // A quick switch back can reuse the last matching summary until the read settles.
    if (hasCatalog || !historyTarget) applyPersistedSummary(null)
    if (hasCatalog)
      replaceProbes(
        buildProbeState(apiType, null, modelModality, currentInventory()),
      )
    let cancelled = false
    if (historyTarget)
      void loadVerificationHistory({
        apiType,
        isCancelled: () => cancelled,
        onResolvedModelId:
          !hasCatalog && historyModelId === openingModelId
            ? (resolved) => setModelId((current) => current.trim() || resolved)
            : undefined,
      })
    return () => {
      cancelled = true
    }
    // Protocol changes and manual request settings have their own reset paths.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, historyTarget, hasCatalog])

  const runSingleProbe = (
    probeId: ApiVerificationProbeId,
    cliRetry?: CliRetry,
  ) => {
    if (
      hasCatalog &&
      modelModality === MODELS_ONLY &&
      probeId !== API_VERIFICATION_PROBE_IDS.Models
    )
      return
    if (
      !hasProbeModel &&
      probes.some(
        ({ definition }) =>
          definition.id === probeId && definition.requiresModelId,
      )
    )
      return
    void runProbeTask(probeId, (signal) => runProbe(probeId, signal, cliRetry))
  }

  return {
    concurrency,
    isRunning,
    isLoadingRuntimeKeys,
    runtimeKeysLoadFailed,
    reloadRuntimeKeys: loadRuntimeKeys,
    accountRuntimeKeys,
    modelsProbeKeyId,
    hasProbeModel,
    selectedRuntimeKeyId,
    targetLocked,
    setSelectedRuntimeKeyId: (value: string) => {
      if (!targetLocked) setSelectedRuntimeKeyId(value)
    },
    apiType,
    modelSwitch,
    setApiType: (next: ApiVerificationApiType) => {
      recordSwitch(next)
      setShowRequestProfileHint(false)
      setApiType(next)
    },
    requestProfile,
    supportsRequestProfile,
    canChangeRequestProfile,
    showRequestProfileHint: supportsRequestProfile && showRequestProfileHint,
    requestProfileEnhanced,
    setRequestProfileEnhanced: (value: boolean) => {
      if (!canChangeRequestProfile) return
      setRequestProfileEnhanced(value)
      resetRequestResults(apiType)
    },
    setRequestProfile: (next: ApiVerificationRequestProfile) => {
      if (!canChangeRequestProfile) return
      setShowRequestProfileHint(false)
      const nextApiType = getVerificationRequestProfileApiType(next) ?? apiType
      recordSwitch(nextApiType, next)
      setApiType(nextApiType)
      setRequestProfile(next)
      resetRequestResults(nextApiType)
    },
    modelId,
    setModelId: (value: string) => {
      if (!targetLocked) selectModel(value)
    },
    verificationMode,
    setVerificationMode,
    historyTarget,
    probeTargetKey,
    // The catalog keeps raw rollback state across key changes. Only render
    // projected rows so a restored result cannot masquerade as another key's.
    probes: hasCatalog ? storedProbes : probes,
    visibleProbes: probes,
    persistedSummary,
    selectedRuntimeKey,
    compatibleRuntimeKeyIds,
    selectedRuntimeKeyIsCompatible,
    runtimeKeyCompatibilityHint,
    tokenModelHint,
    canClose,
    isClearingHistory: isClearingHistory || isRecoveringHistory,
    hasAnyResult,
    clearHistory,
    canRunAll,
    runAll,
    stopRun,
    stopProbe,
    runSingleProbe,
    modelModality,
    tools,
  }
}
