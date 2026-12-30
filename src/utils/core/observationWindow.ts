import type { TFunction } from "i18next"

import type { BalancePosition } from "~/services/amounts/balance"
import { formatBalanceWindow } from "~/utils/core/balancePresentation"

type Window = NonNullable<BalancePosition["window"]>

const MINUTE_MS = 60_000
const OFFSET_SAMPLE_MS = 24 * 60 * MINUTE_MS

/** A finite timestamp from a snapshot can still exceed the Date range. */
function isValidInstant(at: number) {
  return Number.isFinite(new Date(at).getTime())
}

/** Compare calendar fields on a common scale, without parsing localized GMT labels. */
function wallTime(at: number, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(at)
  const read = (key: Intl.DateTimeFormatPart["type"]) =>
    Number(parts.find((part) => part.type === key)?.value)
  return Date.UTC(
    read("year"),
    read("month") - 1,
    read("day"),
    read("hour"),
    read("minute"),
    read("second"),
  )
}

/** Keep the source calendar. Only the device's own zone can be called local. */
export function observationZoneLabel(timeZone: string, t: TFunction) {
  return timeZone === Intl.DateTimeFormat().resolvedOptions().timeZone
    ? t("account:financial.localTime")
    : timeZone
}

/** Use the app language even when the browser has a different locale. */
function observationClock(
  timeZone: string | undefined,
  locale: string,
  t: TFunction,
) {
  let date: Intl.DateTimeFormat
  let fallback = false
  try {
    date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone })
  } catch {
    fallback = true
    date = new Intl.DateTimeFormat("en", {
      dateStyle: "medium",
      timeZone: "UTC",
    })
  }
  const resolved = date.resolvedOptions()
  const zone = fallback ? "UTC" : observationZoneLabel(resolved.timeZone, t)
  const offsets = new Intl.DateTimeFormat("en", {
    timeZone: resolved.timeZone,
    timeZoneName: "shortOffset",
  })
  const offset = (at: number) =>
    offsets.formatToParts(at).find((part) => part.type === "timeZoneName")
      ?.value
  const withZone = (time: string, suffix?: string) =>
    t("account:financial.zonedTime", {
      time,
      zone: suffix ? `${zone}, ${suffix}` : zone,
    })
  const time = (seconds: boolean) =>
    new Intl.DateTimeFormat(resolved.locale, {
      timeStyle: seconds ? "medium" : "short",
      hourCycle: "h23",
      timeZone: resolved.timeZone,
    })
  const ambiguousOffset = (at: number, currentOffset = offset(at)) => {
    // Try the offsets on either side of a possible rollback. The shift need
    // not be an hour. Only annotate a second instant with the same wall time.
    for (const sample of [at - OFFSET_SAMPLE_MS, at + OFFSET_SAMPLE_MS]) {
      if (!isValidInstant(sample) || offset(sample) === currentOffset) continue
      const clock = new Intl.DateTimeFormat("en", {
        timeZone: resolved.timeZone,
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
        hourCycle: "h23",
      })
      const current = wallTime(at, clock)
      const other = sample + (current - wallTime(sample, clock))
      if (
        other !== at &&
        isValidInstant(other) &&
        wallTime(other, clock) === current
      )
        return currentOffset
    }
    return undefined
  }
  const reset = (at: number | undefined) => {
    if (at === undefined || !isValidInstant(at)) return undefined
    return withZone(
      `${date.format(at)} ${time(at % MINUTE_MS !== 0).format(at)}`,
      ambiguousOffset(at),
    )
  }
  return { date, time, reset, withZone, offset, ambiguousOffset }
}

/** Account allowance reset times follow the plan's zone when one was supplied. */
export function formatObservationReset(
  at: number,
  timeZone: string | undefined,
  locale: string,
  t: TFunction,
) {
  return observationClock(timeZone, locale, t).reset(at)
}

/** A whole day ends exactly at the next calendar boundary, even on 23- or 25-hour days. */
export function describeObservationWindow(
  { start, end, timeZone, resetsAt }: Window,
  t: TFunction,
  locale: string,
  today = false,
) {
  const { date, time, reset, withZone, offset, ambiguousOffset } =
    observationClock(timeZone, locale, t)
  const startDay = date.format(start)
  const endDay = date.format(end)
  const sameDay = startDay === endDay
  const startsAtBoundary =
    isValidInstant(start - 1) && startDay !== date.format(start - 1)
  const fullDay =
    startsAtBoundary && !sameDay && startDay === date.format(end - 1)
  const compact = time(false)
  const hasSeconds = start % MINUTE_MS !== 0 || end % MINUTE_MS !== 0
  const detailTime = hasSeconds ? time(true) : compact
  const summaryTime =
    sameDay && compact.format(start) === compact.format(end)
      ? detailTime
      : compact
  // Two different instants can have the same wall time during a clock change.
  const startOffset = offset(start)
  const endOffset = offset(end)
  const changed = startOffset !== endOffset
  // A period can lie entirely within either occurrence of a repeated hour.
  // Show its shared offset once in the details, keeping the summary compact.
  const sharedOffset =
    fullDay || changed
      ? undefined
      : (ambiguousOffset(start, startOffset) ?? ambiguousOffset(end, endOffset))
  const from = detailTime.format(start) + (changed ? ` ${startOffset}` : "")
  const to = detailTime.format(end) + (changed ? ` ${endOffset}` : "")
  const range = fullDay
    ? t("account:financial.fullDayOn", { date: startDay })
    : t("account:financial.timeRange", {
        start: `${startDay} ${from}`,
        end: sameDay ? to : `${endDay} ${to}`,
      })
  let summary = range
  if (today && fullDay) summary = t("account:financial.fullDay")
  else if (today && startsAtBoundary && sameDay)
    summary = t("account:financial.observedThrough", {
      time: summaryTime.format(end),
    })
  else if (sameDay && changed) summary = `${from} – ${to}`
  else if (sameDay)
    summary = `${summaryTime.format(start)} – ${summaryTime.format(end)}`
  else if (!fullDay)
    summary = `${startDay} ${compact.format(start)} – ${endDay} ${compact.format(end)}`
  return {
    summary,
    range: withZone(range, sharedOffset),
    reset: reset(resetsAt),
  }
}

/** Screen copy stays independent of the precise timestamps in shared snapshots and history. */
export function formatObservationWindow(
  window: Window | undefined,
  t: TFunction,
  locale: string,
) {
  if (!window) return []
  // Preserve independently usable times from older records outside Date's range.
  if (!isValidInstant(window.start) || !isValidInstant(window.end))
    return formatBalanceWindow(window, t, locale)
  const { range, reset } = describeObservationWindow(window, t, locale)
  const lines = [`${t("account:financial.period")}: ${range}`]
  if (reset) lines.push(`${t("account:financial.resetsAt")}: ${reset}`)
  return lines
}
