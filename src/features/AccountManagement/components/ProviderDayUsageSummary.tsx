import { useContext } from "react"
import { useTranslation } from "react-i18next"

import { useBalanceAsOf } from "~/features/AccountManagement/data/useBalanceAsOf"
import { DialogActionsContext } from "~/features/AccountManagement/dialogs/useDialogStateContext"
import {
  SITE_DAY_MODES,
  type SiteDaySummaryMode,
  type SiteDayUsagePanelReading,
} from "~/features/UsageAnalytics/siteDayUsageModel"
import { SiteDayUsagePanel } from "~/features/UsageAnalytics/SiteDayUsagePanel"
import { getSiteDayReadings } from "~/services/accounts/metrics/accountTodayStats"
import { isKnownOrStaleObservation } from "~/services/amounts/balance"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import type { DisplaySiteData } from "~/types"
import { ACCOUNT_TODAY_METRIC_REASONS } from "~/types/accountTodayStats"

/** Renders site-day usage in a compact popup or filtered-account summary. */
export function ProviderDayUsageSummary({
  sites,
  mode = SITE_DAY_MODES.Popover,
}: {
  sites: readonly DisplaySiteData[]
  mode?: SiteDaySummaryMode
}) {
  const { t } = useTranslation("optionsOverview")
  const dialogActions = useContext(DialogActionsContext)
  const asOf = useBalanceAsOf(sites)
  const readings: SiteDayUsagePanelReading[] = sites
    .filter((site) => !site.disabled)
    .flatMap((site) =>
      getSiteDayReadings(site, asOf).map(({ usage, ...reading }, index) => {
        const usageCost = usage.cost
        const cost =
          usageCost &&
          usageCost.asset.kind !== ASSET_KINDS.Unknown &&
          isKnownOrStaleObservation(usageCost.amount)
            ? {
                asset: usageCost.asset,
                value: usageCost.amount.value,
              }
            : undefined
        const costUnavailable = Boolean(
          usageCost &&
          usageCost.asset.kind !== ASSET_KINDS.Unknown &&
          !isKnownOrStaleObservation(usageCost.amount),
        )
        return {
          id: `${site.id}:${index}`,
          accountId: site.id,
          label: site.name,
          exchangeRate: site.exchangeRate,
          lastKnown: reading.lastKnown,
          reportedDay: usage.reportedDay,
          observedAt: reading.observedAt,
          window: usageCost?.window,
          cost,
          costUnavailable,
          ...(!cost && site.todayStatsAvailability.consumption.reason
            ? {
                unavailableReason:
                  site.todayStatsAvailability.consumption.reason,
              }
            : {}),
          costCoverage: usageCost?.coverage,
          requests: usage.totalRequests,
          tokens: usage.totalTokens,
        }
      }),
    )
  if (mode === SITE_DAY_MODES.Hotspot) {
    const representedAccounts = new Set(
      readings.map(({ accountId }) => accountId),
    )
    for (const site of sites) {
      if (site.disabled || representedAccounts.has(site.id)) continue
      readings.push({
        id: `${site.id}:unavailable`,
        accountId: site.id,
        label: site.name,
        exchangeRate: site.exchangeRate,
        lastKnown: false,
        unavailableReason:
          site.todayStatsAvailability.consumption.reason ??
          ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
      })
    }
  }
  if (readings.length === 0) return null

  return (
    <div
      role="group"
      aria-label={t("usage.siteDay")}
      className="col-span-full min-w-0 text-xs text-muted-foreground"
    >
      <SiteDayUsagePanel
        readings={readings}
        mode={mode}
        focusLimit={3}
        onAccountAction={
          dialogActions
            ? (accountId) => {
                const account = sites.find((site) => site.id === accountId)
                if (account) dialogActions.openEditAccount(account)
              }
            : undefined
        }
      />
    </div>
  )
}
