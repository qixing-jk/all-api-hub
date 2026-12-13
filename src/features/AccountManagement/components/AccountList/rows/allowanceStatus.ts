import type { TFunction } from "i18next"

import type { AccountAllowanceEntry } from "~/services/accounts/allowances"
import { isKnownOrStaleObservation } from "~/services/amounts/balance"
import {
  BALANCE_VALIDITY_KINDS,
  BUDGET_AMOUNT_FIELDS,
  BUDGET_LIMIT_STATES,
  FINANCIAL_OBSERVATION_REASONS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import { getBudgetAmountStatus } from "~/utils/core/budgetPresentation"

import { previousActivation } from "./allowanceObservation"

export const ALLOWANCE_EXPLANATIONS = {
  NotReported: "notReported",
  RefreshFailed: "refreshFailed",
  NotRead: "notRead",
  Incomplete: "incomplete",
  Unavailable: "unavailable",
  Stale: "stale",
} as const

type AllowanceExplanationKey =
  (typeof ALLOWANCE_EXPLANATIONS)[keyof typeof ALLOWANCE_EXPLANATIONS]

/** Resolve user-facing status from the remaining amount observation alone. */
function getAllowanceExplanationKey(
  entry: AccountAllowanceEntry,
): AllowanceExplanationKey | undefined {
  const remaining = entry.constraint.remaining
  if (remaining.status === OBSERVATION_STATUSES.Stale)
    return ALLOWANCE_EXPLANATIONS.Stale
  if (remaining.status === OBSERVATION_STATUSES.Known) return undefined
  if (
    remaining.status !== OBSERVATION_STATUSES.Unavailable &&
    isKnownOrStaleObservation(entry.constraint.stateObservation) &&
    (entry.constraint.limitState === BUDGET_LIMIT_STATES.Unlimited ||
      entry.constraint.limitState === BUDGET_LIMIT_STATES.Unconfigured ||
      entry.constraint.limitState === BUDGET_LIMIT_STATES.Inherited)
  )
    return undefined
  if (remaining.status === OBSERVATION_STATUSES.Unknown) {
    return remaining.reason === FINANCIAL_OBSERVATION_REASONS.NotRequested
      ? ALLOWANCE_EXPLANATIONS.NotRead
      : remaining.reason === FINANCIAL_OBSERVATION_REASONS.NotReported
        ? ALLOWANCE_EXPLANATIONS.NotReported
        : ALLOWANCE_EXPLANATIONS.Unavailable
  }
  if (remaining.status === OBSERVATION_STATUSES.Unavailable) {
    return remaining.reason === FINANCIAL_OBSERVATION_REASONS.RefreshFailed
      ? ALLOWANCE_EXPLANATIONS.RefreshFailed
      : remaining.reason === FINANCIAL_OBSERVATION_REASONS.IncompleteEnumeration
        ? ALLOWANCE_EXPLANATIONS.Incomplete
        : ALLOWANCE_EXPLANATIONS.Unavailable
  }
  return ALLOWANCE_EXPLANATIONS.Unavailable
}

/** Keep allowance copy keys statically enumerable by the locale extractor. */
export function getAllowanceStatusText(
  key: AllowanceExplanationKey,
  t: TFunction,
) {
  switch (key) {
    case ALLOWANCE_EXPLANATIONS.NotReported:
      return t("account:financial.allowanceStatus.notReported")
    case ALLOWANCE_EXPLANATIONS.RefreshFailed:
      return t("account:financial.allowanceStatus.refreshFailed")
    case ALLOWANCE_EXPLANATIONS.NotRead:
      return t("account:financial.allowanceStatus.notRead")
    case ALLOWANCE_EXPLANATIONS.Incomplete:
      return t("account:financial.allowanceStatus.incomplete")
    case ALLOWANCE_EXPLANATIONS.Unavailable:
      return t("account:financial.allowanceStatus.unavailable")
    case ALLOWANCE_EXPLANATIONS.Stale:
      return t("account:financial.allowanceStatus.stale")
  }
}

/** The short row state and longer reason share the same evidence-backed key. */
export function getAllowanceExplanationText(
  key: AllowanceExplanationKey,
  t: TFunction,
) {
  switch (key) {
    case ALLOWANCE_EXPLANATIONS.NotReported:
      return t("account:financial.allowanceExplanation.notReported")
    case ALLOWANCE_EXPLANATIONS.RefreshFailed:
      return t("account:financial.allowanceExplanation.refreshFailed")
    case ALLOWANCE_EXPLANATIONS.NotRead:
      return t("account:financial.allowanceExplanation.notRead")
    case ALLOWANCE_EXPLANATIONS.Incomplete:
      return t("account:financial.allowanceExplanation.incomplete")
    case ALLOWANCE_EXPLANATIONS.Unavailable:
      return t("account:financial.allowanceExplanation.unavailable")
    case ALLOWANCE_EXPLANATIONS.Stale:
      return t("account:financial.allowanceExplanation.stale")
  }
}

/** Retain time-based warnings even when a cached amount still has a value. */
export function getAllowanceStatus(
  entry: AccountAllowanceEntry,
  asOf: number,
  t: TFunction,
  language: string,
) {
  const { constraint, validity } = entry
  const { window, enabled, remaining, stateObservation } = constraint
  // A reported remaining amount has its own clock. Rules such as unlimited use the plan clock.
  const updated = isKnownOrStaleObservation(remaining)
    ? remaining
    : stateObservation
  const explanation = getAllowanceExplanationKey(entry)
  const amountStatus = getBudgetAmountStatus(
    constraint,
    BUDGET_AMOUNT_FIELDS.Remaining,
  )
  const expired =
    validity.kind === BALANCE_VALIDITY_KINDS.Expires && validity.at <= asOf
  const reset =
    !expired &&
    "resetsAt" in window &&
    window.resetsAt !== undefined &&
    window.resetsAt <= asOf
  const timing = expired
    ? t("balanceHistory:native.expired")
    : reset
      ? t("balanceHistory:native.reset")
      : undefined
  // A reset describes the window, even when its remaining amount was never reported.
  const retained =
    amountStatus === OBSERVATION_STATUSES.Stale ||
    (reset && amountStatus === OBSERVATION_STATUSES.Known)
  const lastKnown = retained ? t("account:financial.lastKnown") : undefined
  const elapsed = timing && [timing, lastKnown].filter(Boolean).join(" · ")
  const inactiveLabel =
    isKnownOrStaleObservation(enabled) && !enabled.value
      ? enabled.status === OBSERVATION_STATUSES.Stale
        ? previousActivation(
            t("account:financial.allowanceStatus.previouslyInactive"),
            enabled,
            language,
          )
        : t("account:stats.subscriptionState.inactive")
      : undefined
  return {
    explanation,
    updated: isKnownOrStaleObservation(updated) ? updated : undefined,
    attention:
      expired ||
      (enabled.status === OBSERVATION_STATUSES.Known && !enabled.value) ||
      explanation === ALLOWANCE_EXPLANATIONS.RefreshFailed ||
      explanation === ALLOWANCE_EXPLANATIONS.Incomplete ||
      explanation === ALLOWANCE_EXPLANATIONS.Unavailable,
    historical: !expired && retained,
    reset,
    expired,
    elapsed,
    timing,
    lastKnown,
    inactiveLabel,
  }
}
