import { ChevronRight, RefreshCw } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  Card,
  InlineMessage,
  WorkflowTransitionButton,
} from "~/components/ui"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet"
import { CURRENCIES, isSupportedCurrency } from "~/constants/money"

import {
  HISTORY_DRAWERS,
  HISTORY_TABLE_FILTERS,
  type HistoryDrawer,
  type HistoryTableFilter,
} from "../contracts"
import { BalanceHistoryFilterSheet } from "../filtering/BalanceHistoryFilterSheet"
import { BALANCE_HISTORY_TEST_IDS } from "../testIds"
import type { useBalanceHistoryViewModel } from "../workspace/useBalanceHistoryViewModel"
import { CashflowDetails, WalletDetails } from "./BalanceHistoryDetails"
import { BalanceHistoryReference } from "./BalanceHistoryReference"
import { BalanceHistorySummary } from "./BalanceHistorySummary"
import { isSupplementaryBalance } from "./financialHistorySelection"
import { HistorySiteUsage } from "./HistorySiteUsage"
import { historyAccountLabel } from "./presentation"

type Model = ReturnType<typeof useBalanceHistoryViewModel>
/** Display original currencies side by side. Reference money never contributes to a native subtotal. */
export function BalanceHistoryOverview({
  model,
  onViewTrend,
  onJump,
}: {
  model: Model
  onViewTrend: (key: string) => void
  onJump: (filter: HistoryTableFilter) => void
}) {
  const { t } = useTranslation("balanceHistory")
  const {
    effectiveAccountCount: total,
    accountDisplayLabelById: labels,
    coverage,
    conflicts,
    walletTotals,
    nativeBalanceMetrics,
    nativeActivity,
    hasReferenceBalance,
    effectiveRange,
  } = model
  const [drawer, setDrawer] = useState<HistoryDrawer>()
  const trigger = useRef<HTMLElement | null>(null)
  const filterTrigger = useRef<HTMLButtonElement>(null)
  const afterClose = useRef<(() => void) | null>(null)
  const open = (next: HistoryDrawer) => {
    trigger.current = document.activeElement as HTMLElement
    setDrawer(next)
  }
  const navigate = (action: () => void) => {
    if (!drawer) return action()
    // Wait for the sheet to release its focus trap before focusing a destination.
    afterClose.current = action
    setDrawer(undefined)
  }
  const sites = nativeActivity.filter((entry) => entry.siteDay)
  const flows = nativeActivity.filter(
    (entry) => !entry.siteDay && !entry.excluded,
  )
  const hasNative = model.hasFinancialHistory || nativeActivity.length > 0
  const hasOverview = hasNative || hasReferenceBalance
  const extras = nativeBalanceMetrics.flatMap((metric) =>
    metric.excluded
      ? []
      : metric.latest.flatMap((row) =>
          row.amount && isSupplementaryBalance(row.item)
            ? [{ ...row, amount: row.amount, metric }]
            : [],
        ),
  )
  const pendingLabel = t("dashboard.pendingCount", {
    count: coverage.pending.length,
  })
  const conflictLabel = t("dashboard.excludedCount", { total: conflicts.size })
  const status = coverage.archived
    ? t("dashboard.archive") + " · " + (coverage.lastDay ?? t("native.unknown"))
    : t("dashboard.updated", { updated: coverage.updated, total })
  const arrow = (
    <ChevronRight className="size-3 shrink-0 @max-xs:hidden" aria-hidden />
  )
  const retryMissing = coverage.pending.length > 0 && (
    <button
      type="button"
      className="inline-flex min-h-7 items-center gap-1 font-medium text-link hover:underline disabled:opacity-50"
      disabled={!model.canRefresh}
      aria-busy={model.isRefreshing}
      onClick={() => void model.handleRefreshNow(coverage.pending)}
    >
      <RefreshCw aria-hidden className="size-3" />
      {t("dashboard.retryMissing", { count: coverage.pending.length })}
    </button>
  )
  const jumps = (
    <>
      {coverage.pending.length > 0 && (
        <button
          type="button"
          className="inline-flex min-h-7 items-center gap-0.5 rounded-full bg-primary-soft px-1.5 text-link hover:inset-ring @xl:px-2.5"
          onClick={() => navigate(() => onJump(HISTORY_TABLE_FILTERS.Pending))}
        >
          {pendingLabel} {arrow}
        </button>
      )}
      {conflicts.size > 0 && (
        <button
          type="button"
          className="inline-flex min-h-7 items-center gap-0.5 rounded-full bg-warning-soft px-1.5 text-warning-text hover:inset-ring @xl:px-2.5"
          onClick={() => navigate(() => onJump(HISTORY_TABLE_FILTERS.Conflict))}
        >
          {conflictLabel} {arrow}
        </button>
      )}
    </>
  )
  const activeWallet = walletTotals.find((wallet) => wallet.code === drawer)
  if (isSupportedCurrency(drawer) && !activeWallet) setDrawer(undefined)
  const trendLink = (key: string, label: string, amount: string) => (
    <Button
      size="sm"
      variant="link"
      className="h-auto max-w-full px-0 text-start whitespace-normal"
      aria-label={t("overview.viewTrend", { metric: label, amount })}
      onClick={() => navigate(() => onViewTrend(key))}
    >
      {t("trend.title")} · {label} ›
    </Button>
  )
  const extraDetails = extras.length > 0 && (
    <section>
      <h3 className="font-semibold">
        {t("dashboard.extras")} · {extras.length}
      </h3>
      {extras.map(({ metric, item, amount, day }) => (
        <div key={item.key} className="border-b border-border py-density-2">
          <div className="flex flex-wrap justify-between gap-x-3">
            <span>
              {historyAccountLabel(labels, item.accountId)} · {metric.label} ·{" "}
              {day}
            </span>
            <strong>{amount}</strong>
          </div>
          {trendLink(metric.key, metric.label, amount)}
        </div>
      ))}
    </section>
  )
  const hasUsd = walletTotals.some((wallet) => wallet.code === CURRENCIES.USD)
  const title = activeWallet
    ? activeWallet.code + " " + t("metrics.balance")
    : drawer === HISTORY_DRAWERS.Sites
      ? t("optionsOverview:usage.siteDay")
      : drawer === HISTORY_DRAWERS.Legacy
        ? t("legacy.title")
        : drawer === HISTORY_DRAWERS.Coverage
          ? status
          : drawer === HISTORY_DRAWERS.Extras
            ? t("dashboard.extras")
            : t("native.activityTitle")
  return (
    <div
      className="@container space-y-density-3 sm:space-y-density-4"
      data-testid={hasOverview ? BALANCE_HISTORY_TEST_IDS.overview : undefined}
    >
      <BalanceHistoryFilterSheet model={model} triggerRef={filterTrigger} />
      {hasOverview && (
        <Card padding="none">
          <section aria-label={t("native.amountsTitle")}>
            <div className="flex flex-wrap items-center gap-x-1 gap-y-density-1 rounded-t-[var(--corner-inner-radius)] bg-muted/80 px-2 py-density-2 text-xs text-muted-foreground tabular-nums @xs:gap-x-1.5 @xs:px-3 @xl:gap-x-2.5 @xl:gap-y-density-1-5 @xl:text-[length:calc(0.8125rem+var(--text-size-increment))] @3xl:px-5">
              <button
                type="button"
                className="flex min-h-7 items-center gap-1 font-medium text-foreground hover:text-link @xs:gap-1.5"
                onClick={() => open(HISTORY_DRAWERS.Coverage)}
              >
                {!coverage.archived && (
                  <span className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-border @3xl:block">
                    <span
                      className="block h-full rounded-full bg-primary"
                      style={{
                        width:
                          (total ? (coverage.updated / total) * 100 : 0) + "%",
                      }}
                    />
                  </span>
                )}
                {status}
                {arrow}
              </button>
              {jumps}
              <div className="flex w-full flex-wrap items-center justify-between gap-x-1.5 gap-y-density-1 empty:hidden @xl:ms-auto @xl:w-auto @xl:gap-x-3.5">
                {retryMissing}
                {!!sites.length && (
                  <button
                    type="button"
                    className="inline-flex min-h-7 items-center gap-0.5 hover:text-link hover:underline"
                    onClick={() => open(HISTORY_DRAWERS.Sites)}
                  >
                    {t("optionsOverview:usage.siteDay")}
                    {arrow}
                  </button>
                )}
                {hasNative && hasReferenceBalance && (
                  <button
                    type="button"
                    className="inline-flex min-h-7 items-center gap-0.5 hover:text-link hover:underline"
                    aria-label={t("legacy.title")}
                    onClick={() => open(HISTORY_DRAWERS.Legacy)}
                  >
                    {t("legacy.title")}
                    {arrow}
                  </button>
                )}
                {!hasUsd && walletTotals.length > 0 && !!extras.length && (
                  <button
                    type="button"
                    className="inline-flex min-h-7 items-center gap-0.5 hover:text-link hover:underline"
                    onClick={() => open(HISTORY_DRAWERS.Extras)}
                  >
                    {t("dashboard.extras")} +{extras.length}
                    {arrow}
                  </button>
                )}
              </div>
            </div>
            {hasNative ? (
              <BalanceHistorySummary
                model={model}
                open={open}
                flows={flows}
                extraCount={extras.length}
              />
            ) : (
              <div className="px-3 py-density-3 @3xl:px-5">
                <BalanceHistoryReference model={model} />
              </div>
            )}
            {!hasUsd && extras.length === 1 && !walletTotals.length && (
              <div className="px-3 pb-density-3 @3xl:px-5">
                {trendLink(
                  extras[0]!.metric.key,
                  extras[0]!.metric.label,
                  extras[0]!.amount,
                )}
              </div>
            )}
          </section>
        </Card>
      )}
      <Sheet
        open={!!drawer}
        onOpenChange={(visible) => {
          if (!visible) setDrawer(undefined)
        }}
      >
        <SheetContent
          className="w-full gap-0 sm:max-w-lg"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const action = afterClose.current
            afterClose.current = null
            if (action) action()
            else if (trigger.current?.isConnected) trigger.current.focus()
            else filterTrigger.current?.focus()
          }}
        >
          <SheetHeader className="border-b border-border">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>
              {effectiveRange.startDayKey} – {effectiveRange.endDayKey}
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 space-y-density-4 overflow-y-auto p-4 text-sm [overflow-wrap:anywhere] tabular-nums">
            {activeWallet && (
              <WalletDetails
                model={model}
                wallet={activeWallet}
                trendLink={trendLink}
              >
                {activeWallet.code === CURRENCIES.USD && extraDetails}
              </WalletDetails>
            )}
            {drawer === HISTORY_DRAWERS.Extras && extraDetails}
            {drawer === HISTORY_DRAWERS.Legacy && (
              <BalanceHistoryReference model={model} expanded />
            )}
            {drawer === HISTORY_DRAWERS.Sites && (
              <HistorySiteUsage
                entries={sites}
                days={model.financialHistory.dayKeys.length}
              />
            )}
            {drawer === HISTORY_DRAWERS.Coverage && (
              <>
                <InlineMessage role="note">
                  {t("dashboard.explanation")}
                </InlineMessage>
                <div className="flex flex-wrap items-center gap-3">
                  {jumps}
                  {retryMissing}
                </div>
                {conflicts.size > 0 && (
                  <div>
                    <p className="font-medium">{t("dashboard.sharedWallet")}</p>
                    {[...conflicts].map((id) => (
                      <p key={id}>{historyAccountLabel(labels, id)}</p>
                    ))}
                  </div>
                )}
                <p>
                  {t("native.coverage", {
                    covered: coverage.latest.size,
                    total,
                  })}
                </p>
              </>
            )}
            {drawer === HISTORY_DRAWERS.Activity && (
              <>
                <CashflowDetails
                  model={model}
                  flows={flows}
                  trendLink={trendLink}
                />
                {!flows.length && (
                  <div className="flex flex-wrap gap-2">
                    {model.extendRangeLabel &&
                      !model.shouldShowCashflowWarning && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setDrawer(undefined)
                            model.extendRange()
                          }}
                        >
                          {model.extendRangeLabel}
                        </Button>
                      )}
                    <WorkflowTransitionButton
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(model.openBalanceHistorySettings)}
                    >
                      {t("hints.disabled.actions.openSettings")}
                    </WorkflowTransitionButton>
                  </div>
                )}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
