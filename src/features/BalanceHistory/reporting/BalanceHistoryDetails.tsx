import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { FINANCIAL_METRIC_KINDS } from "~/components/financialMetricKinds"
import { InlineMessage } from "~/components/ui"
import { CURRENCIES } from "~/constants/money"
import { formatCompactDecimal } from "~/utils/core/decimalFormatting"

import type { useBalanceHistoryViewModel } from "../workspace/useBalanceHistoryViewModel"
import {
  formatWalletAmount,
  historyAccountLabel,
  walletAccountCount,
  walletDateRange,
} from "./presentation"

type Model = ReturnType<typeof useBalanceHistoryViewModel>
type DetailProps = {
  model: Model
  trendLink: (key: string, label: string, amount: string) => ReactNode
}

/** Reconcile a currency headline against the contributing accounts and actual dates. */
export function WalletDetails({
  model,
  wallet: activeWallet,
  children,
  trendLink,
}: DetailProps & {
  wallet: Model["walletTotals"][number]
  children: ReactNode
}) {
  const { t, i18n } = useTranslation("balanceHistory")
  const { nativeBalanceMetrics, accountDisplayLabelById: labels } = model
  const exact = (value: string, code: string) =>
    formatWalletAmount(value, code, i18n.language)
  return (
    <>
      <div className="space-y-density-1">
        <strong className="block text-xl">
          {exact(activeWallet.value, activeWallet.code)}
        </strong>
        <div className="text-xs text-muted-foreground">
          {t("filters.accountCount", {
            count: walletAccountCount(activeWallet),
          })}{" "}
          · {walletDateRange(activeWallet.rows)}
        </div>
        {activeWallet.usd !== undefined && (
          <span
            className="text-muted-foreground"
            title={exact(activeWallet.usd, CURRENCIES.USD)}
          >
            ≈ {formatCompactDecimal(activeWallet.usd, i18n.language)} USD ·{" "}
            {t("dashboard.reference")}
          </span>
        )}
        <p className="text-xs text-muted-foreground">
          {t("dashboard.explanation")}
        </p>
      </div>
      {children}
      {nativeBalanceMetrics.map((metric) => {
        const keys = new Set(metric.latest.map(({ item }) => item.key))
        const rows = activeWallet.rows.filter((row) => keys.has(row.item.key))
        if (!rows.length) return null
        return (
          <div key={metric.key}>
            {trendLink(
              metric.key,
              metric.label,
              metric.overviewEntries
                .map((entry) => entry.amount)
                .filter(Boolean)
                .join(" · "),
            )}
            {model.effectiveRange.startDayKey !==
              model.effectiveRange.endDayKey &&
              metric.openingEntries.map((entry) => (
                <p
                  key={entry.accountId ?? "total"}
                  className="text-xs text-muted-foreground"
                >
                  {t("table.columns.startBalance")} · {entry.amount} ·{" "}
                  {t("overview.kpis.coverageAccounts", entry)}
                </p>
              ))}
            <ul className="divide-y divide-border">
              {rows.map(({ item, day, value, rate, usd }) => (
                <li key={item.key} className="py-density-2">
                  <div className="flex flex-wrap justify-between gap-x-2">
                    <span>{historyAccountLabel(labels, item.accountId)}</span>
                    <strong>{exact(value, activeWallet.code)}</strong>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {day}
                    {usd !== undefined && (
                      <>
                        {" "}
                        · 1 USD = {rate} CNY ·{" "}
                        <span
                          title={
                            exact(value, CURRENCIES.CNY) +
                            " ÷ " +
                            rate +
                            " ≈ " +
                            exact(usd, CURRENCIES.USD)
                          }
                        >
                          ≈ {formatCompactDecimal(usd, i18n.language)} USD
                        </span>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </>
  )
}

/** Keep income, spending and estimates distinct, including partial periods. */
export function CashflowDetails({
  model,
  flows,
  trendLink,
}: DetailProps & { flows: Model["nativeActivity"] }) {
  const { t } = useTranslation("balanceHistory")
  const total = model.effectiveAccountCount
  const rank = (flow: (typeof flows)[number]) =>
    flow.estimated
      ? 3
      : flow.kind === FINANCIAL_METRIC_KINDS.Income
        ? 0
        : flow.kind === FINANCIAL_METRIC_KINDS.Consumption
          ? 1
          : 2
  const ordered = [...flows].sort(
    (a, b) =>
      Number(b.unit === CURRENCIES.USD) - Number(a.unit === CURRENCIES.USD) ||
      a.unit.localeCompare(b.unit) ||
      rank(a) - rank(b),
  )
  return (
    <>
      <InlineMessage role="note">{t("native.activityHint")}</InlineMessage>
      {!flows.length && (
        <p>
          {model.shouldShowCashflowWarning
            ? t("warnings.cashflowDisabled.description")
            : t("dashboard.noFlowHint")}
        </p>
      )}
      {ordered.map((entry) => (
        <section
          key={entry.key}
          className="border-b border-border pb-density-2"
        >
          <div className="flex flex-wrap justify-between gap-x-3">
            <span>{entry.label}</span>
            <strong>
              {entry.kind === FINANCIAL_METRIC_KINDS.Change &&
              !entry.estimated &&
              Number(entry.value) > 0
                ? "+"
                : ""}
              {entry.amount}
            </strong>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("overview.kpis.coverageAccounts", {
              covered: entry.covered,
              total,
            })}{" "}
            ·{" "}
            {t("native.activityCoverage", {
              covered: entry.recordedDays.length,
              total: model.financialHistory.dayKeys.length,
            })}
            {entry.partial && " · " + t("keyManagement:financial.partial")}
          </p>
          {model.nativeTrendMetrics.some(
            (metric) => metric.key === entry.key,
          ) && trendLink(entry.key, entry.label, entry.amount)}
        </section>
      ))}
    </>
  )
}
