import type { TFunction } from "i18next"

import AccountLinkButton from "~/components/AccountLinkButton"
import { DateTime } from "~/components/DateTime"
import { ObservationWindow } from "~/features/AccountManagement/components/ObservationWindow"
import {
  getWindowKey,
  type SiteDayBaseline,
  type SiteDayUsagePanelReading,
} from "~/features/UsageAnalytics/siteDayUsageModel"
import {
  ASSET_KINDS,
  FINANCIAL_COVERAGE,
} from "~/services/amounts/financialConstants"
import type { CurrencyType } from "~/types"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  type AccountTodayMetricReason,
} from "~/types/accountTodayStats"
import { formatTokenCount } from "~/utils/core/formatters"
import {
  formatBalanceAmount,
  formatCurrencyDisplayAmount,
} from "~/utils/core/money"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

const UNAVAILABLE_REASON_KEYS = {
  [ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified]:
    "account:todayMetricAvailability.pendingRefresh",
  [ACCOUNT_TODAY_METRIC_REASONS.NotCollected]:
    "account:financial.exclusions.notCollected",
  [ACCOUNT_TODAY_METRIC_REASONS.Unsupported]:
    "account:financial.exclusions.unsupported",
  [ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod]:
    "account:financial.exclusions.wrongPeriod",
  [ACCOUNT_TODAY_METRIC_REASONS.RequestFailed]:
    "account:financial.exclusions.requestFailed",
  [ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload]:
    "account:financial.exclusions.invalidPayload",
  [ACCOUNT_TODAY_METRIC_REASONS.SourcePartial]:
    "account:financial.exclusions.noData",
  [ACCOUNT_TODAY_METRIC_REASONS.PageLimit]:
    "account:financial.exclusions.noData",
} satisfies Record<AccountTodayMetricReason, string>

/** Renders a site's cost, secondary metrics and differences from the baseline. */
export function SiteDayUsageRow({
  reading,
  baseline,
  locale,
  displayCurrency,
  t,
  onAccountAction,
}: {
  reading: SiteDayUsagePanelReading
  baseline: SiteDayBaseline
  locale: string
  displayCurrency?: CurrencyType
  t: TFunction
  onAccountAction?: (accountId: string) => void
}) {
  const hasMetrics =
    reading.cost !== undefined ||
    reading.costUnavailable ||
    reading.requests !== undefined ||
    reading.tokens !== undefined
  const windowKey = getWindowKey(reading.window)
  const unavailableLabel =
    reading.costUnavailable || reading.unavailableReason
      ? getUnavailableLabel(reading.unavailableReason, t)
      : !hasMetrics
        ? t("account:financial.exclusions.noData")
        : t("account:financial.unavailable")
  return (
    <li className="grid min-h-10 min-w-0 grid-cols-[minmax(0,1fr)_fit-content(48%)] items-center gap-x-2 py-1.5 text-xs">
      <div className="min-w-0">
        <span
          className="line-clamp-2 block font-medium break-words text-foreground"
          title={reading.label}
        >
          {reading.label}
        </span>
        {(reading.requests !== undefined || reading.tokens !== undefined) && (
          <span className="flex min-w-0 flex-wrap gap-x-1.5 text-2xs text-muted-foreground tabular-nums">
            {reading.requests !== undefined && (
              <span>
                {formatTokenCount(reading.requests)}{" "}
                {t("usageAnalytics:summary.requests")}
              </span>
            )}
            {reading.tokens !== undefined && (
              <span>
                {formatTokenCount(reading.tokens)}{" "}
                {t("usageAnalytics:summary.totalTokens")}
              </span>
            )}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-col items-end gap-y-0.5 text-right">
        {reading.cost ? (
          <span
            className="max-w-full font-semibold break-words tabular-nums"
            title={reading.cost.value}
          >
            {reading.cost.asset.kind === ASSET_KINDS.Currency
              ? formatBalanceAmount(
                  reading.cost,
                  locale,
                  displayCurrency,
                  reading.exchangeRate,
                )
              : formatCurrencyDisplayAmount(
                  reading.cost,
                  locale,
                  displayCurrency,
                  reading.exchangeRate,
                )}
          </span>
        ) : (
          <span
            className="max-w-full text-2xs wrap-anywhere text-muted-foreground"
            title={unavailableLabel}
          >
            {unavailableLabel}
          </span>
        )}
        <div className="flex max-w-full flex-wrap justify-end gap-x-1 text-3xs text-muted-foreground">
          {reading.costCoverage === FINANCIAL_COVERAGE.Partial && (
            <span>{t("account:todayMetricAvailability.partial")}</span>
          )}
          {reading.lastKnown && <span>{t("account:financial.lastKnown")}</span>}
          {reading.reportedDay &&
            reading.reportedDay !== baseline.reportedDay && (
              <span>{reading.reportedDay}</span>
            )}
          {reading.window && windowKey !== baseline.windowKey && (
            <ObservationWindow window={reading.window} />
          )}
          {reading.observedAt !== undefined &&
            baseline.observedAt !== undefined &&
            Math.abs(reading.observedAt - baseline.observedAt) > 60_000 && (
              <DateTime
                value={new Date(reading.observedAt)}
                mode={TIME_DISPLAY_MODES.Relative}
                className="text-3xs text-muted-foreground"
              />
            )}
        </div>
        {reading.accountId &&
          (reading.costUnavailable ||
            reading.unavailableReason ||
            !hasMetrics) && (
            <AccountLinkButton
              accountId={reading.accountId}
              accountName={reading.label}
              label={t("account:actions.reviewAccount")}
              className="text-3xs"
              onClick={
                onAccountAction
                  ? () => onAccountAction(reading.accountId!)
                  : undefined
              }
            />
          )}
      </div>
    </li>
  )
}

/** Maps provider availability codes to their localized descriptions. */
function getUnavailableLabel(
  reason: AccountTodayMetricReason | undefined,
  t: TFunction,
) {
  const translationKey = reason ? UNAVAILABLE_REASON_KEYS[reason] : undefined
  return translationKey
    ? t(translationKey, { defaultValue: t("account:financial.unavailable") })
    : t("account:financial.unavailable")
}
