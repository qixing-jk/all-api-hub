import dayjs from "dayjs"
import relativeTime from "dayjs/plugin/relativeTime.js"

import { normalizeToDate } from "~/utils/core/formatters"
import { resolveDayjsLocale } from "~/utils/i18n/dayjsLocale"

dayjs.extend(relativeTime)

export const TIME_DISPLAY_MODES = {
  Auto: "auto",
  Relative: "relative",
  Absolute: "absolute",
} as const

export type TimeDisplayMode =
  (typeof TIME_DISPLAY_MODES)[keyof typeof TIME_DISPLAY_MODES]
export type TimeInput = number | string | Date | null | undefined

const AUTO_RELATIVE_TIME_LIMIT_MS = 7 * 24 * 60 * 60 * 1000
const CALENDAR_TIME_FORMATS = {
  Precise: "YYYY/MM/DD HH:mm:ss",
  SameYear: "MM/DD HH:mm",
  OtherYear: "YYYY/MM/DD HH:mm",
} as const

interface TimeDisplayOptions {
  mode?: TimeDisplayMode
  now?: number
  locale?: string
}

/** Preserve deadline precision and disambiguate calendar events across years. */
function getCalendarTimeFormat(date: Date, mode: TimeDisplayMode, now: number) {
  if (mode === TIME_DISPLAY_MODES.Absolute) return CALENDAR_TIME_FORMATS.Precise
  return date.getFullYear() === new Date(now).getFullYear()
    ? CALENDAR_TIME_FORMATS.SameYear
    : CALENDAR_TIME_FORMATS.OtherYear
}

/**
 * Recent records emphasize age; older records retain a recognizable date.
 * Freshness indicators opt into relative mode, deadlines into absolute mode.
 */
export function getTimeDisplay(
  value: TimeInput,
  {
    mode = TIME_DISPLAY_MODES.Auto,
    now = Date.now(),
    locale = "en",
  }: TimeDisplayOptions = {},
) {
  const date = normalizeToDate(value)
  if (!date) return null
  const timestamp = date.getTime()
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return null
  }
  const time = dayjs(date)
  const age = now - timestamp
  const relative =
    mode === TIME_DISPLAY_MODES.Relative ||
    (mode === TIME_DISPLAY_MODES.Auto &&
      age >= 0 &&
      age < AUTO_RELATIVE_TIME_LIMIT_MS)
  return {
    text: relative
      ? time.locale(resolveDayjsLocale(locale)).from(now)
      : time.format(getCalendarTimeFormat(date, mode, now)),
    dateTime: date.toISOString(),
    absolute: date.toLocaleString(locale === "cimode" ? "en" : locale),
  }
}
