import { ACCOUNT_SITE_ADAPTER_FAMILIES } from "~/services/accountSiteDefinitions"
import { isKnownOrStaleObservation } from "~/services/amounts/balance"
import type { BudgetConstraint } from "~/services/amounts/budgets"
import { OBSERVATION_STATUSES } from "~/services/amounts/financialConstants"
import { FREEMODEL_USAGE_ENDPOINT } from "~/services/apiService/freemodel/constants"

/** A retained field can come from an earlier read of the same plan. */
export function matchesAllowanceObservation(
  field: BudgetConstraint["enabled"] | BudgetConstraint["limit"],
  state: BudgetConstraint["stateObservation"] | BudgetConstraint["enabled"],
) {
  return (
    isKnownOrStaleObservation(field) &&
    isKnownOrStaleObservation(state) &&
    field.status === state.status &&
    field.observedAt === state.observedAt &&
    field.source.adapter === state.source.adapter &&
    field.source.operation === state.source.operation &&
    field.source.contractVersion === state.source.contractVersion &&
    field.source.kind === state.source.kind
  )
}

/** Activation can be older than both the balance and the allowance's remaining amount. */
export function previousActivation(
  label: string,
  observation: BudgetConstraint["enabled"] | undefined,
  language: string,
) {
  if (observation?.status !== OBSERVATION_STATUSES.Stale) return label
  // FreeModel v4.13 copied the billing flag into both windows with the usage clock.
  const { source, observedAt } = observation
  if (
    source.adapter === ACCOUNT_SITE_ADAPTER_FAMILIES.FreeModel &&
    source.operation === FREEMODEL_USAGE_ENDPOINT
  )
    return label
  const date = new Date(observedAt)
  return Number.isFinite(date.getTime())
    ? `${label} (${date.toLocaleString(language)})`
    : label
}

/** The remaining amount already carries the history marker for this exact observation. */
export function sharesRemainingObservation(
  budget: BudgetConstraint,
  field: BudgetConstraint["stateObservation"] | BudgetConstraint["limit"],
) {
  return (
    field.status === OBSERVATION_STATUSES.Stale &&
    matchesAllowanceObservation(budget.remaining, field)
  )
}
