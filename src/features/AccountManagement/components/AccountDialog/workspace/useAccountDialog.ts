import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"

import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { CHECK_IN_SELECTION_MODES } from "~/constants/checkIn"
import { DIALOG_MODES, type DialogMode } from "~/constants/dialogModes"
import {
  isAccountSiteType,
  SITE_TYPES,
  type AccountSiteType,
} from "~/constants/siteType"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { startAccountDialogAnalyticsAction } from "~/features/AccountManagement/components/AccountDialog/analytics"
import { useAccountCheckInRedetection } from "~/features/AccountManagement/components/AccountDialog/checkin/useAccountCheckInRedetection"
import { useAccountAutoDetection } from "~/features/AccountManagement/components/AccountDialog/detection/useAccountAutoDetection"
import { useAccountCurrentTab } from "~/features/AccountManagement/components/AccountDialog/detection/useAccountCurrentTab"
import { useAccountDialogDetection } from "~/features/AccountManagement/components/AccountDialog/detection/useAccountDialogDetection"
import { createAccountCredentialEvidence } from "~/features/AccountManagement/components/AccountDialog/form/accountCredentialEvidence"
import { getAccountDialogSitePolicy } from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import { useAccountCookieSession } from "~/features/AccountManagement/components/AccountDialog/form/useAccountCookieSession"
import { useAccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/form/useAccountDialogDraft"
import { useAccountDialogIdentityChanges } from "~/features/AccountManagement/components/AccountDialog/form/useAccountDialogIdentityChanges"
import { useAccountDialogInitialization } from "~/features/AccountManagement/components/AccountDialog/form/useAccountDialogInitialization"
import { useOpenRouterAccountOnboarding } from "~/features/AccountManagement/components/AccountDialog/form/useOpenRouterAccountOnboarding"
import { useSub2ApiAccountSession } from "~/features/AccountManagement/components/AccountDialog/form/useSub2ApiAccountSession"
import {
  ACCOUNT_DIALOG_FORM_SOURCES,
  ACCOUNT_DIALOG_PHASES,
  ACCOUNT_DIALOG_RECOVERY_ACTIONS,
  getInitialFlowState,
  type AccountDialogFormSource,
  type AccountDialogPhase,
  type AccountDialogRecoveryState,
  type AddAccountPrefill,
} from "~/features/AccountManagement/components/AccountDialog/models"
import { useAccountManagedSiteSetup } from "~/features/AccountManagement/components/AccountDialog/postSave/useAccountManagedSiteSetup"
import { useAccountPostSaveWorkflow } from "~/features/AccountManagement/components/AccountDialog/postSave/useAccountPostSaveWorkflow"
import { useAccountDialogSaveWorkflow } from "~/features/AccountManagement/components/AccountDialog/saving/useAccountDialogSaveWorkflow"
import { useAccountDuplicateConfirmation } from "~/features/AccountManagement/components/AccountDialog/saving/useAccountDuplicateConfirmation"
import { supportsAccountCookieRecovery } from "~/services/accountCredentialRecovery/policy"
import { getAccountLoginMethods } from "~/services/accountLogin/capabilities"
import { isAccountLoginConfigured } from "~/services/accountLogin/configCodec"
import { getAccountFormIssues } from "~/services/accounts/editing/accountFormValidation"
import { isAccessTokenRecoveryError } from "~/services/accounts/utils/autoDetectUtils"
import { supportsNewApiTokenSetup } from "~/services/apiService/newApiFamily/accessTokens/validation"
import { parseNovitaCredentials } from "~/services/apiService/novita/constants"
import { inspectAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/inspection"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import { AuthTypeEnum, type CheckInConfig, type DisplaySiteData } from "~/types"
import type { CheckInMethodSelection } from "~/types/checkIn"
import { isExtensionPopup } from "~/utils/browser"
import { createLogger } from "~/utils/core/logger"
import { isHttpUrl } from "~/utils/core/urlParsing"
import { openSettingsTab } from "~/utils/navigation"

/**
 * Logger scoped to the account dialog lifecycle. Ensure we never include raw tokens/cookies in log details.
 */
const logger = createLogger("AccountDialogHook")

interface UseAccountDialogProps {
  mode: DialogMode
  account?: DisplaySiteData | null
  prefill?: AddAccountPrefill | null
  recoveryState?: AccountDialogRecoveryState | null
  isOpen: boolean
  onClose: () => void
  onPostSaveAccountRefresh?: (accountIds: string[]) => Promise<void>
  onSuccess?: (data: any) => void
}

/**
 * Hook encapsulating the full lifecycle of the account dialog including detection, validation, and persistence logic.
 * @param props Hook configuration supporting add/edit modes and callbacks.
 * @param props.mode Current dialog mode (add or edit).
 * @param props.account Account record to edit when in edit mode.
 * @param props.prefill Optional add-mode prefill.
 * @param props.recoveryState Form carried from a popup for manual token recovery.
 * @param props.isOpen Whether the dialog is currently open.
 * @param props.onClose Handler invoked when dialog closes.
 * @param props.onPostSaveAccountRefresh Optional handler invoked after deferred account refresh completes.
 * @param props.onSuccess Optional handler invoked after successful save.
 * @returns Aggregated state, setters, and handlers powering the dialog UI.
 */
export function useAccountDialog({
  mode,
  account,
  prefill,
  recoveryState,
  isOpen,
  onClose,
  onPostSaveAccountRefresh,
  onSuccess,
}: UseAccountDialogProps) {
  const {
    managedSiteType,
    autoFillCurrentSiteUrlOnAccountAdd,
    autoProvisionKeyOnAccountAdd,
    autoProvisionKeyOnAccountAddMode,
  } = useUserPreferencesContext()

  const [url, setUrl] = useState("")
  const autoDetection = useAccountAutoDetection({
    isOpen,
    mode,
    accountId: account?.id,
  })
  const {
    isDetecting,
    isDetectingSlow,
    detectionError,
    credentialVerification,
    novitaCredentialOperation,
  } = autoDetection.state
  const {
    invalidate: invalidateAutoDetection,
    reset: resetAutoDetection,
    requireAccessTokenRecovery,
  } = autoDetection
  const draftModel = useAccountDialogDraft({ mode, url })
  const {
    draft,
    setDraft,
    updateDraft,
    hasExplicitAuthTypeRef,
    automaticExecutionPreferenceChangedRef,
    setSiteName,
    setAutomaticSiteName,
    resetSiteName,
    setUsername,
    setExchangeRate,
    setManualBalanceUsd,
    setNotes,
    setTagIds,
    setExcludeFromTotalBalance,
    setExcludeFromTodayIncome,
    setLogin,
    setCheckIn,
    applyAuthDefaultForUrl,
  } = draftModel
  const checkInSelectionChangedRef = useRef(false)
  const checkInDiscoveryBaseSelectionRef =
    useRef<CheckInMethodSelection | null>(null)
  const initialFlowState = getInitialFlowState(mode)
  const [phase, setPhase] = useState<AccountDialogPhase>(initialFlowState.phase)
  const [formSource, setFormSource] = useState<AccountDialogFormSource>(
    initialFlowState.formSource,
  )
  const [detectionRevision, setDetectionRevision] = useState(0)
  const resetDraftDetection = useCallback(() => {
    setDetectionRevision(0)
    resetAutoDetection()
  }, [resetAutoDetection])
  const [showAccessToken, setShowAccessToken] = useState(false)
  const [editedNovitaCredential, setEditedNovitaCredential] = useState<{
    url: string
    accessToken: string
  } | null>(null)
  const openRouterOnboarding = useOpenRouterAccountOnboarding()
  const {
    recovery: openRouterOnboardingRecovery,
    resetSession: resetOpenRouterOnboardingSession,
    notifyUrlChange: notifyOpenRouterUrlChange,
    notifySiteChange: notifyOpenRouterSiteChange,
    notifyCredentialChange: notifyOpenRouterCredentialChange,
    beforeClose: beforeOpenRouterOnboardingClose,
    confirmSavedCredential: confirmSavedOpenRouterCredential,
  } = openRouterOnboarding

  const {
    managedSiteConfigPrompt,
    handleManagedSiteConfigPromptClose,
    handleOpenManagedSiteSettings,
    ensureManagedSiteAutoConfigReady,
  } = useAccountManagedSiteSetup(managedSiteType)

  const selectedSiteUrlRef = useRef("")
  const [credentialEvidence] = useState(createAccountCredentialEvidence)
  const selectedSiteTypeRef = useRef<AccountSiteType>(SITE_TYPES.UNKNOWN)
  const isCloseTransitionStartedRef = useRef(false)
  const closeCompletionRef = useRef<Promise<void> | null>(null)

  const siteName = draft.siteName
  const username = draft.username
  const accessToken = draft.accessToken
  const userId = draft.userId
  const exchangeRate = draft.exchangeRate
  const manualBalanceUsd = draft.manualBalanceUsd
  const notes = draft.notes
  const tagIds = draft.tagIds
  const excludeFromTotalBalance = draft.excludeFromTotalBalance
  const excludeFromTodayIncome = draft.excludeFromTodayIncome
  const checkIn = draft.checkIn
  const siteType = draft.siteType
  const authType = draft.authType
  const cookieAuthSessionCookie = draft.cookieAuthSessionCookie
  const sub2apiUseRefreshToken = draft.sub2apiUseRefreshToken
  const sub2apiRefreshToken = draft.sub2apiRefreshToken
  const sub2apiTokenExpiresAt = draft.sub2apiTokenExpiresAt
  const duplicateConfirmation = useAccountDuplicateConfirmation({
    isOpen,
    mode,
    account,
    url,
    draft,
  })
  const {
    warning: duplicateAccountWarning,
    confirm: confirmDuplicateAccount,
    invalidate: invalidateDuplicateConfirmation,
    continueConfirmation: handleDuplicateAccountWarningContinue,
    disableAndContinue: handleDuplicateAccountWarningDisableAndContinue,
  } = duplicateConfirmation
  const handleDuplicateAccountWarningCancel = useCallback(() => {
    invalidateDuplicateConfirmation(true)
  }, [invalidateDuplicateConfirmation])
  selectedSiteUrlRef.current = url
  selectedSiteTypeRef.current = siteType
  const isDetected =
    phase === ACCOUNT_DIALOG_PHASES.ACCOUNT_FORM &&
    formSource === ACCOUNT_DIALOG_FORM_SOURCES.DETECTED
  const showManualForm =
    phase === ACCOUNT_DIALOG_PHASES.ACCOUNT_FORM &&
    formSource !== ACCOUNT_DIALOG_FORM_SOURCES.DETECTED

  useLayoutEffect(() => {
    credentialEvidence.observeAccessToken(accessToken)
  }, [accessToken, credentialEvidence])

  useEffect(() => {
    notifyOpenRouterUrlChange(url)
  }, [notifyOpenRouterUrlChange, url])

  useEffect(() => {
    notifyOpenRouterSiteChange(siteType)
  }, [notifyOpenRouterSiteChange, siteType])

  useEffect(() => {
    notifyOpenRouterCredentialChange(accessToken)
  }, [accessToken, notifyOpenRouterCredentialChange])

  const {
    isRedetectingCheckInMethods,
    checkInRedetectionFeedback,
    handleRedetectCheckInMethods,
    resetCheckInRedetection,
  } = useAccountCheckInRedetection({
    accountId: account?.id,
    draft,
    url,
    mode,
    selectedSiteTypeRef,
    selectedSiteUrlRef,
    discoveryBaseSelectionRef: checkInDiscoveryBaseSelectionRef,
    updateDraft,
  })
  const updateAccessToken = useCallback(
    (
      value: string,
      scope = {
        url: selectedSiteUrlRef.current,
        siteType: selectedSiteTypeRef.current,
      },
    ) => {
      invalidateDuplicateConfirmation(true)
      credentialEvidence.rememberCredential(value, scope)
      updateDraft((prev) => ({ ...prev, accessToken: value }))
    },
    [credentialEvidence, invalidateDuplicateConfirmation, updateDraft],
  )
  const setAimlApiKey = useCallback(
    (value: string) => {
      updateDraft((prev) => ({ ...prev, aimlApiKey: value }))
    },
    [updateDraft],
  )
  const setGptGodBackupKey = useCallback(
    (value: string) =>
      updateDraft((prev) => ({
        ...prev,
        gptGodBackupKey: value,
        gptGodBackupKeyChanged: true,
      })),
    [updateDraft],
  )
  const currentTab = useAccountCurrentTab({
    mode,
    accountId: account?.id,
    url,
    setSiteName: setAutomaticSiteName,
  })
  const { currentTabUrl, checkCurrentTab, getCookieImportContextForUrl } =
    currentTab
  const {
    reset: resetCurrentTab,
    notifyUrlChanged: notifyCurrentTabUrlChanged,
    getBrowserSessionContext,
    consumeAutoFill,
    claimCurrentTab,
  } = currentTab
  const applyImportedCookie = useCallback(
    (value: string) =>
      updateDraft((prev) => ({ ...prev, cookieAuthSessionCookie: value })),
    [updateDraft],
  )
  const cookieSession = useAccountCookieSession({
    isOpen,
    mode,
    accountId: account?.id,
    url,
    authType,
    getContext: getCookieImportContextForUrl,
    applyCookie: applyImportedCookie,
    validationTarget: {
      site_type: siteType,
      site_url: url,
      site_name: draft.siteName,
      account_info: { id: userId, username: draft.username },
      cookieAuth: { sessionCookie: cookieAuthSessionCookie },
      login: draft.login,
    },
  })
  const {
    isImportingCookies,
    isRecoveringCookies,
    verifiedCookie,
    showCookiePermissionWarning,
    cookieAuthPermissionState,
  } = cookieSession.state
  const {
    invalidate: invalidateCookieSession,
    reset: resetCookieSession,
    importManually: handleImportCookieAuthSessionCookie,
    recoverManually: handleRecoverCookieSession,
    requestPermissions: handleRequestCookieAuthPermissions,
  } = cookieSession
  const sub2ApiSession = useSub2ApiAccountSession({
    isOpen,
    mode,
    accountId: account?.id,
    url,
    draft,
    updateDraft,
    updateAccessToken,
    getCurrentTab: getBrowserSessionContext,
  })
  const {
    isImportingSub2apiSession,
    isAcquiringSub2apiSession,
    handleImportSub2apiSession,
    handleAcquireSub2apiSession,
    handleSub2apiUseRefreshTokenChange,
    setSub2apiUseRefreshToken,
    setSub2apiRefreshToken,
    setSub2apiTokenExpiresAt,
    invalidate: invalidateSub2ApiSession,
    reset: resetSub2ApiSession,
  } = sub2ApiSession
  const setCheckInSelectionDraft = useCallback(
    (value: CheckInConfig) => {
      checkInSelectionChangedRef.current = true
      setCheckIn(value)
      const inspection = inspectAccountCheckIn({
        config: value,
        authType,
        siteUrl: url,
        siteType,
      })
      startAccountDialogAnalyticsAction(
        PRODUCT_ANALYTICS_ACTION_IDS.SetCheckInMethodSelection,
      ).complete(PRODUCT_ANALYTICS_RESULTS.Success, {
        insights: {
          checkInDiscoveryDecision: inspection.decision.outcome,
          checkInCandidateCount: inspection.choices.length,
          checkInSelectionSource: value.selection.mode,
          checkInRecoveryAction:
            value.selection.mode === CHECK_IN_SELECTION_MODES.Manual
              ? "manual_override"
              : "restore_automatic",
        },
      })
    },
    [authType, setCheckIn, siteType, url],
  )
  const {
    setDialogUrl,
    setAccessToken,
    setUserId,
    setSiteType,
    setAuthType,
    setCookieAuthSessionCookie,
    setDraftPartial,
  } = useAccountDialogIdentityChanges({
    draftModel,
    selectedSiteUrlRef,
    selectedSiteTypeRef,
    setUrl,
    updateAccessToken,
    sessions: {
      duplicate: duplicateConfirmation,
      cookie: cookieSession,
      sub2api: sub2ApiSession,
      detection: autoDetection,
      openRouter: openRouterOnboarding,
      currentTab,
      resetCheckInRedetection,
    },
  })
  const enterForm = useCallback(
    (source: AccountDialogFormSource) => {
      setPhase(ACCOUNT_DIALOG_PHASES.ACCOUNT_FORM)
      setFormSource(source)
      if (source === ACCOUNT_DIALOG_FORM_SOURCES.DETECTED) {
        // Earlier check-in feedback must not override the new detection.
        resetCheckInRedetection()
        setDetectionRevision((revision) => revision + 1)
      }
    },
    [resetCheckInRedetection],
  )

  const postSaveWorkflow = useAccountPostSaveWorkflow({
    onSuccess,
    managedSiteType,
  })
  const {
    isAutoConfiguring,
    accountPostSaveWorkflowStep,
    postSaveOneTimeSecret,
    postSaveKeyProvisioning,
    postSaveKeyInputAccount,
    postSaveKeyInputSessionId,
    aihubmixPostSaveKeyPrompt,
  } = postSaveWorkflow.state
  const {
    handleAihubmixPostSaveKeyPromptCancel,
    handleAihubmixPostSaveKeyPromptConfirm,
    handlePostSaveOneTimeSecretClose,
    handlePostSaveKeyProvisioningClose,
    handlePostSaveKeyInputTokenDialogClose,
    handlePostSaveKeyInputTokenCreated,
    getPostSaveKeyInputDialogHandlers,
  } = postSaveWorkflow.handlers
  const clearPostSaveWorkflowState = postSaveWorkflow.clear
  const completePendingAccountKeyProvisioningSuccess =
    postSaveWorkflow.completePendingSuccess

  const {
    accountLoadError,
    invalidateAccountLoad,
    isLoadingAccount,
    retryAccountLoad,
  } = useAccountDialogInitialization({
    context: { mode, account, prefill, recoveryState, isOpen },
    evidence: {
      isCloseTransitionStartedRef,
      selectedSiteTypeRef,
      selectedSiteUrlRef,
      hasExplicitAuthTypeRef,
      credentialEvidence,
      automaticExecutionPreferenceChangedRef,
      checkInSelectionChangedRef,
      checkInDiscoveryBaseSelectionRef,
    },
    form: {
      setUrl,
      setDraft,
      setPhase,
      setFormSource,
      setShowAccessToken,
      enterForm,
    },
    sessions: {
      invalidateAutoDetection,
      resetCurrentTab,
      notifyCurrentTabUrlChanged,
      invalidateDuplicateConfirmation,
      resetOpenRouterOnboardingSession,
      resetSub2ApiSession,
      resetAutoDetection: resetDraftDetection,
      resetCheckInRedetection,
      resetCookieSession,
      clearPostSaveWorkflowState,
      requireAccessTokenRecovery,
      checkCurrentTab,
    },
  })

  useEffect(() => {
    if (!isOpen || mode !== DIALOG_MODES.ADD) {
      return
    }
    if (!autoFillCurrentSiteUrlOnAccountAdd) {
      return
    }
    if (!currentTabUrl || url.trim()) {
      return
    }
    if (!consumeAutoFill()) return
    setDialogUrl(currentTabUrl)
    applyAuthDefaultForUrl(currentTabUrl)
  }, [
    consumeAutoFill,

    applyAuthDefaultForUrl,
    autoFillCurrentSiteUrlOnAccountAdd,
    currentTabUrl,
    isOpen,
    mode,
    setDialogUrl,
    url,
  ])

  const handleClearUrl = (applyAuthDefault = true) => {
    setDialogUrl("")
    if (mode === DIALOG_MODES.ADD) {
      resetSiteName()
      if (applyAuthDefault) {
        applyAuthDefaultForUrl("")
      }
    }
  }

  const handleUrlChange = (
    newUrl: string,
    options: { applyAuthDefault?: boolean } = {},
  ) => {
    const shouldApplyAuthDefault = options.applyAuthDefault !== false
    if (newUrl.trim()) {
      try {
        const urlObj = new URL(newUrl)
        const baseUrl = `${urlObj.protocol}//${urlObj.host}`
        setDialogUrl(baseUrl)
        if (shouldApplyAuthDefault) {
          applyAuthDefaultForUrl(baseUrl)
        }
      } catch (error) {
        logger.warn("Failed to normalize URL input", { error, url: newUrl })
        setDialogUrl(newUrl)
      }
    } else {
      handleClearUrl(shouldApplyAuthDefault)
    }
  }

  const handleUseCurrentTabUrl = () => {
    if (currentTabUrl) {
      handleUrlChange(currentTabUrl)
      const candidate = claimCurrentTab()
      if (candidate.siteName.trim()) setAutomaticSiteName(candidate.siteName)
    }
  }

  const handleClose = useCallback(() => {
    if (isCloseTransitionStartedRef.current)
      return closeCompletionRef.current ?? Promise.resolve()
    isCloseTransitionStartedRef.current = true
    const completion = (async () => {
      invalidateAccountLoad()
      setEditedNovitaCredential(null)
      invalidateDuplicateConfirmation()
      invalidateCookieSession()
      invalidateSub2ApiSession()
      invalidateAutoDetection()
      try {
        await beforeOpenRouterOnboardingClose()
      } catch {
        logger.warn("OpenRouter onboarding close handling failed", {
          siteType: SITE_TYPES.OPENROUTER,
          status: "reconciliation_failed",
          category: "onboarding_close",
        })
      }
      try {
        completePendingAccountKeyProvisioningSuccess()
        clearPostSaveWorkflowState()
        handleManagedSiteConfigPromptClose()
      } catch {
        logger.warn("Account dialog close cleanup failed", {
          category: "close_cleanup",
        })
      } finally {
        try {
          onClose()
        } catch {
          logger.warn("Account dialog close callback failed", {
            category: "close_callback",
          })
        }
      }
    })()
    closeCompletionRef.current = completion
    return completion
  }, [
    invalidateAccountLoad,
    invalidateCookieSession,
    invalidateAutoDetection,

    invalidateDuplicateConfirmation,
    invalidateSub2ApiSession,
    beforeOpenRouterOnboardingClose,
    clearPostSaveWorkflowState,
    completePendingAccountKeyProvisioningSuccess,
    handleManagedSiteConfigPromptClose,
    onClose,
  ])

  const handleOpenCookiePermissionSettings = useCallback(() => {
    void openSettingsTab(BASIC_SETTINGS_TAB_IDS.Permissions)
  }, [])

  const {
    handleAutoDetect,
    handleVerifyNovitaCredential,
    handleAcquireNovitaConsole,
    handleShowManualForm,
    feedback: detectionFeedback,
    confirmMigration,
    keepCurrentSetup,
    undoMigration,
  } = useAccountDialogDetection({
    context: {
      mode,
      url,
      draft,
      hasDetectedDraft: detectionRevision > 0,
      isDetected,
      savedAccount: account
        ? { siteType: account.siteType, userId: String(account.userId) }
        : null,
    },
    evidence: {
      credentialEvidence,
      automaticExecutionPreferenceChangedRef,
      checkInDiscoveryBaseSelectionRef,
      selectedSiteTypeRef,
      hasExplicitAuthTypeRef,
    },
    form: {
      setDraft,
      updateDraft,
      setSiteType,
      setAccessToken,
      setAuthType,
      updateAccessToken,
      enterForm,
    },
    autoDetection,
    sub2ApiSession,
    cookieSession,
    currentTab,
    onboarding: openRouterOnboarding,
    duplicateConfirmation,
  })

  const { isSaving, handleSaveAccount, shouldDeferAccountSaveSuccess } =
    useAccountDialogSaveWorkflow({
      mode,
      account,
      url,
      draft,
      sub2ApiSession,
      autoProvisionKeyOnAccountAdd,
      autoProvisionKeyOnAccountAddMode,
      confirmDuplicateAccount,
      confirmSavedOpenRouterCredential,
      postSaveWorkflow,
      checkInSelectionChangedRef,
      checkInDiscoveryBaseSelectionRef,
      credentialEvidence,
      onPostSaveAccountRefresh,
    })

  // Only user edits schedule checks; detected or saved credentials do not poll.
  // Manual verification and saving consume the pending check to avoid duplicates.
  useEffect(() => {
    if (!editedNovitaCredential) return
    if (
      !isOpen ||
      isSaving ||
      siteType !== SITE_TYPES.NOVITA ||
      url !== editedNovitaCredential.url ||
      accessToken !== editedNovitaCredential.accessToken ||
      credentialVerification?.accessToken === accessToken
    ) {
      setEditedNovitaCredential(null)
      return
    }
    // An invalidated request may still be settling; do not overlap transports.
    if (isDetecting) return
    const timeout = setTimeout(() => {
      setEditedNovitaCredential(null)
      void handleVerifyNovitaCredential()
    }, 600)
    return () => clearTimeout(timeout)
  }, [
    editedNovitaCredential,
    isOpen,
    isDetecting,
    isSaving,
    siteType,
    url,
    accessToken,
    credentialVerification,
    handleVerifyNovitaCredential,
  ])

  const handleAutoConfig = () =>
    postSaveWorkflow.executeAutoConfig({
      account,
      ensureManagedSiteAutoConfigReady,
      saveAccount: () =>
        handleSaveAccount({
          skipSub2ApiKeyPrompt: true,
          skipAutoProvisionKeyOnAccountAdd: true,
        }),
    })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    handleSaveAccount()
  }

  const normalizedFormSiteType = isAccountSiteType(siteType)
    ? siteType
    : SITE_TYPES.UNKNOWN
  const validationIssues = getAccountFormIssues({
    url,
    loginChange: draft.loginChanged ? draft.login : undefined,
    loginMethods:
      draft.loginChanged && draft.login
        ? getAccountLoginMethods({
            site_type: normalizedFormSiteType,
            site_url: url,
            account_info: { id: userId, username },
          })
        : undefined,
    siteName,
    username,
    userId,
    siteType: normalizedFormSiteType,
    authType,
    accessToken,
    cookieAuthSessionCookie,
    exchangeRate,
    manualBalanceUsd,
    refreshTokenRequired: !sub2ApiSession.isValid,
  })
  const isManualBalanceUsdInvalid = validationIssues.some(
    ({ field }) => field === "manualBalanceUsd",
  )
  const isAccountFormValid = validationIssues.length === 0

  const cookieRecoveryState = useMemo<AccountDialogRecoveryState | null>(() => {
    if (
      !isHttpUrl(url) ||
      !supportsAccountCookieRecovery({
        site_type: draft.siteType,
        site_url: url,
        authType: draft.authType,
        account_info: { id: draft.userId },
        login: draft.login,
      })
    )
      return null
    return {
      recoveryAction: ACCOUNT_DIALOG_RECOVERY_ACTIONS.Cookie,
      url,
      draft,
      ...(mode === DIALOG_MODES.EDIT && account
        ? { accountId: account.id }
        : {}),
      checkInSelectionChanged: checkInSelectionChangedRef.current,
      checkInDiscoveryBaseSelection: checkInDiscoveryBaseSelectionRef.current,
    }
  }, [account, draft, mode, url])

  const continuedRecovery = useRef<AccountDialogRecoveryState | null>(null)
  const loadedSub2ApiAuth =
    siteType === SITE_TYPES.SUB2API && authType === AuthTypeEnum.AccessToken
      ? credentialEvidence.read().loadedSub2ApiAuth
      : undefined
  const sub2apiBrowserSelected = sub2ApiSession.hasSelectedBrowserSession()
  const getTokenRecoveryDraft = useCallback(
    () => ({
      url,
      draft,
      ...(mode === DIALOG_MODES.EDIT && account
        ? {
            accountId: account.id,
            loadedSub2ApiAuth,
            ...(loadedSub2ApiAuth && sub2apiBrowserSelected
              ? { sub2apiBrowserSelected: true as const }
              : {}),
          }
        : {}),
      checkInSelectionChanged: checkInSelectionChangedRef.current,
      checkInDiscoveryBaseSelection: checkInDiscoveryBaseSelectionRef.current,
    }),
    [account, draft, loadedSub2ApiAuth, mode, sub2apiBrowserSelected, url],
  )
  const sub2apiLoginRecoveryState =
    useMemo<AccountDialogRecoveryState | null>(() => {
      if (
        !isHttpUrl(url) ||
        !getAccountDialogSitePolicy(draft.siteType, url, mode, draft.authType)
          .allowSub2ApiRefreshTokenState ||
        !draft.sub2apiUseRefreshToken ||
        !draft.userId.trim() ||
        !isAccountLoginConfigured(
          draft.login,
          getAccountLoginMethods({
            site_type: draft.siteType,
            site_url: url,
            account_info: { id: draft.userId },
          }),
        )
      )
        return null
      return {
        recoveryAction: ACCOUNT_DIALOG_RECOVERY_ACTIONS.Sub2ApiLogin,
        ...getTokenRecoveryDraft(),
      }
    }, [draft, getTokenRecoveryDraft, mode, url])
  useEffect(() => {
    if (!isOpen) {
      continuedRecovery.current = null
      return
    }
    if (
      isExtensionPopup() ||
      (recoveryState?.recoveryAction !==
        ACCOUNT_DIALOG_RECOVERY_ACTIONS.Cookie &&
        recoveryState?.recoveryAction !==
          ACCOUNT_DIALOG_RECOVERY_ACTIONS.Sub2ApiLogin) ||
      continuedRecovery.current === recoveryState ||
      url !== recoveryState.url ||
      draft.siteType !== recoveryState.draft.siteType ||
      draft.userId !== recoveryState.draft.userId ||
      draft.login !== recoveryState.draft.login
    )
      return
    continuedRecovery.current = recoveryState
    if (
      recoveryState.recoveryAction ===
      ACCOUNT_DIALOG_RECOVERY_ACTIONS.Sub2ApiLogin
    )
      void sub2ApiSession.handleAcquireSub2apiSession()
    else void cookieSession.recoverManually()
  }, [cookieSession, sub2ApiSession, draft, isOpen, recoveryState, url])

  const tokenRecoveryState = useMemo<AccountDialogRecoveryState | null>(() => {
    const canHandOffNewApiTokenSetup =
      phase === ACCOUNT_DIALOG_PHASES.ACCOUNT_FORM &&
      supportsNewApiTokenSetup(draft.siteType) &&
      draft.authType === AuthTypeEnum.AccessToken &&
      isHttpUrl(url) &&
      Boolean(draft.userId.trim())
    if (
      !isAccessTokenRecoveryError(detectionError) &&
      draft.siteType !== SITE_TYPES.NOVITA &&
      draft.siteType !== SITE_TYPES.TEAMO_ROUTER &&
      !canHandOffNewApiTokenSetup
    )
      return null
    return {
      ...(detectionError
        ? {
            detectionError: {
              type: detectionError.type,
              message: detectionError.message,
            },
          }
        : {}),
      ...getTokenRecoveryDraft(),
    }
  }, [detectionError, draft, getTokenRecoveryDraft, phase, url])

  return {
    state: {
      url,
      phase,
      formSource,
      detectionRevision,
      credentialScope: credentialEvidence.read().scope,
      draft,
      cookieRecoveryState,
      sub2apiLoginRecoveryState,
      tokenRecoveryState,
      isDetecting,
      isDetectingSlow,
      isRedetectingCheckInMethods,
      checkInRedetectionFeedback,
      siteName,
      username,
      accessToken,
      userId,
      isDetected,
      isSaving,
      showAccessToken,
      detectionError,
      credentialVerification,
      novitaCredentialOperation,
      showManualForm,
      exchangeRate,
      manualBalanceUsd,
      isManualBalanceUsdInvalid,
      currentTabUrl,
      notes,
      tagIds,
      excludeFromTotalBalance,
      excludeFromTodayIncome,
      login: draft.login,
      checkIn,
      siteType,
      authType,
      sub2apiUseRefreshToken,
      sub2apiRefreshToken,
      sub2apiTokenExpiresAt,
      isFormValid: isAccountFormValid,
      validationIssues,
      isAutoConfiguring,
      openRouterBootstrapRecovery: openRouterOnboardingRecovery,
      cookieAuthSessionCookie,
      isImportingCookies,
      isRecoveringCookies,
      verifiedCookie,
      showCookiePermissionWarning,
      cookieAuthPermissionsGranted: cookieAuthPermissionState.granted,
      isRequestingCookieAuthPermissions: cookieAuthPermissionState.pending,
      isWebsiteSessionBound: sub2ApiSession.isWebsiteSessionBound,
      isImportingSub2apiSession,
      isAcquiringSub2apiSession,
      accountPostSaveWorkflowStep,
      postSaveOneTimeSecret,
      isLoadingAccount,
      accountLoadError,
      postSaveKeyProvisioning,
      postSaveKeyInputAccount,
      postSaveKeyInputSessionId,
      duplicateAccountWarning,
      managedSiteConfigPrompt,
      aihubmixPostSaveKeyPrompt,
    },
    setters: {
      setUrl: setDialogUrl,
      setPhase,
      setFormSource,
      setDraft,
      setDraftPartial,
      setSiteName,
      setUsername,
      setAccessToken: (value: string) => {
        if (
          siteType === SITE_TYPES.NOVITA ||
          siteType === SITE_TYPES.TEAMO_ROUTER
        )
          resetAutoDetection()
        setAccessToken(value)
        setEditedNovitaCredential(
          siteType === SITE_TYPES.NOVITA &&
            /^sk_\S+$/.test(parseNovitaCredentials(value).apiKey)
            ? { url, accessToken: value }
            : null,
        )
      },
      setUserId,
      setShowAccessToken,
      setShowManualForm: (visible: boolean) => {
        setPhase(
          visible
            ? ACCOUNT_DIALOG_PHASES.ACCOUNT_FORM
            : ACCOUNT_DIALOG_PHASES.SITE_INPUT,
        )
        setFormSource(ACCOUNT_DIALOG_FORM_SOURCES.MANUAL)
      },
      setExchangeRate,
      setManualBalanceUsd,
      setNotes,
      setTagIds,
      setExcludeFromTotalBalance,
      setExcludeFromTodayIncome,
      setLogin,
      setCheckIn,
      setCheckInSelection: setCheckInSelectionDraft,
      setSiteType,
      setAuthType,
      setCookieAuthSessionCookie,
      setSub2apiUseRefreshToken,
      setSub2apiRefreshToken,
      setSub2apiTokenExpiresAt,
      setAimlApiKey,
      setGptGodBackupKey,
    },
    handlers: {
      handleVerifyNovitaCredential,
      handleAcquireNovitaConsole: () => {
        setEditedNovitaCredential(null)
        return handleAcquireNovitaConsole()
      },
      handleUseCurrentTabUrl,
      handleAutoDetect,
      detectionFeedback,
      confirmMigration,
      keepCurrentSetup,
      undoMigration,
      handleRedetectCheckInMethods,
      handleShowManualForm,
      handleSaveAccount,
      handleClearUrl,
      handleUrlChange,
      handleSubmit,
      handleAutoConfig,
      handleClose,
      retryAccountLoad,
      handleImportCookieAuthSessionCookie,
      handleRecoverCookieSession,
      handleOpenCookiePermissionSettings,
      handleRequestCookieAuthPermissions,
      handleImportSub2apiSession,
      handleAcquireSub2apiSession,
      handleSub2apiUseRefreshTokenChange,
      handleDuplicateAccountWarningCancel,
      handleDuplicateAccountWarningContinue,
      handleDuplicateAccountWarningDisableAndContinue,
      handleManagedSiteConfigPromptClose,
      handleOpenManagedSiteSettings,
      handleAihubmixPostSaveKeyPromptCancel,
      handleAihubmixPostSaveKeyPromptConfirm,
      shouldDeferAccountSaveSuccess,
      handlePostSaveOneTimeSecretClose,
      handlePostSaveKeyProvisioningClose,
      handlePostSaveKeyInputTokenDialogClose,
      handlePostSaveKeyInputTokenCreated,
      getPostSaveKeyInputDialogHandlers,
    },
  }
}
