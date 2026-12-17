import React, { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { useAccountActionsContext } from "~/features/AccountManagement/actions/AccountActionsContext"
import { NetInflowEstimateDisplay } from "~/features/AccountManagement/components/NetInflowEstimateDisplay"
import { useBalanceAsOf } from "~/features/AccountManagement/data/useBalanceAsOf"
import {
  NET_INFLOW_REASONS,
  NET_INFLOW_STATUSES,
} from "~/services/history/dailyBalanceHistory/netInflow"
import { getDisplayCurrency } from "~/services/preferences/currencyDisplay"
import type { DisplaySiteData } from "~/types"
import { TODAY_INCOME_ESTIMATE_STATUS } from "~/types/dailyBalanceHistory"
import { getNetInflowReasonLabel } from "~/utils/core/netInflowPresentation"
import { openAccountBaseUrl } from "~/utils/navigation/sitePages"

import { AccountConsumptionDetails } from "./AccountConsumptionDetails"
import { renderAccountUsageCounters } from "./accountUsageCounters"
import {
  FinancialBalanceDisplay,
  FinancialSummaryItem,
} from "./FinancialBalanceDisplay"
import { renderSubscriptionSummary } from "./subscriptionSummary"
import { useAccountCashflow } from "./useAccountCashflow"

interface BalanceDisplayProps {
  site: DisplaySiteData
}

const BalanceDisplay: React.FC<BalanceDisplayProps> = React.memo(({ site }) => {
  const { t, i18n } = useTranslation("account")
  const clockSites = useMemo(() => [site], [site])
  const asOf = useBalanceAsOf(clockSites)
  const {
    currencyType,
    currencyDisplay = currencyType,
    showTodayCashflow,
    preferences,
  } = useUserPreferencesContext()
  const displayCurrency = getDisplayCurrency(currencyDisplay, currencyType)
  const { handleRefreshAccount, refreshingAccountId } =
    useAccountActionsContext()
  const [refreshPending, setRefreshPending] = useState(false)
  const isRefreshing = refreshingAccountId === site.id
  const isAccountDisabled = site.disabled === true
  const counters = renderAccountUsageCounters(
    site,
    asOf,
    displayCurrency,
    showTodayCashflow,
    t,
  )
  const netInflowEnabled =
    preferences?.balanceHistory?.estimatedTodayIncome?.enabled === true
  const isRefreshLocked = isRefreshing || refreshPending
  const refreshAccount = async () => {
    if (isAccountDisabled || isRefreshLocked) return
    setRefreshPending(true)
    try {
      await handleRefreshAccount(site, true)
    } finally {
      setRefreshPending(false)
    }
  }

  const estimate = site.netInflowEstimate
  const netWarnings = new Set<string>()
  if (netInflowEnabled && estimate) {
    for (const { netInflow } of estimate.estimates) {
      if (
        netInflow?.status === NET_INFLOW_STATUSES.Available &&
        netInflow.partial
      )
        netWarnings.add(t("keyManagement:financial.partial"))
      if (
        netInflow?.status === NET_INFLOW_STATUSES.Unavailable &&
        netInflow.reason !== NET_INFLOW_REASONS.Observation
      )
        netWarnings.add(getNetInflowReasonLabel(netInflow.reason, t))
    }
    if (
      !netWarnings.size &&
      (estimate.status === TODAY_INCOME_ESTIMATE_STATUS.historyUnavailable ||
        estimate.status === TODAY_INCOME_ESTIMATE_STATUS.invalidEstimate)
    )
      netWarnings.add(getNetInflowReasonLabel(estimate.status, t))
  }
  const { expense, income } = useAccountCashflow(
    site,
    asOf,
    displayCurrency,
    isRefreshLocked,
  )
  const hasCashflow = expense.visible || income.visible
  const showNet =
    netInflowEnabled &&
    (hasCashflow ||
      netWarnings.size > 0 ||
      estimate?.estimates.some(
        (item) => item.netInflow?.status === NET_INFLOW_STATUSES.Available,
      ))
  const showActivity = showTodayCashflow && (hasCashflow || showNet)
  const hasUsage = !!(
    site.usage?.cost ||
    site.usageObservations?.some((usage) => usage.cost) ||
    site.settledConsumption?.length ||
    site.reportedIncome?.length ||
    site.referenceConsumption ||
    site.referenceIncome
  )
  return (
    <FinancialBalanceDisplay
      currencyType={displayCurrency}
      exchangeRate={site.exchangeRate}
      syncedAt={site.last_sync_time}
      activityNote={
        netInflowEnabled && estimate && !showNet
          ? getNetInflowReasonLabel(estimate.status, t)
          : undefined
      }
      activitySite={hasUsage ? site : undefined}
      snapshot={site.balanceSnapshot}
      manual={site.manualBalanceSnapshot}
      allowances={site.allowances}
      disabled={isAccountDisabled}
      refreshing={isRefreshLocked}
      onVisit={() => void openAccountBaseUrl(site).catch(() => undefined)}
      onRefresh={() => void refreshAccount().catch(() => undefined)}
      activityWarning={
        showTodayCashflow &&
        [
          expense.warning && [expense.label, expense.help].join(" · "),
          income.warning && [income.label, income.help].join(" · "),
          netWarnings.size > 0 &&
            [t("stats.estimatedNetInflow"), ...netWarnings].join(" · "),
        ]
          .filter(Boolean)
          .join(" · ")
      }
      summary={
        showActivity && (
          <>
            {hasCashflow && (
              <FinancialSummaryItem>
                <span className="@max-sm/account-row:hidden">
                  {t("financial.today")}
                </span>
                {expense.visible && expense.content}
                {expense.visible && income.visible && (
                  <span aria-hidden>/</span>
                )}
                {income.visible && income.content}
              </FinancialSummaryItem>
            )}
            {showNet && (
              <FinancialSummaryItem>
                <NetInflowEstimateDisplay estimate={estimate} compact />
              </FinancialSummaryItem>
            )}
          </>
        )
      }
      subscriptionDetails={renderSubscriptionSummary(
        site,
        asOf,
        t,
        i18n.language,
      )}
      usageDetails={
        showActivity || hasUsage || counters ? (
          <div className="space-y-2">
            {showActivity && (
              <>
                {expense.visible && (
                  <div className="flex justify-between gap-2">
                    <span>{expense.label}</span>
                    {expense.content}
                  </div>
                )}
                {expense.visible &&
                  expense.help &&
                  (!income.visible || expense.help !== income.help) && (
                    <p className="text-muted-foreground">{expense.help}</p>
                  )}
                {income.visible && (
                  <div className="flex justify-between gap-2">
                    <span>{income.label}</span>
                    {income.content}
                  </div>
                )}
                {income.visible && income.help && (
                  <p className="text-muted-foreground">{income.help}</p>
                )}
                {showNet && (
                  <NetInflowEstimateDisplay estimate={site.netInflowEstimate} />
                )}
              </>
            )}
            {counters}
            {hasUsage &&
              (showTodayCashflow ? (
                <details className="border-t border-border pt-2">
                  <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                    {t("financial.activitySources")}
                  </summary>
                  <AccountConsumptionDetails site={site} inLedger />
                </details>
              ) : (
                <AccountConsumptionDetails site={site} inLedger />
              ))}
          </div>
        ) : undefined
      }
    />
  )
})
export default BalanceDisplay
