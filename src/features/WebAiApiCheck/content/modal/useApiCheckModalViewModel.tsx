import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { useCliEnhancement } from "~/features/Verification/api/useCliEnhancement"
import { useVerificationModelSwitch } from "~/features/Verification/api/useVerificationModelSwitch"
import { useVerificationTools } from "~/features/Verification/api/useVerificationTools"
import { type VerificationToolRequestParams } from "~/features/Verification/api/verificationToolRequestTypes"
import {
  API_CHECK_MODAL_CLOSE_REASONS,
  API_CHECK_OPEN_TRIGGERS,
  dispatchApiCheckModalClosed,
  type ApiCheckOpenModalDetail,
} from "~/features/WebAiApiCheck/content/events"
import { useApiCheckBaseUrlHistory } from "~/features/WebAiApiCheck/content/history/useApiCheckBaseUrlHistory"
import {
  contentApiCheckAnalyticsScope,
  getApiCheckActionSourceKind,
  getApiCheckSourceKind,
} from "~/features/WebAiApiCheck/content/modal/apiCheckModalAnalytics"
import {
  API_CHECK_VALIDATION_ERRORS,
  BASE_URL_EDIT_SOURCES,
  type BaseUrlEditSource,
} from "~/features/WebAiApiCheck/content/modal/apiCheckModalTypes"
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
  getOpenCodeRequestProfilePreselection,
  getResponsesEndpointPreselection,
  getVerificationRequestProfileApiType,
  MODEL_TEST_MODALITIES,
  type ApiVerificationApiType,
  type ApiVerificationMode,
  type ApiVerificationProbePromptOverrides,
  type ApiVerificationProbeResult,
  type ApiVerificationRequestProfile,
} from "~/services/verification/aiApiVerification"
import { normalizeProbeBaseUrl } from "~/services/verification/webAiApiCheck/credentialExtraction/baseUrlCandidates"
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
import {
  API_CHECK_DEFAULTS,
  draftSnapshot,
  hasDraftChanges,
  profileConfirmation,
  profileSnapshot,
  readLiteralBaseUrlEvidence,
  recordProfileSave,
  resolveApiCheckSelection,
  resumesActiveSelection,
  sameProfile,
  type ApiCheckSelection,
  type ApiCheckSession,
} from "./apiCheckSession"
import { useApiCheckModalEvents } from "./useApiCheckModalEvents"

/**
 * Builds the state and action contract for the content API check modal UI.
 */
export function useApiCheckModalViewModel() {
  const { t, i18n } = useTranslation([
    "webAiApiCheck",
    "common",
    "aiApiVerification",
  ])

  const [isOpen, setOpenState] = useState(false)
  // Another selection may arrive before React commits a new or resumed dialog.
  const openRef = useRef(false)
  const setIsOpen = useCallback((open: boolean) => {
    openRef.current = open
    setOpenState(open)
  }, [])
  const [isMinimized, setIsMinimized] = useState(false)
  const [incompleteProfile, setIncompleteProfile] = useState<ReturnType<
    typeof profileSnapshot
  > | null>(null)
  const [restoredDraft, setRestoredDraft] = useState(false)
  // Open events can arrive back-to-back before React commits the first prompt.
  const pendingSelection = useRef<ApiCheckSelection | null>(null)
  const [hasConflict, setHasConflict] = useState(false)
  const setPendingSelection = useCallback((next: ApiCheckSelection | null) => {
    pendingSelection.current = next
    setHasConflict(!!next)
  }, [])
  const [sessionId, setSessionId] = useState(0)
  const session = useRef<ApiCheckSession | null>(null)
  const [trigger, setTrigger] = useState<ApiCheckOpenModalDetail["trigger"]>(
    API_CHECK_OPEN_TRIGGERS.ContextMenu,
  )
  const [pageUrl, setPageUrl] = useState("")

  const [sourceText, setSourceText] = useState("")
  const [baseUrl, setBaseUrl] = useState("")
  const [apiKey, setApiKeyState] = useState("")
  const apiKeyValueRef = useRef("")
  const setApiKey = useCallback((value: string) => {
    apiKeyValueRef.current = value
    setApiKeyState(value)
  }, [])
  const [extractionMetadata, setExtractionMetadata] =
    useState<ApiCheckOpenModalDetail["extraction"]>(undefined)
  const [apiKeyCleanupPatterns, setApiKeyCleanupPatterns] = useState<string[]>(
    [],
  )
  const [apiKeyVisible, setApiKeyVisible] = useState(true)
  const [automaticApiType, setAutomaticApiType] =
    useState<ApiVerificationApiType>(API_CHECK_DEFAULTS.apiType)
  const [manualApiType, setManualApiType] =
    useState<ApiVerificationApiType | null>(null)
  const selectedApiType = manualApiType ?? automaticApiType
  // The host stays mounted between openings. Keep one-click recovery
  // separate from the user's last manually selected API type.
  const [responsesTarget, setResponsesTarget] = useState<string | null>(null)
  const apiType = responsesTarget ? API_TYPES.OPENAI : selectedApiType
  const setApiType = useCallback((next: ApiVerificationApiType) => {
    setResponsesTarget(null)
    setManualApiType(next)
  }, [])
  const [verificationMode, setVerificationMode] = useState<ApiVerificationMode>(
    API_CHECK_DEFAULTS.mode,
  )
  const [automaticRequestProfile, setAutomaticRequestProfile] =
    useState<ApiVerificationRequestProfile>(API_CHECK_DEFAULTS.profile)
  const [manualRequestProfile, setManualRequestProfile] =
    useState<ApiVerificationRequestProfile | null>(null)
  const requestProfile = manualRequestProfile ?? automaticRequestProfile
  const { requestProfileEnhanced, setRequestProfileEnhanced } =
    useCliEnhancement(requestProfile)
  const { tags, loadTags, createTag, renameTag } = useApiCheckTags()
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])
  const [notes, setNotes] = useState("")
  const [expiresAtInput, setExpiresAtInput] = useState("")
  const [sourceUrl, setSourceUrl] = useState("")
  const [isProfileOptionsOpen, setIsProfileOptionsOpen] = useState(false)

  const baseUrlValueRef = useRef("")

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
  const prevRequestProfileRef = useRef(requestProfile)

  const { popoverPortalContainer, refs: modalShellRefs } =
    useApiCheckModalShell(isOpen && !isMinimized, sessionId)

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

  const applyAddressEdit = useCallback(
    (baseUrl: string, literalUrls: string[]) => {
      updateBaseUrl(baseUrl)
      if (session.current) session.current.baseUrlEdited = true
      setAutomaticRequestProfile(
        getOpenCodeRequestProfilePreselection({ baseUrl, literalUrls }) ??
          API_CHECK_DEFAULTS.profile,
      )
      setAutomaticApiType(
        getResponsesEndpointPreselection({ baseUrl, literalUrls }) ??
          API_CHECK_DEFAULTS.apiType,
      )
    },
    [updateBaseUrl],
  )

  const modelDiscovery = useApiCheckModelDiscovery({
    t,
    // A pending decision must not start discovery for either target.
    isOpen: isOpen && !hasConflict,
    sessionId,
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
      sessionId,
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
    if (
      prevApiTypeRef.current === apiType &&
      prevRequestProfileRef.current === requestProfile
    )
      return
    prevApiTypeRef.current = apiType
    prevRequestProfileRef.current = requestProfile
    resetProbeState(apiType)
    setValidationError(null)
  }, [apiType, requestProfile, resetProbeState])

  const { stopPelican, setPelicanExecutionMode, pelicanExecutionMode } =
    verificationTools
  const resetSession = useCallback(
    (detail: ApiCheckSelection | null) => {
      const nextPageUrl = detail?.pageUrl ?? ""
      const nextSourceText = detail?.sourceText ?? ""
      const nextBaseUrl = detail?.baseUrl ?? ""
      const nextApiKey = detail?.apiKey ?? ""
      const current: ApiCheckSession | null = detail
        ? {
            origin: detail,
            initialBaseUrl: nextBaseUrl,
            baseUrlEdited: false,
            unsavedHistory: new WeakSet<ApiVerificationProbeResult>(),
            saved: null,
            confirmations: [],
          }
        : null
      session.current = current
      setIncompleteProfile(null)
      const nextApiType = detail?.initialApiType ?? API_CHECK_DEFAULTS.apiType
      prevApiTypeRef.current = nextApiType
      setManualApiType(null)
      setResponsesTarget(null)
      setAutomaticApiType(nextApiType)
      const nextProfile =
        detail?.initialRequestProfile ?? API_CHECK_DEFAULTS.profile
      prevRequestProfileRef.current = nextProfile
      setAutomaticRequestProfile(nextProfile)
      setManualRequestProfile(null)
      setSessionId((id) => id + 1)
      setRestoredDraft(false)
      setIsMinimized(false)
      setPendingSelection(null)
      setIsBaseUrlHistoryPickerOpen(false)
      stopPelican()
      setPelicanExecutionMode(pelicanExecutionMode)
      setTrigger(detail?.trigger ?? API_CHECK_OPEN_TRIGGERS.ContextMenu)
      setPageUrl(nextPageUrl)
      skipNextSourceTextExtractionRef.current = nextSourceText
      setSourceText(nextSourceText)
      setApiKeyCleanupPatterns(detail?.apiKeyCleanupPatterns ?? [])
      setExtractionMetadata(detail?.extraction)
      resetBaseUrlHistorySuggestions()
      updateBaseUrl(nextBaseUrl)
      setApiKey(nextApiKey)
      setVerificationMode(API_CHECK_DEFAULTS.mode)
      setRequestProfileEnhanced(undefined)
      setSelectedTagIds([])
      setNotes("")
      setExpiresAtInput("")
      setSourceUrl(normalizeApiCheckSourceUrl(nextPageUrl) ?? "")
      setIsProfileOptionsOpen(!nextBaseUrl || !nextApiKey)

      setApiKeyVisible(true)
      resetModelSwitch()
      resetModelList()
      setValidationError(null)
      resetProbeState(nextApiType)

      setIsOpen(!!detail)
      if (!detail || !current) return

      const tracker = startProductAnalyticsAction({
        ...contentApiCheckAnalyticsScope,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.ShowApiCredentialCheckModal,
      })
      const hasUsableCredentials = !!nextBaseUrl && !!nextApiKey
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success, {
        insights: {
          sourceKind: getApiCheckSourceKind(detail.trigger),
          apiType: nextApiType,
          readyCount: hasUsableCredentials ? 1 : 0,
          blockedCount: hasUsableCredentials ? 0 : 1,
        },
      })

      loadBaseUrlHistorySuggestions({
        pageUrl: detail.pageUrl || window.location.href,
        onPrefill: (historyBaseUrl) => {
          // Only an untouched, empty opening can acquire a baseline address.
          // Clearing a populated field is an edit even if history arrives later.
          current.historyPrefilled = true
          if (!nextBaseUrl && !current.baseUrlEdited)
            current.initialBaseUrl = historyBaseUrl
          // The key may have changed while suggestions were loading.
          const currentKey = apiKeyValueRef.current.trim()
          if (currentKey)
            setHistoryPrefilledFetchKey(historyBaseUrl, currentKey)
        },
      })
      void loadTags()
    },
    [
      setRequestProfileEnhanced,
      setIsOpen,
      setPendingSelection,
      setIsBaseUrlHistoryPickerOpen,
      stopPelican,
      setPelicanExecutionMode,
      pelicanExecutionMode,
      loadBaseUrlHistorySuggestions,
      resetBaseUrlHistorySuggestions,
      resetModelList,
      resetModelSwitch,
      resetProbeState,
      setHistoryPrefilledFetchKey,
      setApiKey,
      updateBaseUrl,
      loadTags,
    ],
  )

  const restore = useCallback(() => {
    setIsMinimized(false)
    setPendingSelection(null)
  }, [setPendingSelection])

  const close = () => {
    if (!canClose) return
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
    // Keep the target-bound protocol with the draft until resetSession.
    setIsBaseUrlHistoryPickerOpen(false)
    restore()
    setIsOpen(false)
  }

  // Keep baseUrl + apiKey in sync with the source text so users don't need
  // a manual "Re-extract" action after editing/pasting into the textarea.
  useEffect(() => {
    if (!sessionId) return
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
    // Re-extraction populates each field independently. Match the resulting
    // pair while retaining the initial selection for Extract again.
    const current = session.current
    if (extracted.baseUrl && current) {
      current.editedBaseUrls = extracted.candidates.baseUrls
      current.chosenBaseUrl = undefined
      applyAddressEdit(
        extracted.baseUrl,
        readLiteralBaseUrlEvidence(extracted.candidates.baseUrls),
      )
    }
    if (extracted.apiKey && current) {
      current.chosenApiKey = extracted.apiKey
      setApiKey(extracted.apiKey)
    }
  }, [
    apiKeyCleanupPatterns,
    applyAddressEdit,
    sessionId,
    setApiKey,
    sourceText,
  ])

  const handleSelectBaseUrlHistory = useCallback(
    (value: string) => {
      clearHistoryPrefilledFetchKey()
      if (session.current) session.current.chosenBaseUrl = value
      selectBaseUrlHistory(value)
      setAutomaticApiType(API_CHECK_DEFAULTS.apiType)
      setAutomaticRequestProfile(API_CHECK_DEFAULTS.profile)
    },
    [
      clearHistoryPrefilledFetchKey,
      selectBaseUrlHistory,
      setAutomaticRequestProfile,
    ],
  )

  const profileDraft = {
    baseUrl,
    apiKey,
    apiType,
    trigger,
    pageUrl,
    notes,
    sourceUrl,
    expiresAtInput,
    selectedTagIds,
  }
  const {
    canSaveProfile,
    isSavingProfile,
    saveProfile: handleSaveProfile,
  } = useApiCheckProfileSaveWorkflow({
    draft: profileDraft,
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
  const profile = profileSnapshot(profileDraft)
  const view = {
    metadataIncomplete:
      !!incompleteProfile &&
      sameProfile(incompleteProfile, profile) &&
      incompleteProfile.notes === profile.notes &&
      incompleteProfile.expiresAt === profile.expiresAt &&
      incompleteProfile.tagIds === profile.tagIds &&
      incompleteProfile.sourceUrl === profile.sourceUrl,
    sessionId,
    isMinimized,
    restoredDraft,
    hasConflict,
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
    batchCompleted: probeRunner.batchCompleted,
    batchTotal: probeRunner.batchTotal,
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
  }
  const draftView = {
    ...view,
    probes: probeRunner.draftProbes,
    modelChosen: modelDiscovery.modelChosen,
  }
  // If a save finishes after close, compare its own snapshot against the final edits.
  useEffect(() => {
    const current = session.current
    if (
      !isOpen &&
      !isSavingProfile &&
      current &&
      !hasDraftChanges(draftView, current)
    )
      resetSession(null)
  })

  const openSelection = useCallback(
    (next: ApiCheckSelection) => {
      if (pendingSelection.current) return
      const current = session.current
      if (current && openRef.current) {
        if (resumesActiveSelection(current.origin, next)) restore()
        else {
          setPendingSelection(next)
          setIsMinimized(true)
        }
        return
      }
      if (current) {
        const decision = resolveApiCheckSelection(current, next, {
          sourceText,
          apiKey,
          baseUrl,
          apiType,
        })
        if (decision !== "replace") {
          if (decision === "confirm") {
            setPendingSelection(next)
            setIsMinimized(true)
          }
          setRestoredDraft(true)
          setTrigger(next.trigger)
          setIsOpen(true)
          return
        }
      }
      resetSession(next)
    },
    [
      apiKey,
      apiType,
      baseUrl,
      setIsOpen,
      sourceText,
      resetSession,
      restore,
      setPendingSelection,
    ],
  )
  useApiCheckModalEvents(openSelection, resetSession, session)

  return {
    view,
    actions: {
      close,
      minimize: () => {
        setIsBaseUrlHistoryPickerOpen(false)
        setIsMinimized(true)
      },
      restore,
      useSelection: () => {
        if (pendingSelection.current && canClose)
          resetSession(pendingSelection.current)
      },
      reextract: () => {
        if (session.current && canClose) resetSession(session.current.origin)
      },
      stopActiveTests: () => {
        if (isRunningAll) stopRunAll()
        else probeRunner.stopRunningProbes()
        const tools = verificationTools
        if (tools.isPelicanRunning) tools.stopPelican()
        for (const tool of [
          tools.identity,
          tools.questionAnswer,
          tools.contextCapacity,
          tools.needle,
        ]) {
          if (tool?.running) tool.stop()
        }
      },
      setSourceText,
      updateBaseUrl: (
        value: string,
        source: BaseUrlEditSource = BASE_URL_EDIT_SOURCES.Input,
      ) => {
        // Editing whitespace on a shortened address supplies no new route.
        if (
          source === BASE_URL_EDIT_SOURCES.Input &&
          value.trim() === getCurrentBaseUrl().trim()
        ) {
          updateBaseUrl(value)
          return
        }
        const target = normalizeProbeBaseUrl({ apiType, baseUrl: value })
        if (
          target &&
          session.current &&
          extractionMetadata?.candidates.baseUrls.some(
            ({ value: baseUrl }) =>
              normalizeProbeBaseUrl({ apiType, baseUrl }) === target,
          )
        )
          session.current.chosenBaseUrl = value
        if (source === BASE_URL_EDIT_SOURCES.Candidate) {
          const current = session.current
          const literals = current?.editedBaseUrls
            ? readLiteralBaseUrlEvidence(current.editedBaseUrls)
            : (current?.origin.literalUrls ?? [])
          applyAddressEdit(value, literals)
        } else {
          applyAddressEdit(value, [value])
        }
      },
      setIsBaseUrlHistoryPickerOpen,
      selectBaseUrlHistory: handleSelectBaseUrlHistory,
      removeBaseUrlHistory,
      setApiKey: (value: string) => {
        if (
          session.current &&
          extractionMetadata?.candidates.apiKeys.some(
            (item) => item.value === value.trim(),
          )
        )
          session.current.chosenApiKey = value.trim()
        setApiKey(value)
      },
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
        recordSwitch(nextApiType, next)
        prevApiTypeRef.current = nextApiType
        prevRequestProfileRef.current = next
        setApiType(nextApiType)
        setManualRequestProfile(next)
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
      runProbe,
      stopProbe,
      runAll: () => {
        void runAll()
      },
      stopRunAll,
      saveProfile: () => {
        const current = session.current
        const snapshot = draftSnapshot(draftView)
        void handleSaveProfile(
          profileConfirmation(current, snapshot)?.submitted,
        ).then((saved) => {
          if (!saved || !current || session.current !== current) return
          // Saving another model cannot acknowledge a failed write for a hidden row.
          for (const result of saved.historyResults) {
            if (saved.historyComplete) current.unsavedHistory.delete(result)
            else current.unsavedHistory.add(result)
          }
          recordProfileSave(current, snapshot, saved)
          setIncompleteProfile(saved.unappliedFields.length ? profile : null)
          if (!saved.unappliedFields.length && saved.historyComplete)
            setRestoredDraft(false)
        })
      },
    },
    refs: {
      ...modalShellRefs,
    },
  }
}
