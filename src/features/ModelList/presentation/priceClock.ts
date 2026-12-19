export const MINUTES_PER_HOUR = 60
export const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR
export const MS_PER_MINUTE = 60_000
export const DAYS_PER_WEEK = 7
const MAX_CLOCK_FORMATS = 32
const MAX_OFFSET_ATTEMPTS = 3

/** ISO date arithmetic retains leading zeroes, including weeks spanning year 0100. */
export function priceDate(date: string, offset: number) {
  const day = new Date(date)
  day.setUTCDate(day.getUTCDate() + offset)
  return day.toISOString().split("T")[0]!
}

/** Address a weekday within the same Monday-based week as the viewed date. */
export function weekDate(date: string, index: number) {
  const mondayIndex =
    (new Date(date).getUTCDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK
  return priceDate(date, index - mondayIndex)
}

/** Format schedule boundaries including the exclusive end of the day at 24:00. */
export function clockText(minute: number, hourDigits = 2) {
  return (
    String(Math.floor(minute / MINUTES_PER_HOUR)).padStart(hourDigits, "0") +
    ":" +
    String(minute % MINUTES_PER_HOUR).padStart(2, "0")
  )
}

const clockFormats = new Map<string, Intl.DateTimeFormat>()

/** Cache the zone formatter shared by schedule identity and wall-clock reads. */
function clockFormat(timeZone: string) {
  let formatter = clockFormats.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    })
    if (clockFormats.size >= MAX_CLOCK_FORMATS) clockFormats.clear()
    clockFormats.set(timeZone, formatter)
  }
  return formatter
}

/** Use the runtime's zone aliases, without conflating unrelated zones at the same offset. */
export function canonicalPriceZone(timeZone: string) {
  return clockFormat(timeZone).resolvedOptions().timeZone
}

/** Read the wall clock in the rule's zone, independently of the device zone. */
export function priceClock(at: Date, timeZone: string) {
  const parts = clockFormat(timeZone).formatToParts(at)
  const value = (type: string) =>
    parts.find((part) => part.type === type)!.value
  const date = [
    value("year").padStart(4, "0"),
    value("month"),
    value("day"),
  ].join("-")
  return {
    date,
    minute: Number(value("hour")) * MINUTES_PER_HOUR + Number(value("minute")),
    timeZone,
  }
}

/** Re-read the offset on the requested day in case it changed during the week. */
export function priceInstant({
  date,
  minute,
  timeZone,
}: ReturnType<typeof priceClock>) {
  const target = Date.parse(date + "T00:00Z") + minute * MS_PER_MINUTE
  let instant = target
  for (let i = 0; i < MAX_OFFSET_ATTEMPTS; i++) {
    const local = priceClock(new Date(instant), timeZone)
    const difference =
      target - Date.parse(local.date + "T00:00Z") - local.minute * MS_PER_MINUTE
    if (!difference) return new Date(instant)
    instant += difference
  }
  // A clock jump can skip the requested wall minute entirely.
  return undefined
}
