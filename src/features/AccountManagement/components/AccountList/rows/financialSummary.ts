import type { TFunction } from "i18next"

import type { AccountAllowanceSnapshot } from "~/services/accounts/allowances"
import { getDisplayBalancePositions } from "~/services/accounts/metrics/balanceProjection"
import {
  isKnownOrStaleObservation,
  type Amount,
  type BalancePosition,
  type BalanceSnapshot,
} from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BALANCE_RELATIONS,
  BALANCE_VALIDITY_KINDS,
  BUDGET_AMOUNT_FIELDS,
  FINANCIAL_ENUMERATION,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import type { CurrencyType } from "~/types"
import {
  getBalanceQualifiers,
  getBalanceRoleLabel,
} from "~/utils/core/balancePresentation"
import {
  formatAllowanceLabel,
  formatBudgetAmount,
} from "~/utils/core/budgetPresentation"
import { formatBalanceAmount } from "~/utils/core/money"
import { getTimeDisplay } from "~/utils/core/timeDisplay"

import type { SummaryHistory } from "../../FinancialObservationTime"
import { COMPACT_FINANCIAL_AMOUNT } from "../../formatFinancialDetailAmount"
import {
  ALLOWANCE_EXPLANATIONS,
  getAllowanceStatus,
  getAllowanceStatusText,
} from "./allowanceStatus"

/** Omit empty native tooltips and keep visible and accessible warnings in the same order. */
function statusText(...parts: (string | false | undefined)[]) {
  return parts.filter(Boolean).join(" · ") || undefined
}

/** Only amounts with a known asset and a usable observation can be displayed. */
function readableBalanceAmount(position: BalancePosition): Amount | undefined {
  const { amount, asset } = position
  return asset.kind !== ASSET_KINDS.Unknown && isKnownOrStaleObservation(amount)
    ? { value: amount.value, asset }
    : undefined
}

/** Preserve the source observation even when two fields share a single visible age. */
function summaryHistory(
  reset: boolean,
  observedAt: number | undefined,
  language: string,
): SummaryHistory {
  const date = observedAt === undefined ? undefined : new Date(observedAt)
  const time = getTimeDisplay(date, { locale: language })
  return {
    reset,
    time: time && date ? { ...time, timestamp: date.getTime() } : undefined,
  }
}

export interface FinancialSummaryInput {
  snapshot?: BalanceSnapshot
  allowances?: AccountAllowanceSnapshot
  manual?: BalanceSnapshot
  disabled: boolean
  activityWarning?: string | false
  currencyType?: CurrencyType
  exchangeRate?: number
}

/** Resolve amounts, evidence-backed warnings and available actions from the same snapshot. */
export function getFinancialSummary(
  {
    snapshot,
    manual,
    allowances,
    disabled,
    activityWarning,
    currencyType,
    exchangeRate,
  }: FinancialSummaryInput,
  asOf: number,
  t: TFunction<"account">,
  language: string,
) {
  const positions = getDisplayBalancePositions(manual ?? snapshot)
  const primary = positions.find(readableBalanceAmount) ?? positions[0]
  const balance = primary && readableBalanceAmount(primary)
  const expired =
    primary?.validity.kind === BALANCE_VALIDITY_KINDS.Expires &&
    primary.validity.at <= asOf
  const balanceReset =
    primary?.window?.resetsAt !== undefined && primary.window.resetsAt <= asOf
  const balanceHistory =
    balance &&
    !expired &&
    isKnownOrStaleObservation(primary?.amount) &&
    (balanceReset || primary.amount.status === OBSERVATION_STATUSES.Stale)
      ? summaryHistory(balanceReset, primary.amount.observedAt, language)
      : undefined
  const balanceTiming = expired
    ? t("balanceHistory:native.expired")
    : balanceReset
      ? t("balanceHistory:native.reset")
      : undefined
  const balanceStatus = statusText(
    balanceTiming,
    balanceHistory && t("financial.lastKnown"),
  )
  const entries = allowances?.entries ?? []
  const plan = entries[0]
  const planLabel = plan && formatAllowanceLabel(plan, t)
  const states = entries.map((entry) =>
    getAllowanceStatus(entry, asOf, t, language),
  )
  const firstState = states[0]
  const incomplete = allowances?.enumeration === FINANCIAL_ENUMERATION.Partial
  const explanation = firstState?.explanation
  const reasons = [
    explanation &&
      explanation !== ALLOWANCE_EXPLANATIONS.Stale &&
      getAllowanceStatusText(explanation, t),
    incomplete &&
      explanation !== ALLOWANCE_EXPLANATIONS.Incomplete &&
      getAllowanceStatusText(ALLOWANCE_EXPLANATIONS.Incomplete, t),
  ]
  // Only the age marker can take the place of a visible reset notice.
  const planNotice = statusText(
    !firstState?.historical && firstState?.timing,
    ...reasons,
  )
  const planAmount =
    plan && (!explanation || explanation === ALLOWANCE_EXPLANATIONS.Stale)
      ? formatBudgetAmount(
          plan.constraint,
          BUDGET_AMOUNT_FIELDS.Remaining,
          t,
          true,
          {
            showStatus: false,
            formatAmount: (value) =>
              formatBalanceAmount(
                value,
                language,
                currencyType,
                exchangeRate,
                COMPACT_FINANCIAL_AMOUNT,
              ),
          },
        )
      : undefined
  const planPrimary = !!plan && !balance
  const amount = planPrimary
    ? planAmount
    : balance
      ? formatBalanceAmount(
          balance,
          language,
          currencyType,
          exchangeRate,
          COMPACT_FINANCIAL_AMOUNT,
        )
      : t("financial.unavailable")
  const datedActivation =
    plan?.constraint.enabled.status === OBSERVATION_STATUSES.Stale
  const inactive = firstState?.inactiveLabel
  const activationLabel =
    inactive && datedActivation
      ? t("financial.shortPreviouslyInactive")
      : inactive
  const planStatus = statusText(
    firstState?.timing,
    firstState?.lastKnown,
    ...reasons,
    inactive,
  )
  const warning = planPrimary ? planStatus : balanceStatus
  const showPlanSummary =
    plan && (!planPrimary || planLabel !== t("financial.allowance") || inactive)
  const planWarning = states.find((state) => state.attention)
  const attention = statusText(
    expired && balanceTiming,
    !balance &&
      !plan &&
      statusText(t("financial.assetsHeading"), t("financial.unavailable")),
    incomplete && getAllowanceStatusText(ALLOWANCE_EXPLANATIONS.Incomplete, t),
    planWarning &&
      statusText(
        t("financial.plansHeading"),
        planWarning.timing,
        planWarning.inactiveLabel,
        planWarning.explanation &&
          getAllowanceStatusText(planWarning.explanation, t),
      ),
    activityWarning,
  )
  const planHistory =
    firstState?.historical && firstState.updated
      ? summaryHistory(
          firstState.reset,
          firstState.updated.observedAt,
          language,
        )
      : undefined
  const history = planPrimary ? planHistory : balanceHistory
  const roleLabel = primary && getBalanceRoleLabel(primary, t)
  const componentLabel =
    primary?.relation === BALANCE_RELATIONS.Component
      ? [
          roleLabel,
          ...getBalanceQualifiers(primary, t, { includeClassification: false }),
        ].join(" · ")
      : undefined
  const assetLabel =
    primary?.label ??
    componentLabel ??
    (roleLabel === t("financial.available") ? undefined : roleLabel)
  const label = planPrimary
    ? planLabel
    : primary &&
      [primary.label, componentLabel ?? roleLabel].filter(Boolean).join(" · ")
  const visit = states.some(
    (state) => state.explanation === ALLOWANCE_EXPLANATIONS.NotReported,
  )
  const onlyUnreported =
    states.length > 0 &&
    states.every(
      (state) => state.explanation === ALLOWANCE_EXPLANATIONS.NotReported,
    )
  const retry = !disabled && (!!balance || incomplete || !onlyUnreported)
  const extra =
    Math.max(0, entries.length - 1) +
    Math.max(0, positions.length - (planPrimary ? 0 : 1))
  return {
    amount,
    history,
    // A plan-only or differently reset observation stays attached to the plan.
    planHistory:
      planHistory?.reset !== history?.reset ? planHistory : undefined,
    planTitle: statusText(planStatus, planHistory?.time?.absolute),
    title: statusText(warning, history?.time?.absolute),
    warning,
    notice: planPrimary
      ? planNotice
      : balanceHistory
        ? undefined
        : balanceTiming,
    planNotice,
    planAttention: firstState?.attention || incomplete,
    expired,
    label,
    activationLabel,
    inactive,
    datedActivation,
    showPlanSummary,
    planPrimary,
    planLabel,
    planAmount,
    extra,
    assetLabel,
    attention,
    incomplete,
    plan,
    visit,
    retry,
  }
}
