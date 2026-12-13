import { History } from "lucide-react"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { ENGLISH_LANG } from "~/constants/i18n"
import { useCurrentTime } from "~/hooks/useCurrentTime"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

const MILLISECONDS_PER_SECOND = 1000
const MILLISECONDS_PER_MINUTE = 60 * MILLISECONDS_PER_SECOND
const MINUTES_PER_HOUR = 60
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR
const I18N_TEST_LANGUAGE = "cimode"

/** Show observation age beside its amount, with exact time on hover, focus or tap. */
export function FinancialObservationTime({
  observedAt,
}: {
  observedAt: number
}) {
  const { t } = useTranslation("account")
  const date = new Date(observedAt)
  if (!Number.isFinite(date.getTime())) return null
  return (
    <DateTime
      value={date}
      mode={TIME_DISPLAY_MODES.Relative}
      label={t("financial.observedAt")}
      className="text-xs font-normal text-muted-foreground"
    />
  )
}

/** Keep independent historical readings precise even within one sync minute. */
export function isSeparateObservation(
  observedAt: number,
  ledgerTime: number | undefined,
  historical: boolean,
) {
  if (historical) return observedAt !== ledgerTime
  return (
    ledgerTime === undefined ||
    Math.abs(ledgerTime - observedAt) >= MILLISECONDS_PER_MINUTE
  )
}

export interface SummaryHistory {
  reset: boolean
  time?: { timestamp: number; dateTime: string; absolute: string }
}

/** The history glyph and its age stay together even when the plan wraps. */
export function HistoryAge({ history }: { history: SummaryHistory }) {
  const { t, i18n } = useTranslation("account")
  const now = useCurrentTime()
  const { time, reset } = history
  const lastKnown = t("financial.lastKnown")
  const resetLabel = reset && t("balanceHistory:native.reset")
  const title = [resetLabel, lastKnown, time?.absolute]
    .filter(Boolean)
    .join(" · ")
  const formatter = useMemo(
    () =>
      new Intl.RelativeTimeFormat(
        i18n.language === I18N_TEST_LANGUAGE ? ENGLISH_LANG : i18n.language,
        { style: "narrow" },
      ),
    [i18n.language],
  )
  return (
    <span
      title={title}
      className="inline-flex items-center gap-1 align-middle text-2xs whitespace-nowrap text-muted-foreground"
    >
      <History role="img" aria-label={lastKnown} className="size-3 shrink-0" />
      <span>
        {resetLabel && <>{resetLabel} · </>}
        {time ? (
          <time dateTime={time.dateTime} title={title}>
            {compactAge(time.timestamp - now, formatter)}
          </time>
        ) : (
          t("financial.saved")
        )}
      </span>
    </span>
  )
}

/** Use elapsed units so a one-day age remains numeric across calendar boundaries. */
function compactAge(delta: number, formatter: Intl.RelativeTimeFormat) {
  if (Math.abs(delta) < MILLISECONDS_PER_MINUTE)
    return formatter.format(
      Math.trunc(delta / MILLISECONDS_PER_SECOND),
      "second",
    )
  const minutes = delta / MILLISECONDS_PER_MINUTE
  if (Math.abs(minutes) >= MINUTES_PER_DAY)
    return formatter.format(Math.trunc(minutes / MINUTES_PER_DAY), "day")
  if (Math.abs(minutes) >= MINUTES_PER_HOUR)
    return formatter.format(Math.trunc(minutes / MINUTES_PER_HOUR), "hour")
  return formatter.format(Math.trunc(minutes), "minute")
}
