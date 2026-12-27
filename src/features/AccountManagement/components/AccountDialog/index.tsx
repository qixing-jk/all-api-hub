import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type Ref,
} from "react"
import { useTranslation } from "react-i18next"

import { SiteRequestFeedback } from "~/components/SiteRequestFeedback"
import { Alert, Button, ConfirmDialog, InlineMessage } from "~/components/ui"
import { Modal, MODAL_BODY_SELECTOR } from "~/components/ui/Dialog/Modal"
import { DIALOG_MODES, type DialogMode } from "~/constants/dialogModes"
import AutoDetectErrorAlert from "~/features/AccountManagement/components/AccountDialog/detection/AutoDetectErrorAlert"
import AutoDetectSlowHintAlert from "~/features/AccountManagement/components/AccountDialog/detection/AutoDetectSlowHintAlert"
import { ProtocolTransitionStrip } from "~/features/AccountManagement/components/AccountDialog/detection/ProtocolTransitionStrip"
import { useLoginProviderEvidence } from "~/features/AccountManagement/components/AccountDialog/detection/useLoginProviderEvidence"
import { AccessTokenVerificationGuide } from "~/features/AccountManagement/components/AccountDialog/form/AccessTokenVerificationGuide"
import { resolveRequestyAccessToken } from "~/features/AccountManagement/components/AccountDialog/form/accountCredentialEvidence"
import {
  ACCOUNT_FORM_FEEDBACK_STAGES,
  type AccountFormFeedbackStage,
  type AccountFormSectionId,
} from "~/features/AccountManagement/components/AccountDialog/form/accountFormSections"
import SiteInfoInput from "~/features/AccountManagement/components/AccountDialog/form/SiteInfoInput"
import { getAccountDialogSitePolicy } from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import { NewApiAccessTokenVerificationFeedback } from "~/features/AccountManagement/components/AccountDialog/newApiToken/NewApiAccessTokenVerificationFeedback"
import { NewApiTokenCreator } from "~/features/AccountManagement/components/AccountDialog/newApiToken/NewApiTokenCreator"
import { NEW_API_TOKEN_RECOVERY_REASONS } from "~/features/AccountManagement/components/AccountDialog/newApiToken/tokenVerification"
import { useAccountDialogRecoveryHandoff } from "~/features/AccountManagement/components/AccountDialog/recovery/useAccountDialogRecoveryHandoff"
import { useAccountDialog } from "~/features/AccountManagement/components/AccountDialog/workspace/useAccountDialog"
import { useAccountDataContext } from "~/features/AccountManagement/data/AccountDataContext"
import { useAccountDialogActions } from "~/features/AccountManagement/dialogs/useDialogStateContext"
import type { AddAccountPrefill } from "~/features/AccountManagement/sponsors/types"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { resolveLoginProviderClaims } from "~/services/accountLogin/providerClaims"
import { findAccountSiteProfileForHostname } from "~/services/accounts/accountSiteProfile/urls"
import {
  ACCOUNT_FORM_FIELDS,
  type AccountFormIssue,
} from "~/services/accounts/editing/accountFormValidation"
import {
  isAccessTokenRecoveryError,
  openLoginTab,
} from "~/services/accounts/utils/autoDetectUtils"
import {
  ACCOUNT_SITE_ACCESS_TOKEN_GUIDES,
  getAccountSiteDefinition,
} from "~/services/accountSiteDefinitions"
import {
  isCanonicalAimlApiUrl,
  isCanonicalOpenRouterUrl,
} from "~/services/accountSiteDefinitions/identifiers"
import { isCanonicalRequestyUrl } from "~/services/apiAdapters/requesty/account/accountOnboarding"
import { NEW_API_TOKEN_VALIDATION_STATUSES as VALIDATION_STATUSES } from "~/services/apiService/newApiFamily/accessTokens/protocol"
import { AuthTypeEnum, type DisplaySiteData } from "~/types"
import type {
  AccountMigrationConfirmation,
  AccountSaveResponse,
} from "~/types/serviceResponse"
import { isExtensionPopup } from "~/utils/browser"
import { tryParseHttpUrl } from "~/utils/core/urlParsing"
import { openApiCredentialProfilesPage } from "~/utils/navigation"

import { AccountDialogWorkflowDialogs } from "./AccountDialogWorkflowDialogs"
import ActionButtons from "./ActionButtons"
import DialogHeader from "./DialogHeader"
import { AccountDialogEditor } from "./form/AccountDialogEditor"
import { AccountDialogSiteStep } from "./form/AccountDialogSiteStep"
import type { AccountFormHandle } from "./form/AccountForm"
import { useLoginCheckInResult } from "./login/useLoginCheckInResult"
import { useLoginClaimNavigation } from "./login/useLoginClaimNavigation"
import {
  ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES,
  ACCOUNT_DIALOG_PHASES,
  PROTOCOL_TRANSITION_KINDS,
  type AccountDialogRecoveryState,
} from "./models"
import {
  CompactTokenEntryHeader,
  NewApiTokenCreationHeader,
} from "./newApiToken/AccountTokenSetupHeaders"
import { useAccountTokenSetup } from "./newApiToken/useAccountTokenSetup"
import { useResumeNewApiTokenRecovery } from "./newApiToken/useResumeNewApiTokenRecovery"
import { useAccountMigrationConfirmation } from "./saving/useAccountMigrationConfirmation"
import { useAccountDialogCloseAnalytics } from "./useAccountDialogCloseAnalytics"

const ACCOUNT_FORM_ID = "account-form"

export interface AccountDialogHandle {
  close: () => Promise<void>
}

interface AccountDialogProps {
  ref?: Ref<AccountDialogHandle>
  isOpen: boolean
  onCloseComplete?: () => void
  onClose: () => void
  mode: DialogMode
  account?: DisplaySiteData | null
  prefill?: AddAccountPrefill | null
  recoveryState?: AccountDialogRecoveryState | null
  focusSection?: AccountFormSectionId
  onSuccess: (data: AccountSaveResponse) => void
  onError: (error: unknown) => void
}

/**
 * Modal dialog for creating or editing account credentials with auto-detect support.
 * @param props Component props to control dialog visibility and behavior.
 * @param props.ref Exposes close completion to the session replacement owner.
 * @param props.isOpen Whether the dialog is currently visible.
 * @param props.onCloseComplete Releases the dialog after its closing animation.
 * @param props.onClose Handler invoked when closing without saving.
 * @param props.mode Current dialog mode (add or edit).
 * @param props.account Account data to prefill the form when editing.
 * @param props.prefill Optional add-mode account prefill.
 * @param props.recoveryState Form carried from the popup for token recovery.
 * @param props.focusSection Section the dialog opens on.
 * @param props.onSuccess Callback fired with saved data.
 * @param props.onError Callback fired when submission fails.
 */
export default function AccountDialog({
  ref,
  isOpen,
  onCloseComplete,
  onClose,
  mode,
  account,
  prefill,
  recoveryState,
  focusSection,
  onSuccess,
  onError,
}: AccountDialogProps) {
  const { t } = useTranslation("messages")
  const { t: tAccountDialog } = useTranslation("accountDialog")
  const {
    accounts,
    displayData,
    detectedSiteAccounts,
    detectedAccount,
    reloadAccountsById,
  } = useAccountDataContext()
  const { openEditAccount } = useAccountDialogActions()

  const workspace = useAccountDialog({
    isOpen,
    onClose: () => {
      onClose()
    },
    mode,
    account,
    prefill,
    recoveryState,
    onPostSaveAccountRefresh: reloadAccountsById,
    onSuccess,
  })
  const { state, setters, handlers } = workspace

  const [feedbackStage, setFeedbackStage] = useState<AccountFormFeedbackStage>()
  const [fieldFocus, setFieldFocus] = useState<{
    field: AccountFormIssue["field"]
  }>()
  const detectionPending = useRef(false)
  const lastRecoveryError = useRef<typeof state.detectionError>(null)
  const formElementRef = useRef<HTMLFormElement>(null)
  const accountFormRef = useRef<AccountFormHandle>(null)
  const focusField = useCallback((field: AccountFormIssue["field"]) => {
    setFieldFocus({ field })
  }, [])
  const queueAccessTokenFocus = useCallback(() => {
    focusField(ACCOUNT_FORM_FIELDS.ACCESS_TOKEN)
  }, [focusField])

  useEffect(() => {
    if (isOpen) return
    setFeedbackStage(undefined)
    setFieldFocus(undefined)
    detectionPending.current = false
    lastRecoveryError.current = null
  }, [isOpen])

  useEffect(() => {
    if (
      handlers.detectionFeedback?.kind !==
      PROTOCOL_TRANSITION_KINDS.StagedMigration
    )
      return
    focusField(ACCOUNT_FORM_FIELDS.ACCESS_TOKEN)
    const body =
      formElementRef.current?.closest<HTMLElement>(MODAL_BODY_SELECTOR)
    if (body) body.scrollTop = 0
  }, [focusField, handlers.detectionFeedback?.kind])

  // Login-context claims are read from the already-loaded account list, which
  // refreshes with account changes; the edited account never claims against
  // itself, so its own stored selection stays changeable and clearable. The
  // same last-login evidence the scheduler uses keeps the greyed-out option in
  // step with what a run would actually skip.
  const loginProviderEvidence = useLoginProviderEvidence({
    enabled: isOpen,
    refreshKey: accounts,
  })
  const claimTarget = useMemo(
    () => ({
      site_url: state.url,
      site_type: state.siteType,
      authType: state.authType,
      checkIn: state.checkIn,
      login: state.login,
      disabled: account?.disabled,
      id: account?.id,
    }),
    [
      account?.id,
      account?.disabled,
      state.url,
      state.siteType,
      state.authType,
      state.checkIn,
      state.login,
    ],
  )
  const claimedLoginProviders = useMemo(
    () =>
      resolveLoginProviderClaims({
        accounts,
        target: claimTarget,
        evidence: loginProviderEvidence,
      }),
    [accounts, claimTarget, loginProviderEvidence],
  )

  const saveAccountForm = async (options?: {
    migrationConfirmation: AccountMigrationConfirmation
  }) => {
    if (
      isAccountSubmissionBlocked ||
      recoveryContinuation?.isOpening ||
      state.isSaving ||
      state.isAutoConfiguring
    )
      return
    if (hasValidationIssues) {
      reviewIssues()
      return
    }
    if (!state.isFormValid) return
    // The toast action runs outside the form's native submit event.
    if (
      options?.migrationConfirmation &&
      !formElementRef.current?.reportValidity()
    )
      return
    cancelTokenVerification()
    const result = await handlers.handleSaveAccount(options)
    if (result?.success) onSuccess(result)
    return result
  }
  const saveWithMigrationConfirmation = useAccountMigrationConfirmation({
    account,
    isOpen,
    mode,
    state,
    saveAccountForm,
  })

  const checkInResult = useLoginCheckInResult(isOpen ? account?.id : undefined)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (tokenStep) {
      finishTokenEntry(state.accessToken, true)
      return
    }
    if (state.isLoadingAccount || state.accountLoadError) return
    try {
      if (
        mode === DIALOG_MODES.ADD &&
        state.phase === ACCOUNT_DIALOG_PHASES.SITE_INPUT
      ) {
        if (state.url.trim() && !state.isDetecting) {
          await handlers.handleAutoDetect()
        }
        return
      }
      await saveWithMigrationConfirmation()
    } catch (error) {
      onError(error)
    }
  }

  const detectedDisplayAccount =
    displayData.find((acc) => acc.id === detectedAccount?.id) ?? null
  const showEntryAuthTypeSelector =
    mode === DIALOG_MODES.ADD &&
    state.phase === ACCOUNT_DIALOG_PHASES.SITE_INPUT
  const addModeSiteInfoProps =
    mode === DIALOG_MODES.ADD
      ? {
          currentTabUrl: state.currentTabUrl,
          isCurrentSiteAdded: detectedSiteAccounts.length > 0,
          detectedAccount: detectedDisplayAccount,
          onUseCurrentTab: handlers.handleUseCurrentTabUrl,
          onEditAccount: openEditAccount,
        }
      : {}
  const cookieAuthPermissionProps = {
    cookieAuthPermissionsGranted: state.cookieAuthPermissionsGranted,
    isRequestingCookieAuthPermissions: state.isRequestingCookieAuthPermissions,
    onRequestCookieAuthPermissions: handlers.handleRequestCookieAuthPermissions,
  }
  // Use the console's browser-login guidance before detection sets the draft type.
  const entryUrl = showEntryAuthTypeSelector ? tryParseHttpUrl(state.url) : null
  const entryProfile = entryUrl
    ? findAccountSiteProfileForHostname(entryUrl.hostname)
    : null
  const consoleEntry =
    entryProfile?.auth.readsWalletFromConsole &&
    entryProfile.urls.storageOrigin === entryUrl?.origin
  const currentSitePolicy = getAccountDialogSitePolicy(
    consoleEntry ? entryProfile.siteType : state.siteType,
    state.url,
    mode,
    state.authType,
  )
  const siteOnboarding = getAccountSiteDefinition(state.siteType)?.onboarding
  const isAimlApiSite = isCanonicalAimlApiUrl(state.url)
  const isRequestySite = isCanonicalRequestyUrl(state.url)
  const hasManagementAccessToken = isRequestySite
    ? Boolean(
        resolveRequestyAccessToken(
          state.accessToken,
          state.credentialScope,
        )?.trim(),
      )
    : isAimlApiSite && Boolean(state.accessToken.trim())
  const credentialVerification =
    state.credentialVerification &&
    (!isAimlApiSite ||
      state.credentialVerification.aimlApiKey === state.draft.aimlApiKey) &&
    state.credentialVerification.accessToken === state.accessToken &&
    state.credentialVerification.siteType === state.siteType &&
    state.credentialVerification.userId === state.userId
      ? state.credentialVerification
      : undefined
  const hasInlineCredentialError =
    credentialVerification?.status ===
      ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES.Error &&
    state.novitaCredentialOperation !== "account" &&
    siteOnboarding?.accessTokenVerificationGuide?.copy ===
      ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.Novita
  const needsAimlApiVerification =
    isAimlApiSite &&
    credentialVerification?.status !==
      ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES.Success

  const manualAddGuideAnchor = siteOnboarding?.manualAddGuideAnchor
  const isOpenRouterBootstrap = isCanonicalOpenRouterUrl(state.url)
  const isAimlApiBootstrap = isAimlApiSite && !hasManagementAccessToken
  const managementKeySiteName = isAimlApiBootstrap
    ? "AI/ML API"
    : isRequestySite && !hasManagementAccessToken
      ? "Requesty"
      : undefined
  const managementKeyAction = managementKeySiteName
    ? tAccountDialog("mode.createManagementKey", {
        siteName: managementKeySiteName,
      })
    : tAccountDialog("mode.createOpenRouterManagementKey")
  const connectBrowserSession = currentSitePolicy.connectBrowserSession
  const autoDetectPresentation =
    isOpenRouterBootstrap || managementKeySiteName
      ? {
          action: {
            idleLabel: managementKeyAction,
            pendingLabel: managementKeySiteName
              ? tAccountDialog("mode.creatingManagementKey", {
                  siteName: managementKeySiteName,
                })
              : tAccountDialog("mode.creatingOpenRouterManagementKey"),
            reDetectLabel: managementKeyAction,
            multiline: true,
          },
          info: {
            title: managementKeySiteName
              ? tAccountDialog("infoPanel.managementKeyBootstrap", {
                  siteName: managementKeySiteName,
                })
              : tAccountDialog("infoPanel.openrouterBootstrap"),
            description: isAimlApiBootstrap
              ? tAccountDialog("infoPanel.aimlapiBootstrapInfo")
              : managementKeySiteName
                ? tAccountDialog("infoPanel.managementKeyBootstrapInfo", {
                    siteName: managementKeySiteName,
                  })
                : tAccountDialog("infoPanel.openrouterBootstrapInfo"),
          },
        }
      : connectBrowserSession
        ? {
            action: {
              idleLabel: tAccountDialog("mode.refreshBrowserSession"),
              pendingLabel: tAccountDialog("mode.detecting"),
              reDetectLabel: tAccountDialog("mode.refreshBrowserSession"),
              multiline: true,
            },
            info: {
              title: tAccountDialog("mode.refreshBrowserSession"),
              description: tAccountDialog("infoPanel.refreshBrowserSession"),
            },
          }
        : undefined
  const dialogTitle =
    mode === DIALOG_MODES.ADD
      ? tAccountDialog("title.add")
      : tAccountDialog("title.edit")
  const sharedSiteInfoInputProps = {
    url: state.url,
    onUrlChange: handlers.handleUrlChange,
    isDetected: state.isDetected,
    onClearUrl: handlers.handleClearUrl,
    sitePolicy: currentSitePolicy,
    isEditMode: mode === DIALOG_MODES.EDIT,
    savedAccountUserId: account ? String(account.userId ?? "") : "",
    ...cookieAuthPermissionProps,
    ...addModeSiteInfoProps,
  }
  const siteInfoInputProps: ComponentProps<typeof SiteInfoInput> =
    showEntryAuthTypeSelector
      ? {
          ...sharedSiteInfoInputProps,
          showAuthTypeSelector: true,
          // Show the browser login option without enabling stored Cookie import.
          sitePolicy: consoleEntry
            ? { ...currentSitePolicy, allowCookieAuthSession: true }
            : currentSitePolicy,
          authType: state.authType,
          onAuthTypeChange: setters.setAuthType,
        }
      : sharedSiteInfoInputProps

  const handleOpenApiCredentialProfilesFromDetectFailure = () => {
    void openApiCredentialProfilesPage()
    handleClose()
  }

  const openRouterRecovery = state.openRouterBootstrapRecovery
  const showOpenRouterManualRevocation = Boolean(
    openRouterRecovery?.requiresManualRecovery,
  )
  const showOpenRouterRecovery = Boolean(
    openRouterRecovery?.message || showOpenRouterManualRevocation,
  )

  const showAccountForm =
    state.phase === ACCOUNT_DIALOG_PHASES.ACCOUNT_FORM &&
    !state.isLoadingAccount &&
    !state.accountLoadError
  const { requestClaimOwnerEdit, confirmation } = useLoginClaimNavigation({
    editableAccountId:
      isOpen && !recoveryState && mode === DIALOG_MODES.EDIT
        ? account?.id
        : undefined,
    showAccountForm: isOpen && showAccountForm,
    claimTarget,
    claimedLoginProviders,
    draft: state.draft,
    displayData,
    openEditAccount,
  })

  const isAccountSubmissionBlocked =
    !showAccountForm || (mode === DIALOG_MODES.ADD && needsAimlApiVerification)
  const validationIssues = state.validationIssues
  const hasValidationIssues = showAccountForm && validationIssues.length > 0
  const firstIssue = validationIssues[0]
  const tokenSetup = useAccountTokenSetup({
    state,
    mode,
    isOpen,
    showAccountForm,
    validationIssues,
    accountFormRef,
    setAccessToken: setters.setAccessToken,
    focusField,
  })
  const {
    canEnterTokenStep,
    canVerifyToken,
    tokenRecoveryHandled,
    showTokenSetup,
    tokenStep,
    activeTokenSetup,
    tokenRecoveryReason,
    tokenNeedsReplacement,
    hasVerifiedCreatedToken,
    tokenVerificationStatus,
    cancelTokenVerification,
    finishTokenEntry,
    openFullForm,
    setCompactAccount,
    tokenStepActions,
    setTokenStepActions,
    creation,
  } = tokenSetup
  const needsTokenHandoff =
    isAccessTokenRecoveryError(state.detectionError) ||
    siteOnboarding?.accessTokenVerificationGuide?.copy ===
      ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.Novita ||
    siteOnboarding?.accessTokenVerificationGuide?.copy ===
      ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.TeamRouter ||
    Boolean(tokenRecoveryReason)
  const recoveryContinuation = useAccountDialogRecoveryHandoff({
    enabled: isOpen && isExtensionPopup(),
    state:
      state.cookieRecoveryState ??
      state.sub2apiLoginRecoveryState ??
      (needsTokenHandoff ? state.tokenRecoveryState : null) ??
      null,
  })
  const accessTokenContinuation =
    state.cookieRecoveryState || state.sub2apiLoginRecoveryState
      ? undefined
      : recoveryContinuation
  const cookieRecoveryContinuation = state.cookieRecoveryState
    ? recoveryContinuation
    : undefined
  const sub2apiSessionContinuation = state.sub2apiLoginRecoveryState
    ? recoveryContinuation
    : undefined
  const isCreatingToken = creation.isOpen
  const observeClose = useAccountDialogCloseAnalytics({
    isOpen,
    mode,
    state,
    submissionBlocked: Boolean(
      isAccountSubmissionBlocked || recoveryContinuation?.isOpening,
    ),
    needsAimlApiVerification,
    validationIssueCount: validationIssues.length,
  })
  const { handleClose: closeAccountDialog } = handlers
  const handleClose = useCallback(() => {
    observeClose()
    cancelTokenVerification()
    return closeAccountDialog()
  }, [observeClose, cancelTokenVerification, closeAccountDialog])
  useImperativeHandle(ref, () => ({ close: handleClose }), [handleClose])

  const reviewIssues = () => {
    if (!firstIssue) return
    setFeedbackStage(ACCOUNT_FORM_FEEDBACK_STAGES.SUBMITTED)
    focusField(firstIssue.field)
  }

  const hasDetectionAlert = Boolean(
    state.detectionError &&
    !handlers.detectionFeedback &&
    !hasInlineCredentialError &&
    !activeTokenSetup &&
    !tokenRecoveryHandled,
  )
  const hasTopBanner =
    hasDetectionAlert ||
    Boolean(handlers.detectionFeedback) ||
    Boolean(openRouterRecovery && showOpenRouterRecovery)

  useEffect(() => {
    if (!isOpen) return
    if (state.isDetecting) {
      detectionPending.current = true
      return
    }
    if (!showAccountForm) return
    const accessTokenRecovery = isAccessTokenRecoveryError(state.detectionError)
    const newRecovery =
      accessTokenRecovery && state.detectionError !== lastRecoveryError.current
    const justDetected = detectionPending.current
    detectionPending.current = false
    lastRecoveryError.current = state.detectionError
    if (!justDetected && !newRecovery) return
    setFeedbackStage(ACCOUNT_FORM_FEEDBACK_STAGES.DETECTED)
    setCompactAccount(canEnterTokenStep)
    if (hasTopBanner) {
      const body =
        formElementRef.current?.closest<HTMLElement>(MODAL_BODY_SELECTOR)
      if (body) body.scrollTop = 0
      return
    }
    if (firstIssue) focusField(firstIssue.field)
    else if (showTokenSetup) queueAccessTokenFocus()
  }, [
    isOpen,
    state.isDetecting,
    state.detectionError,
    showAccountForm,
    canEnterTokenStep,
    hasTopBanner,
    firstIssue,
    focusField,
    queueAccessTokenFocus,
    setCompactAccount,
    showTokenSetup,
  ])

  const { siteOpenFailed, clearSiteOpenFailure } = useResumeNewApiTokenRecovery(
    {
      isOpen,
      showAccountForm,
      recoveryState,
      siteType: state.siteType,
      url: state.url,
      userId: state.userId,
      startTokenCreation: creation.start,
      focusAccessToken: queueAccessTokenFocus,
    },
  )

  useEffect(() => {
    if (!fieldFocus || !showAccountForm || isCreatingToken) return
    accountFormRef.current?.focusIssue(fieldFocus.field)
    setFieldFocus(undefined)
  }, [fieldFocus, showAccountForm, isCreatingToken])

  const tokenCreationTitle = creation.reviewing
    ? tAccountDialog("tokenCreation.reviewTokens")
    : tAccountDialog("tokenCreation.title")
  const focusAccessToken = () => {
    clearSiteOpenFailure()
    accountFormRef.current?.focusAccessToken()
  }
  const migrationNeedsTokenGuide =
    handlers.detectionFeedback?.kind ===
      PROTOCOL_TRANSITION_KINDS.StagedMigration &&
    !state.accessToken.trim() &&
    state.authType === AuthTypeEnum.AccessToken
  const focusReturnToRedetect = useCallback(() => {
    window.setTimeout(() => {
      document
        .querySelector<HTMLButtonElement>(
          '[data-testid="account-dialog-redetect-button"]',
        )
        ?.focus()
    }, 0)
  }, [])
  const focusAfterMigration = useCallback(() => {
    if (migrationNeedsTokenGuide) {
      accountFormRef.current?.focusAccessToken()
      return
    }
    focusReturnToRedetect()
  }, [focusReturnToRedetect, migrationNeedsTokenGuide])
  const displayedTokenRecoveryReason =
    handlers.detectionFeedback?.kind ===
    PROTOCOL_TRANSITION_KINDS.PendingMigration
      ? undefined
      : (tokenRecoveryReason ??
        (migrationNeedsTokenGuide
          ? NEW_API_TOKEN_RECOVERY_REASONS.MISSING
          : undefined))
  const accessTokenSetup = displayedTokenRecoveryReason ? (
    <AccessTokenVerificationGuide
      recoveryReason={displayedTokenRecoveryReason}
      siteUrl={state.url}
      siteType={state.siteType}
      manualAddGuideAnchor={manualAddGuideAnchor}
      continuation={accessTokenContinuation}
      onPrepareAccessTokenInput={focusAccessToken}
      onStartTokenCreation={creation.start}
      tokenActionsTarget={tokenStep ? tokenStepActions : undefined}
      externalNavigationFailed={siteOpenFailed}
    />
  ) : siteOpenFailed ? (
    <InlineMessage role="alert" tone="warning" size="sm">
      {tAccountDialog("accessTokenVerification.openSecurityFailed")}
    </InlineMessage>
  ) : undefined
  const detectionAlert =
    hasDetectionAlert && state.detectionError ? (
      <AutoDetectErrorAlert
        error={state.detectionError}
        siteUrl={state.url}
        siteType={state.siteType}
        accessTokenContinuation={accessTokenContinuation}
        manualAddGuideAnchor={
          mode === DIALOG_MODES.ADD ? manualAddGuideAnchor : undefined
        }
        onPrepareAccessTokenInput={focusAccessToken}
        onRetryAutoDetect={handlers.handleAutoDetect}
        onApiCredentialProfilesClick={
          handleOpenApiCredentialProfilesFromDetectFailure
        }
      />
    ) : null
  const tokenHost = tokenStep ? tryParseHttpUrl(state.url)?.host : undefined
  const compactTitle = tAccountDialog("validation.tokenNeeded", {
    site: state.siteName || tokenHost || state.url,
  })
  const detectedDetails = [state.draft.username, tokenHost]
    .filter(Boolean)
    .join(" · ")
  const tokenFeedback = canVerifyToken ? (
    <NewApiAccessTokenVerificationFeedback
      status={tokenVerificationStatus}
      created={hasVerifiedCreatedToken}
    />
  ) : undefined
  const tokenFeedbackVariant = tokenNeedsReplacement
    ? "warning"
    : tokenVerificationStatus === VALIDATION_STATUSES.VALID ||
        (!tokenVerificationStatus && hasVerifiedCreatedToken)
      ? "success"
      : undefined

  return (
    <>
      <Modal
        isOpen={isOpen}
        onCloseComplete={onCloseComplete}
        focusWorkflowId={ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog}
        onClose={handleClose}
        size={tokenStep ? (isCreatingToken ? "lg" : "md") : "xl"}
        panelClassName={
          mode === DIALOG_MODES.EDIT
            ? "h-[calc(100dvh-2rem)] sm:h-[calc(100dvh-4rem)]"
            : tokenStep && !isCreatingToken
              ? "max-w-lg"
              : undefined
        }
        title={
          isCreatingToken
            ? tokenCreationTitle
            : tokenStep
              ? compactTitle
              : dialogTitle
        }
        showCloseButton={!isCreatingToken}
        closeOnEsc={!isCreatingToken}
        closeOnBackdropClick={!isCreatingToken}
        panelTestId={ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog}
        header={
          isCreatingToken ? (
            <NewApiTokenCreationHeader
              title={tokenCreationTitle}
              siteUrl={state.url}
              siteName={state.siteName}
              headingRef={creation.headingRef}
              busy={creation.busy}
              reviewing={creation.reviewing}
              onBack={
                creation.reviewing
                  ? () => creation.setReviewing(false)
                  : creation.goBack
              }
            />
          ) : tokenStep ? (
            <CompactTokenEntryHeader
              title={compactTitle}
              details={detectedDetails}
              onOpenFullForm={openFullForm}
            />
          ) : (
            <DialogHeader mode={mode} />
          )
        }
        footer={
          isCreatingToken ? (
            <div ref={creation.setFooter} />
          ) : (
            <>
              {state.showProvisioningHint &&
                state.phase === ACCOUNT_DIALOG_PHASES.ACCOUNT_FORM &&
                !tokenStep && (
                  <p className="mb-density-2 text-xs text-muted-foreground">
                    {tAccountDialog("backgroundKeys.notice")}
                  </p>
                )}
              <ActionButtons
                balanceOnly={siteOnboarding?.balanceOnly}
                showAccountActions={activeTokenSetup}
                compactTokenActions={
                  tokenStep ? (
                    <div
                      ref={setTokenStepActions}
                      className="w-full min-w-0 sm:ml-auto sm:w-auto"
                    />
                  ) : undefined
                }
                migrationStaged={
                  handlers.detectionFeedback?.kind ===
                  PROTOCOL_TRANSITION_KINDS.StagedMigration
                }
                hasValidationIssues={hasValidationIssues}
                mode={mode}
                url={state.url}
                autoDetectPresentation={autoDetectPresentation?.action}
                phase={state.phase}
                formSource={state.formSource}
                retryAt={state.siteRetryAt}
                isDetecting={state.isDetecting}
                onAutoDetect={handlers.handleAutoDetect}
                detectFromCredential={
                  needsAimlApiVerification && hasManagementAccessToken
                }
                onShowManualForm={handlers.handleShowManualForm}
                onClose={handleClose}
                isFormValid={state.isFormValid}
                isSubmissionBlocked={
                  isAccountSubmissionBlocked || recoveryContinuation?.isOpening
                }
                isSaving={state.isSaving}
                onAutoConfig={async () => {
                  if (!formElementRef.current?.reportValidity()) return
                  cancelTokenVerification()
                  return handlers.handleAutoConfig()
                }}
                isAutoConfiguring={state.isAutoConfiguring}
                accountPostSaveWorkflowStep={state.accountPostSaveWorkflowStep}
                // ensure submit button in footer can submit the form by linking via form id
                formId={ACCOUNT_FORM_ID}
              />
            </>
          )
        }
      >
        {isCreatingToken && (
          <div key="token-creation" ref={creation.bodyRef}>
            <NewApiTokenCreator
              siteUrl={state.url}
              userId={state.userId}
              onReturnToAccount={creation.goBack}
              reviewing={creation.reviewing}
              onReviewingChange={creation.setReviewing}
              footer={creation.footer}
              onBusyChange={creation.setBusy}
              onCreated={creation.finish}
            />
          </div>
        )}
        <div hidden={isCreatingToken}>
          <form
            ref={formElementRef}
            id={ACCOUNT_FORM_ID}
            onSubmit={handleSubmit}
            noValidate={hasValidationIssues}
            inert={recoveryContinuation?.isOpening}
            className="flex flex-col gap-x-2 gap-y-density-2"
            data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.accountForm}
            data-account-form-ready={showAccountForm ? "" : undefined}
          >
            {state.accountLoadError && (
              <Alert
                variant="destructive"
                title={tAccountDialog("messages.loadFailed")}
                data-testid="account-dialog-load-error"
              >
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handlers.retryAccountLoad()}
                >
                  {t("common:actions.retry")}
                </Button>
              </Alert>
            )}
            {state.isDetecting && (
              <span role="status" className="sr-only">
                {tAccountDialog("reDetect.detectingAnnouncement")}
              </span>
            )}
            {detectionAlert}
            {handlers.detectionFeedback && (
              <ProtocolTransitionStrip
                feedback={handlers.detectionFeedback}
                savedUsername={account?.username}
                savedUserId={account ? String(account.userId ?? "") : undefined}
                onConfirmMigration={handlers.confirmMigration}
                onKeepCurrentSetup={handlers.keepCurrentSetup}
                onUndoMigration={handlers.undoMigration}
                onRetry={handlers.handleAutoDetect}
                onOpenLogin={() => {
                  void openLoginTab(state.url, state.siteType)
                }}
                onFillDetectedUserId={() => {
                  const feedback = handlers.detectionFeedback
                  if (
                    feedback?.kind !==
                      PROTOCOL_TRANSITION_KINDS.SavedIdentityMissing ||
                    !feedback.detectedUserId
                  )
                    return
                  setters.setUserId(feedback.detectedUserId)
                  if (feedback.detectedUsername)
                    setters.setUsername(feedback.detectedUsername)
                  handlers.keepCurrentSetup()
                  focusField(ACCOUNT_FORM_FIELDS.USER_ID)
                }}
                onFocusAfterMigration={focusAfterMigration}
                onFocusReturn={focusReturnToRedetect}
              />
            )}

            {openRouterRecovery && showOpenRouterRecovery && (
              <Alert
                variant="warning"
                title={tAccountDialog("openrouterBootstrapRecovery.title")}
                tabIndex={-1}
                aria-live="assertive"
                aria-atomic="true"
              >
                <div className="space-y-density-2 text-sm leading-relaxed">
                  {openRouterRecovery.message && (
                    <p>{openRouterRecovery.message}</p>
                  )}
                  {showOpenRouterManualRevocation && (
                    <>
                      {openRouterRecovery.label && (
                        <p>
                          {tAccountDialog("openrouterBootstrapRecovery.label", {
                            label: openRouterRecovery.label,
                          })}
                        </p>
                      )}
                      <p>
                        {tAccountDialog(
                          "openrouterBootstrapRecovery.manualRevocation",
                        )}
                      </p>
                    </>
                  )}
                </div>
              </Alert>
            )}

            {(state.siteWait || state.siteRetryAt) && (
              <SiteRequestFeedback
                wait={state.siteWait}
                retryAt={state.siteRetryAt}
                onCancel={handlers.cancelSiteWait}
                retryMessage={tAccountDialog(
                  "common:siteWait.detectionLimited",
                )}
              />
            )}
            {state.isDetecting &&
              state.isDetectingSlow &&
              !state.siteWait &&
              !state.siteRetryAt && <AutoDetectSlowHintAlert />}

            <AccountDialogSiteStep
              isOpen={isOpen}
              mode={mode}
              phase={state.phase}
              formSource={state.formSource}
              siteInfoInput={<SiteInfoInput {...siteInfoInputProps} />}
              autoDetectPresentation={autoDetectPresentation?.info}
              manualAddGuideAnchor={
                state.detectionError ? undefined : manualAddGuideAnchor
              }
              onApplyPrefill={(nextPrefill) => {
                handlers.handleUrlChange(nextPrefill.siteUrl, {
                  applyAuthDefault: false,
                })
                setters.setSiteType(nextPrefill.siteType)
                if (nextPrefill.authType)
                  setters.setAuthType(nextPrefill.authType)
              }}
            />

            {state.isLoadingAccount && (
              <div
                className="min-h-0 flex-1"
                aria-busy="true"
                data-testid="account-dialog-loading"
              >
                <span role="status" className="sr-only">
                  {t("common:status.loading")}
                </span>
              </div>
            )}
            {showAccountForm && (
              <AccountDialogEditor
                workspace={workspace}
                autoDetectPresentation={autoDetectPresentation?.action}
                account={account}
                mode={mode}
                formRef={accountFormRef}
                siteInfoInput={<SiteInfoInput {...siteInfoInputProps} />}
                sitePolicy={currentSitePolicy}
                claimedLoginProviders={claimedLoginProviders}
                loginProviderEvidence={loginProviderEvidence}
                checkInResult={checkInResult}
                onEditClaimOwner={requestClaimOwnerEdit}
                feedbackStage={feedbackStage}
                focusSection={focusSection}
                tokenSetup={tokenSetup}
                accessTokenSetup={accessTokenSetup}
                accessTokenFeedback={tokenFeedback}
                accessTokenFeedbackVariant={tokenFeedbackVariant}
                accessTokenContinuation={accessTokenContinuation}
                onPrepareAccessTokenInput={focusAccessToken}
                cookieRecoveryContinuation={cookieRecoveryContinuation}
                sub2apiSessionContinuation={sub2apiSessionContinuation}
                credentialVerification={credentialVerification}
                hasInlineCredentialError={hasInlineCredentialError}
                manualAddGuideAnchor={manualAddGuideAnchor}
              />
            )}
          </form>
        </div>
      </Modal>

      <AccountDialogWorkflowDialogs state={state} handlers={handlers} />
      <ConfirmDialog
        {...confirmation}
        intent="warning"
        autoFocusCancel
        title={tAccountDialog("login.leaveWithUnsavedChangesTitle")}
        description={tAccountDialog("login.leaveWithUnsavedChangesDescription")}
        confirmLabel={tAccountDialog("login.leaveAndEditOwner")}
        cancelLabel={tAccountDialog("login.keepEditing")}
      />
    </>
  )
}
