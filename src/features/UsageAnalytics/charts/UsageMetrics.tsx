import { useTranslation } from "react-i18next"

import { EChart } from "~/components/charts/EChart"

import type { UsageReport } from "../workspace/useUsageAnalyticsViewModel"
import { buildUsageTrend } from "./echartsOptions"
import { LATENCY_MODES, type LatencyMode } from "./metrics"
import { approximateTimingMs } from "./periods"

/** Keep derived rates adjacent to the totals and omit unsupported denominators. */
export function UsageActivity({
  charts: c,
}: {
  charts: UsageReport["charts"]
}) {
  const { t, i18n } = useTranslation("usageAnalytics")
  const { activity: a, selectionTotals: total } = c
  const format = (n: number) =>
    n.toLocaleString(i18n.language, { maximumFractionDigits: 1 })
  const cost = (n: number) =>
    n.toLocaleString(i18n.language, { maximumSignificantDigits: 5 }) +
    " " +
    c.dailyCostChoices[0]?.label
  const rows = [
    [t("activity.active"), format(a.activeDays)],
    ...(total.requests && !total.tokensIncomplete
      ? [
          [t("activity.input"), format(total.promptTokens / total.requests)],
          [
            t("activity.output"),
            format(total.completionTokens / total.requests),
          ],
        ]
      : []),
    ...(a.busiestHour
      ? [[t("activity.peak"), a.busiestHour + " · " + format(a.peakRequests)]]
      : []),
    ...(a.perRequest !== undefined
      ? [[t("activity.paid"), cost(a.perRequest)]]
      : []),
    ...(a.perMillion !== undefined
      ? [[t("activity.million"), cost(a.perMillion)]]
      : []),
  ]
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 px-3 text-xs sm:flex sm:flex-wrap sm:gap-x-7 sm:px-4">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0 [overflow-wrap:anywhere]">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The two sources measure different events. Keep their histograms and eligibility separate. */
export function TimingTrend({
  report,
  mode,
}: {
  report: UsageReport
  mode: Exclude<LatencyMode, typeof LATENCY_MODES.Duration>
}) {
  const { t, i18n } = useTranslation("usageAnalytics")
  const { charts: c, filters: f } = report
  const stats = c.latency?.[mode]
  const response = mode === LATENCY_MODES.FirstResponse
  const format = (n: number) =>
    n.toLocaleString(i18n.language, { maximumFractionDigits: 2 })
  const ms = (n: number | null) => (n === null ? "—" : format(n) + " ms")
  const rows = [
    ["≈ P50", ms(approximateTimingMs(stats, 0.5))],
    ["≈ P95", ms(approximateTimingMs(stats, 0.95))],
    [
      t("charts.latencyTrend.series.avg"),
      ms(stats?.count ? stats.sum / stats.count : null),
    ],
    [
      response ? t("timing.coverage") : t("timing.samples"),
      stats
        ? format(stats.count) +
          (stats.eligible !== undefined ? " / " + format(stats.eligible) : "")
        : "—",
    ],
  ]
  return (
    <>
      <p className="text-xs text-muted-foreground">
        {response ? t("timing.responseHint") : t("timing.tokenHint")}
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold [overflow-wrap:anywhere] tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs [overflow-wrap:anywhere] text-muted-foreground">
        {f.startDay} – {f.endDay} ·{" "}
        {c.weekly ? t("dashboard.week") : t("dashboard.day")}
        {c.focusModelName && " · " + c.focusModelName}
      </p>
      {stats?.count ? (
        <div className="h-52">
          <EChart
            option={buildUsageTrend({
              days: c.periods.map((p) => p.label),
              values: c.periods.map(({ latency }) =>
                approximateTimingMs(latency[mode], 0.95),
              ),
              label: "≈ P95 (ms)",
              requestLabel: t("summary.requests"),
            })}
          />
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t("timing.empty")}
        </p>
      )}
    </>
  )
}
