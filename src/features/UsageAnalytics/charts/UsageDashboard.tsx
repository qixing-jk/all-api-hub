import { Check, Plus } from "lucide-react"
import { useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { EChart } from "~/components/charts/EChart"
import { SegmentedControl } from "~/components/SegmentedControl"
import {
  Button,
  Card,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import { cn } from "~/lib/utils"
import { formatPriceCompact } from "~/services/models/utils/modelPricing"
import { formatTokenCount } from "~/utils/core/formatters"
import { formatAssetAmount } from "~/utils/core/money"

import { USAGE_ANALYTICS_TEST_IDS } from "../testIds"
import type { UsageReport } from "../workspace/useUsageAnalyticsViewModel"
import { settledCostTotals } from "./echartsOptions"
import {
  LATENCY_MODES,
  TREND_METRICS,
  TREND_PERIODS,
  type LatencyMode,
  type TrendMetric,
} from "./metrics"
import { approximateLatency, usageCost } from "./periods"
import { TimingTrend, UsageActivity } from "./UsageMetrics"

type Props = { report: UsageReport }
const columns = "grid min-w-0 gap-4 xl:grid-cols-2"
const seconds = (value: number | null) =>
  value === null ? "—" : Number(value.toFixed(2)) + " s"

/** Use the headline metrics as the trend selector. */
function MetricStrip({ report }: Props) {
  const { t, i18n } = useTranslation("usageAnalytics")
  const { charts: c, referenceCost, currencyType } = report
  const { selectionTotals: total, latency } = c
  const metricId = useId()
  const metrics: Array<{
    id: TrendMetric
    label: string
    value: ReactNode
    detail: ReactNode
  }> = [
    {
      id: TREND_METRICS.Cost,
      label:
        c.recordedCosts.length || referenceCost === undefined
          ? t("summary.cost")
          : t("summary.referenceCost"),
      value: c.recordedCosts.length
        ? c.recordedCosts.map((row) => (
            <span
              key={row.key}
              className="block text-base first:text-lg sm:first:text-2xl"
            >
              {formatAssetAmount(row.amount, i18n.language)}
            </span>
          ))
        : referenceCost === undefined
          ? t("summary.unpriced")
          : formatPriceCompact(referenceCost, currencyType),
      detail: c.recordedCosts.length ? (
        <>
          <span>{t("summary.partial")}</span>
          {referenceCost !== undefined && (
            <span className="block" title={t("summary.referenceHint")}>
              <span>{t("summary.referenceCost")}</span>{" "}
              <span>{formatPriceCompact(referenceCost, currencyType)}</span>
            </span>
          )}
        </>
      ) : null,
    },
    {
      id: TREND_METRICS.Tokens,
      label: t("summary.totalTokens"),
      value: formatTokenCount(total.totalTokens),
      detail: (
        <>
          <span>{t("summary.promptTokens")}</span>{" "}
          {formatTokenCount(total.promptTokens)} ·{" "}
          <span>{t("summary.completionTokens")}</span>{" "}
          {formatTokenCount(total.completionTokens)}
        </>
      ),
    },
    {
      id: TREND_METRICS.Requests,
      label: t("summary.requests"),
      value: total.requests.toLocaleString(i18n.language),
      detail:
        report.filters.startDay.slice(5) +
        " – " +
        report.filters.endDay.slice(5),
    },
    {
      id: TREND_METRICS.P95,
      label: "≈ P95",
      value: seconds(latency ? approximateLatency(latency, 0.95) : null),
      detail: latency?.count
        ? "≈ P50 · " + seconds(approximateLatency(latency, 0.5))
        : "—",
    },
  ]
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      {metrics.map((m) => (
        <button
          key={m.id}
          type="button"
          aria-label={m.label}
          aria-describedby={metricId + m.id}
          aria-pressed={c.metric === m.id}
          onClick={() => c.setMetric(m.id)}
          className={cn(
            "flex min-w-0 flex-col gap-1 rounded-xl px-3 py-3 text-start align-top [overflow-wrap:anywhere] transition-colors sm:px-4",
            c.metric === m.id
              ? "bg-primary-soft text-link ring-1 ring-primary/30 ring-inset"
              : "cursor-pointer bg-muted/40 hover:bg-muted",
          )}
        >
          <span className="text-xs font-medium">{m.label}</span>
          <span
            id={metricId + m.id}
            className="text-lg font-semibold tracking-tight tabular-nums sm:text-2xl"
          >
            {m.value}
          </span>
          <span className="text-xs text-muted-foreground">{m.detail}</span>
        </button>
      ))}
    </div>
  )
}

/** Choose one comparable cost unit for the current report. */
function UnitPicker({ report }: Props) {
  const { charts: c } = report
  const { t } = useTranslation("usageAnalytics")
  if (c.dailyCostChoices.length <= 1)
    return <span className="text-xs">{c.selectedDailyCost?.label}</span>
  return (
    <Select value={c.selectedDailyCost?.key} onValueChange={c.setCostKey}>
      <SelectTrigger
        className="h-8 max-w-44 text-xs"
        aria-label={t("charts.common.costUnit")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {c.dailyCostChoices.map(({ key, label }) => (
          <SelectItem key={key} value={key}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

type Row = { id: string; label: string; value: number; detail?: ReactNode }
/** Show ranked values with an optional drill-down and signed shares. */
function Ranking({
  rows,
  onSelect,
  selected,
  shares = true,
}: {
  rows: Row[]
  onSelect?: (id: string) => void
  selected?: string | null
  shares?: boolean
}) {
  const { t, i18n } = useTranslation("usageAnalytics")
  const sorted = rows.slice().sort((a, b) => b.value - a.value)
  const sum = rows.reduce((n, r) => n + r.value, 0)
  const share = shares && sum > 0 && rows.every((r) => r.value >= 0)
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)))
  if (!rows.length)
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        {t("balanceHistory:filters.noDataInRange")}
      </p>
    )
  return (
    <div className="max-h-80 space-y-1 overflow-y-auto">
      {sorted.map((row, index) => {
        const content = (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <span className="w-5 shrink-0 text-xs text-muted-foreground tabular-nums">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span
                title={row.label}
                className="min-w-0 flex-1 truncate font-medium"
              >
                {row.label}
              </span>
              <span className="shrink-0 tabular-nums">
                {row.value.toLocaleString(i18n.language, {
                  maximumSignificantDigits: 8,
                })}
              </span>
              {share && (
                <span className="w-14 text-end text-xs text-muted-foreground tabular-nums">
                  {((row.value / sum) * 100).toFixed(1)}%
                </span>
              )}
            </span>
            {row.detail && (
              <span className="ms-7 block text-xs [overflow-wrap:anywhere] text-muted-foreground">
                {row.detail}
              </span>
            )}
            <span className="ms-7 mt-1.5 block h-1 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-primary/75"
                style={{ width: (Math.abs(row.value) / max) * 100 + "%" }}
              />
            </span>
          </>
        )
        return onSelect ? (
          <button
            key={row.id}
            type="button"
            aria-pressed={row.id === selected}
            onClick={() => onSelect(row.id)}
            className="block w-full rounded-lg p-2 text-start text-sm hover:bg-muted/60 aria-pressed:bg-primary-soft"
          >
            {content}
          </button>
        ) : (
          <div className="p-2 text-sm" key={row.id}>
            {content}
          </div>
        )
      })}
    </div>
  )
}
/** Group one analysis and its local controls. */
function Panel({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <Card padding="md" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </Card>
  )
}

/** Keep both rankings visible while a model or an account is selected. */
function UsageRankings({ report }: Props) {
  const { t, i18n } = useTranslation("usageAnalytics")
  const { charts: c, filters: f, sync } = report
  const [sort, setSort] = useState<
    Exclude<TrendMetric, typeof TREND_METRICS.Requests>
  >(TREND_METRICS.Tokens)
  const rows = c.models.flatMap(({ name, total, stats }) => {
    const value =
      sort === TREND_METRICS.Tokens
        ? total.totalTokens
        : sort === TREND_METRICS.Cost
          ? usageCost(total, c.selectedDailyCost?.key)
          : stats && approximateLatency(stats, 0.95)
    return value === null ? [] : [{ id: name, label: name, value }]
  })
  return (
    <div className={columns}>
      <Panel
        title={t("charts.modelDistribution.title")}
        action={
          <SegmentedControl
            size="sm"
            layout="fit"
            value={sort}
            onValueChange={setSort}
            options={[
              {
                value: TREND_METRICS.Tokens,
                label: t("charts.dailyOverview.axes.tokens"),
              },
              { value: TREND_METRICS.Cost, label: t("dashboard.cost") },
              { value: TREND_METRICS.P95, label: "≈ P95 (s)" },
            ]}
          />
        }
      >
        {sort === TREND_METRICS.Cost && <UnitPicker report={report} />}
        <Ranking
          rows={rows}
          onSelect={c.toggleModel}
          selected={c.focusModelName}
          shares={sort !== TREND_METRICS.P95}
        />
      </Panel>
      <Panel
        title={t("charts.accountComparison.title")}
        action={
          !sync.preview && (
            <Button size="sm" variant="link" onClick={() => sync.setOpen(true)}>
              {t("syncTab.actions.viewStatus")}
            </Button>
          )
        }
      >
        <Ranking
          rows={c.accountTotalsFullRows.map((row) => ({
            id: row.accountId,
            label: row.accountLabel,
            value: row.totalTokens,
            detail: settledCostTotals(row.consumption ?? [])
              .map((x) => formatAssetAmount(x.amount, i18n.language))
              .join(" · "),
          }))}
          selected={
            f.selectedAccountIds.length === 1
              ? f.selectedAccountIds[0]
              : undefined
          }
          onSelect={(id) =>
            f.setSelectedAccountIds(
              f.selectedAccountIds.length === 1 &&
                f.selectedAccountIds[0] === id
                ? []
                : [id],
            )
          }
        />
      </Panel>
    </div>
  )
}

/** Arrange the trend, comparisons, activity and latency in reading order. */
export function UsageDashboard({ report }: Props) {
  const { t } = useTranslation("usageAnalytics")
  const { charts: c } = report
  return (
    <>
      <Card
        padding="md"
        className="min-w-0 space-y-4 max-sm:p-3"
        data-testid={USAGE_ANALYTICS_TEST_IDS.chartsSection}
      >
        <MetricStrip report={report} />
        <UsageActivity charts={c} />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold [overflow-wrap:anywhere]">
              <span>{t("dashboard.trend")}</span> · {c.trendLabel}
              {c.focusModelName && (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  · {c.focusModelName}
                </span>
              )}
            </h2>
            {c.metric === TREND_METRICS.Cost && <UnitPicker report={report} />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {c.metric !== TREND_METRICS.Requests && (
              <Button
                variant={c.overlay ? "secondary" : "outline"}
                leftIcon={
                  c.overlay ? (
                    <Check className="size-4" />
                  ) : (
                    <Plus className="size-4" />
                  )
                }
                size="sm"
                aria-pressed={c.overlay}
                onClick={() => c.setOverlay(!c.overlay)}
              >
                {t("dashboard.overlay")}
              </Button>
            )}
            <SegmentedControl
              size="sm"
              layout="fit"
              options={[
                { value: TREND_PERIODS.Day, label: t("dashboard.day") },
                { value: TREND_PERIODS.Week, label: t("dashboard.week") },
              ]}
              value={c.weekly ? TREND_PERIODS.Week : TREND_PERIODS.Day}
              onValueChange={(v) => c.setWeekly(v === TREND_PERIODS.Week)}
            />
          </div>
        </div>
        {c.metric === TREND_METRICS.Cost && !c.selectedDailyCost ? (
          <p className="py-12 text-center text-muted-foreground">
            {t("summary.unpriced")}
          </p>
        ) : (
          <div className="h-56">
            <EChart option={c.trend} />
          </div>
        )}
      </Card>
      <h2 className="pt-2 text-sm font-semibold text-muted-foreground">
        {t("dashboard.rankings")}
      </h2>
      <UsageRankings report={report} />
      <h2 className="pt-2 text-sm font-semibold text-muted-foreground">
        {t("dashboard.activity")}
      </h2>
      <div className={columns}>
        <Panel title={t("charts.usageTimeHeatmap.title")}>
          <p className="text-xs text-muted-foreground">
            {t("charts.usageTimeHeatmap.description")}{" "}
            {c.focusModelName && t("dashboard.allModels")}
          </p>
          <div className="h-72">
            <EChart option={c.usageTimeHeatmapOption} />
          </div>
        </Panel>
        <Panel title={t("dashboard.matrix")}>
          <p className="text-xs text-muted-foreground">
            {t("charts.modelHeatmap.description")}
          </p>
          <div className="h-72">
            <EChart
              option={c.heatmapOption}
              onEvents={{
                click: (event: unknown) => {
                  const item = (event as { data?: unknown })?.data
                  const name =
                    Array.isArray(item) && c.heatmapModels[Number(item[1])]
                  if (name) c.toggleModel(name)
                },
              }}
            />
          </div>
        </Panel>
      </div>
      <LatencyDiagnostics report={report} />
    </>
  )
}

/** Keep latency summaries and slow-request rankings scoped to the active model. */
function LatencyDiagnostics({ report }: Props) {
  const { t } = useTranslation("usageAnalytics")
  const { charts: c } = report
  const [mode, setMode] = useState<LatencyMode>(LATENCY_MODES.Duration)
  return (
    <div
      className="space-y-4"
      data-testid={USAGE_ANALYTICS_TEST_IDS.latencySection}
    >
      <h2 className="pt-2 text-sm font-semibold text-muted-foreground">
        {t("dashboard.diagnostics")}
      </h2>
      <Panel
        title={
          mode === LATENCY_MODES.Duration
            ? t("charts.latencyHistogram.title")
            : t("timing.trend")
        }
        action={
          <SegmentedControl
            size="sm"
            layout="fit"
            value={mode}
            onValueChange={setMode}
            options={[
              { value: LATENCY_MODES.Duration, label: t("timing.duration") },
              { value: LATENCY_MODES.FirstToken, label: t("timing.token") },
              {
                value: LATENCY_MODES.FirstResponse,
                label: t("timing.response"),
              },
            ]}
          />
        }
      >
        {mode !== LATENCY_MODES.Duration ? (
          <TimingTrend report={report} mode={mode} />
        ) : (
          <DurationHistogram charts={c} />
        )}
      </Panel>
      {mode === LATENCY_MODES.Duration && <SlowRankings charts={c} />}
    </div>
  )
}

/** Duration alone uses seconds and the slow-request threshold. */
function DurationHistogram({ charts: c }: { charts: UsageReport["charts"] }) {
  const { t } = useTranslation("usageAnalytics")
  const { latency: l } = c
  return (
    <>
      {!!l?.legacyRefableCount && (
        <p className="text-xs text-muted-foreground">{t("timing.excluded")}</p>
      )}
      {!!l?.legacyUnverifiedCount && (
        <p className="text-xs text-muted-foreground">
          {t("timing.unverified")}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["≈ P50", seconds(l ? approximateLatency(l, 0.5) : null)],
          ["≈ P95", seconds(l ? approximateLatency(l, 0.95) : null)],
          [
            t("charts.latencyTrend.series.avg"),
            seconds(l?.count ? l.sum / l.count : null),
          ],
          [
            t("dashboard.slow"),
            l?.count ? ((100 * l.slowCount) / l.count).toFixed(1) + "%" : "—",
          ],
        ].map(([name, value]) => (
          <div key={name}>
            <span className="text-xs text-muted-foreground">{name}</span>
            <div className="text-xl font-semibold tabular-nums">{value}</div>
          </div>
        ))}
      </div>
      {l?.count && c.latencyHistogramOption ? (
        <div className="h-52">
          <EChart option={c.latencyHistogramOption} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("balanceHistory:filters.noDataInRange")}
        </p>
      )}
    </>
  )
}

/** Scope slow model and token counts to the active dashboard selection. */
function SlowRankings({ charts: c }: { charts: UsageReport["charts"] }) {
  const { t } = useTranslation("usageAnalytics")
  const slowModels = c.models.flatMap(({ name, stats }) =>
    stats?.slowCount && (!c.focusModelName || name === c.focusModelName)
      ? [{ id: name, label: name, value: stats.slowCount }]
      : [],
  )
  return (
    <div className={columns}>
      <Panel title={t("charts.slowModels.title")}>
        <Ranking
          rows={slowModels}
          onSelect={c.toggleModel}
          selected={c.focusModelName}
        />
      </Panel>
      <Panel title={t("charts.slowTokens.title")}>
        <Ranking
          rows={c.slowTokens
            .filter((m) => m.slowCount)
            .map((m) => ({
              id: m.key,
              label: m.label,
              value: m.slowCount,
            }))}
        />
      </Panel>
    </div>
  )
}
