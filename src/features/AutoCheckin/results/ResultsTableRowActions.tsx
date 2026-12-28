import {
  Ban,
  CalendarDays,
  Ellipsis,
  MessageSquarePlus,
  RefreshCw,
  ScanSearch,
  SearchCheck,
  Trash2,
} from "lucide-react"
import { useRef, type ComponentProps } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Button } from "~/components/ui"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import type { ResultsTableActionsProps } from "~/features/AutoCheckin/results/ResultsTable.types"
import { useCheckInRedetection } from "~/features/CheckIn/useCheckInRedetection"
import { useCheckInFeedback } from "~/features/CheckInFeedback/useCheckInFeedback"
import {
  canManuallyRetryCheckinResult,
  isAgentRouterAuthorizationFailure,
  isWebsiteCheckInRequired,
} from "~/services/checkin/autoCheckin/execution/resultPolicy"
import { supportsCheckInReadOnlyDetection } from "~/services/checkin/autoCheckin/providers"
import { supportsCheckInStatusReadback } from "~/services/checkin/autoCheckin/providers/registry"
import {
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
  type CheckinAccountResult,
} from "~/types/autoCheckin"

interface ResultsTableRowActionsProps extends ResultsTableActionsProps {
  cooling?: boolean
  hasNewerClaim?: boolean
  result: CheckinAccountResult
  requiresWebsiteCheckIn?: boolean
  offerManualRecovery?: boolean
}

/** Keeps the direct action's icon and label breakpoints consistent across result states. */
function DirectResultActionButton({
  children,
  layout = "compact",
  ...props
}: { layout?: "compact" | "prominent" | "labeled" } & Pick<
  ComponentProps<typeof Button>,
  | "children"
  | "disabled"
  | "type"
  | "variant"
  | "onClick"
  | "title"
  | "leftIcon"
  | "loading"
>) {
  return (
    <Button
      {...props}
      size="sm"
      className={
        layout === "prominent"
          ? "inline-flex w-8 shrink-0 px-0 whitespace-nowrap [@container(min-width:48rem)]:w-auto [@container(min-width:48rem)]:px-3"
          : layout === "labeled"
            ? "hidden shrink-0 whitespace-nowrap [@container(min-width:48rem)]:inline-flex"
            : "hidden w-8 shrink-0 px-0 whitespace-nowrap [@container(min-width:48rem)]:inline-flex [@container(min-width:64rem)]:w-auto [@container(min-width:64rem)]:px-3"
      }
    >
      <span
        className={
          layout !== "compact"
            ? "sr-only [@container(min-width:48rem)]:not-sr-only [@container(min-width:48rem)]:whitespace-nowrap"
            : "sr-only [@container(min-width:64rem)]:not-sr-only [@container(min-width:64rem)]:whitespace-nowrap"
        }
      >
        {children}
      </span>
    </Button>
  )
}

/** Renders direct and overflow actions for one execution-result row. */
export default function ResultsTableRowActions({
  result,
  requiresWebsiteCheckIn = isWebsiteCheckInRequired(result),
  offerManualRecovery,
  onCheckInUpdated,
  showDevActions,
  retryingAccountId,
  verifyingAccountId,
  cooling,
  hasNewerClaim,
  pendingOpeningSiteAccountIds,
  openingManualAccountId,
  openingExternalCheckInAccountId,
  disablingAccountId,
  deletingAccountId,
  externalCheckInAccountIds,
  onRetryAccount,
  onVerifyAccountStatus,
  onOpenAccountSite,
  onOpenManualSignIn,
  onOpenExternalCheckIn,
  onDisableAccount,
  onDeleteAccount,
}: ResultsTableRowActionsProps) {
  const { t } = useTranslation([
    "autoCheckin",
    "account",
    "accountDialog",
    "common",
  ])
  const { openFeedback, feedbackDialog } = useCheckInFeedback()
  const accountId = result.accountId
  const moreActionsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const {
    redetect,
    isPending: isRedetecting,
    selectionDialog,
    onMenuCloseAutoFocus,
  } = useCheckInRedetection(accountId, onCheckInUpdated)
  const forceShowActions = Boolean(showDevActions)
  const isOpeningSite = pendingOpeningSiteAccountIds?.has(accountId) ?? false
  const isFailedResult = result.status === CHECKIN_RESULT_STATUS.FAILED
  const isUncertainResult = result.status === CHECKIN_RESULT_STATUS.UNCERTAIN
  const canRetryResult = canManuallyRetryCheckinResult(result)
  const canOpenExternalCheckIn =
    externalCheckInAccountIds?.has(accountId) ?? false
  const showRetryAction = Boolean(
    onRetryAccount &&
    !isUncertainResult &&
    (forceShowActions || canRetryResult),
  )
  const showVerifyAction = Boolean(
    onVerifyAccountStatus &&
    (isUncertainResult || requiresWebsiteCheckIn || hasNewerClaim) &&
    (result.methodId === undefined ||
      supportsCheckInStatusReadback(result.methodId)),
  )
  const showCheckOnSiteAction = Boolean(
    onOpenAccountSite &&
    ((isUncertainResult &&
      (result.reconciliation === CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE ||
        !showVerifyAction)) ||
      (isFailedResult &&
        result.reasonCode === AUTO_CHECKIN_SKIP_REASON.ENDPOINT_UNAVAILABLE &&
        result.retryable === false)),
  )
  const showManualAction = Boolean(
    onOpenManualSignIn &&
    (forceShowActions ||
      isFailedResult ||
      offerManualRecovery ||
      requiresWebsiteCheckIn),
  )
  const showExternalAction = Boolean(
    onOpenExternalCheckIn && canOpenExternalCheckIn,
  )
  const showRedetectAction =
    result.methodId === undefined ||
    supportsCheckInReadOnlyDetection(result.methodId)
  const hasSecondaryActions = Boolean(
    (onOpenAccountSite && !showCheckOnSiteAction) ||
    (isFailedResult && (onDisableAccount || onDeleteAccount)),
  )
  const showDirectFeedback =
    result.reasonCode === AUTO_CHECKIN_SKIP_REASON.METHOD_UNSUPPORTED ||
    result.reasonCode === AUTO_CHECKIN_SKIP_REASON.NO_AVAILABLE_METHOD ||
    result.reasonCode === AUTO_CHECKIN_SKIP_REASON.NO_PROVIDER
  // New API may discover a different page. Manual navigation uses the current
  // account route, never a URL from a historical result message.
  const manualActionLabel =
    openingManualAccountId === accountId
      ? t("common:status.opening")
      : result.methodId === AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
        ? t("execution.actions.openAccountCheckInPage")
        : t("execution.actions.continueOnPage")
  // After dispatch, keep confirmation primary and offer navigation only in More.
  const showDirectManualAction = Boolean(
    ((isFailedResult && offerManualRecovery) || requiresWebsiteCheckIn) &&
    !showDirectFeedback &&
    !showCheckOnSiteAction &&
    onOpenManualSignIn,
  )
  // Reserve one direct action; every other action remains available in More.
  const showDirectVerifyAction =
    !showDirectFeedback &&
    !showCheckOnSiteAction &&
    !showDirectManualAction &&
    showVerifyAction
  const showDirectRetryAction =
    !showDirectFeedback &&
    !showCheckOnSiteAction &&
    !showDirectManualAction &&
    !showDirectVerifyAction &&
    showRetryAction
  const showDirectExternalAction =
    !showDirectFeedback &&
    !showCheckOnSiteAction &&
    !showDirectManualAction &&
    !showDirectVerifyAction &&
    !showDirectRetryAction &&
    showExternalAction
  const feedbackLabel = showDirectFeedback
    ? t("accountDialog:checkInFeedback.request")
    : t("accountDialog:checkInFeedback.feedback")
  const handleFeedback = () => openFeedback({ accountId, execution: result })
  const isPrimaryActionPending = Boolean(
    retryingAccountId === accountId ||
    verifyingAccountId === accountId ||
    openingManualAccountId === accountId ||
    openingExternalCheckInAccountId === accountId,
  )
  const isSecondaryActionPending =
    isOpeningSite ||
    disablingAccountId === accountId ||
    deletingAccountId === accountId
  const isAnyActionPending =
    isPrimaryActionPending || isSecondaryActionPending || isRedetecting

  return (
    <ProductAnalyticsScope
      entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
      surfaceId={PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable}
    >
      {feedbackDialog}
      {selectionDialog}
      <div className="flex items-center justify-end gap-x-1.5 gap-y-density-1-5 whitespace-nowrap">
        {showDirectFeedback && (
          <DirectResultActionButton
            type="button"
            variant="ghost"
            onClick={handleFeedback}
            title={feedbackLabel}
            leftIcon={<MessageSquarePlus className="h-4 w-4" />}
          >
            {feedbackLabel}
          </DirectResultActionButton>
        )}
        {showDirectManualAction && onOpenManualSignIn && (
          <DirectResultActionButton
            variant="outline"
            layout={requiresWebsiteCheckIn ? "labeled" : "compact"}
            loading={openingManualAccountId === accountId}
            onClick={() => onOpenManualSignIn(accountId)}
            title={manualActionLabel}
            leftIcon={<WorkflowTransitionIcon className="h-3.5 w-3.5" />}
          >
            {manualActionLabel}
          </DirectResultActionButton>
        )}
        <ProductAnalyticsScope
          featureId={PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin}
        >
          {showDirectRetryAction && onRetryAccount && (
            <DirectResultActionButton
              variant="secondary"
              layout={
                isAgentRouterAuthorizationFailure(result)
                  ? "prominent"
                  : "compact"
              }
              disabled={cooling}
              loading={retryingAccountId === accountId}
              onClick={() => onRetryAccount(accountId)}
              title={
                retryingAccountId === accountId
                  ? t("common:status.retrying")
                  : t("execution.actions.retryAccount")
              }
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              {retryingAccountId === accountId
                ? t("common:status.retrying")
                : t("execution.actions.retryAccount")}
            </DirectResultActionButton>
          )}
          {showDirectVerifyAction && onVerifyAccountStatus && (
            <DirectResultActionButton
              variant="secondary"
              loading={verifyingAccountId === accountId}
              onClick={() => onVerifyAccountStatus(accountId)}
              title={
                verifyingAccountId === accountId
                  ? t("common:status.refreshing")
                  : t("execution.actions.verifyStatus")
              }
              leftIcon={<SearchCheck className="h-3.5 w-3.5" />}
            >
              {verifyingAccountId === accountId
                ? t("common:status.refreshing")
                : t("execution.actions.verifyStatus")}
            </DirectResultActionButton>
          )}
          {showDirectExternalAction && onOpenExternalCheckIn && (
            <DirectResultActionButton
              variant="outline"
              loading={openingExternalCheckInAccountId === accountId}
              onClick={() => onOpenExternalCheckIn(accountId)}
              title={
                openingExternalCheckInAccountId === accountId
                  ? t("common:status.opening")
                  : t("execution.actions.openExternal")
              }
              leftIcon={<CalendarDays className="h-3.5 w-3.5" />}
            >
              {openingExternalCheckInAccountId === accountId
                ? t("common:status.opening")
                : t("execution.actions.openExternal")}
            </DirectResultActionButton>
          )}
          {showCheckOnSiteAction && onOpenAccountSite && (
            <DirectResultActionButton
              variant="outline"
              loading={isOpeningSite}
              onClick={() => onOpenAccountSite(accountId)}
              title={
                isOpeningSite
                  ? t("common:status.opening")
                  : isUncertainResult
                    ? t("execution.actions.checkOnSite")
                    : t("execution.actions.openSite")
              }
              leftIcon={<WorkflowTransitionIcon className="h-3.5 w-3.5" />}
            >
              {isOpeningSite
                ? t("common:status.opening")
                : isUncertainResult
                  ? t("execution.actions.checkOnSite")
                  : t("execution.actions.openSite")}
            </DirectResultActionButton>
          )}
        </ProductAnalyticsScope>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              ref={moreActionsTriggerRef}
              aria-label={t("common:actions.more")}
              disabled={isAnyActionPending}
              loading={isAnyActionPending}
              leftIcon={<Ellipsis className="h-4 w-4" />}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={onMenuCloseAutoFocus}
          >
            <ProductAnalyticsScope
              featureId={PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin}
            >
              {showRetryAction && onRetryAccount ? (
                <DropdownMenuItem
                  disabled={cooling || retryingAccountId === accountId}
                  onClick={() => onRetryAccount(accountId)}
                >
                  <RefreshCw className="h-4 w-4" />
                  {retryingAccountId === accountId
                    ? t("common:status.retrying")
                    : t("execution.actions.retryAccount")}
                </DropdownMenuItem>
              ) : null}
              {showVerifyAction && onVerifyAccountStatus ? (
                <DropdownMenuItem
                  disabled={verifyingAccountId === accountId}
                  onClick={() => onVerifyAccountStatus(accountId)}
                >
                  <SearchCheck className="h-4 w-4" />
                  {verifyingAccountId === accountId
                    ? t("common:status.refreshing")
                    : t("execution.actions.verifyStatus")}
                </DropdownMenuItem>
              ) : null}
              {showManualAction && onOpenManualSignIn ? (
                <DropdownMenuItem
                  disabled={openingManualAccountId === accountId}
                  onClick={() => onOpenManualSignIn(accountId)}
                >
                  <WorkflowTransitionIcon className="h-4 w-4" />
                  {requiresWebsiteCheckIn ||
                  openingManualAccountId === accountId
                    ? manualActionLabel
                    : isUncertainResult && offerManualRecovery
                      ? t("execution.actions.openAccountCheckInPage")
                      : t("execution.actions.openManual")}
                </DropdownMenuItem>
              ) : null}
              {showExternalAction && onOpenExternalCheckIn ? (
                <DropdownMenuItem
                  disabled={openingExternalCheckInAccountId === accountId}
                  onClick={() => onOpenExternalCheckIn(accountId)}
                >
                  <CalendarDays className="h-4 w-4" />
                  {openingExternalCheckInAccountId === accountId
                    ? t("common:status.opening")
                    : t("execution.actions.openExternal")}
                </DropdownMenuItem>
              ) : null}
              {showCheckOnSiteAction && onOpenAccountSite ? (
                <DropdownMenuItem
                  disabled={isOpeningSite}
                  onClick={() => onOpenAccountSite(accountId)}
                >
                  <WorkflowTransitionIcon className="h-4 w-4" />
                  {isOpeningSite
                    ? t("common:status.opening")
                    : isUncertainResult
                      ? t("execution.actions.checkOnSite")
                      : t("execution.actions.openSite")}
                </DropdownMenuItem>
              ) : null}
            </ProductAnalyticsScope>
            {showRedetectAction ? (
              <DropdownMenuItem
                onClick={() =>
                  void redetect(moreActionsTriggerRef.current ?? undefined)
                }
                disabled={isRedetecting}
              >
                <ScanSearch className="h-4 w-4" />
                {t("accountDialog:form.checkIn.method.redetect")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={handleFeedback}>
              <MessageSquarePlus className="h-4 w-4" />
              {feedbackLabel}
            </DropdownMenuItem>
            {hasSecondaryActions ? <DropdownMenuSeparator /> : null}
            <ProductAnalyticsScope
              featureId={PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement}
            >
              {onOpenAccountSite && !showCheckOnSiteAction ? (
                <DropdownMenuItem
                  disabled={isOpeningSite}
                  onClick={() => onOpenAccountSite(accountId)}
                >
                  <WorkflowTransitionIcon className="h-4 w-4" />
                  {isOpeningSite
                    ? t("common:status.opening")
                    : t("execution.actions.openSite")}
                </DropdownMenuItem>
              ) : null}
              {onOpenAccountSite &&
              isFailedResult &&
              (onDisableAccount || onDeleteAccount) ? (
                <DropdownMenuSeparator />
              ) : null}
              {onDisableAccount && isFailedResult ? (
                <DropdownMenuItem
                  disabled={disablingAccountId === accountId}
                  onClick={() => onDisableAccount(accountId)}
                >
                  <Ban className="h-4 w-4" />
                  {disablingAccountId === accountId
                    ? t("common:status.disabling")
                    : t("account:actions.disableAccount")}
                </DropdownMenuItem>
              ) : null}
              {onDeleteAccount && isFailedResult ? (
                <DropdownMenuItem
                  variant="destructive"
                  disabled={deletingAccountId === accountId}
                  onClick={() => onDeleteAccount(accountId)}
                >
                  <Trash2 className="h-4 w-4" />
                  {deletingAccountId === accountId
                    ? t("common:status.deleting")
                    : t("common:actions.delete")}
                </DropdownMenuItem>
              ) : null}
            </ProductAnalyticsScope>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </ProductAnalyticsScope>
  )
}
