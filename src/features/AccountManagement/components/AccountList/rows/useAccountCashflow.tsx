import { History } from "lucide-react"
import React, { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

import {
  ACCOUNT_CASHFLOW_METRICS,
  type AccountCashflowMetric,
} from "~/constants/accountUsage"
import { CURRENCIES } from "~/constants/money"
import { useAccountDataContext } from "~/features/AccountManagement/data/AccountDataContext"
import CountUp from "~/lib/countup"
import {
  getDisplayConsumptionProjection,
  getDisplayIncomeProjection,
  selectDisplayCashflow,
  type ConsumptionProjection,
} from "~/services/accounts/metrics/consumptionProjection"
import type { Amount } from "~/services/amounts/balance"
import { parseDecimal } from "~/services/amounts/decimal"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import type { CurrencyType, DisplaySiteData } from "~/types"
import { ACCOUNT_TODAY_METRIC_STATUSES } from "~/types/accountTodayStats"
import {
  getCurrencySymbol,
  getTodayMetricPresentation,
} from "~/utils/core/formatters"
import {
  formatBalanceAmount,
  getDisplayMoneyValue,
  MONEY_DECIMAL_PLACES,
} from "~/utils/core/money"

/** Resolve the same value, availability and evidence for the summary and ledger. */
export function useAccountCashflow(
  site: DisplaySiteData,
  asOf: number,
  displayCurrency: CurrencyType | undefined,
  isRefreshing: boolean,
) {
  const { t, i18n } = useTranslation("account")
  const referenceCurrency = displayCurrency ?? CURRENCIES.USD

  /** References retain their own currency and date even when daily stats are missing. */
  function metric(
    cashflow: AccountCashflowMetric,
    projection: ConsumptionProjection,
  ) {
    const consumption = cashflow === ACCOUNT_CASHFLOW_METRICS.Consumption
    const label = consumption
      ? t("list.header.todayConsumption")
      : t("list.header.todayIncome")
    const facts = consumption ? site.settledConsumption : site.reportedIncome
    const availability = site.todayStatsAvailability[cashflow]
    const displayed = selectDisplayCashflow(
      projection,
      displayCurrency,
      site.exchangeRate,
    )
    const presentation = getTodayMetricPresentation(
      displayed.value,
      !facts?.length &&
        availability.status === ACCOUNT_TODAY_METRIC_STATUSES.Unavailable
        ? availability
        : displayed.coverage,
    )
    const reference = projection.references?.[0]
    const value = reference?.amount[referenceCurrency] ?? presentation.value
    const partial =
      presentation.status === ACCOUNT_TODAY_METRIC_STATUSES.Partial
    const visible = value !== null || presentation.requiresRefresh || partial
    const suffix = reference
      ? ` · ${t("balanceHistory:breakdown.controls.reference")}${reference.lastKnown ? ` · ${t("financial.lastKnown")}` : ""}`
      : undefined
    const help = reference
      ? [
          t("financial.olderRecord"),
          reference.observedAt !== undefined
            ? new Date(reference.observedAt).toLocaleString(i18n.language)
            : undefined,
        ]
          .filter(Boolean)
          .join(" · ")
      : presentation.requiresRefresh
        ? t("todayMetricAvailability.pendingRefreshHelp")
        : partial
          ? t("todayMetricAvailability.partial")
          : presentation.status === ACCOUNT_TODAY_METRIC_STATUSES.Unavailable
            ? t("todayMetricAvailability.unavailable")
            : undefined

    return {
      label,
      visible,
      help,
      warning: visible && !reference && !!help,
      content: (
        <AnimatedValue
          label={label}
          value={value}
          displayAmount={reference ? undefined : displayed.displayAmount}
          currency={reference ? referenceCurrency : displayed.currency}
          cashflow={cashflow}
          suffix={suffix}
          isRefreshing={isRefreshing}
          availabilityLabel={help}
        />
      ),
    }
  }

  // Individual rows include accounts excluded from aggregate totals.
  return {
    expense: metric(
      ACCOUNT_CASHFLOW_METRICS.Consumption,
      getDisplayConsumptionProjection([{ ...site, disabled: false }], asOf),
    ),
    income: metric(
      ACCOUNT_CASHFLOW_METRICS.Income,
      getDisplayIncomeProjection(
        [{ ...site, disabled: false, excludeFromTodayIncome: false }],
        asOf,
      ),
    ),
  }
}

/** Preserve native precision while animating ordinary currency amounts. */
const AnimatedValue: React.FC<{
  value: number | null
  displayAmount?: Amount
  currency: CurrencyType
  cashflow: AccountCashflowMetric
  suffix?: string
  label: string
  isRefreshing: boolean
  availabilityLabel?: string
}> = React.memo(
  ({
    value,
    displayAmount,
    currency,
    cashflow,
    suffix = "",
    label,
    isRefreshing,
    availabilityLabel,
  }) => {
    const { i18n } = useTranslation("account")
    const { isInitialLoad } = useAccountDataContext()
    const hasCommittedRef = useRef(false)

    useEffect(() => {
      hasCommittedRef.current = true
    }, [])

    const negativeAmount = displayAmount
      ? displayAmount.value.startsWith("-")
      : (value ?? 0) < 0
    const negativeCashflow =
      cashflow === ACCOUNT_CASHFLOW_METRICS.Consumption
        ? !negativeAmount
        : negativeAmount
    const prefix = negativeCashflow ? "-" : "+"
    const cashflowClassName =
      value === null || value === 0
        ? "text-faint-foreground hover:text-faint-foreground dark:text-muted-foreground dark:hover:text-muted-foreground"
        : negativeCashflow
          ? "text-cashflow-expense hover:text-cashflow-expense"
          : "text-cashflow-income hover:text-cashflow-income"
    const displayEndValue =
      value === null ? null : getDisplayMoneyValue(Math.abs(value))
    const shouldAnimate = hasCommittedRef.current
    const currencySymbol = getCurrencySymbol(currency)
    const subcentAmount =
      value !== null && Math.abs(value) > 0 && Math.abs(value) < 0.01
        ? parseDecimal(Math.abs(value))
        : undefined
    const formattedAmount = displayAmount
      ? formatBalanceAmount(
          { ...displayAmount, value: displayAmount.value.replace(/^-/, "") },
          i18n.language,
        )
      : subcentAmount
        ? formatBalanceAmount(
            {
              asset: { kind: ASSET_KINDS.Currency, code: currency },
              value: subcentAmount,
            },
            i18n.language,
          )
        : undefined
    const displayValueAccessibilityLabel =
      displayEndValue === null
        ? undefined
        : `${prefix}${formattedAmount ?? `${currencySymbol}${displayEndValue.toFixed(MONEY_DECIMAL_PLACES)}`}${suffix}`
    const content =
      displayEndValue === null ? (
        <span aria-hidden="true">—</span>
      ) : formattedAmount ? (
        <>
          {prefix}
          {formattedAmount}
          {suffix && <span className="sr-only">{suffix}</span>}
        </>
      ) : (
        <>
          {prefix}
          {currencySymbol}
          {shouldAnimate ? (
            <CountUp
              start={0}
              end={displayEndValue}
              duration={isInitialLoad ? 1.0 : 0.6}
              decimals={MONEY_DECIMAL_PLACES}
              preserveValue
            />
          ) : (
            displayEndValue.toFixed(MONEY_DECIMAL_PLACES)
          )}
          {suffix && <span className="sr-only">{suffix}</span>}
        </>
      )

    return (
      <span
        role="group"
        aria-label={[label, displayValueAccessibilityLabel, availabilityLabel]
          .filter(Boolean)
          .join(". ")}
        className={`inline-flex min-w-0 items-center gap-0.5 ${isRefreshing ? "animate-pulse opacity-60" : ""} ${cashflowClassName}`}
      >
        {suffix && (
          <History role="img" aria-label={suffix} className="size-3" />
        )}
        <span className="truncate">{content}</span>
      </span>
    )
  },
)
