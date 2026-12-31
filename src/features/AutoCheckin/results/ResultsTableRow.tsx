import { useTranslation } from "react-i18next"

import AccountLinkButton from "~/components/AccountLinkButton"
import { DateTime } from "~/components/DateTime"
import { useSiteWaitClock } from "~/components/SiteRequestFeedback"
import { TableCell, TableRow, WorkflowTransitionButton } from "~/components/ui"
import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { Z_INDEX } from "~/constants/designTokens"
import { AccountCredentialRecoveryGuidance } from "~/features/AccountManagement/credentialRecovery/AccountCredentialRecoveryGuidance"
import {
  openDailyLoginRecovery,
  type DailyLoginAccount,
} from "~/features/AccountManagement/credentialRecovery/guidance"
import CheckinAwards from "~/features/AutoCheckin/results/CheckinAwards"
import type { ResultsTableActionsProps } from "~/features/AutoCheckin/results/ResultsTable.types"
import ResultsTableRowActions from "~/features/AutoCheckin/results/ResultsTableRowActions"
import ResultStatusBadge, {
  CHECKIN_LIMIT_STATES,
} from "~/features/AutoCheckin/results/ResultStatusBadge"
import {
  authorizationVerificationParams,
  AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS,
  getAutoCheckinDisplayStatus,
  getAutoCheckinResultMessage,
  hasWebsiteCheckInMethodChanged,
  resolveAutoCheckinTroubleshootingHintKey,
  selectedMethodForAccount,
  type AutoCheckinTroubleshootingHintKey,
} from "~/features/AutoCheckin/utils/autoCheckin"
import { AUTO_CHECKIN_TARGET_IDS } from "~/features/BasicSettings/components/tabs/CheckinRedeem/searchTargets"
import { ProtectionBypassHistoryLink } from "~/features/ProtectionBypass/components/ProtectionBypassHistoryLink"
import { cn } from "~/lib/utils"
import { checkInAccountIdentity } from "~/services/checkin/autoCheckin/execution/checkInMutationAdmission"
import {
  isAgentRouterAuthorizationFailure,
  isDailyLoginFailure,
  isWebsiteCheckInRequired,
} from "~/services/checkin/autoCheckin/execution/resultPolicy"
import {
  supportsCheckInWebAssist,
  supportsManualCheckInRecovery,
} from "~/services/checkin/autoCheckin/providers/registry"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import type { SiteTypeMismatch } from "~/services/siteDetection/siteTypeMismatch"
import type { CurrencyType, DisplaySiteData } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RESULT_STATUS,
  type CheckinAccountResult,
} from "~/types/autoCheckin"
import {
  openProtectionBypassHistory,
  openSettingsTabInNewTab,
} from "~/utils/navigation"

interface ResultsTableRowProps extends ResultsTableActionsProps {
  result: CheckinAccountResult
  account?: DisplaySiteData
  dailyLoginAccount?: DailyLoginAccount
  exchangeRate?: number
  currencyType?: CurrencyType
  siteTypeMismatch?: SiteTypeMismatch
}

/** Renders one execution result while keeping table orchestration in the parent. */
export default function ResultsTableRow({
  result,
  account,
  dailyLoginAccount,
  globalWebAssistEnabled,
  exchangeRate,
  currencyType,
  siteTypeMismatch,
  pendingClaims,
  ...actionProps
}: ResultsTableRowProps) {
  const { t } = useTranslation([
    "autoCheckin",
    "account",
    "accountDialog",
    "common",
  ])
  const until = result.messageParams?.siteRetryAt
  const { running, now } = useSiteWaitClock(
    Number.isFinite(until) ? until : undefined,
  )
  const displayStatus = getAutoCheckinDisplayStatus(result)
  const authorizationFailure = isAgentRouterAuthorizationFailure(result)
  const dailyLogin = isDailyLoginFailure(result)
  const websiteCheckIn = isWebsiteCheckInRequired(result)
  const hasNewerClaim =
    result.methodId === AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn &&
    account &&
    selectedMethodForAccount(account) === result.methodId &&
    pendingClaims?.some(
      (claim) =>
        claim.accountId === result.accountId &&
        claim.methodId === result.methodId &&
        claim.timestamp > result.timestamp &&
        claim.pendingClaimIdentity === checkInAccountIdentity(account) &&
        isCheckInObservationCurrent(claim.timestamp, claim.resetTimeZone),
    )
  const methodChanged =
    account && hasWebsiteCheckInMethodChanged(result, account)
  const limited =
    result.status === CHECKIN_RESULT_STATUS.FAILED && Number.isFinite(until)
  const message = methodChanged
    ? t("messages.error.statusVerificationMethodChanged")
    : limited &&
        !running &&
        result.messageKey === CHECK_IN_RESULT_MESSAGE_KEYS.VerifyLater
      ? t("common:siteWait.verifyAgain")
      : limited &&
          !running &&
          (result.messageKey === CHECK_IN_RESULT_MESSAGE_KEYS.RateLimited ||
            result.messageKey === CHECK_IN_RESULT_MESSAGE_KEYS.RequestUnsent)
        ? t("common:siteWait.ready")
        : getAutoCheckinResultMessage(t, result)
  const troubleshootingHintKey = resolveAutoCheckinTroubleshootingHintKey({
    methodId: result.methodId,
    status: result.status,
    reasonCode: result.reasonCode,
    messageKey: result.messageKey,
    reconciliation: result.reconciliation,
    hasSiteTypeMismatch: Boolean(siteTypeMismatch),
    message,
  })
  const offerManualRecovery =
    (result.status === CHECKIN_RESULT_STATUS.FAILED ||
      result.status === CHECKIN_RESULT_STATUS.UNCERTAIN) &&
    result.reasonCode ===
      AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED &&
    account !== undefined &&
    supportsManualCheckInRecovery(result.methodId, account.baseUrl)
  const shouldRecommendWebAssist =
    offerManualRecovery &&
    supportsCheckInWebAssist(result.methodId, account.baseUrl) &&
    result.status === CHECKIN_RESULT_STATUS.FAILED &&
    // Changing web assistance cannot accept the site's rules for the user.
    result.messageKey !== CHECK_IN_RESULT_MESSAGE_KEYS.RulesConfirmation &&
    troubleshootingHintKey !==
      AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.oauthVerification &&
    account.checkIn.continueWhenVerificationRequired === undefined &&
    globalWebAssistEnabled !== true

  const getTroubleshootingHintLabel = (
    hintKey: AutoCheckinTroubleshootingHintKey,
  ) => {
    // Keys stay literal at the t() call: the i18n extractor only sees literal
    // arguments, so a hint translated through its constant alone would be pruned.
    switch (hintKey) {
      case AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.oauthVerification:
        return t("execution.hints.oauthVerification", result.messageParams)
      case AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.authorizationVerification:
        return t(
          "execution.hints.authorizationVerification",
          authorizationVerificationParams(
            result.messageKey,
            result.messageParams,
          ),
        )
      case AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.invalidAccessToken:
        return t("execution.hints.invalidAccessToken")
      case AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.manualVerificationRequired:
        return t("execution.hints.manualVerificationRequired")
      case AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.noTabWithId:
        return t("execution.hints.noTabWithId")
      case AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.siteTypeCheckinUnsupported:
        // A named type replaces the generic advice to go and check it.
        return siteTypeMismatch
          ? t("execution.hints.siteTypeMismatch", {
              storedType: siteTypeMismatch.storedSiteType,
              suggestedType: siteTypeMismatch.suggestedSiteType,
            })
          : t("execution.hints.siteTypeCheckinUnsupported")
      case AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.uncertainReconciliationUnavailable:
        return t("execution.hints.uncertainReconciliationUnavailable")
    }
  }

  return (
    <TableRow className="group border-border hover:bg-surface-subtle dark:hover:bg-card">
      <TableCell className="min-w-0 px-4 py-density-3 text-sm font-medium text-foreground [@container(min-width:48rem)]:max-w-48 [@container(min-width:64rem)]:max-w-56 [@container(min-width:64rem)]:px-6">
        <AccountLinkButton
          accountId={result.accountId}
          accountName={result.accountName}
          className="w-full max-w-full min-w-0 shrink justify-start overflow-hidden px-0 text-left"
        />
      </TableCell>
      {/* Preserve word widths in table-auto despite the document's inherited overflow-wrap. */}
      <TableCell
        className={cn(
          "px-2 py-density-3 text-sm wrap-break-word [&_svg]:shrink-0 [@container(min-width:48rem)]:px-4 [@container(min-width:56rem)]:whitespace-nowrap [@container(min-width:64rem)]:px-6",
          authorizationFailure && "whitespace-nowrap",
        )}
      >
        <ResultStatusBadge
          status={displayStatus}
          limit={
            limited
              ? running
                ? CHECKIN_LIMIT_STATES.Waiting
                : CHECKIN_LIMIT_STATES.Expired
              : undefined
          }
        />
      </TableCell>
      <TableCell className="col-span-full row-start-2 px-4 pt-0 pb-density-3 text-sm wrap-anywhere text-muted-foreground [@container(min-width:48rem)]:min-w-56 [@container(min-width:48rem)]:pt-density-3 [@container(min-width:64rem)]:px-6">
        <div className="space-y-density-1">
          <p>{message}</p>
          {running && (
            <p className="text-xs text-muted-foreground tabular-nums">
              {t("common:siteWait.continueAt", {
                time: new Date(until).toLocaleTimeString(),
                seconds: Math.ceil((until - now) / 1000),
              })}
            </p>
          )}
          <CheckinAwards
            result={result}
            currencyType={currencyType}
            exchangeRate={exchangeRate}
          />

          {troubleshootingHintKey && (
            <div className="text-xs text-faint-foreground">
              {getTroubleshootingHintLabel(troubleshootingHintKey)}
            </div>
          )}
          {dailyLogin && dailyLoginAccount && (
            <DailyLoginActions
              account={dailyLoginAccount}
              onOpenAccountSite={actionProps.onOpenAccountSite}
              pendingOpeningSiteAccountIds={
                actionProps.pendingOpeningSiteAccountIds
              }
            />
          )}
          {!dailyLogin &&
            account &&
            (result.status === CHECKIN_RESULT_STATUS.FAILED ||
              result.status === CHECKIN_RESULT_STATUS.SKIPPED) &&
            (result.reasonCode ===
              AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED ||
              result.reasonCode ===
                AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING ||
              result.reasonCode ===
                AUTO_CHECKIN_SKIP_REASON.LOGIN_PROVIDER_REQUIRED) && (
              <AccountCredentialRecoveryGuidance
                account={account}
                actionOnly={authorizationFailure}
                failure
                checkInMethodId={selectedMethodForAccount(account) ?? undefined}
              />
            )}
          {(troubleshootingHintKey ===
            AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.authorizationVerification ||
            troubleshootingHintKey ===
              AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.manualVerificationRequired ||
            troubleshootingHintKey ===
              AUTO_CHECKIN_TROUBLESHOOTING_HINT_KEYS.noTabWithId) && (
            <ProtectionBypassHistoryLink
              className="text-xs"
              onOpen={openProtectionBypassHistory}
            />
          )}
          {shouldRecommendWebAssist && (
            <WorkflowTransitionButton
              type="button"
              variant="link"
              size="sm"
              className="h-auto min-h-0 justify-start p-0 text-xs font-medium"
              onClick={() => {
                void openSettingsTabInNewTab(
                  BASIC_SETTINGS_TAB_IDS.CheckinRedeem,
                  {
                    anchor:
                      AUTO_CHECKIN_TARGET_IDS.continueWhenVerificationRequired,
                    highlight: true,
                  },
                )
              }}
            >
              {t(
                "accountDialog:form.checkIn.verificationContinuation.openSettings",
              )}
            </WorkflowTransitionButton>
          )}
        </div>
      </TableCell>
      <TableCell className="hidden px-4 py-density-3 text-sm whitespace-nowrap text-muted-foreground [@container(min-width:48rem)]:table-cell [@container(min-width:64rem)]:px-6">
        <DateTime value={result.timestamp} fallback="-" />
      </TableCell>
      <TableCell
        className={cn(
          "sticky right-0 w-20 min-w-20 border-l border-border bg-card px-3 py-density-3 text-sm text-muted-foreground group-hover:bg-surface-subtle dark:bg-background dark:group-hover:bg-card",
          authorizationFailure && "[@container(max-width:47.999rem)]:px-1",
          Z_INDEX.tableStickyCell,
        )}
      >
        <ResultsTableRowActions
          cooling={running}
          result={result}
          hasNewerClaim={hasNewerClaim}
          requiresWebsiteCheckIn={websiteCheckIn && !methodChanged}
          offerManualRecovery={offerManualRecovery}
          {...actionProps}
        />
      </TableCell>
    </TableRow>
  )
}

/** Offer both recovery steps only for an account still present in the latest read. */
function DailyLoginActions({
  account,
  onOpenAccountSite,
  pendingOpeningSiteAccountIds,
}: Pick<
  ResultsTableActionsProps,
  "onOpenAccountSite" | "pendingOpeningSiteAccountIds"
> & { account: DailyLoginAccount }) {
  const { t } = useTranslation(["autoCheckin", "accountDialog"])
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-density-1">
      {onOpenAccountSite && (
        <WorkflowTransitionButton
          type="button"
          size="sm"
          variant="link"
          className="h-auto min-h-0 p-0"
          loading={pendingOpeningSiteAccountIds?.has(account.id)}
          onClick={() => onOpenAccountSite(account.id)}
        >
          {t("execution.actions.openSite")}
        </WorkflowTransitionButton>
      )}
      <WorkflowTransitionButton
        type="button"
        size="sm"
        variant="link"
        className="h-auto min-h-0 p-0"
        onClick={() =>
          void openDailyLoginRecovery(account).catch(() => {
            // The navigation command reports failures.
          })
        }
      >
        {t("accountDialog:title.edit")}
      </WorkflowTransitionButton>
    </div>
  )
}
