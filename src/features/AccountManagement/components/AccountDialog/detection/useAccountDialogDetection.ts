import {
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react"
import { useTranslation } from "react-i18next"

import { DIALOG_MODES, type DialogMode } from "~/constants/dialogModes"
import {
  isAccountSiteType,
  SITE_TYPES,
  type AccountSiteType,
} from "~/constants/siteType"
import {
  buildDraftFromAutoDetectResult,
  mergeAutoDetectRecoveryIntoDraft,
  normalizeDetectedCheckIn,
  resolveAutoDetectRecovery,
} from "~/features/AccountManagement/components/AccountDialog/detection/autoDetectDraft"
import { type useAccountAutoDetection } from "~/features/AccountManagement/components/AccountDialog/detection/useAccountAutoDetection"
import { type useAccountCurrentTab } from "~/features/AccountManagement/components/AccountDialog/detection/useAccountCurrentTab"
import type { createAccountCredentialEvidence } from "~/features/AccountManagement/components/AccountDialog/form/accountCredentialEvidence"
import {
  getAccountDialogSitePolicy,
  shouldAutoImportCookieAuthForAccountDialogSite,
} from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import { type useAccountCookieSession } from "~/features/AccountManagement/components/AccountDialog/form/useAccountCookieSession"
import { type useOpenRouterAccountOnboarding } from "~/features/AccountManagement/components/AccountDialog/form/useOpenRouterAccountOnboarding"
import { type useSub2ApiAccountSession } from "~/features/AccountManagement/components/AccountDialog/form/useSub2ApiAccountSession"
import {
  ACCOUNT_DIALOG_FORM_SOURCES,
  type AccountDialogDraft,
  type AccountDialogFormSource,
} from "~/features/AccountManagement/components/AccountDialog/models"
import { type useAccountDuplicateConfirmation } from "~/features/AccountManagement/components/AccountDialog/saving/useAccountDuplicateConfirmation"
import toast from "~/lib/notify"
import { type autoDetectAccount } from "~/services/accounts/accountAutoDetection"
import type { AccountAutoDetectRecoveryData } from "~/services/accounts/autoDetect/recovery"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { type AuthTypeEnum } from "~/types"
import type { CheckInMethodSelection } from "~/types/checkIn"
import { getErrorMessage } from "~/utils/core/error"

type DetectionInput = {
  context: {
    mode: DialogMode
    url: string
    draft: AccountDialogDraft
    formSource: AccountDialogFormSource
    isDetected: boolean
    savedAccount?: { siteType: AccountSiteType; userId: string } | null
  }
  evidence: {
    credentialEvidence: ReturnType<typeof createAccountCredentialEvidence>
    automaticExecutionPreferenceChangedRef: RefObject<boolean>
    checkInDiscoveryBaseSelectionRef: RefObject<CheckInMethodSelection | null>
    selectedSiteTypeRef: RefObject<AccountSiteType>
    hasExplicitAuthTypeRef: RefObject<boolean>
  }
  form: {
    setDraft: Dispatch<SetStateAction<AccountDialogDraft>>
    updateDraft: (
      update: (previous: AccountDialogDraft) => AccountDialogDraft,
    ) => void
    setSiteType: (value: AccountSiteType) => void
    setAccessToken: (value: string) => void
    setAuthType: (value: AuthTypeEnum) => void
    updateAccessToken: (
      value: string,
      scope?: { url: string; siteType: AccountSiteType },
    ) => void
    enterForm: (source: AccountDialogFormSource) => void
  }
  autoDetection: Pick<ReturnType<typeof useAccountAutoDetection>, "run">
  sub2ApiSession: Pick<
    ReturnType<typeof useSub2ApiAccountSession>,
    | "hasUserChangedRefreshMode"
    | "rememberBoundSessionUrl"
    | "clearBoundSessionUrl"
  >
  cookieSession: Pick<
    ReturnType<typeof useAccountCookieSession>,
    "importAutomatically"
  >
  currentTab: Pick<
    ReturnType<typeof useAccountCurrentTab>,
    "rememberCookieStore"
  >
  onboarding: Pick<
    ReturnType<typeof useOpenRouterAccountOnboarding>,
    "tryPrepareForStart" | "abandonForOtherAutoDetect"
  >
  duplicateConfirmation: Pick<
    ReturnType<typeof useAccountDuplicateConfirmation>,
    "confirm"
  >
}
/** Apply detected identities and recoverable credentials within the current draft session. */
export function useAccountDialogDetection({
  context,
  evidence,
  form,
  autoDetection,
  sub2ApiSession,
  cookieSession,
  currentTab,
  onboarding,
  duplicateConfirmation,
}: DetectionInput) {
  const { t } = useTranslation(["accountDialog", "settings", "messages"])
  const { mode, url, draft, formSource, isDetected, savedAccount } = context
  const { siteType, checkIn, authType, cookieAuthSessionCookie } = draft
  const currentCookie = useRef(cookieAuthSessionCookie)
  currentCookie.current = cookieAuthSessionCookie
  const {
    credentialEvidence,
    automaticExecutionPreferenceChangedRef,
    checkInDiscoveryBaseSelectionRef,
    selectedSiteTypeRef,
    hasExplicitAuthTypeRef,
  } = evidence
  const {
    setDraft,
    updateDraft,
    setSiteType,
    setAccessToken,
    setAuthType,
    updateAccessToken,
    enterForm,
  } = form
  const { importAutomatically: importCookieAutomatically } = cookieSession
  const { rememberCookieStore } = currentTab
  const {
    tryPrepareForStart: tryPrepareOpenRouterOnboardingStart,
    abandonForOtherAutoDetect: abandonOpenRouterOnboardingForOtherAutoDetect,
  } = onboarding
  const { confirm: confirmDuplicateAccount } = duplicateConfirmation
  const applyAutoDetectedData = async (
    resultData: NonNullable<
      Awaited<ReturnType<typeof autoDetectAccount>>["data"]
    >,
    isCurrent: () => boolean,
  ) => {
    if (!isCurrent()) return false
    const detectedUserId = normalizeAccountIdentity(resultData.userId)
    const savedUserId = normalizeAccountIdentity(savedAccount?.userId)
    if (
      mode === DIALOG_MODES.EDIT &&
      savedAccount &&
      isAccountSiteType(resultData.siteType) &&
      resultData.siteType !== SITE_TYPES.UNKNOWN &&
      resultData.siteType !== savedAccount.siteType &&
      (!detectedUserId || !savedUserId || detectedUserId !== savedUserId)
    ) {
      toast.error(t("accountDialog:messages.autoDetectIdentityMismatch"))
      return false
    }
    rememberCookieStore(resultData.fetchContext?.cookieStoreId)

    const detectedCheckIn = normalizeDetectedCheckIn(resultData.checkIn)
    const preserveExistingCheckIn =
      mode === DIALOG_MODES.EDIT ||
      formSource === ACCOUNT_DIALOG_FORM_SOURCES.DETECTED
    const nextSiteType = isAccountSiteType(resultData.siteType)
      ? resultData.siteType
      : siteType
    credentialEvidence.rememberScope({
      url: url.trim(),
      siteType: nextSiteType,
    })
    const policy = getAccountDialogSitePolicy(nextSiteType)

    if (
      mode === DIALOG_MODES.EDIT &&
      detectedCheckIn.methodKnowledge.lastFullDiscoveryAt !== undefined &&
      !checkInDiscoveryBaseSelectionRef.current
    ) {
      checkInDiscoveryBaseSelectionRef.current = { ...checkIn.selection }
    }

    if (
      currentCookie.current === cookieAuthSessionCookie &&
      shouldAutoImportCookieAuthForAccountDialogSite({
        policy,
        authType: resultData.authType ?? authType,
        cookieAuthSessionCookie,
        url,
      })
    ) {
      if (
        !(await importCookieAutomatically(isCurrent, {
          site_type: nextSiteType,
          site_url: url,
          account_info: { id: resultData.userId },
        }))
      )
        return false
    }
    if (!isCurrent()) return false

    if (policy.allowSub2ApiRefreshTokenState) {
      if (resultData.sub2apiWebsiteSessionBound === true)
        sub2ApiSession.rememberBoundSessionUrl(url.trim())
      else sub2ApiSession.clearBoundSessionUrl()
    }

    // Keep the identity stable until its automatic Cookie import completes.
    setDraft((prev) => {
      return buildDraftFromAutoDetectResult({
        draft: prev,
        siteUrl: url,
        resultData,
        nextSiteType,
        nextCheckIn: detectedCheckIn,
        preserveExistingCheckIn,
        automaticExecutionPreferenceChanged:
          automaticExecutionPreferenceChangedRef.current,
        mode,
        policy,
      })
    })

    enterForm(ACCOUNT_DIALOG_FORM_SOURCES.DETECTED)
    if (mode === DIALOG_MODES.EDIT) {
      toast.success(t("messages.autoDetectSuccess"))
    }
    return true
  }

  const applyAutoDetectRecoveryData = (
    recoveryData: AccountAutoDetectRecoveryData | undefined,
    contextSiteType: AccountSiteType | undefined,
    accessTokenVerificationRequired?: boolean,
  ) => {
    const recovery = resolveAutoDetectRecovery({
      recoveryData,
      contextSiteType,
      currentSiteType: selectedSiteTypeRef.current,
      canAdoptSiteType: mode === DIALOG_MODES.ADD,
      ...(mode === DIALOG_MODES.EDIT && savedAccount
        ? { editCredentialRecovery: { userId: savedAccount.userId } }
        : {}),
    })

    const isAccountSiteMigration =
      mode === DIALOG_MODES.EDIT && recovery.shouldAdoptSiteType
    if (recovery.shouldAdoptSiteType && recovery.recoveredSiteType) {
      setSiteType(recovery.recoveredSiteType)
      // Completion has already exhausted reusable tokens before requesting new verification.
      if (isAccountSiteMigration && accessTokenVerificationRequired)
        setAccessToken("")
    }

    if (!recoveryData) return
    if (recoveryData.sub2apiWebsiteSessionBound === true)
      sub2ApiSession.rememberBoundSessionUrl(url.trim())
    if (
      !isAccountSiteMigration &&
      !credentialEvidence.read().hasAccessToken &&
      recoveryData.accessToken?.trim()
    ) {
      credentialEvidence.rememberScope({
        url: url.trim(),
        siteType: recovery.recoveredSiteType ?? recovery.nextSiteType,
      })
    }

    if (
      recoveryData.fetchContext?.cookieStoreId &&
      recoveryData.fetchContext.cookieStoreId.trim()
    ) {
      rememberCookieStore(recoveryData.fetchContext.cookieStoreId)
    }

    updateDraft((prev) => {
      return mergeAutoDetectRecoveryIntoDraft({
        draft: prev,
        recoveryData:
          isAccountSiteMigration && accessTokenVerificationRequired
            ? { ...recoveryData, accessToken: undefined }
            : recoveryData,
        nextSiteType: recovery.nextSiteType,
        hasExplicitAuthType: hasExplicitAuthTypeRef.current,
        sub2apiRefreshTokenPreferenceChanged:
          sub2ApiSession.hasUserChangedRefreshMode(),
      })
    })
  }

  const runDetection = (
    novitaAcquireConsole = false,
    novitaVerifyCredential = false,
  ) =>
    autoDetection.run({
      novitaAcquireConsole,
      novitaVerifyCredential,
      url,
      mode,
      isDetected,
      draft,
      credentialScope: credentialEvidence.read().scope,
      form: {
        applyDetected: applyAutoDetectedData,
        applyRecovery: applyAutoDetectRecoveryData,
        enterManual: () => enterForm(ACCOUNT_DIALOG_FORM_SOURCES.MANUAL),
        setAccessToken,
        setAuthType,
        beforeDetect: () => rememberCookieStore(undefined),
        onOpenRouterStarted: () => setSiteType(SITE_TYPES.OPENROUTER),
        onManagementKeyCredentialCreated: (
          credential,
          requestedUrl,
          credentialSiteType = SITE_TYPES.OPENROUTER,
        ) =>
          updateAccessToken(credential, {
            url: requestedUrl,
            siteType: credentialSiteType,
          }),
      },
      onboarding: {
        tryPrepareForStart: tryPrepareOpenRouterOnboardingStart,
        abandonForOtherAutoDetect:
          abandonOpenRouterOnboardingForOtherAutoDetect,
      },
    })

  const handleShowManualForm = async () => {
    try {
      const shouldContinue = await confirmDuplicateAccount("manual")
      if (!shouldContinue?.isCurrent()) {
        return
      }
      enterForm(ACCOUNT_DIALOG_FORM_SOURCES.MANUAL)
    } catch (error) {
      toast.error(
        t("common:feedback.operationFailed", {
          error: getErrorMessage(error),
        }),
      )
    }
  }

  return {
    handleAutoDetect: () => runDetection(),
    handleVerifyNovitaCredential: () => runDetection(false, true),
    handleAcquireNovitaConsole: () => runDetection(true),
    handleShowManualForm,
  }
}
