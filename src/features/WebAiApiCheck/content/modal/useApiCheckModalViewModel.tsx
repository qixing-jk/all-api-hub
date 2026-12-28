import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { useVerificationModelSwitch } from "~/features/Verification/api/useVerificationModelSwitch"
import { useVerificationTools } from "~/features/Verification/api/useVerificationTools"
import { type VerificationToolRequestParams } from "~/features/Verification/api/verificationToolRequestTypes"
import {
  API_CHECK_MODAL_CLOSE_REASONS,
  API_CHECK_OPEN_MODAL_EVENT,
  dispatchApiCheckModalClosed,
  dispatchApiCheckModalHostReady,
  type ApiCheckOpenModalDetail,
} from "~/features/WebAiApiCheck/content/events"
import { useApiCheckBaseUrlHistory } from "~/features/WebAiApiCheck/content/history/useApiCheckBaseUrlHistory"
import {
  contentApiCheckAnalyticsScope,
  getApiCheckActionSourceKind,
  getApiCheckSourceKind,
} from "~/features/WebAiApiCheck/content/modal/apiCheckModalAnalytics"
import { API_CHECK_VALIDATION_ERRORS } from "~/features/WebAiApiCheck/content/modal/apiCheckModalTypes"
import type { ApiCheckValidationError } from "~/features/WebAiApiCheck/content/modal/apiCheckModalTypes"
import { useApiCheckModalShell } from "~/features/WebAiApiCheck/content/modal/useApiCheckModalShell"
import { useApiCheckModelDiscovery } from "~/features/WebAiApiCheck/content/models/useApiCheckModelDiscovery"
import { getApiCheckProbeContextKey } from "~/features/WebAiApiCheck/content/probes/apiCheckProbeSession"
import {
  contextHistoryInBackground,
  discardContextCheckpointsInBackground,
} from "~/features/WebAiApiCheck/content/probes/contextHistoryInBackground"
import { useApiCheckProbeRunner } from "~/features/WebAiApiCheck/content/probes/useApiCheckProbeRunner"
import { normalizeApiCheckSourceUrl } from "~/features/WebAiApiCheck/content/profiles/apiCheckSourceUrl"
import { useApiCheckProfileSaveWorkflow } from "~/features/WebAiApiCheck/content/profiles/useApiCheckProfileSaveWorkflow"
import { useApiCheckTags } from "~/features/WebAiApiCheck/content/profiles/useApiCheckTags"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  getVerificationRequestProfileApiType,
  MODEL_TEST_MODALITIES,
  type ApiVerificationApiType,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
  type ApiVerificationProbePromptOverrides,
  type ApiVerificationProbeResult,
  type ApiVerificationRequestProfile,
} from "~/services/verification/aiApiVerification"
import { API_VERIFICATION_REQUEST_PROFILES } from "~/services/verification/aiApiVerification/types"
import { extractApiCheckCredentialsFromText } from "~/services/verification/webAiApiCheck/extractCredentials"
import { runIdentityInBackground } from "~/services/verification/webAiApiCheck/identityClient"
import {
  discardNeedleCheckpointsInBackground,
  loadNeedleCounterInBackground,
  needleHistoryInBackground,
  runNeedleInBackground,
} from "~/services/verification/webAiApiCheck/needleClient"
import { runPelicanInBackground } from "~/services/verification/webAiApiCheck/pelicanClient"
import { runQuestionAnswerInBackground } from "~/services/verification/webAiApiCheck/questionAnswerClient"

import { runContextCapacityInBackground } from "../probes/runContextCapacityInBackground"

/**
 * Builds the state and action contract for the content API check modal UI.
 */
export function useApiCheckModalViewModel() {
  const { t, i18n } = useTranslation([
    "webAiApiCheck",
    "common",
    "aiApiVerification",
  ])

  const [isOpen, setIsOpen] = useState(false)
  const [trigger, setTrigger] =
    useState<ApiCheckOpenModalDetail["trigger"]>("contextMenu")
  const [pageUrl, setPageUrl] = useState("")

  const [sourceText, setSourceText] = useState("")
  const [baseUrl, setBaseUrl] = useState("")
  const [apiKey, setApiKey] = useState("")
  const [extractionMetadata, setExtractionMetadata] =
    useState<ApiCheckOpenModalDetail["extraction"]>(undefined)
  const [apiKeyCleanupPatterns, setApiKeyCleanupPatterns] = useState<string[]>(
    [],
  )
  const [apiKeyVisible, setApiKeyVisible] = useState(true)
  const [selectedApiType, setSelectedApiType] =
    useState<ApiVerificationApiType>(API_TYPES.OPENAI_COMPATIBLE)
  // The host stays mounted between openings. Keep one-click recovery
  // separate from the user's last manually selected API type.
  const [responsesTarget, setResponsesTarget] = useState<string | null>(null)
  const apiType = responsesTarget ? API_TYPES.OPENAI : selectedApiType
  const setApiType = (next: ApiVerificationApiType) => {
    setResponsesTarget(null)
    setSelectedApiType(next)
  }
  const [verificationMode, setVerificationMode] = useState<ApiVerificationMode>(
    API_VERIFICATION_MODES.Streaming,
  )
  const [requestProfileEnhanced, setRequestProfileEnhanced] = useState(false)
  const [requestProfile, setRequestProfile] =
    useState<ApiVerificationRequestProfile>(
      API_VERIFICATION_REQUEST_PROFILES.Default,
    )
  const { tags, loadTags, createTag, renameTag } = useApiCheckTags()
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])
  const [notes, setNotes] = useState("")
  const [expiresAtInput, setExpiresAtInput] = useState("")
  const [sourceUrl, setSourceUrl] = useState("")
  const [isProfileOptionsOpen, setIsProfileOptionsOpen] = useState(false)

  const baseUrlValueRef = useRef("")

  const hasSignaledHostReadyRef = useRef(false)
  const skipNextSourceTextExtractionRef = useRef<string | null>(null)

  const [validationFailure, setValidationError] =
    useState<ApiCheckValidationError | null>(null)
  const validationError =
    validationFailure === API_CHECK_VALIDATION_ERRORS.MissingCredentials
      ? t("webAiApiCheck:modal.errors.missingBaseUrlOrKey")
      : validationFailure === API_CHECK_VALIDATION_ERRORS.MissingModel
        ? t("aiApiVerification:verifyDialog.requiresModelId")
        : null
  const prevApiTypeRef = useRef(apiType)

  const { popoverPortalContainer, refs: modalShellRefs } =
    useApiCheckModalShell(isOpen)

  const updateBaseUrl = useCallback((value: string) => {
    baseUrlValueRef.current = value
    setBaseUrl(value)
  }, [])

  const getCurrentBaseUrl = useCallback(() => baseUrlValueRef.current, [])

  const baseUrlHistory = useApiCheckBaseUrlHistory({
    apiType,
    pageUrl,
    updateBaseUrl,
    getCurrentBaseUrl,
  })

  const {
    baseUrlHistorySuggestions,
    isBaseUrlHistoryPickerOpen,
    historyConfirmationCount,
    setIsBaseUrlHistoryPickerOpen,
    resetBaseUrlHistorySuggestions,
    recordBaseUrlHistory,
    loadBaseUrlHistorySuggestions,
    removeBaseUrlHistory,
    selectBaseUrlHistory,
  } = baseUrlHistory

  const modelDiscovery = useApiCheckModelDiscovery({
    t,
    isOpen,
    // Chat and Responses share the model list. A temporary switch and
    // its expiry must both preserve the model the user picked.
    apiType: selectedApiType,
    baseUrl,
    apiKey,
    historyConfirmationCount,
    setValidationError,
    recordBaseUrlHistory,
  })

  const {
    modelId,
    setModelId,
    modelIds,
    isFetchingModels,
    fetchModelsError,
    fetchedModelCount,
    hasFetchedModels,
    modelListSupported,
    canFetchModels: canFetchModelsFromModelDiscovery,
    fetchModelsManually,
    resetModelList,
    resetAutoFetchMarker,
    clearHistoryPrefilledFetchKey,
    setHistoryPrefilledFetchKey,
  } = modelDiscovery

  const probeContextKey = getApiCheckProbeContextKey({
    apiType,
    baseUrl,
    apiKey,
    modelId,
  })
  // Discard the override before a new target can run or save a profile.
  if (responsesTarget && responsesTarget !== probeContextKey) {
    setResponsesTarget(null)
  }

  const probeRunner = useApiCheckProbeRunner({
    getProbePromptOverrides: (): ApiVerificationProbePromptOverrides =>
      verificationTools.promptDraft,
    t,
    apiType,
    verificationMode,
    requestProfile,
    requestProfileEnhanced,
    trigger,
    baseUrl,
    apiKey,
    modelId,
    setValidationError,
    recordBaseUrlHistory,
  })

  const {
    modelModality,
    probes,
    isRunningAll,
    isStoppingRunAll,
    testStoppedMessage,
    hasAnyResult,
    hasSessionResult,
    isAnyProbeRunning,
    resetProbeState,
    runProbe,
    stopProbe,
    runAll,
    stopRunAll,
    getCurrentVerificationResultsSnapshot,
  } = probeRunner

  const resolveToolRequest =
    useCallback(async (): Promise<VerificationToolRequestParams | null> => {
      if (!baseUrl.trim() || !apiKey.trim() || !modelId.trim()) return null
      return {
        baseUrl,
        apiKey,
        apiType,
        modelId: modelId.trim(),
        mode: verificationMode,
        requestProfile,
        requestProfileEnhanced,
        secrets: [apiKey],
      }
    }, [
      apiKey,
      apiType,
      baseUrl,
      modelId,
      requestProfile,
      requestProfileEnhanced,
      verificationMode,
    ])

  const verificationTools = useVerificationTools({
    drawingContextKey: probeContextKey,
    runIdentityRequest: runIdentityInBackground,
    runQuestionAnswerRequest: runQuestionAnswerInBackground,
    modelId: modelId,
    runNeedleRequest: runNeedleInBackground,
    loadNeedleCounter: loadNeedleCounterInBackground,
    needleHistoryAccess: needleHistoryInBackground,
    discardNeedleCheckpoints: discardNeedleCheckpointsInBackground,
    contextHistoryAccess: contextHistoryInBackground,
    discardContextCheckpoints: discardContextCheckpointsInBackground,
    enableContextCapacity: true,
    contextCapacityKey: JSON.stringify([
      isOpen,
      baseUrl,
      apiKey,
      apiType,
      modelId,
      verificationMode,
      requestProfile,
      requestProfileEnhanced,
    ]),
    runContextCapacityRequest: runContextCapacityInBackground,
    resolveRequest: resolveToolRequest,
    isSupported: modelModality === MODEL_TEST_MODALITIES.Text,
    isBlocked: !baseUrl.trim() || !apiKey.trim() || !modelId.trim(),
    runPelicanRequest: runPelicanInBackground,
  })

  const { modelSwitch, recordSwitch, resetModelSwitch } =
    useVerificationModelSwitch(
      apiType,
      modelId,
      hasAnyResult,
      requestProfileEnhanced,
    )
  const trimmedBaseUrl = baseUrl.trim()
  const trimmedApiKey = apiKey.trim()
  useEffect(() => {
    resetModelSwitch()
  }, [trimmedBaseUrl, trimmedApiKey, isOpen, resetModelSwitch])
  const canClose =
    !isRunningAll && !isAnyProbeRunning && !verificationTools.isRunning
  const matchesProbeTarget = (result: ApiVerificationProbeResult) =>
    getCurrentVerificationResultsSnapshot()?.results.includes(result) ?? false
  const canFetchModels =
    canFetchModelsFromModelDiscovery &&
    !isRunningAll &&
    !verificationTools.isRunning
  const isRunAllActionDisabled =
    isStoppingRunAll ||
    (!isRunningAll &&
      ((isFetchingModels && !modelId.trim()) || isAnyProbeRunning))
  const hasProfileMetadataInput =
    selectedTagIds.length > 0 ||
    !!notes.trim() ||
    !!expiresAtInput.trim() ||
    !!sourceUrl.trim()

  useEffect(() => {
    if (prevApiTypeRef.current === apiType) return
    prevApiTypeRef.current = apiType
    resetProbeState(apiType)
    setValidationError(null)
  }, [apiType, resetProbeState])

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const custom = event as CustomEvent<ApiCheckOpenModalDetail>
      const detail = custom.detail
      if (!detail) return

      // Reset auto-fetch marker on each modal open so a new set of credentials
      // can trigger a model refresh without requiring manual interaction.
      resetAutoFetchMarker()

      setTrigger(detail.trigger)
      const nextPageUrl = detail.pageUrl || window.location.href
      setPageUrl(nextPageUrl)

      const nextSourceText = (detail.sourceText ?? "").toString()
      skipNextSourceTextExtractionRef.current = nextSourceText
      setSourceText(nextSourceText)
      const nextApiKeyCleanupPatterns = detail.apiKeyCleanupPatterns ?? []
      setApiKeyCleanupPatterns(nextApiKeyCleanupPatterns)

      const extracted = extractApiCheckCredentialsFromText(nextSourceText, {
        apiKeyCleanupPatterns: nextApiKeyCleanupPatterns,
      })
      const extraction = detail.extraction ?? {
        candidates: extracted.candidates,
        summary: extracted.summary,
      }
      const nextBaseUrl =
        extraction.candidates.baseUrls[0]?.value ?? extracted.baseUrl ?? ""
      const nextApiKey =
        extraction.candidates.apiKeys[0]?.value ?? extracted.apiKey ?? ""
      setExtractionMetadata(extraction)
      resetBaseUrlHistorySuggestions()
      clearHistoryPrefilledFetchKey()
      updateBaseUrl(nextBaseUrl)
      setApiKey(nextApiKey)
      setVerificationMode(API_VERIFICATION_MODES.Streaming)
      setRequestProfileEnhanced(false)
      setRequestProfile(API_VERIFICATION_REQUEST_PROFILES.Default)
      setSelectedTagIds([])
      setNotes("")
      setExpiresAtInput("")
      setSourceUrl(normalizeApiCheckSourceUrl(nextPageUrl) ?? "")
      setIsProfileOptionsOpen(!nextBaseUrl || !nextApiKey)

      setApiKeyVisible(true)
      resetModelSwitch()
      resetModelList({ clearSelection: true })
      setValidationError(null)
      resetProbeState(apiType)

      setIsOpen(true)

      const tracker = startProductAnalyticsAction({
        ...contentApiCheckAnalyticsScope,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.ShowApiCredentialCheckModal,
      })
      const hasUsableCredentials = !!nextBaseUrl && !!nextApiKey
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success, {
        insights: {
          sourceKind: getApiCheckSourceKind(detail.trigger),
          apiType,
          readyCount: hasUsableCredentials ? 1 : 0,
          blockedCount: hasUsableCredentials ? 0 : 1,
        },
      })

      loadBaseUrlHistorySuggestions({
        pageUrl: detail.pageUrl || window.location.href,
        apiKey: nextApiKey,
        onPrefill: (historyBaseUrl) => {
          setHistoryPrefilledFetchKey(historyBaseUrl, nextApiKey)
        },
      })

      void loadTags()
    }

    window.addEventListener(
      API_CHECK_OPEN_MODAL_EVENT,
      handleOpen as EventListener,
    )
    if (!hasSignaledHostReadyRef.current) {
      hasSignaledHostReadyRef.current = true
      dispatchApiCheckModalHostReady()
    }
    return () => {
      window.removeEventListener(
        API_CHECK_OPEN_MODAL_EVENT,
        handleOpen as EventListener,
      )
    }
  }, [
    apiType,
    clearHistoryPrefilledFetchKey,
    loadBaseUrlHistorySuggestions,
    resetAutoFetchMarker,
    resetBaseUrlHistorySuggestions,
    resetModelList,
    resetModelSwitch,
    resetProbeState,
    setHistoryPrefilledFetchKey,
    updateBaseUrl,
    loadTags,
  ])

  const close = () => {
    const reason =
      hasSessionResult || hasFetchedModels
        ? API_CHECK_MODAL_CLOSE_REASONS.Completed
        : API_CHECK_MODAL_CLOSE_REASONS.Dismissed
    if (reason === API_CHECK_MODAL_CLOSE_REASONS.Dismissed) {
      const tracker = startProductAnalyticsAction({
        ...contentApiCheckAnalyticsScope,
        actionId:
          PRODUCT_ANALYTICS_ACTION_IDS.DismissDetectedApiCredentialCheck,
      })
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Cancelled, {
        insights: {
          sourceKind: getApiCheckActionSourceKind(trigger),
        },
      })
    }
    dispatchApiCheckModalClosed({
      pageUrl: pageUrl || window.location.href,
      trigger,
      reason,
    })
    setResponsesTarget(null)
    resetModelList()
    setExtractionMetadata(undefined)
    setIsOpen(false)
  }

  // Keep baseUrl + apiKey in sync with the source text so users don't need
  // a manual "Re-extract" action after editing/pasting into the textarea.
  useEffect(() => {
    if (!isOpen) return
    if (skipNextSourceTextExtractionRef.current === sourceText) {
      skipNextSourceTextExtractionRef.current = null
      return
    }
    const extracted = extractApiCheckCredentialsFromText(sourceText, {
      apiKeyCleanupPatterns,
    })
    setExtractionMetadata({
      candidates: extracted.candidates,
      summary: extracted.summary,
    })
    if (extracted.baseUrl) {
      updateBaseUrl(extracted.baseUrl)
    }
    if (extracted.apiKey) {
      setApiKey(extracted.apiKey)
    }
  }, [apiKeyCleanupPatterns, isOpen, sourceText, updateBaseUrl])

  const handleSelectBaseUrlHistory = useCallback(
    (value: string) => {
      clearHistoryPrefilledFetchKey()
      selectBaseUrlHistory(value)
    },
    [clearHistoryPrefilledFetchKey, selectBaseUrlHistory],
  )

  const {
    canSaveProfile,
    isSavingProfile,
    saveProfile: handleSaveProfile,
  } = useApiCheckProfileSaveWorkflow({
    draft: {
      baseUrl,
      apiKey,
      apiType,
      trigger,
      pageUrl,
      notes,
      sourceUrl,
      expiresAtInput,
      selectedTagIds,
    },
    setValidationError,
    recordBaseUrlHistory,
    getCurrentVerificationResultsSnapshot,
  })
  const apiTypeOptions = useMemo(
    () => [
      { value: API_TYPES.OPENAI_COMPATIBLE, label: "OpenAI-compatible" },
      { value: API_TYPES.OPENAI, label: "OpenAI" },
      { value: API_TYPES.ANTHROPIC, label: "Anthropic" },
      { value: API_TYPES.GOOGLE, label: "Google" },
    ],
    [],
  )
  return {
    view: {
      pageUrl,
      isOpen,
      sourceText,
      baseUrl,
      baseUrlHistorySuggestions,
      isBaseUrlHistoryPickerOpen,
      apiKey,
      extractionMetadata,
      apiKeyVisible,
      apiType,
      verificationMode,
      requestProfile,
      requestProfileEnhanced,
      modelId,
      modelModality,
      modelSwitch,
      modelIds,
      tags,
      selectedTagIds,
      notes,
      expiresAtInput,
      sourceUrl,
      datePickerLanguage: i18n.language,
      isProfileOptionsOpen,
      hasProfileMetadataInput,
      isFetchingModels,
      fetchModelsError,
      fetchedModelCount,
      popoverPortalContainer,
      probes,
      concurrency: probeRunner.concurrency,
      isRunningAll,
      isStoppingRunAll,
      testStoppedMessage,
      isSavingProfile,
      validationError,
      hasAnyResult,
      isAnyProbeRunning,
      verificationTools,
      modelListSupported,
      canClose,
      canFetchModels,
      isRunAllActionDisabled,
      canSaveProfile,
      apiTypeOptions,
    },
    actions: {
      close,
      setSourceText,
      updateBaseUrl,
      setIsBaseUrlHistoryPickerOpen,
      selectBaseUrlHistory: handleSelectBaseUrlHistory,
      removeBaseUrlHistory,
      setApiKey,
      setApiKeyVisible,
      setApiType: (next: ApiVerificationApiType) => {
        recordSwitch(next)
        setApiType(next)
      },
      matchesProbeTarget,
      switchToResponses: (result: ApiVerificationProbeResult) => {
        if (
          !canClose ||
          isFetchingModels ||
          !matchesProbeTarget(result) ||
          apiType !== API_TYPES.OPENAI_COMPATIBLE
        )
          return
        prevApiTypeRef.current = API_TYPES.OPENAI
        setResponsesTarget(
          getApiCheckProbeContextKey({
            apiType: API_TYPES.OPENAI,
            baseUrl,
            apiKey,
            modelId,
          }),
        )
        resetProbeState(API_TYPES.OPENAI)
        setValidationError(null)
      },
      setRequestProfileEnhanced: (value: boolean) => {
        if (!canClose) return
        setRequestProfileEnhanced(value)
        resetProbeState(apiType)
      },
      setRequestProfile: (next: ApiVerificationRequestProfile) => {
        if (!canClose) return
        const nextApiType =
          getVerificationRequestProfileApiType(next) ?? selectedApiType
        recordSwitch(nextApiType, true)
        prevApiTypeRef.current = nextApiType
        setApiType(nextApiType)
        setRequestProfileEnhanced(false)
        setRequestProfile(next)
        resetProbeState(nextApiType)
      },
      setVerificationMode,
      setModelId,
      setSelectedTagIds,
      setNotes,
      setExpiresAtInput,
      setSourceUrl,
      setIsProfileOptionsOpen,
      createTag,
      renameTag,
      fetchModels: fetchModelsManually,
      runProbe: (probeId: ApiVerificationProbeId) => {
        void runProbe(probeId)
      },
      stopProbe,
      runAll: () => {
        void runAll()
      },
      stopRunAll,
      saveProfile: () => {
        void handleSaveProfile()
      },
    },
    refs: {
      ...modalShellRefs,
    },
  }
}
