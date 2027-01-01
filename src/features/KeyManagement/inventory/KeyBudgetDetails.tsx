import { useTranslation } from "react-i18next"

import { Progress } from "~/components/ui"
import { isKnownOrStaleObservation } from "~/services/amounts/balance"
import type { BudgetConstraint } from "~/services/amounts/budgets"
import {
  BUDGET_AMOUNT_FIELDS,
  BUDGET_LIMIT_STATES,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import {
  formatBudgetAmount,
  formatBudgetRules,
  getBudgetMetricLabel,
} from "~/utils/core/budgetPresentation"

/** A compact single-line summary and a shared, full-width metric ledger. */
export function KeyBudgetDetails({
  budget,
  compact,
  preserveExactSummary = false,
}: {
  budget: BudgetConstraint
  compact: boolean
  preserveExactSummary?: boolean
}) {
  const { t } = useTranslation(["keyManagement", "common"])
  const metrics = [
    BUDGET_AMOUNT_FIELDS.Remaining,
    BUDGET_AMOUNT_FIELDS.Used,
    BUDGET_AMOUNT_FIELDS.Limit,
    BUDGET_AMOUNT_FIELDS.Reserved,
  ] as const
  const visible = compact
    ? metrics.filter((metric) => {
        const status = budget[metric].status
        return (
          metric === BUDGET_AMOUNT_FIELDS.Remaining ||
          status === OBSERVATION_STATUSES.Known ||
          status === OBSERVATION_STATUSES.Stale
        )
      })
    : metrics
  // Only the indicator needs numbers; the ledger retains decimal precision.
  const limit = isKnownOrStaleObservation(budget.limit)
    ? Number(budget.limit.value)
    : NaN
  const used = isKnownOrStaleObservation(budget.used)
    ? Number(budget.used.value)
    : NaN
  const showProgress =
    budget.limitState === BUDGET_LIMIT_STATES.Finite &&
    Number.isFinite(limit) &&
    limit > 0 &&
    Number.isFinite(used)
  const amount = (metric: (typeof metrics)[number]) =>
    formatBudgetAmount(
      budget,
      metric,
      t,
      compact && !preserveExactSummary && !showProgress,
    )
  const progressPercent = showProgress
    ? Math.min(Math.max((used / limit) * 100, 0), 100)
    : 0
  const progressText =
    progressPercent > 0 && progressPercent < 0.1
      ? "<0.1%"
      : `${Number(progressPercent.toFixed(1))}%`
  const rules = formatBudgetRules(budget, t, !compact)

  const progress = showProgress ? (
    <div className="flex min-w-0 items-center gap-2">
      <Progress
        aria-label={getBudgetMetricLabel(BUDGET_AMOUNT_FIELDS.Used, t)}
        aria-valuetext={progressText}
        value={used}
        max={limit}
        className="min-w-24 flex-1"
      />
      <span className="shrink-0 text-xs font-medium tabular-nums">
        {progressText}
      </span>
    </div>
  ) : null

  if (compact) {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {progress ? <div className="basis-full">{progress}</div> : null}
        {visible.map((metric) => (
          <span key={metric} className="whitespace-nowrap">
            <span className="text-muted-foreground">
              {getBudgetMetricLabel(metric, t)}{" "}
            </span>
            <span className="font-medium tabular-nums">{amount(metric)}</span>
          </span>
        ))}
        {rules.map((rule) => (
          <span key={rule} className="text-muted-foreground">
            {rule}
          </span>
        ))}
      </div>
    )
  }

  return (
    <div className="min-w-0 space-y-2 rounded-md bg-muted/30 p-3">
      {visible.length ? (
        <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
          {visible.map((metric) => (
            <div key={metric} className="min-w-0">
              <dt className="text-xs text-muted-foreground">
                {getBudgetMetricLabel(metric, t)}
              </dt>
              <dd className="mt-0.5 text-sm font-semibold break-words tabular-nums">
                {amount(metric)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {progress}
      {rules.length ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {rules.map((rule) => (
            <span key={rule}>{rule}</span>
          ))}
        </div>
      ) : null}
    </div>
  )
}
