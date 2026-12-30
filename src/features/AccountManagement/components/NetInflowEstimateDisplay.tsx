import { useTranslation } from "react-i18next"

import { SCOPE_SELECTION_KINDS } from "~/services/amounts/financialConstants"
import { NET_INFLOW_STATUSES } from "~/services/history/dailyBalanceHistory/netInflow"
import type { DisplaySiteData } from "~/types"
import {
  formatBalanceSource,
  getBalanceRoleLabel,
} from "~/utils/core/balancePresentation"
import { formatBalanceAmount } from "~/utils/core/money"
import {
  getNetInflowAssetLabel,
  getNetInflowReasonLabel,
} from "~/utils/core/netInflowPresentation"
import { formatObservationWindow } from "~/utils/core/observationWindow"

import {
  COMPACT_FINANCIAL_AMOUNT,
  formatFinancialDetailAmount,
} from "./formatFinancialDetailAmount"

/** Each ledger keeps its native asset and evidence; one refresh updates the account. */
export function NetInflowEstimateDisplay({
  estimate,
  compact = false,
}: {
  estimate: DisplaySiteData["netInflowEstimate"]
  compact?: boolean
}) {
  const { t, i18n } = useTranslation(["account", "keyManagement"])
  const label = t("stats.estimatedNetInflow")
  const estimates = estimate?.estimates ?? []
  if (compact) {
    const available = estimates
      .map((item) => item.netInflow)
      .find((reading) => reading?.status === NET_INFLOW_STATUSES.Available)
    const value = available?.amount
    return (
      <span role="group" aria-label={label} className="truncate">
        {t("financial.shortNet")}{" "}
        <span
          className={
            available?.partial ? "text-warning-text" : "text-muted-foreground"
          }
        >
          {value
            ? `${Number(value.value) > 0 ? "+" : ""}${formatBalanceAmount(value, i18n.language, undefined, undefined, COMPACT_FINANCIAL_AMOUNT)}`
            : t("financial.noEstimate")}
        </span>
        {estimates.length > 1 && ` +${estimates.length - 1}`}
      </span>
    )
  }
  const items = estimates.map((item) => {
    const result = item.netInflow
    const available =
      result?.status === NET_INFLOW_STATUSES.Available ? result : undefined
    return {
      ...item,
      available,
      walletLabel: item.position.label || getBalanceRoleLabel(item.position, t),
      value: available
        ? formatFinancialDetailAmount(available.amount, i18n.language)
        : [
            getNetInflowAssetLabel(item.position.asset),
            t("financial.unavailable"),
          ]
            .filter(Boolean)
            .join(" · "),
      reason: available
        ? available.partial
          ? t("keyManagement:financial.partial")
          : undefined
        : getNetInflowReasonLabel(
            result?.status === NET_INFLOW_STATUSES.Unavailable
              ? result.reason
              : item.status,
            t,
          ),
    }
  })
  const fallbackReason = items.length
    ? undefined
    : getNetInflowReasonLabel(estimate?.status, t)
  return (
    <div className="space-y-1 border-t border-border/50 pt-2">
      <h4 className="font-medium">{label}</h4>
      <p className="text-muted-foreground">{t("netInflow.explanation")}</p>
      {fallbackReason && <p className="text-warning-text">{fallbackReason}</p>}
      {items.map((item) => (
        <div key={item.seriesKey} className="space-y-1">
          <p className="flex items-baseline justify-between gap-2">
            <span>{item.walletLabel}</span>
            <span
              className={
                item.available
                  ? "font-medium tabular-nums"
                  : "text-warning-text"
              }
            >
              {item.value}
            </span>
          </p>
          {item.reason && <p className="text-warning-text">{item.reason}</p>}
          {item.available &&
            formatObservationWindow(
              item.available.window,
              t,
              i18n.language,
            ).map((line) => (
              <p key={line} className="text-muted-foreground">
                {line}
              </p>
            ))}
          <p className="text-muted-foreground">
            {formatBalanceSource(
              item.available?.source ?? item.position.amount.source,
              t,
            )}
          </p>
          {[
            item.position.scope.projects,
            item.position.scope.keys,
            item.position.scope.models,
            item.position.scope.groups,
          ].some(
            (scope) => scope.kind === SCOPE_SELECTION_KINDS.Restricted,
          ) && <p>{t("financial.restricted")}</p>}
        </div>
      ))}
    </div>
  )
}
