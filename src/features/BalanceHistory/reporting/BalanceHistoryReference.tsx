import { useTranslation } from "react-i18next"

import { FINANCIAL_METRIC_KINDS } from "~/components/financialMetricKinds"
import { Button } from "~/components/ui"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import { CURRENCIES } from "~/constants/money"

import type { useBalanceHistoryViewModel } from "../workspace/useBalanceHistoryViewModel"
import { lastObservedIndex } from "./financialHistorySelection"

/** Old snapshots keep their original conversion and coverage rules. */
export function BalanceHistoryReference({
  model,
  expanded = false,
}: {
  expanded?: boolean
  model: ReturnType<typeof useBalanceHistoryViewModel>
}) {
  const { t, i18n } = useTranslation("balanceHistory")
  const { overviewTotals } = model
  const format = new Intl.NumberFormat(i18n.language, {
    style: "currency",
    currency: model.currencyType,
    currencyDisplay: "narrowSymbol",
  })
  const { dayKeys, seriesByAccountId } = model.perAccountSeries
  const accounts = model.legacyReferenceRates.flatMap(
    ({ accountId, label, rate }) => {
      const values = seriesByAccountId[accountId]?.balance
      if (!values) return []
      const first = values.findIndex((value) => value !== null)
      if (first < 0) return []
      const last = lastObservedIndex(values)
      return [
        {
          accountId,
          label,
          rate,
          first: dayKeys[first]!,
          last: dayKeys[last]!,
          value: values[last]!,
        },
      ]
    },
  )
  const start = accounts.map((row) => row.first).sort()[0]
  const end = accounts
    .map((row) => row.last)
    .sort()
    .at(-1)
  const referenceMetrics = [
    {
      kind: FINANCIAL_METRIC_KINDS.Balance,
      label: t("overview.kpis.endBalance.label"),
      value: overviewTotals.endBalance,
      covered: overviewTotals.endBalanceCovered,
    },
    {
      kind: FINANCIAL_METRIC_KINDS.Change,
      label: t("overview.kpis.rangeNet.label"),
      value: overviewTotals.rangeNet,
      covered: overviewTotals.rangeNetCovered,
    },
    {
      kind: FINANCIAL_METRIC_KINDS.Income,
      label: t("overview.kpis.incomeTotal.label"),
      value: overviewTotals.incomeTotal,
      covered: overviewTotals.incomeCovered,
    },
    {
      kind: FINANCIAL_METRIC_KINDS.Consumption,
      label: t("overview.kpis.outcomeTotal.label"),
      value: overviewTotals.outcomeTotal,
      covered: overviewTotals.outcomeCovered,
    },
  ]
  return (
    <section
      aria-label={t("native.activityTitle")}
      className="space-y-density-2"
    >
      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        <span>{t("legacy.totalsHint")}</span>
        <span>{model.currencyType}</span>
        <span>
          {start}
          {end !== start && " – " + end} ·{" "}
          {t("filters.accountCount", { count: accounts.length })}
        </span>
        {model.currencyType === CURRENCIES.CNY && accounts.length > 0 && (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="link"
                size="sm"
                className="h-auto min-h-0 p-0 text-xs"
              >
                {t("legacy.referenceRates")}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              aria-label={t("legacy.referenceRates")}
              className="max-h-(--radix-popover-content-available-height) w-max max-w-[min(22rem,var(--radix-popover-content-available-width))] overflow-auto"
            >
              <ul className="space-y-density-1 text-xs [overflow-wrap:anywhere]">
                {accounts.map((reference) => (
                  <li key={reference.accountId}>
                    {t("legacy.referenceRate", {
                      account: reference.label,
                      rate: reference.rate,
                      date: new Date().toLocaleDateString(),
                    })}
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        )}
      </div>
      {overviewTotals.endBalance === null && (
        <p className="text-sm">
          {t("legacy.missingEnd", { day: model.effectiveRange.endDayKey })}
        </p>
      )}
      {referenceMetrics.some((metric) => metric.value !== null) && (
        <dl className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
          {referenceMetrics.map(({ kind, label, value, covered }) =>
            value === null ? null : (
              <div key={kind} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-semibold [overflow-wrap:anywhere] tabular-nums">
                  {format.format(value)}
                </dd>
                <dd className="text-xs text-muted-foreground">
                  {t("overview.kpis.coverageAccounts", {
                    covered,
                    total: overviewTotals.totalAccounts,
                  })}
                </dd>
              </div>
            ),
          )}
        </dl>
      )}
      {(expanded ||
        accounts.some(({ last }) => last !== model.effectiveRange.endDayKey)) &&
        accounts.length > 0 && (
          <details open={expanded || accounts.length === 1} className="text-sm">
            <summary className="cursor-pointer text-link">
              {t("dashboard.latestSnapshot")} · {model.currencyType}
            </summary>
            <ul className="divide-y divide-border">
              {accounts.map(({ accountId, label, last, value }) => (
                <li
                  key={accountId}
                  className="flex flex-wrap justify-between gap-x-2 py-density-2 [overflow-wrap:anywhere]"
                >
                  <span>
                    {label} · {last}
                  </span>
                  <strong className="tabular-nums">
                    {format.format(value)}
                  </strong>
                </li>
              ))}
            </ul>
          </details>
        )}
    </section>
  )
}
