import {
  ArrowLeftRight,
  MessageSquarePlus,
  RotateCcw,
  ScanSearch,
} from "lucide-react"
import { useEffect, useReducer } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  FormField,
  InlineMessage,
  Label,
  Notice,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "~/components/ui"
import { NOTICE_ACTION_LAYOUTS } from "~/components/ui/Notice"
import {
  ACCOUNT_LOGIN_METHODS,
  ACCOUNT_LOGIN_PROVIDER_LABELS,
  ACCOUNT_LOGIN_PROVIDERS,
} from "~/constants/accountLogin"
import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_ACCOUNT_LOGIN_MODES,
  CHECK_IN_CAMPAIGN_END_MESSAGES,
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
  CHECK_IN_SELECTION_STATUSES,
} from "~/constants/checkIn"
import type { AccountSiteType } from "~/constants/siteType"
import { AccountCheckInRouteFields } from "~/features/AccountManagement/components/AccountDialog/checkin/AccountCheckInRouteFields"
import {
  getCheckInMethodPresentation,
  getCheckInRedetectionFeedbackPresentation,
  getCheckInSelectionPresentation,
} from "~/features/AccountManagement/components/AccountDialog/checkin/checkInPresentation"
import { AccountFormSection } from "~/features/AccountManagement/components/AccountDialog/form/AccountFormSection"
import {
  ACCOUNT_FORM_MOBILE_DEFAULT_OPEN,
  ACCOUNT_FORM_SECTION_ELEMENT_IDS,
  ACCOUNT_FORM_SECTIONS,
} from "~/features/AccountManagement/components/AccountDialog/form/accountFormSections"
import type { AccountCheckInRedetectionFeedback } from "~/features/AccountManagement/components/AccountDialog/models"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { AutoCheckinRiskHint } from "~/features/AutoCheckin/pretrigger/AutoCheckinRiskHint"
import {
  getAvailabilityMessageTone,
  getDisabledMethodMessage,
} from "~/features/CheckIn/disabledMethodMessage"
import { useManualCheckInDayChange } from "~/features/CheckIn/useManualCheckInDayChange"
import {
  useCheckInFeedback,
  type CheckInFeedbackSource,
} from "~/features/CheckInFeedback/useCheckInFeedback"
import {
  getAccountSiteDefinition,
  isBalanceOnlyAccountSite,
} from "~/services/accountSiteDefinitions"
import { setCheckInSelection } from "~/services/checkin/autoCheckin/discovery/discovery"
import { inspectAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/inspection"
import {
  getCheckInSiteAttribution,
  getCheckInStatusForDisplay,
  isCheckInMethodStatusCurrent,
  isDailyBalanceFull,
} from "~/services/checkin/autoCheckin/domain"
import {
  getCheckInAccountLoginMode,
  getCheckInMethodPresentationMetadata,
  isRewardStateCheckInMethod,
  supportsCheckInWebAssist,
} from "~/services/checkin/autoCheckin/providers/registry"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import type { CheckInConfig } from "~/types"

import { AccountCheckInPageField } from "./AccountCheckInPageField"
import { AccountExternalCheckInFields } from "./AccountExternalCheckInFields"
import { AccountVerificationContinuation } from "./AccountVerificationContinuation"
import type { NativePageDiscoveryIdentity } from "./useNativeCheckInPageDiscovery"

const AUTOMATIC_CHECK_IN_SELECTION_VALUE = "automatic"
const CHECK_IN_METHOD_HELPER_ID = "check-in-method-helper"
const CHECK_IN_METHOD_ATTENTION_ID = "check-in-method-attention"
const CHECK_IN_METHOD_STATUS_ID = "check-in-method-status"
const CHECK_IN_METHOD_REDETECTION_HINT_ID = "check-in-method-redetection-hint"
const CHECK_IN_ACTION_SIZE =
  "min-h-(--density-control-sm) sm:min-h-(--density-control-xs)"

const ACCOUNT_CHECK_IN_TARGET_IDS = {
  section: ACCOUNT_FORM_SECTION_ELEMENT_IDS[ACCOUNT_FORM_SECTIONS.CHECK_IN],
  feedback: "account-check-in-feedback",
  method: "account-check-in-method",
  automaticExecution: "account-check-in-automatic-execution",
  verificationContinuation: "account-check-in-verification-continuation",
  redetect: "account-check-in-redetect",
} as const

interface AccountCheckInSectionProps {
  nativePageDiscoveryIdentity?: NativePageDiscoveryIdentity
  continuous?: boolean
  loginMethodId?: string
  loginConfigured?: boolean
  onConfigureLogin?: () => void
  feedbackSource?: CheckInFeedbackSource
  checkIn: CheckInConfig
  siteType: AccountSiteType
  siteUrl?: string
  onCheckInChange: (value: CheckInConfig) => void
  onCheckInSelectionChange: (value: CheckInConfig) => void
  onRedetectCheckInMethods: () => void
  isRedetectingCheckInMethods: boolean
  checkInRedetectionFeedback: AccountCheckInRedetectionFeedback | null
}

/** Renders method discovery, automatic intent, and custom check-in settings. */
export function AccountCheckInSection({
  continuous,
  loginMethodId,
  loginConfigured,
  onConfigureLogin,
  feedbackSource,
  checkIn,
  siteType,
  siteUrl,
  onCheckInChange,
  onCheckInSelectionChange,
  onRedetectCheckInMethods,
  isRedetectingCheckInMethods,
  checkInRedetectionFeedback,
  nativePageDiscoveryIdentity,
}: AccountCheckInSectionProps) {
  const { t } = useTranslation(["accountDialog", "messages", "autoCheckin"])
  const { openFeedback, feedbackDialog } = useCheckInFeedback()
  const selectionInput = {
    config: checkIn,
    siteType,
    siteUrl,
    authType: nativePageDiscoveryIdentity?.authType,
  }
  const inspection = inspectAccountCheckIn(selectionInput)
  const candidateMethodIds = inspection.choices.map((choice) => choice.methodId)
  const loginMode = getCheckInAccountLoginMode(
    inspection.selectionState.status === CHECK_IN_SELECTION_STATUSES.Selected
      ? inspection.selectionState.methodId
      : undefined,
  )
  const loginNoticeCopy =
    loginMode === CHECK_IN_ACCOUNT_LOGIN_MODES.Session
      ? {
          title: t("login.sessionCheckInTitle"),
          explanation: t("login.sessionCheckInExplanation"),
        }
      : loginMode === CHECK_IN_ACCOUNT_LOGIN_MODES.NativePage
        ? {
            title: t("login.nativeCheckInTitle"),
            explanation: t("login.nativeCheckInExplanation"),
          }
        : {
            title: t("login.checkInTitle"),
            explanation: t("login.checkInExplanation"),
          }
  const hasCandidates = candidateMethodIds.length > 0
  const selectedStatus =
    inspection.selectionState.status === CHECK_IN_SELECTION_STATUSES.Selected
      ? getCheckInStatusForDisplay(checkIn, inspection.selectionState.methodId)
      : undefined
  const {
    selectedMethodId,
    triggerLabel,
    redetectionHint,
    attentionMessage: selectionAttention,
    description: methodDescription,
  } = getCheckInSelectionPresentation(
    t,
    inspection,
    checkIn.selection,
    selectedStatus,
  )
  const hasSelectedMethod =
    hasCandidates &&
    inspection.selectionState.status === CHECK_IN_SELECTION_STATUSES.Selected
  const supportsWebAssist = supportsCheckInWebAssist(selectedMethodId, siteUrl)
  const isSelectedMethodDisabled =
    selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    selectedStatus.availability === CHECK_IN_METHOD_AVAILABILITIES.Disabled
  const hasUnknownDetection =
    inspection.decision.outcome ===
      CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown &&
    inspection.choices.some(
      (choice) =>
        choice.detectionOutcome ===
          CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown &&
        checkIn.methodKnowledge.methods[choice.methodId]?.detection,
    )
  const isSelectedStatusUnavailable =
    selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown
  const manualOnlySite =
    !hasCandidates &&
    getAccountSiteDefinition(siteType)?.onboarding?.manualCheckInOnly
  const requestSupport =
    !manualOnlySite &&
    inspection.decision.outcome ===
      CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported
  const presentation = selectedMethodId
    ? getCheckInMethodPresentationMetadata(selectedMethodId)
    : undefined
  const manualOnlyMethod = presentation?.manualOnly
  // Methods whose status carries per-account reward evidence (read-only or
  // claimable) expire with the site's calendar instead of a site switch.
  const rewardStatusMethod =
    Boolean(manualOnlyMethod) || isRewardStateCheckInMethod(selectedMethodId)
  const campaignEnded =
    isSelectedMethodDisabled && presentation?.oneTimeCampaign
  const now = Date.now()
  const manualStatusCurrent =
    rewardStatusMethod &&
    selectedMethodId &&
    isCheckInMethodStatusCurrent(selectedMethodId, selectedStatus, now)
  const manualStatusExpired =
    rewardStatusMethod && isSelectedMethodDisabled && !manualStatusCurrent
  // The failed detection notice already explains the unconfirmed selection.
  const manualRecheckFailed =
    rewardStatusMethod &&
    (checkInRedetectionFeedback?.kind === "failed" ||
      (isSelectedStatusUnavailable && !!selectionAttention))
  const attentionMessage =
    manualRecheckFailed &&
    checkInRedetectionFeedback?.kind === "completed" &&
    checkInRedetectionFeedback.decisionOutcome ===
      CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown
      ? null
      : selectionAttention
  const description =
    campaignEnded ||
    manualRecheckFailed ||
    (rewardStatusMethod && !manualStatusCurrent)
      ? null
      : methodDescription
  const showDisabledStatus = isSelectedMethodDisabled && !manualStatusExpired
  const availabilityMessage = showDisabledStatus
    ? selectedStatus.availabilityMessage
    : undefined
  const balanceFull = isDailyBalanceFull(selectedMethodId, selectedStatus, now)
  const deviceClaimed =
    selectedMethodId &&
    selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    selectedStatus.deviceClaimedToday &&
    isCheckInMethodStatusCurrent(selectedMethodId, selectedStatus, now)
  const { siteDay, resetTimeZone } =
    balanceFull || deviceClaimed
      ? getCheckInSiteAttribution(selectedMethodId, now)
      : {}
  // Expire the hint in an idle editor without re-detecting or changing the draft.
  const [, refreshDay] = useReducer((day: number) => day + 1, 0)
  useManualCheckInDayChange(
    manualStatusCurrent ? [selectedMethodId] : [],
    refreshDay,
  )
  useEffect(() => {
    if (!siteDay || !resetTimeZone) return
    const deadline = getCheckInDayDispatchDeadline(
      siteDay,
      resetTimeZone,
      Date.now(),
    )
    const timer = setTimeout(refreshDay, Math.max(0, deadline - Date.now()))
    return () => clearTimeout(timer)
  }, [siteDay, resetTimeZone])
  const eligibilityMessage = balanceFull
    ? t("autoCheckin:providerFallback.openMindsFullHint")
    : showDisabledStatus
      ? selectedStatus.campaignEnd
        ? t(CHECK_IN_CAMPAIGN_END_MESSAGES[selectedStatus.campaignEnd])
        : getDisabledMethodMessage(t, selectedMethodId, availabilityMessage)
      : undefined
  const deviceLimitMessage = deviceClaimed
    ? t("autoCheckin:skipReasons.device_claimed_today")
    : undefined
  const expiredMessage = manualStatusExpired
    ? t("accountDialog:form.checkIn.status.expired", {
        action: t("accountDialog:form.checkIn.method.detect"),
      })
    : undefined
  const methodStatusMessage = manualRecheckFailed
    ? null
    : (expiredMessage ??
      deviceLimitMessage ??
      eligibilityMessage ??
      (isSelectedStatusUnavailable
        ? t("accountDialog:form.checkIn.status.unavailable")
        : isSelectedMethodDisabled
          ? t("accountDialog:form.checkIn.status.disabled")
          : !attentionMessage && hasUnknownDetection
            ? t("accountDialog:form.checkIn.status.unknown")
            : !attentionMessage &&
                hasCandidates &&
                !hasSelectedMethod &&
                !requestSupport
              ? t("accountDialog:form.checkIn.status.pending")
              : null))
  const methodDescriptionIds = [
    redetectionHint && CHECK_IN_METHOD_REDETECTION_HINT_ID,
    methodStatusMessage && CHECK_IN_METHOD_STATUS_ID,
    attentionMessage && CHECK_IN_METHOD_ATTENTION_ID,
    description && CHECK_IN_METHOD_HELPER_ID,
  ]
    .filter(Boolean)
    .join(" ")
  const showRefreshHint =
    hasSelectedMethod &&
    !methodStatusMessage &&
    !manualRecheckFailed &&
    !hasUnknownDetection &&
    !presentation?.accountRefreshMayGrant
  // The deployment's own gate: the site asks for human verification when the
  // grant is claimed, so unattended execution cannot complete on its own.
  const selectedRequiresManualVerification =
    selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    selectedStatus.requiresManualVerification === true
  // A previous method's notice can direct users to the wrong check-in page.
  const noticeMethodId =
    checkInRedetectionFeedback?.kind === "completed"
      ? checkInRedetectionFeedback.disabledMethodId
      : undefined
  const feedback =
    noticeMethodId &&
    noticeMethodId !== selectedMethodId &&
    (rewardStatusMethod ||
      getCheckInMethodPresentationMetadata(noticeMethodId).manualOnly ||
      isRewardStateCheckInMethod(noticeMethodId))
      ? null
      : checkInRedetectionFeedback
  const rawSelectionMigration =
    feedback?.kind === "completed" ? feedback.selectionMigration : undefined
  // Choosing another method after an automatic migration replaces its notice.
  const selectionMigration =
    rawSelectionMigration?.automatic === true &&
    checkIn.selection.methodId !== undefined &&
    !(rawSelectionMigration.replacementMethodIds as string[]).includes(
      checkIn.selection.methodId,
    )
      ? undefined
      : rawSelectionMigration
  const switchedMigrationMethodId =
    checkIn.selection.mode === CHECK_IN_SELECTION_MODES.Manual
      ? selectionMigration?.replacementMethodIds.find(
          (methodId) => methodId === checkIn.selection.methodId,
        )
      : undefined
  const redetectionFeedbackPresentation = selectionMigration
    ? null
    : getCheckInRedetectionFeedbackPresentation(
        t,
        feedback,
        balanceFull,
        expiredMessage,
      )
  // The detection notice can already contain the account's eligibility reason.
  const statusInNotice =
    !!(eligibilityMessage || expiredMessage) &&
    methodStatusMessage === redetectionFeedbackPresentation?.title
  const inlineStatus = statusInNotice ? null : methodStatusMessage
  const switchToDetectedMethod = (
    methodId: (typeof candidateMethodIds)[number],
  ) =>
    onCheckInSelectionChange(
      setCheckInSelection({
        ...selectionInput,
        mode: CHECK_IN_SELECTION_MODES.Manual,
        methodId,
      }),
    )
  const setAutomaticSelection = () => {
    onCheckInSelectionChange(
      setCheckInSelection({
        ...selectionInput,
        mode: CHECK_IN_SELECTION_MODES.Automatic,
      }),
    )
  }
  const detectButton = (
    <Button
      type="button"
      variant="outline"
      onClick={onRedetectCheckInMethods}
      loading={isRedetectingCheckInMethods}
      id={ACCOUNT_CHECK_IN_TARGET_IDS.redetect}
      leftIcon={<ScanSearch className="size-4" />}
    >
      {isRedetectingCheckInMethods
        ? t("accountDialog:form.checkIn.method.redetecting")
        : t("accountDialog:form.checkIn.method.detect")}
    </Button>
  )
  const feedbackButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      id={ACCOUNT_CHECK_IN_TARGET_IDS.feedback}
      onClick={() =>
        openFeedback(
          feedbackSource ?? {
            snapshot: { baseUrl: siteUrl ?? "", siteType, checkIn },
          },
        )
      }
      leftIcon={<MessageSquarePlus className="size-4" />}
      className={
        requestSupport
          ? undefined
          : "text-secondary-foreground shadow-none sm:border-transparent sm:bg-transparent sm:hover:bg-accent"
      }
    >
      {requestSupport
        ? t("checkInFeedback.request")
        : t("checkInFeedback.feedback")}
    </Button>
  )

  return (
    <AccountFormSection
      continuous={continuous}
      title={t("sections.checkInConfig.title")}
      headerAction={requestSupport ? undefined : feedbackButton}
      defaultOpen={
        ACCOUNT_FORM_MOBILE_DEFAULT_OPEN[ACCOUNT_FORM_SECTIONS.CHECK_IN]
      }
      testId={ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn}
      id={ACCOUNT_CHECK_IN_TARGET_IDS.section}
    >
      {manualOnlySite ? (
        <InlineMessage role="note" size="sm">
          {t("accountDialog:form.checkIn.status.manualOnly")}
        </InlineMessage>
      ) : (
        (requestSupport || !hasCandidates) && (
          <div className="grid items-center gap-x-density-3 gap-y-density-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="space-y-density-1">
              <p className="text-sm font-medium text-secondary-foreground">
                {t("accountDialog:form.checkIn.status.label")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("accountDialog:form.checkIn.status.unsupported")}
              </p>
            </div>
            {requestSupport && (
              <div className="justify-self-start">{feedbackButton}</div>
            )}
          </div>
        )
      )}
      {showRefreshHint && !requestSupport && (
        <InlineMessage role="note" size="sm">
          {t("accountDialog:form.checkIn.status.desc")}
        </InlineMessage>
      )}

      {hasCandidates && (
        <div className="space-y-density-2">
          <FormField>
            <div className="grid gap-y-density-1">
              <div className="flex flex-wrap items-center justify-between gap-x-density-2 gap-y-density-1">
                <Label
                  htmlFor={ACCOUNT_CHECK_IN_TARGET_IDS.method}
                  className="shrink-0"
                >
                  {t("accountDialog:form.checkIn.method.label")}
                </Label>
                {checkIn.selection.mode === CHECK_IN_SELECTION_MODES.Manual && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className={`${CHECK_IN_ACTION_SIZE} text-muted-foreground`}
                    leftIcon={
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                    }
                    onClick={setAutomaticSelection}
                  >
                    {t("accountDialog:form.checkIn.selection.restoreAutomatic")}
                  </Button>
                )}
              </div>
              {redetectionHint && (
                <p
                  id={CHECK_IN_METHOD_REDETECTION_HINT_ID}
                  className="text-xs text-muted-foreground"
                >
                  {redetectionHint}
                </p>
              )}
            </div>
            <div className="grid gap-density-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <Select
                value={
                  checkIn.selection.mode === CHECK_IN_SELECTION_MODES.Automatic
                    ? AUTOMATIC_CHECK_IN_SELECTION_VALUE
                    : checkIn.selection.methodId
                }
                onValueChange={(methodId) => {
                  if (methodId === AUTOMATIC_CHECK_IN_SELECTION_VALUE) {
                    setAutomaticSelection()
                    return
                  }
                  const candidateMethodId = candidateMethodIds.find(
                    (candidate) => candidate === methodId,
                  )
                  if (candidateMethodId)
                    switchToDetectedMethod(candidateMethodId)
                }}
              >
                <SelectTrigger
                  className="w-full"
                  id={ACCOUNT_CHECK_IN_TARGET_IDS.method}
                  aria-label={t("accountDialog:form.checkIn.method.label")}
                  aria-describedby={methodDescriptionIds || undefined}
                  title={triggerLabel}
                >
                  <SelectValue
                    placeholder={t(
                      "accountDialog:form.checkIn.method.notSelected",
                    )}
                  >
                    {triggerLabel}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTOMATIC_CHECK_IN_SELECTION_VALUE}>
                    {t("accountDialog:form.checkIn.selection.automaticLabel")}
                  </SelectItem>
                  {candidateMethodIds.map((methodId) => (
                    <SelectItem key={methodId} value={methodId}>
                      {getCheckInMethodPresentation(t, methodId).label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {detectButton}
            </div>
          </FormField>
          {(inlineStatus || attentionMessage || description) && (
            <div className="space-y-density-1">
              {inlineStatus && (
                <InlineMessage
                  id={CHECK_IN_METHOD_STATUS_ID}
                  role="note"
                  size="sm"
                  tone={getAvailabilityMessageTone(availabilityMessage)}
                >
                  {inlineStatus}
                </InlineMessage>
              )}
              {attentionMessage && (
                <InlineMessage
                  id={CHECK_IN_METHOD_ATTENTION_ID}
                  role={
                    selectedMethodId && !redetectionFeedbackPresentation
                      ? "status"
                      : "note"
                  }
                  size="sm"
                  tone={selectedMethodId ? "warning" : "neutral"}
                  className="text-secondary-foreground"
                >
                  {attentionMessage}
                </InlineMessage>
              )}
              {description && (
                <p
                  id={CHECK_IN_METHOD_HELPER_ID}
                  className="text-xs text-muted-foreground"
                >
                  {description}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {redetectionFeedbackPresentation && (
        <Notice
          id={statusInNotice ? CHECK_IN_METHOD_STATUS_ID : undefined}
          tone={redetectionFeedbackPresentation.tone}
          title={redetectionFeedbackPresentation.title}
          description={redetectionFeedbackPresentation.description}
          role={
            checkInRedetectionFeedback?.kind === "failed" ? "alert" : "status"
          }
          aria-live={
            checkInRedetectionFeedback?.kind === "failed"
              ? "assertive"
              : "polite"
          }
        />
      )}

      {selectionMigration && (
        <Notice
          tone={
            switchedMigrationMethodId
              ? "success"
              : rewardStatusMethod && selectionMigration.automatic
                ? "info"
                : "warning"
          }
          size="sm"
          actionsLayout={NOTICE_ACTION_LAYOUTS.Inline}
          title={
            switchedMigrationMethodId
              ? t("accountDialog:messages.checkInRedetectSwitched", {
                  method: getCheckInMethodPresentation(
                    t,
                    switchedMigrationMethodId,
                  ).label,
                })
              : t(
                  selectionMigration.automatic
                    ? "accountDialog:messages.checkInRedetectAutomaticMigration"
                    : "accountDialog:messages.checkInRedetectManualReplacement",
                  {
                    previous: getCheckInMethodPresentation(
                      t,
                      selectionMigration.previousMethodId,
                    ).label,
                    replacement: selectionMigration.replacementMethodIds
                      .map(
                        (methodId) =>
                          getCheckInMethodPresentation(t, methodId).label,
                      )
                      .join(", "),
                  },
                )
          }
          description={t("accountDialog:messages.checkInRedetectSaveRequired")}
          actions={
            selectionMigration.automatic ||
            switchedMigrationMethodId ? undefined : (
              <div className="flex flex-wrap gap-2">
                {selectionMigration.replacementMethodIds.map((methodId) => {
                  const method = getCheckInMethodPresentation(t, methodId)
                  return (
                    <Button
                      key={methodId}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => switchToDetectedMethod(methodId)}
                      leftIcon={<ArrowLeftRight className="size-4" />}
                    >
                      {t("accountDialog:messages.checkInRedetectSwitch", {
                        method: method.label,
                      })}
                    </Button>
                  )
                })}
              </div>
            )
          }
        />
      )}

      {onConfigureLogin && (
        <Notice
          tone={
            loginConfigured ||
            loginMode === CHECK_IN_ACCOUNT_LOGIN_MODES.NativePage
              ? "info"
              : "warning"
          }
          size="sm"
          actionsLayout={NOTICE_ACTION_LAYOUTS.Inline}
          title={loginNoticeCopy.title}
          description={
            <>
              {loginNoticeCopy.explanation}
              <span className="block">
                {loginConfigured
                  ? t("login.checkInConfigured", {
                      method:
                        loginMethodId === ACCOUNT_LOGIN_METHODS.Password
                          ? t("login.passwordMethod")
                          : loginMethodId === ACCOUNT_LOGIN_PROVIDERS.Github
                            ? ACCOUNT_LOGIN_PROVIDER_LABELS[
                                ACCOUNT_LOGIN_PROVIDERS.Github
                              ]
                            : ACCOUNT_LOGIN_PROVIDER_LABELS[
                                ACCOUNT_LOGIN_PROVIDERS.LinuxDo
                              ],
                    })
                  : t("login.checkInMissing")}
              </span>
            </>
          }
          actions={
            <Button
              type="button"
              variant={loginConfigured ? "outline" : "default"}
              size="sm"
              onClick={onConfigureLogin}
            >
              {loginConfigured ? t("login.change") : t("login.configure")}
            </Button>
          }
        />
      )}

      {hasCandidates && selectedRequiresManualVerification && (
        <Notice
          tone="info"
          size="sm"
          title={t("accountDialog:form.checkIn.manualVerification.title")}
          description={
            checkIn.automaticExecutionEnabled || !supportsWebAssist ? (
              t("accountDialog:form.checkIn.manualVerification.desc")
            ) : (
              <>
                {t("accountDialog:form.checkIn.manualVerification.desc")}
                <span className="block">
                  {t(
                    "accountDialog:form.checkIn.manualVerification.switchOffDesc",
                  )}
                </span>
              </>
            )
          }
        />
      )}

      {hasCandidates && (
        <div className="flex w-full items-center justify-between gap-x-4 gap-y-density-4">
          <div className="flex-1">
            <div className="flex items-center gap-x-1 gap-y-density-1">
              <label
                htmlFor={ACCOUNT_CHECK_IN_TARGET_IDS.automaticExecution}
                className="text-sm font-medium text-secondary-foreground"
              >
                {t("accountDialog:form.checkIn.automatic.enabled")}
              </label>
              <AutoCheckinRiskHint />
            </div>
            <p className="mt-density-1 text-xs text-muted-foreground">
              {manualOnlyMethod
                ? t("accountDialog:form.checkIn.automatic.manualOnlyDesc")
                : campaignEnded
                  ? t("autoCheckin:methods.wuxiankeneng.ended")
                  : isSelectedMethodDisabled && !eligibilityMessage
                    ? t("accountDialog:form.checkIn.automatic.pausedBySiteDesc")
                    : hasSelectedMethod || !checkIn.automaticExecutionEnabled
                      ? t("accountDialog:form.checkIn.automatic.enabledDesc")
                      : t("accountDialog:form.checkIn.automatic.pendingDesc")}
            </p>
          </div>
          <Switch
            checked={checkIn.automaticExecutionEnabled}
            onChange={(automaticExecutionEnabled) =>
              onCheckInChange({ ...checkIn, automaticExecutionEnabled })
            }
            id={ACCOUNT_CHECK_IN_TARGET_IDS.automaticExecution}
          />
        </div>
      )}

      {/* The continuation preference is only consulted once a run reaches the
          claim, so the choice appears with the switch that puts the account
          into the run. */}
      {hasCandidates &&
        supportsWebAssist &&
        checkIn.automaticExecutionEnabled && (
          <AccountVerificationContinuation
            controlId={ACCOUNT_CHECK_IN_TARGET_IDS.verificationContinuation}
            checkIn={checkIn}
            onCheckInChange={onCheckInChange}
          />
        )}

      <AccountCheckInRouteFields
        checkIn={checkIn}
        candidateMethodIds={candidateMethodIds}
        manualOnly={rewardStatusMethod}
        onCheckInChange={onCheckInChange}
      />
      {!isBalanceOnlyAccountSite(siteType) && (
        <>
          <AccountCheckInPageField
            checkIn={checkIn}
            onCheckInChange={onCheckInChange}
            siteUrl={siteUrl}
            siteType={siteType}
            discoveryEnabled={candidateMethodIds.includes(
              AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
            )}
            discoveryIdentity={nativePageDiscoveryIdentity}
          />
          <AccountExternalCheckInFields
            checkIn={checkIn}
            onCheckInChange={onCheckInChange}
          />
        </>
      )}
      {feedbackDialog}
    </AccountFormSection>
  )
}
