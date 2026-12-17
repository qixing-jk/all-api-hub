import { ChevronRight } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { FINANCIAL_METRIC_KINDS } from "~/components/financialMetricKinds"
import { CURRENCIES, isSupportedCurrency } from "~/constants/money"
import { cn } from "~/lib/utils"
import type { CurrencyType } from "~/types"
import { formatCompactDecimal } from "~/utils/core/decimalFormatting"

import { HISTORY_DRAWERS, type HistoryDrawer } from "../contracts"
import type { useBalanceHistoryViewModel } from "../workspace/useBalanceHistoryViewModel"
import {
  formatWalletAmount,
  walletAccountCount,
  walletDateRange,
} from "./presentation"

type Model = ReturnType<typeof useBalanceHistoryViewModel>

/** Keep precision and observation dates available without expanding the summary. */
function SummaryButton({
  label,
  title,
  onClick,
  movement = false,
  children,
}: {
  label: ReactNode
  title?: string
  onClick: () => void
  movement?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        "group flex min-w-0 content-start items-start gap-x-1 gap-y-0.5 border-border px-2 text-start [overflow-wrap:anywhere] tabular-nums even:border-s hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-ring @xs:gap-x-1.5 @xs:px-2.5 @sm:px-3 @3xl:px-6 @3xl:not-first:border-s",
        movement ? "flex-wrap @3xl:flex-col @3xl:flex-nowrap" : "flex-col",
      )}
    >
      <span className="flex w-full items-center gap-0.5 text-xs leading-relaxed text-muted-foreground group-hover:text-link @xs:gap-1 @xl:text-[length:calc(0.8125rem+var(--text-size-increment))]">
        {label}
        <ChevronRight className="size-3 shrink-0" aria-hidden />
      </span>
      {children}
    </button>
  )
}

/** Keep native balances and recorded cashflow separate from the reference amounts. */
export function BalanceHistorySummary({
  model,
  flows,
  extraCount,
  open,
}: {
  model: Pick<Model, "walletTotals" | "conflicts" | "effectiveAccountCount">
  flows: Model["nativeActivity"]
  extraCount: number
  open: (drawer: HistoryDrawer) => void
}) {
  const { t, i18n } = useTranslation("balanceHistory")
  const { walletTotals, conflicts, effectiveAccountCount: total } = model
  const exact = (value: string, code: string) =>
    formatWalletAmount(value, code, i18n.language)
  const compact = (value: string, code: string) =>
    formatCompactDecimal(value, i18n.language, {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    })
  const walletNote = ({
    code,
    value,
    usd,
    rows,
  }: Model["walletTotals"][number]) => {
    const rates = new Set(rows.map((row) => row.rate))
    return [
      exact(value, code),
      walletDateRange(rows),
      usd !== undefined &&
        rates.size === 1 &&
        "1 USD = " + rows[0]!.rate + " CNY",
      usd !== undefined && "≈ " + exact(usd, CURRENCIES.USD),
    ]
      .filter(Boolean)
      .join(" · ")
  }
  const summaryFlows = flows.filter(
    (entry): entry is typeof entry & { currencyCode: CurrencyType } =>
      !entry.estimated &&
      isSupportedCurrency(entry.currencyCode) &&
      !entry.accountLabel,
  )
  const movement = (
    kind:
      | typeof FINANCIAL_METRIC_KINDS.Change
      | typeof FINANCIAL_METRIC_KINDS.Consumption,
  ) => {
    const entries = summaryFlows
      .filter((entry) => entry.kind === kind)
      .sort(
        (a, b) =>
          Number(b.currencyCode === CURRENCIES.USD) -
          Number(a.currencyCode === CURRENCIES.USD),
      )
    if (!entries.length) return null
    return (
      <SummaryButton
        movement
        label={
          kind === FINANCIAL_METRIC_KINDS.Change
            ? t("overview.kpis.rangeNet.label")
            : t("overview.kpis.outcomeTotal.label")
        }
        title={entries.map((entry) => entry.amount).join(" · ")}
        onClick={() => open(HISTORY_DRAWERS.Activity)}
      >
        {entries.map(({ key, value, currencyCode, partial }, index) => (
          <span
            key={key}
            className={cn(
              "min-w-0 text-[length:calc(0.8125rem+var(--text-size-increment))] font-semibold @max-xs:tracking-tight @xl:text-sm",
              !index &&
                "@3xl:text-[length:calc(1.3125rem+var(--text-size-increment))] @3xl:leading-tight @3xl:tracking-tight",
              kind === FINANCIAL_METRIC_KINDS.Consumption || Number(value) < 0
                ? "text-cashflow-expense"
                : Number(value) > 0
                  ? "text-cashflow-income"
                  : "text-foreground",
            )}
          >
            {kind === FINANCIAL_METRIC_KINDS.Change && Number(value) > 0
              ? "+"
              : ""}
            {compact(value, currencyCode)}
            {partial && (
              <span className="ms-1 text-xs text-muted-foreground">
                {t("keyManagement:financial.partial")}
              </span>
            )}
          </span>
        ))}
      </SummaryButton>
    )
  }
  const net = movement(FINANCIAL_METRIC_KINDS.Change)
  const expense = movement(FINANCIAL_METRIC_KINDS.Consumption)
  const columns = Math.max(1, walletTotals.length) + (net && expense ? 2 : 1)
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-y-density-3 py-density-3 @3xl:py-density-3-5",
        columns === 3 && "@max-3xl:[&>:last-child]:col-span-2",
        columns === 4
          ? "@3xl:grid-cols-4"
          : columns === 3
            ? "@3xl:grid-cols-3"
            : undefined,
      )}
    >
      {!walletTotals.length && (
        <SummaryButton
          label={t("metrics.balance")}
          onClick={() =>
            open(extraCount ? HISTORY_DRAWERS.Extras : HISTORY_DRAWERS.Coverage)
          }
        >
          <span className="text-sm">
            {conflicts.size === total && total > 0
              ? t("dashboard.sharedWallet")
              : t("dashboard.noWallet")}
          </span>
          {extraCount > 0 && (
            <span className="text-xs text-link">
              {t("dashboard.extras")} +{extraCount}
            </span>
          )}
        </SummaryButton>
      )}
      {walletTotals.map((wallet) => (
        <SummaryButton
          key={wallet.code}
          title={walletNote(wallet)}
          label={
            <span>
              {wallet.code} {t("metrics.balance")}
              <span className="hidden @[17.5rem]:inline">
                {" "}
                · {t("dashboard.latestSnapshot")}
              </span>
            </span>
          }
          onClick={() => open(wallet.code)}
        >
          <span className="text-[length:calc(clamp(1.125rem,6.35cqi,1.375rem)+var(--text-size-increment))] leading-tight font-semibold tracking-tight @3xl:text-[length:calc(1.625rem+var(--text-size-increment))]">
            {compact(wallet.value, wallet.code)}
          </span>
          <span className="text-xs leading-relaxed text-muted-foreground">
            {wallet.usd !== undefined
              ? "≈ " +
                compact(wallet.usd, CURRENCIES.USD) +
                " USD " +
                t("dashboard.reference")
              : wallet.code === CURRENCIES.USD && extraCount
                ? t("dashboard.extras") + " +" + extraCount
                : t("filters.accountCount", {
                    count: walletAccountCount(wallet),
                  })}
          </span>
        </SummaryButton>
      ))}
      {net}
      {expense}
      {!net && !expense && (
        <SummaryButton
          label={t("native.activityTitle")}
          onClick={() => open(HISTORY_DRAWERS.Activity)}
        >
          <span className="text-sm">
            {flows.length ? t("metricMenu.cashflow") : t("dashboard.noFlow")}
          </span>
        </SummaryButton>
      )}
    </div>
  )
}
