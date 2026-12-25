import type { TFunction } from "i18next"
import { useMemo, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Caption } from "~/components/ui"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { BalancePortfolioContent } from "~/features/AccountManagement/components/BalancePortfolioSummary"
import {
  FINANCIAL_AMOUNT_TONES,
  FinancialAmountSummary,
  type FinancialSummaryAmount,
} from "~/features/AccountManagement/components/FinancialAmountSummary"
import { FinancialTotalsPopover } from "~/features/AccountManagement/components/FinancialTotalsPopover"
import { NetInflowTotalsDisplay } from "~/features/AccountManagement/components/NetInflowTotalsDisplay"
import { ProviderDayUsageSummary } from "~/features/AccountManagement/components/ProviderDayUsageSummary"
import { useAccountDataContext } from "~/features/AccountManagement/data/AccountDataContext"
import { useBalancePortfolio } from "~/features/AccountManagement/data/useBalancePortfolio"
import { ACCOUNT_SUMMARY_ZONES } from "~/features/AccountManagement/testIds"
import {
  SITE_DAY_MODES,
  type SiteDaySummaryMode,
} from "~/features/UsageAnalytics/siteDayUsageModel"
import {
  displayCashflowAmount,
  getReferenceCashflowTotal,
  selectDisplayCashflowGroups,
  type ConsumptionProjection,
} from "~/services/accounts/metrics/consumptionProjection"
import { buildNetInflowTotals } from "~/services/accounts/metrics/netInflowTotals"
import type { CurrencyType } from "~/types"
import { ACCOUNT_TODAY_METRIC_STATUSES } from "~/types/accountTodayStats"
import {
  calculateTotalConsumption,
  calculateTotalIncomeForSites,
} from "~/utils/core/formatters"

/** Native balances and reported daily amounts retain independent assets, intervals and coverage. */
export default function AccountBalanceSummary({
  additionalDetails,
  additionalSummary,
  telemetryFooter,
  shareAction,
  siteDaySummaryMode = SITE_DAY_MODES.Popover,
}: {
  additionalDetails?: ReactNode
  additionalSummary?: ReactNode
  telemetryFooter?: ReactNode
  shareAction?: ReactNode
  siteDaySummaryMode?: SiteDaySummaryMode
} = {}) {
  const { t, i18n } = useTranslation("account")
  const { displayData, netInflowTotals, stats } = useAccountDataContext()
  const balance = useBalancePortfolio(displayData)
  const { asOf, displayCurrency, referenceText } = balance
  const { showTodayCashflow, preferences } = useUserPreferencesContext()
  const netInflowEnabled =
    preferences.balanceHistory?.estimatedTodayIncome?.enabled === true
  const consumption = useMemo(
    () => calculateTotalConsumption(displayData, asOf),
    [displayData, asOf],
  )
  const income = useMemo(
    () => calculateTotalIncomeForSites(displayData, asOf),
    [displayData, asOf],
  )
  const netTotals = useMemo(
    () => netInflowTotals ?? buildNetInflowTotals(displayData),
    [netInflowTotals, displayData],
  )
  const consumptionLabel = t("account:stats.todayConsumption")
  const incomeLabel = t("account:filteredTotals.income")
  const summaries = showTodayCashflow
    ? [
        {
          label: consumptionLabel,
          projection: consumption,
          tone: FINANCIAL_AMOUNT_TONES.Expense,
        },
        {
          label: incomeLabel,
          projection: income,
          tone: FINANCIAL_AMOUNT_TONES.Income,
        },
      ].map(({ label, projection, tone }) => ({
        label,
        tone,
        amounts: getDailyAmounts(
          projection,
          displayCurrency,
          balance.referenceCurrency,
          i18n.language,
          t,
        ),
        emptyLabel: t(
          projection.nativeCoverage.legacyUnclassifiedCount
            ? "account:todayMetricAvailability.pendingRefresh"
            : "account:financial.unavailable",
        ),
      }))
    : []
  const showNetInflow = netInflowEnabled && netTotals.groups.length > 0
  const hasPartialDayCoverage =
    summaries.some(({ amounts }) => amounts.some((amount) => amount.partial)) ||
    stats?.todayStatsCoverage?.tokens?.status ===
      ACCOUNT_TODAY_METRIC_STATUSES.Partial
  const hotspot = siteDaySummaryMode === SITE_DAY_MODES.Hotspot
  const netInflow = showNetInflow && (
    <NetInflowTotalsDisplay totals={netTotals} sites={displayData} compact />
  )
  const siteDay = (
    <ProviderDayUsageSummary sites={displayData} mode={siteDaySummaryMode} />
  )

  return (
    <div
      role="region"
      aria-label={t("account:financial.summary")}
      className="@container space-y-1.5"
    >
      <div
        data-summary-zone={hotspot ? ACCOUNT_SUMMARY_ZONES.Primary : undefined}
        className="space-y-1.5"
      >
        <BalancePortfolioContent
          balance={balance}
          allowCurrencyToggle
          showReferenceSummary={!hotspot}
          overviewAction={
            <div className="ml-auto flex items-center gap-1">
              <FinancialTotalsPopover
                title={t("account:financial.summary")}
                triggerLabel={t("account:financial.financialDetails")}
                triggerAriaLabel={t("account:financial.summary")}
                sites={displayData}
                consumption={consumption}
                income={income}
                consumptionLabel={consumptionLabel}
                incomeLabel={incomeLabel}
                showTodayCashflow={showTodayCashflow}
                showAccountBreakdown
              >
                {showTodayCashflow && additionalDetails}
                {showTodayCashflow && netInflowEnabled && (
                  <NetInflowTotalsDisplay
                    totals={netTotals}
                    sites={displayData}
                  />
                )}
              </FinancialTotalsPopover>
              {shareAction}
            </div>
          }
        />
        {showTodayCashflow && (
          <div
            className={
              hotspot
                ? "grid min-w-0 grid-cols-2 gap-x-3 gap-y-0.5 border-t border-border/60 pt-1"
                : "grid grid-cols-2 gap-x-4 gap-y-3 pt-1"
            }
          >
            {summaries.map((summary) => (
              <FinancialAmountSummary
                key={summary.tone}
                {...summary}
                compactCoverage={hotspot}
              />
            ))}
            {!hotspot && (
              <>
                {additionalSummary}
                {netInflow && <div className="col-span-full">{netInflow}</div>}
                {siteDay}
              </>
            )}
          </div>
        )}
      </div>
      {hotspot && (
        <div
          data-summary-zone={ACCOUNT_SUMMARY_ZONES.Telemetry}
          className="-mx-3 space-y-1 border-t border-border bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground"
        >
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
            {referenceText && (
              <Caption className="min-w-0 wrap-anywhere">
                {t("account:financial.lastKnown")} ·{" "}
                <strong className="font-semibold text-secondary-foreground tabular-nums">
                  {referenceText}
                </strong>
              </Caption>
            )}
            {showTodayCashflow && (
              <>
                {additionalSummary}
                {hasPartialDayCoverage && (
                  <Caption className="before:mr-1 before:font-semibold before:content-['*']">
                    {t("todayMetricAvailability.partial")}
                  </Caption>
                )}
                {netInflow}
              </>
            )}
            {telemetryFooter}
          </div>
          {showTodayCashflow && siteDay}
        </div>
      )}
    </div>
  )
}

/** Keep native intervals first and append any reference subtotal without marking it partial. */
function getDailyAmounts(
  projection: ConsumptionProjection,
  displayCurrency: CurrencyType | undefined,
  referenceCurrency: CurrencyType,
  locale: string,
  t: TFunction<"account">,
) {
  const amounts = selectDisplayCashflowGroups(
    projection,
    displayCurrency,
  ).map<FinancialSummaryAmount>((group) => {
    const amount = displayCashflowAmount(group, displayCurrency)
    if (group.coverage.status === ACCOUNT_TODAY_METRIC_STATUSES.Partial)
      return { ...amount, partial: true }
    if (group.window.end <= Date.now()) {
      const time = new Intl.DateTimeFormat(
        locale === "cimode" ? "en" : locale,
        { timeStyle: "short", timeZone: group.window.timeZone },
      ).format(group.window.end)
      return { ...amount, qualifier: t("financial.observedThrough", { time }) }
    }
    return amount
  })
  const reference = getReferenceCashflowTotal(projection, referenceCurrency)
  if (reference)
    amounts.push({
      ...reference,
      qualifier: t("balanceHistory:breakdown.controls.reference"),
    })
  return amounts
}
