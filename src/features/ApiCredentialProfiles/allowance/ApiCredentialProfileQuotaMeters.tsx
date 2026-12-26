import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { Progress } from "~/components/ui"
import {
  API_CREDENTIAL_ALLOWANCE_LEVEL_CLASSES,
  getAllowanceCountdown,
  getQuotaAllowanceLevel,
  getQuotaWindowRemainingPercent,
} from "~/features/ApiCredentialProfiles/allowance/apiCredentialAllowance"
import {
  formatAllowanceCountdown,
  formatQuotaWindowAmount,
  formatQuotaWindowLabel,
} from "~/features/ApiCredentialProfiles/allowance/apiCredentialTelemetryFormatting"
import { useAllowanceClock } from "~/features/ApiCredentialProfiles/allowance/useAllowanceClock"
import { cn } from "~/lib/utils"
import { OBSERVATION_STATUSES } from "~/services/amounts/financialConstants"
import type { ApiCredentialTelemetryQuotaWindowFact } from "~/types/apiCredentialProfiles"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

import { quotaPace } from "./quotaPace"
import { QuotaPaceBadge } from "./QuotaPaceBadge"

type ApiCredentialProfileQuotaMetersProps = {
  windows: ApiCredentialTelemetryQuotaWindowFact[]
}

const RETAINED_QUOTA_FIELDS = [
  {
    field: "limit",
    formatLabel: (t, value) =>
      t("apiCredentialProfiles:telemetry.quotaWindows.retainedLimit", {
        value,
      }),
  },
  {
    field: "used",
    formatLabel: (t, value) =>
      t("apiCredentialProfiles:telemetry.quotaWindows.retainedUsed", { value }),
  },
  {
    field: "remaining",
    formatLabel: (t, value) =>
      t("apiCredentialProfiles:telemetry.quotaWindows.retainedRemaining", {
        value,
      }),
  },
  {
    field: "remainingPercent",
    formatLabel: (t, value) =>
      t("apiCredentialProfiles:telemetry.quotaWindows.retainedPercent", {
        value,
      }),
  },
] as const satisfies readonly {
  field: keyof NonNullable<
    ApiCredentialTelemetryQuotaWindowFact["retainedAmounts"]
  >
  formatLabel: (t: TFunction, value: string) => string
}[]

/**
 * Renders each provider quota window as a meter instead of a sentence.
 *
 * Windows keep provider order so the layout stays stable between refreshes;
 * only the threshold coloring and countdown change as a window drains.
 */
export function ApiCredentialProfileQuotaMeters({
  windows,
}: ApiCredentialProfileQuotaMetersProps) {
  const { t, i18n } = useTranslation(["apiCredentialProfiles", "common"])
  const now = useAllowanceClock()

  return (
    <div className="grid gap-x-2 gap-y-density-2 sm:grid-cols-2 lg:grid-cols-3">
      {windows.map((window, index) => {
        const windowLabel = formatQuotaWindowLabel(t, window.type)
        const remainingPercent = getQuotaWindowRemainingPercent(window)
        const hasPercent =
          remainingPercent !== undefined && Number.isFinite(remainingPercent)
        const observedPercent =
          window.remainingPercent !== undefined &&
          Number.isFinite(window.remainingPercent)
            ? window.remainingPercent
            : undefined
        const level = getQuotaAllowanceLevel(remainingPercent)
        const levelClasses = API_CREDENTIAL_ALLOWANCE_LEVEL_CLASSES[level]
        const countdown = getAllowanceCountdown(window.resetTime, now)
        const pace = quotaPace(window, Date.now())
        const untilEmpty = getAllowanceCountdown(pace?.exhaustAt, Date.now())
        const amountLabel = formatQuotaWindowAmount(window, t)

        return (
          <div
            key={`${window.type}-${index}`}
            className="rounded-md border border-border-subtle bg-card px-2 py-density-2 dark:bg-secondary/60"
          >
            <div className="flex min-w-0 items-baseline justify-between gap-density-1">
              <span className="min-w-0 text-xs break-words text-muted-foreground">
                {windowLabel} <QuotaPaceBadge pace={pace} />
                {window.status === OBSERVATION_STATUSES.Stale
                  ? ` (${t("apiCredentialProfiles:telemetry.balanceSemantics.stale")})`
                  : ""}
              </span>
              <span
                className={cn(
                  "min-w-0 text-right text-sm font-semibold break-words tabular-nums",
                  observedPercent === undefined &&
                    amountLabel &&
                    window.status !== OBSERVATION_STATUSES.Stale
                    ? "text-foreground"
                    : levelClasses.text,
                )}
              >
                {observedPercent !== undefined
                  ? t(
                      "apiCredentialProfiles:telemetry.quotaWindows.remainingPercent",
                      { percent: Math.round(observedPercent) },
                    )
                  : (amountLabel ??
                    t("apiCredentialProfiles:telemetry.notProvided"))}
              </span>
            </div>

            {hasPercent ? (
              <div className="relative">
                <Progress
                  className="mt-density-1-5 h-1.5"
                  value={remainingPercent}
                  max={100}
                  indicatorClassName={levelClasses.indicator}
                  aria-label={t(
                    "apiCredentialProfiles:telemetry.quotaWindows.meterLabel",
                    {
                      window: windowLabel,
                    },
                  )}
                />
                {pace?.elapsedPercent !== undefined && (
                  <span
                    aria-hidden
                    className="absolute -inset-y-1 w-0.5 rounded bg-foreground ring-1 ring-card"
                    style={{ left: 100 - pace.elapsedPercent + "%" }}
                  />
                )}
              </div>
            ) : null}
            {pace?.elapsedPercent !== undefined && (
              <div className="mt-2 text-xs text-muted-foreground">
                {t("apiCredentialProfiles:pace.detail", {
                  used: pace.usedPercent,
                  elapsed: pace.elapsedPercent,
                })}
                {untilEmpty && (
                  <div className="font-medium text-foreground">
                    {t("apiCredentialProfiles:pace.empty", {
                      time: formatDuration(untilEmpty.totalMs, i18n.language),
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="mt-density-1 flex min-w-0 flex-wrap items-center justify-between gap-x-density-2 text-3xs text-muted-foreground">
              {observedPercent !== undefined && amountLabel ? (
                <span className="min-w-0 break-words tabular-nums">
                  {amountLabel}
                </span>
              ) : null}
              {window.remaining !== undefined && window.limit === undefined && (
                <span>
                  {t(
                    "apiCredentialProfiles:telemetry.quotaWindows.limitNotProvided",
                  )}
                </span>
              )}
              {countdown ? (
                <DateTime
                  value={
                    window.resetTime === undefined
                      ? undefined
                      : new Date(window.resetTime)
                  }
                  mode={TIME_DISPLAY_MODES.Absolute}
                  className="shrink-0 tabular-nums"
                >
                  {() => formatAllowanceCountdown(t, countdown)}
                </DateTime>
              ) : null}
            </div>
            {window.status === OBSERVATION_STATUSES.Stale &&
              window.observedAt !== undefined && (
                <DateTime
                  value={new Date(window.observedAt)}
                  mode={TIME_DISPLAY_MODES.Relative}
                  className="mt-1 block text-xs text-muted-foreground"
                />
              )}
            {RETAINED_QUOTA_FIELDS.map(({ field, formatLabel }) => {
              const amount = window.retainedAmounts?.[field]
              if (!amount) return null
              const label = formatLabel(t, amount.value.toLocaleString())
              return (
                <div
                  key={field}
                  className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground"
                >
                  <span className="text-warning-text">{label}</span>
                  <DateTime
                    value={new Date(amount.observedAt)}
                    mode={TIME_DISPLAY_MODES.Relative}
                  />
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

/** Show at most two units and never round up to the reset deadline. */
function formatDuration(ms: number, locale: string) {
  const minutes = Math.floor(ms / 60000)
  const format = (n: number, unit: string) =>
    new Intl.NumberFormat(locale, {
      style: "unit",
      unit,
      unitDisplay: "short",
    }).format(n)
  const hours = Math.floor(minutes / 60)
  if (!hours) return format(minutes, "minute")
  const days = Math.floor(hours / 24)
  if (days)
    return [format(days, "day"), hours % 24 ? format(hours % 24, "hour") : ""]
      .join(" ")
      .trim()
  return [
    format(hours, "hour"),
    minutes % 60 ? format(minutes % 60, "minute") : "",
  ]
    .join(" ")
    .trim()
}
