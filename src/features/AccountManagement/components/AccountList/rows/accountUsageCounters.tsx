import type { TFunction } from "i18next"

import { DateTime } from "~/components/DateTime"
import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { getSiteDayReadings } from "~/services/accounts/metrics/accountTodayStats"
import { isKnownOrStaleObservation } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  FINANCIAL_COVERAGE,
} from "~/services/amounts/financialConstants"
import type { CurrencyType, DisplaySiteData } from "~/types"
import {
  convertCurrencyAmount,
  formatCompactAssetAmount,
} from "~/utils/core/money"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

import { formatAccountCount } from "./formatAccountCount"

/** Return null when there is no activity to reserve a ledger column for. */
export function renderAccountUsageCounters(
  site: DisplaySiteData,
  asOf: number,
  displayCurrency: CurrencyType | undefined,
  showTodayCashflow: boolean,
  t: TFunction<"account">,
) {
  const lastKnown = (reading: { lastKnown?: boolean; observedAt?: number }) =>
    reading.lastKnown && (
      <>
        <span>{t("financial.lastKnown")}</span>
        {reading.observedAt !== undefined && (
          <DateTime
            value={new Date(reading.observedAt)}
            mode={TIME_DISPLAY_MODES.Relative}
          />
        )}
      </>
    )
  const counts = (requests: number | undefined, tokens: number | undefined) => (
    <>
      {requests !== undefined && (
        <span title={t("stats.usageRequests")}>
          {formatAccountCount(requests)}
        </span>
      )}
      {tokens !== undefined && (
        <span title={t("stats.usageTokens")}>{formatAccountCount(tokens)}</span>
      )}
    </>
  )
  const siteDayReadings = getSiteDayReadings(site, asOf)
  const siteDay = siteDayReadings[0]?.usage
  const requests =
    typeof site.usage?.totalRequests === "number"
      ? site.usage.totalRequests
      : undefined
  const tokens =
    typeof site.usage?.totalTokens === "number"
      ? site.usage.totalTokens
      : undefined
  const showUsageCounters =
    (!siteDay ||
      (site.usage?.scope !== ACCOUNT_USAGE_SCOPES.SiteToday &&
        site.usage?.scope !== ACCOUNT_USAGE_SCOPES.Today)) &&
    (requests !== undefined || tokens !== undefined)
  const readings = siteDayReadings.map((siteDayReading) => {
    const dayCost = siteDayReading.usage.cost
    const displayDayCost =
      showTodayCashflow &&
      dayCost &&
      dayCost.asset.kind !== ASSET_KINDS.Unknown &&
      isKnownOrStaleObservation(dayCost.amount)
        ? formatCompactAssetAmount(
            convertCurrencyAmount(
              {
                asset: dayCost.asset,
                value: dayCost.amount.value,
              },
              displayCurrency,
              site.exchangeRate,
            ),
          )
        : undefined
    return { siteDayReading, displayDayCost }
  })
  const showSiteDayStats = readings.some(
    ({ siteDayReading: { usage }, displayDayCost }) =>
      displayDayCost ||
      usage.totalRequests !== undefined ||
      usage.totalTokens !== undefined,
  )
  if (!showUsageCounters && !showSiteDayStats) return null
  return (
    <>
      {showUsageCounters && (
        <div className="flex flex-wrap gap-x-1.5 text-muted-foreground">
          {site.usage?.scope === ACCOUNT_USAGE_SCOPES.Lifetime ? (
            <>
              {requests !== undefined && (
                <span>
                  {t("stats.lifetimeRequests")}{" "}
                  <span>{formatAccountCount(requests)}</span>
                </span>
              )}
              {tokens !== undefined && (
                <span>
                  {t("stats.lifetimeTokens")}{" "}
                  <span>{formatAccountCount(tokens)}</span>
                </span>
              )}
              {lastKnown(site.usage)}
            </>
          ) : (
            counts(requests, tokens)
          )}
        </div>
      )}
      {showSiteDayStats &&
        readings.map(({ siteDayReading, displayDayCost }, index) => {
          const siteDay = siteDayReading.usage
          return (
            <div
              key={index}
              role="group"
              aria-label={t("optionsOverview:usage.siteDay")}
              className="col-start-1 flex flex-wrap justify-start gap-x-1.5 text-xs text-muted-foreground sm:text-xs"
            >
              <span>
                {siteDay.reportedDay ?? t("optionsOverview:usage.siteDay")}
              </span>
              {lastKnown(siteDayReading)}
              {displayDayCost && (
                <span className="text-cashflow-expense">{displayDayCost}</span>
              )}
              {displayDayCost &&
                siteDay.cost?.coverage === FINANCIAL_COVERAGE.Partial && (
                  <span title={t("todayMetricAvailability.partial")}>
                    {t("keyManagement:financial.partial")}
                  </span>
                )}
              {counts(siteDay.totalRequests, siteDay.totalTokens)}
            </div>
          )
        })}
    </>
  )
}
