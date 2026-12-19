import {
  ArrowRightLeft,
  ChevronUp,
  Gauge,
  RefreshCw,
  Wallet,
} from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Button } from "~/components/ui"
import {
  balancePositionKey,
  type BalanceSnapshot,
} from "~/services/amounts/balance"
import {
  formatBalanceSource,
  getBalanceRoleLabel,
} from "~/utils/core/balancePresentation"
import { formatAllowanceLabel } from "~/utils/core/budgetPresentation"
import { useDevUnlocked } from "~/utils/core/devMode"

import { FinancialObservationTime } from "../../FinancialObservationTime"
import {
  AccountAllowanceDetails,
  AllowanceEvidence,
} from "./AccountAllowanceDetails"
import { getActivityObservations } from "./AccountConsumptionDetails"
import {
  BalanceEvidence,
  BalancePositionDetails,
} from "./BalancePositionDetails"
import type { FinancialBalanceDisplayProps } from "./FinancialBalanceDisplay"

/** Only populated sections take a column. Mobile puts plans before activity. */
export function FinancialLedger({
  id,
  asOf,
  collapse,
  warningDescription,
  incomplete,
  retry,
  visit,
  snapshot,
  manual,
  allowances,
  disabled,
  refreshing,
  onRefresh,
  onVisit,
  subscriptionDetails,
  usageDetails,
  currencyType,
  exchangeRate,
  syncedAt,
  activityNote,
  activitySite,
}: FinancialBalanceDisplayProps & {
  id: string
  asOf: number
  collapse: () => void
  warningDescription?: string
  incomplete: boolean
  retry: boolean
  visit: boolean
}) {
  const { t } = useTranslation("account")
  const ledgerTime =
    syncedAt ||
    Math.max(
      snapshot?.capturedAt ?? 0,
      manual?.capturedAt ?? 0,
      allowances?.capturedAt ?? 0,
    )
  const balances = !!(snapshot?.positions.length || manual?.positions.length)
  const plans = !!allowances?.entries.length || incomplete
  const dev = useDevUnlocked()
  const [debug, setDebug] = useState(false)
  const debugId = useId()
  const positions = dev
    ? [...(manual?.positions ?? []), ...(snapshot?.positions ?? [])]
    : []
  const entries = dev ? (allowances?.entries ?? []) : []
  const sources =
    dev && activitySite
      ? getActivityObservations(activitySite).map(({ cost }) =>
          formatBalanceSource(cost.amount.source, t, true),
        )
      : []
  const count = positions.length + entries.length + sources.length
  const positionsDetails = (data: BalanceSnapshot) => (
    <dl>
      {data.positions.map((position) => (
        <BalancePositionDetails
          key={balancePositionKey(position)}
          position={position}
          ledgerTime={ledgerTime}
          parent={
            position.parentId
              ? data.positions.find(
                  (p) =>
                    balancePositionKey(p) ===
                    balancePositionKey(position, position.parentId),
                )
              : undefined
          }
          asOf={asOf}
          currencyType={currencyType}
          exchangeRate={exchangeRate}
        />
      ))}
    </dl>
  )

  return (
    <section
      id={id}
      aria-label={t("financial.details")}
      className="col-span-full mt-2 min-w-0 border-t border-border bg-primary/[0.035] p-3 text-left text-xs leading-relaxed wrap-anywhere @max-[340px]/account-row:p-2.5 dark:bg-primary/5"
    >
      {warningDescription && (
        <p className="mb-2 text-warning-text">{warningDescription}</p>
      )}
      <div className="grid gap-3 @3xl/account-row:auto-cols-fr @3xl/account-row:grid-flow-col [&_h3]:flex [&_h3]:items-center [&_h3]:gap-1.5 [&_h3]:text-sm [&_h3]:font-semibold [&>section]:min-w-0 [&>section]:border-border [&>section:not(:first-child)]:border-t [&>section:not(:first-child)]:pt-3 @3xl/account-row:[&>section:not(:first-child)]:border-t-0 @3xl/account-row:[&>section:not(:first-child)]:border-l @3xl/account-row:[&>section:not(:first-child)]:pt-0 @3xl/account-row:[&>section:not(:first-child)]:pl-3">
        {(balances || (!usageDetails && !plans)) && (
          <section>
            <h3>
              <Wallet className="size-4" />
              {t("financial.assetsHeading")}
            </h3>
            {manual && (
              <>
                <section aria-label={t("financial.manual")}>
                  <h4>{t("financial.manual")}</h4>
                  {positionsDetails(manual)}
                </section>
                {!!snapshot?.positions.length && (
                  <p>{t("financial.manualSelection")}</p>
                )}
              </>
            )}
            {snapshot && positionsDetails(snapshot)}
            {!balances && (
              <p className="mt-3 text-muted-foreground">
                {t("financial.unavailable")}
              </p>
            )}
          </section>
        )}
        {plans && (
          <section
            className={balances ? "@3xl/account-row:order-last" : undefined}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <h3>
                <Gauge className="size-4" />
                {t("financial.plansHeading")}
              </h3>
              {subscriptionDetails}
            </div>
            {incomplete && (
              <p className="mt-2 text-warning-text">
                {t("financial.allowanceExplanation.partialCoverage")}
              </p>
            )}
            {allowances && (
              <AccountAllowanceDetails
                snapshot={allowances}
                showExplanation
                ledgerTime={ledgerTime}
              />
            )}
          </section>
        )}
        {usageDetails && (
          <section>
            <h3 className="mb-3">
              <ArrowRightLeft className="size-4" />
              {t("financial.activityHeading")}
            </h3>
            {usageDetails}
          </section>
        )}
      </div>
      {!plans && subscriptionDetails && (
        <div className="mt-2">{subscriptionDetails}</div>
      )}
      {!usageDetails && (
        <p className="mt-2 text-muted-foreground">
          {t("financial.activityHeading")} ·{" "}
          {activityNote || t("financial.unavailable")}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-muted-foreground">
          {ledgerTime > 0 && (
            <span>
              {t(syncedAt ? "list.site.lastSync" : "financial.observedAt")}{" "}
              <FinancialObservationTime observedAt={ledgerTime} />
            </span>
          )}
          {count > 0 && (
            <button
              type="button"
              aria-expanded={debug}
              aria-controls={debugId}
              onClick={() => setDebug(!debug)}
              aria-label={t("financial.technicalDetails") + " (" + count + ")"}
              className="cursor-pointer hover:text-foreground"
            >
              {debug ? "▾" : "▸"}{" "}
              <span className="@max-3xl/account-row:hidden">
                {t("financial.technicalDetails")}
              </span>
              <span className="@3xl/account-row:hidden">
                {t("settings:logging.levels.debug")}
              </span>{" "}
              ({count})
            </button>
          )}
          {disabled && <span>{t("list.site.disabled")}</span>}
        </div>
        <div className="ml-auto flex flex-wrap justify-end gap-2 @max-sm/account-row:w-full [&>button]:min-h-8 @max-[340px]/account-row:[&>button]:flex-1 @max-3xl/account-row:[&>button]:px-2">
          <Button size="sm" variant="outline" onClick={collapse}>
            <ChevronUp />
            {t("ui:dialog.collapse")}
          </Button>
          {visit && onVisit && (
            <Button size="sm" variant="outline" onClick={onVisit}>
              <WorkflowTransitionIcon />
              {t("actions.openSite")}
            </Button>
          )}
          {retry && (
            <Button
              size="sm"
              aria-label={t("financial.refreshAccount")}
              loading={refreshing}
              disabled={refreshing}
              onClick={onRefresh}
            >
              <RefreshCw />
              <span className="@max-[300px]/account-row:hidden @sm/account-row:@max-3xl/account-row:hidden">
                {t("financial.refreshAccount")}
              </span>
              <span className="@[300px]/account-row:@max-sm/account-row:hidden @3xl/account-row:hidden">
                {t("common:actions.refresh")}
              </span>
            </Button>
          )}
        </div>
      </div>
      {count > 0 && (
        <div
          id={debugId}
          hidden={!debug}
          className="mt-2 space-y-2 border-t border-border pt-2 text-muted-foreground"
        >
          {positions.map((position, i) => (
            <div key={i}>
              <strong>
                {i + 1} · {position.label ?? getBalanceRoleLabel(position, t)}
              </strong>
              <BalanceEvidence position={position} />
            </div>
          ))}
          {entries.map((entry, i) => (
            <div key={i}>
              <strong>
                {i + 1} · {formatAllowanceLabel(entry, t)}
              </strong>
              <AllowanceEvidence entry={entry} />
            </div>
          ))}
          {sources.length > 0 && (
            <div>
              <strong>{t("financial.activityHeading")}</strong>
              {sources.map((source, i) => (
                <p key={i}>{source}</p>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
