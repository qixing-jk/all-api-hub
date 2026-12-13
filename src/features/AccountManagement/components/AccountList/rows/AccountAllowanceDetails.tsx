import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { useBalanceAsOf } from "~/features/AccountManagement/data/useBalanceAsOf"
import {
  accountAllowanceEntryKey,
  type AccountAllowanceEntry,
  type AccountAllowanceSnapshot,
} from "~/services/accounts/allowances"
import { isKnownOrStaleObservation } from "~/services/amounts/balance"
import {
  BALANCE_VALIDITY_KINDS,
  BUDGET_AMOUNT_FIELDS,
  BUDGET_LIMIT_STATES,
  BUDGET_WINDOW_KINDS,
  FINANCIAL_OBSERVATION_REASONS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import {
  formatBalanceScope,
  formatBalanceSource,
  formatBalanceWindow,
} from "~/utils/core/balancePresentation"
import {
  formatAllowanceLabel,
  formatBudgetRules,
  getBudgetMetricLabel,
} from "~/utils/core/budgetPresentation"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

import { FinancialObservationDetails } from "../../FinancialObservationDetails"
import { isSeparateObservation } from "../../FinancialObservationTime"
import { AllowanceAmounts, getSecondaryMetrics } from "./AllowanceAmounts"
import { sharesRemainingObservation } from "./allowanceObservation"
import {
  getAllowanceExplanationText,
  getAllowanceStatus,
} from "./allowanceStatus"

/** Every plan retains its own unit, scope, window and observation clock. */
export function AccountAllowanceDetails({
  snapshot,
  ledgerTime,
  showExplanation = false,
}: {
  ledgerTime?: number
  showExplanation?: boolean
  snapshot: AccountAllowanceSnapshot
}) {
  const { t, i18n } = useTranslation("account")
  const percent = useMemo(
    () =>
      new Intl.NumberFormat(i18n.language, {
        style: "percent",
        maximumFractionDigits: 1,
      }),
    [i18n.language],
  )
  const timeSources = useMemo(() => [{ allowances: snapshot }], [snapshot])
  const asOf = useBalanceAsOf(timeSources)
  return (
    <dl className="space-y-2 text-left">
      {snapshot.entries.map((entry) => {
        const budget = entry.constraint
        const observation = budget.stateObservation
        const window = budget.window
        const rules = formatBudgetRules(budget, t, true, {
          showStatus: !sharesRemainingObservation(budget, observation),
        })
        const secondaryMetrics = getSecondaryMetrics(budget)
        const remainingOnly =
          secondaryMetrics.length === 0 &&
          isKnownOrStaleObservation(budget.remaining)
        const {
          elapsed: elapsedStatus,
          updated,
          explanation,
          inactiveLabel,
          attention,
          expired,
          reset,
        } = getAllowanceStatus(entry, asOf, t, i18n.language)
        const name = formatAllowanceLabel(entry, t)
        return (
          <div
            key={accountAllowanceEntryKey(entry)}
            role="group"
            aria-label={name}
            className="space-y-1.5 border-border/50 py-2.5 not-first:border-t"
          >
            <AllowanceAmounts
              budget={budget}
              name={name}
              percent={percent}
              elapsed={expired || reset}
              secondaryMetrics={secondaryMetrics}
            />
            {elapsedStatus && (
              <dd
                className={
                  expired ? "text-warning-text" : "text-muted-foreground"
                }
              >
                {elapsedStatus}
              </dd>
            )}
            {showExplanation && (
              <>
                {inactiveLabel && (
                  <dd
                    className={
                      budget.enabled.status === OBSERVATION_STATUSES.Known
                        ? "text-warning-text"
                        : "text-muted-foreground"
                    }
                  >
                    {inactiveLabel}
                  </dd>
                )}
                {explanation && (
                  <dd
                    className={
                      attention ? "text-warning-text" : "text-muted-foreground"
                    }
                  >
                    {getAllowanceExplanationText(explanation, t)}
                  </dd>
                )}
                {budget.remaining.status !== OBSERVATION_STATUSES.Known &&
                  budget.remaining.reason ===
                    FINANCIAL_OBSERVATION_REASONS.IncompleteEnumeration && (
                    <dd>
                      {t("financial.allowanceExplanation.partialCoverage")}
                    </dd>
                  )}
              </>
            )}
            {remainingOnly && (
              <dd className="text-xs text-muted-foreground">
                {t("financial.remainingOnly")}
              </dd>
            )}
            {budget.limitState === BUDGET_LIMIT_STATES.Inherited &&
              isKnownOrStaleObservation(budget.remaining) && (
                <dd>{t("keyManagement:financial.inherited")}</dd>
              )}
            {(window.kind === BUDGET_WINDOW_KINDS.Lifetime ||
              window.kind === BUDGET_WINDOW_KINDS.Rolling) && (
              <dd className="break-words text-muted-foreground">{rules[0]}</dd>
            )}
            {rules.slice(1).map((line) => (
              <dd key={line} className="break-words text-muted-foreground">
                {line}
              </dd>
            ))}
            {updated &&
              isSeparateObservation(
                updated.observedAt,
                ledgerTime,
                reset || updated.status === OBSERVATION_STATUSES.Stale,
              ) && (
                <dd className="text-xs text-muted-foreground">
                  <DateTime
                    value={new Date(updated.observedAt)}
                    mode={TIME_DISPLAY_MODES.Relative}
                  >
                    {ledgerTime === undefined
                      ? (time) => t("common:time.updatedAt", { time })
                      : undefined}
                  </DateTime>
                </dd>
              )}
            {ledgerTime === undefined && (
              <dd>
                <FinancialObservationDetails>
                  <AllowanceEvidence entry={entry} />
                </FinancialObservationDetails>
              </dd>
            )}
            {(window.kind === BUDGET_WINDOW_KINDS.Rolling ||
              window.kind === BUDGET_WINDOW_KINDS.Periodic) &&
              formatBalanceWindow(window.observation, t, i18n.language).map(
                (line) => <dd key={line}>{line}</dd>,
              )}
            {entry.validity.kind === BALANCE_VALIDITY_KINDS.Expires && (
              <dd>
                {t("financial.expires", {
                  date: new Date(entry.validity.at).toLocaleString(
                    i18n.language,
                  ),
                })}
              </dd>
            )}
            {entry.reportedTiming?.expiresAt &&
              entry.validity.kind === BALANCE_VALIDITY_KINDS.Unknown && (
                <dd>
                  {t("financial.expires", {
                    date: entry.reportedTiming.expiresAt,
                  })}{" "}
                  · {t("financial.timingUnknown")}
                </dd>
              )}
            {entry.reportedTiming?.startsAt && (
              <dd>
                {t("financial.startsAt")}: {entry.reportedTiming.startsAt}
              </dd>
            )}
            {entry.reportedTiming?.resetsAt &&
              !("resetsAt" in window && window.resetsAt !== undefined) && (
                <dd>
                  {t("financial.resetsAt")}: {entry.reportedTiming.resetsAt} ·{" "}
                  {t("financial.timingUnknown")}
                </dd>
              )}
            {formatBalanceScope(budget.scope, t).map((line) => (
              <dd className="break-words text-muted-foreground" key={line}>
                {line}
              </dd>
            ))}
          </div>
        )
      })}
    </dl>
  )
}

/** Keep each plan's independent clocks and evidence in the developer view. */
export function AllowanceEvidence({ entry }: { entry: AccountAllowanceEntry }) {
  const { t, i18n } = useTranslation("account")
  const budget = entry.constraint
  const { window, stateObservation: observation } = budget
  const rules = formatBudgetRules(budget, t)
  const stateSource = formatBalanceSource(observation.source, t, true)
  const remainingSource = formatBalanceSource(budget.remaining.source, t, true)
  return (
    <>
      {" "}
      {formatBalanceScope(budget.scope, t, true).map((line) => (
        <p key={line}>{line}</p>
      ))}
      {entry.validity.kind === BALANCE_VALIDITY_KINDS.Unknown && (
        <p>{t("financial.validityUnknown")}</p>
      )}
      {window.kind === BUDGET_WINDOW_KINDS.Unknown && <p>{rules[0]}</p>}
      <p>{stateSource}</p>
      {remainingSource !== stateSource && <p>{remainingSource}</p>}
      {(
        [
          BUDGET_AMOUNT_FIELDS.Limit,
          BUDGET_AMOUNT_FIELDS.Used,
          BUDGET_AMOUNT_FIELDS.Remaining,
          BUDGET_AMOUNT_FIELDS.Reserved,
        ] as const
      ).map((metric) => {
        const amount = budget[metric]
        if (!isKnownOrStaleObservation(amount)) return null
        return (
          <p key={metric}>
            {getBudgetMetricLabel(metric, t)} ·{" "}
            {amount.status === OBSERVATION_STATUSES.Stale
              ? t("financial.lastKnown")
              : t("financial.observed")}{" "}
            · {new Date(amount.observedAt).toLocaleString(i18n.language)}
          </p>
        )
      })}
      {isKnownOrStaleObservation(observation) && (
        <p>
          {observation.status === OBSERVATION_STATUSES.Stale
            ? t("financial.lastKnown")
            : t("financial.observed")}{" "}
          · {new Date(observation.observedAt).toLocaleString(i18n.language)}
        </p>
      )}
    </>
  )
}
