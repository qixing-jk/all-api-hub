import { useTranslation } from "react-i18next"

import { Progress } from "~/components/ui"
import type { AccountAllowanceEntry } from "~/services/accounts/allowances"
import { isKnownOrStaleObservation } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BUDGET_AMOUNT_FIELDS,
  BUDGET_LIMIT_STATES,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import {
  formatBudgetAmount,
  getBudgetMetricLabel,
} from "~/utils/core/budgetPresentation"

import { formatFinancialDetailAmount } from "../../formatFinancialDetailAmount"
import {
  matchesAllowanceObservation,
  sharesRemainingObservation,
} from "./allowanceObservation"

type PlanBudget = AccountAllowanceEntry["constraint"]

const SECONDARY_METRICS = [
  BUDGET_AMOUNT_FIELDS.Limit,
  BUDGET_AMOUNT_FIELDS.Used,
  BUDGET_AMOUNT_FIELDS.Reserved,
] as const

/** Missing secondary metrics stay absent, even if remaining is a known zero. */
export function getSecondaryMetrics(budget: PlanBudget) {
  return SECONDARY_METRICS.filter((metric) =>
    isKnownOrStaleObservation(budget[metric]),
  )
}

const MIN_VISIBLE_USAGE_PERCENT = 0.1

/** Only coherent, current observations can describe a plan's utilization. */
function getUsagePercentage({
  limit,
  used,
  stateObservation,
  enabled,
  limitState,
  asset,
}: PlanBudget) {
  if (
    limitState !== BUDGET_LIMIT_STATES.Finite ||
    asset.kind === ASSET_KINDS.Unknown ||
    limit.status !== OBSERVATION_STATUSES.Known ||
    used.status !== OBSERVATION_STATUSES.Known ||
    stateObservation.status !== OBSERVATION_STATUSES.Known ||
    enabled.status !== OBSERVATION_STATUSES.Known ||
    !enabled.value ||
    [limit, used].some(
      (amount) => !matchesAllowanceObservation(amount, stateObservation),
    )
  )
    return undefined
  const ceiling = Number(limit.value)
  const consumption = Number(used.value)
  // The meter caps its fill at 100%. Keep actual overages in the visible label.
  if (!Number.isFinite(ceiling) || ceiling <= 0 || consumption < 0)
    return undefined
  const percentage = (consumption / ceiling) * 100
  return Number.isFinite(percentage) ? percentage : undefined
}

/** Render a usable meter or the individual amounts when their sources do not align. */
export function AllowanceAmounts({
  budget,
  name,
  percent,
  elapsed,
  secondaryMetrics,
}: {
  budget: PlanBudget
  name: string
  percent: Intl.NumberFormat
  elapsed: boolean
  secondaryMetrics: ReturnType<typeof getSecondaryMetrics>
}) {
  const { t, i18n } = useTranslation("account")
  const usagePercentage = elapsed ? undefined : getUsagePercentage(budget)
  const metricValue = (
    metric:
      typeof BUDGET_AMOUNT_FIELDS.Remaining | (typeof secondaryMetrics)[number],
  ) =>
    formatBudgetAmount(budget, metric, t, false, {
      formatAmount: (amount) =>
        formatFinancialDetailAmount(amount, i18n.language),
      showStatus:
        metric === BUDGET_AMOUNT_FIELDS.Remaining ||
        !sharesRemainingObservation(budget, budget[metric]),
    })
  return (
    <>
      <dt className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-sm font-medium">
        <span className="min-w-0 flex-[1_1_6rem] @max-[300px]/account-row:basis-32">
          {name}
        </span>
        <span className="ml-auto max-w-full min-w-0 shrink-0 text-right text-base font-semibold tabular-nums">
          <span className="sr-only">
            {getBudgetMetricLabel(BUDGET_AMOUNT_FIELDS.Remaining, t)}{" "}
          </span>
          <span>{metricValue(BUDGET_AMOUNT_FIELDS.Remaining)}</span>
        </span>
      </dt>
      {usagePercentage !== undefined && (
        <dd className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-muted-foreground">
          <Progress
            role="meter"
            aria-label={name}
            aria-valuetext={`${formatBudgetAmount(budget, BUDGET_AMOUNT_FIELDS.Used, t)} / ${formatBudgetAmount(budget, BUDGET_AMOUNT_FIELDS.Limit, t)}`}
            value={usagePercentage}
            className="h-1.5 min-w-20 flex-1 bg-primary/20 @max-[340px]/account-row:w-full @max-[340px]/account-row:flex-none dark:bg-muted-foreground/40"
          />
          <span className="min-w-0 text-right tabular-nums">
            <span className="shrink-0 font-medium tabular-nums">
              {getBudgetMetricLabel(BUDGET_AMOUNT_FIELDS.Used, t)}{" "}
              {usagePercentage > 0 &&
              usagePercentage < MIN_VISIBLE_USAGE_PERCENT
                ? `<${percent.format(MIN_VISIBLE_USAGE_PERCENT / 100)}`
                : percent.format(usagePercentage / 100)}
            </span>{" "}
            · <span>{metricValue(BUDGET_AMOUNT_FIELDS.Used)}</span> /{" "}
            <span>{metricValue(BUDGET_AMOUNT_FIELDS.Limit)}</span>
          </span>
        </dd>
      )}
      {secondaryMetrics
        .filter(
          (metric) =>
            usagePercentage === undefined ||
            metric === BUDGET_AMOUNT_FIELDS.Reserved,
        )
        .map((metric) => (
          <dd
            key={metric}
            className="flex items-baseline justify-between gap-2 text-muted-foreground"
          >
            <span>{getBudgetMetricLabel(metric, t)}</span>
            <span className="min-w-0 text-right tabular-nums">
              {metricValue(metric)}
            </span>
          </dd>
        ))}
    </>
  )
}
