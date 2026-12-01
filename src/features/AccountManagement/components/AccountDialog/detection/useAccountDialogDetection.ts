import {
  useRef,
  useState,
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
import { AuthTypeEnum } from "~/types"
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
  autoDetection: Pick<
    ReturnType<typeof useAccountAutoDetection>,
    "run" | "clearDetectionError"
  >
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

type DetectionFeedback =
  | {
      kind:
        | "identity_mismatch"
        | "detected_identity_missing"
        | "saved_identity_missing"
      detectedUsername?: string
      detectedUserId?: string
      suggestedSiteType?: AccountSiteType
    }
  | {
      kind: "pending_migration" | "staged_migration"
      fromSiteType: AccountSiteType
      toSiteType: AccountSiteType
      fromAuthType?: AuthTypeEnum
      toAuthType?: AuthTypeEnum
      clearsCookie?: boolean
      detectedUsername?: string
      detectedUserId: string
    }
  | null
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
  const [feedback, setFeedback] = useState<DetectionFeedback>(null)
  const [migrationSnapshot, setMigrationSnapshot] =
    useState<AccountDialogDraft | null>(null)
  const pendingMigrationRecovery = useRef<(() => boolean) | null>(null)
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
  const { clearDetectionError } = autoDetection
  const applyAutoDetectedData = async (
    resultData: NonNullable<
      Awaited<ReturnType<typeof autoDetectAccount>>["data"]
    >,
    isCurrent: () => boolean,
    allowMigrationStage = true,
  ) => {
    if (!isCurrent()) return false
    const detectedUserId = normalizeAccountIdentity(resultData.userId)
    const savedUserId = normalizeAccountIdentity(savedAccount?.userId)
    const detectedSiteType = isAccountSiteType(resultData.siteType)
      ? resultData.siteType
      : siteType
    const siteTypeChanged =
      mode === DIALOG_MODES.EDIT &&
      savedAccount &&
      detectedSiteType !== savedAccount.siteType
    if (
      mode === DIALOG_MODES.EDIT &&
      savedAccount &&
      siteTypeChanged &&
      !savedUserId
    ) {
      setFeedback({
        kind: "saved_identity_missing",
        detectedUsername: resultData.username,
        detectedUserId: detectedUserId ?? "",
        suggestedSiteType: detectedSiteType,
      })
      return false
    }
    if (
      mode === DIALOG_MODES.EDIT &&
      savedAccount &&
      savedUserId &&
      !detectedUserId &&
      siteTypeChanged
    ) {
      setFeedback({
        kind: "detected_identity_missing",
        detectedUsername: resultData.username,
        suggestedSiteType: detectedSiteType,
      })
      return false
    }
    if (
      mode === DIALOG_MODES.EDIT &&
      savedAccount &&
      detectedUserId &&
      savedUserId &&
      detectedUserId !== savedUserId
    ) {
      setFeedback({
        kind: "identity_mismatch",
        detectedUsername: resultData.username,
        detectedUserId,
        ...(siteTypeChanged ? { suggestedSiteType: detectedSiteType } : {}),
      })
      return false
    }
    if (siteTypeChanged && allowMigrationStage) {
      setMigrationSnapshot(draft)
      pendingMigrationResult.current = resultData
      pendingMigrationIsCurrent.current = isCurrent
      pendingMigrationRecovery.current = null
      setFeedback({
        kind: "pending_migration",
        fromSiteType: savedAccount.siteType,
        toSiteType: detectedSiteType,
        fromAuthType: draft.authType,
        toAuthType: resultData.authType ?? draft.authType,
        clearsCookie:
          draft.authType === AuthTypeEnum.Cookie &&
          resultData.authType === AuthTypeEnum.AccessToken,
        detectedUsername: resultData.username,
        detectedUserId: detectedUserId ?? "",
      })
      return false
    }
    if (!allowMigrationStage) setFeedback(null)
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

  const confirmMigration = async () => {
    if (feedback?.kind !== "pending_migration") return
    const staged = { ...feedback, kind: "staged_migration" as const }
    if (pendingMigrationResult.current) {
      const applied = await applyAutoDetectedData(
        pendingMigrationResult.current,
        pendingMigrationIsCurrent.current ?? (() => false),
        false,
      )
      if (!applied) return
    } else {
      if (!pendingMigrationIsCurrent.current?.()) return
      if (!pendingMigrationRecovery.current?.()) return
    }
    pendingMigrationResult.current = null
    pendingMigrationIsCurrent.current = null
    pendingMigrationRecovery.current = null
    setFeedback(staged)
  }

  const undoMigration = () => {
    clearDetectionError()
    if (migrationSnapshot) setDraft(migrationSnapshot)
    pendingMigrationResult.current = null
    pendingMigrationIsCurrent.current = null
    pendingMigrationRecovery.current = null
    setMigrationSnapshot(null)
    setFeedback(null)
  }

  const pendingMigrationResult = useRef<NonNullable<
    Awaited<ReturnType<typeof autoDetectAccount>>["data"]
  > | null>(null)
  const pendingMigrationIsCurrent = useRef<(() => boolean) | null>(null)

  const applyAutoDetectRecoveryData = (
    recoveryData: AccountAutoDetectRecoveryData | undefined,
    contextSiteType: AccountSiteType | undefined,
    accessTokenVerificationRequired?: boolean,
    isCurrent: () => boolean = () => true,
    allowMigrationStage = true,
  ): boolean => {
    if (!isCurrent()) return false
    const recoverySiteType = recoveryData?.siteType ?? contextSiteType
    const recoveryUserId = normalizeAccountIdentity(recoveryData?.userId)
    const savedUserId = normalizeAccountIdentity(savedAccount?.userId)
    const recoveryChangesSiteType =
      mode === DIALOG_MODES.EDIT &&
      savedAccount &&
      recoverySiteType &&
      recoverySiteType !== savedAccount.siteType
    if (recoveryChangesSiteType && !savedUserId) {
      setFeedback({
        kind: "saved_identity_missing",
        detectedUsername: recoveryData?.username,
        detectedUserId: recoveryUserId ?? "",
        suggestedSiteType: recoverySiteType,
      })
      return false
    }
    if (recoveryData && savedUserId && !recoveryUserId) {
      if (!recoveryChangesSiteType) return true
      setFeedback({
        kind: "detected_identity_missing",
        detectedUsername: recoveryData?.username,
        suggestedSiteType: recoverySiteType,
      })
      return false
    }
    if (
      mode === DIALOG_MODES.EDIT &&
      savedAccount &&
      recoveryUserId &&
      savedUserId &&
      recoveryUserId !== savedUserId
    ) {
      setFeedback({
        kind: "identity_mismatch",
        detectedUsername: recoveryData?.username,
        detectedUserId: recoveryUserId,
        suggestedSiteType: recoverySiteType,
      })
      return false
    }
    if (recoveryChangesSiteType && allowMigrationStage && savedAccount) {
      setMigrationSnapshot(draft)
      pendingMigrationResult.current = null
      pendingMigrationIsCurrent.current = isCurrent
      pendingMigrationRecovery.current = () => {
        if (!isCurrent()) return false
        const applied = applyAutoDetectRecoveryData(
          recoveryData,
          contextSiteType,
          accessTokenVerificationRequired,
          isCurrent,
          false,
        )
        if (applied && accessTokenVerificationRequired)
          setAuthType(AuthTypeEnum.AccessToken)
        return applied
      }
      setFeedback({
        kind: "pending_migration",
        fromSiteType: savedAccount.siteType,
        toSiteType: recoverySiteType,
        fromAuthType: draft.authType,
        toAuthType: recoveryData?.authType ?? draft.authType,
        clearsCookie:
          draft.authType === AuthTypeEnum.Cookie &&
          recoveryData?.authType === AuthTypeEnum.AccessToken,
        detectedUsername: recoveryData?.username,
        detectedUserId: recoveryUserId ?? "",
      })
      return false
    }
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

    if (!recoveryData) return true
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
    return true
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
    feedback,
    confirmMigration,
    keepCurrentSetup: () => {
      clearDetectionError()
      pendingMigrationResult.current = null
      pendingMigrationRecovery.current = null
      setMigrationSnapshot(null)
      setFeedback(null)
    },
    undoMigration,
    handleAutoDetect: () => {
      setFeedback(null)
      return runDetection()
    },
    handleVerifyNovitaCredential: () => runDetection(false, true),
    handleAcquireNovitaConsole: () => runDetection(true),
    handleShowManualForm,
  }
}
