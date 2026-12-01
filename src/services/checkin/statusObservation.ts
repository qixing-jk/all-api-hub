import {
  createUnixDayKeyFormatter,
  formatLocalDayKey,
} from "~/utils/core/dayKey"

export type CheckInStatusObservation<T> = {
  observation: T
  observedAt: number
}

type DatedCheckInObservation = {
  observedAt: number
  resetTimeZone: string
}

/** Attribute the server's date to a day covered by the request. */
export function resolveDatedCheckInObservation(
  day: unknown,
  timeZone: unknown,
  requestedAt: number,
) {
  if (typeof day !== "string" || typeof timeZone !== "string" || !timeZone)
    return undefined
  try {
    const formatDay = createUnixDayKeyFormatter(timeZone)
    const observedAt = [Date.now(), requestedAt].find(
      (instant) => formatDay(instant / 1000) === day,
    )
    if (observedAt !== undefined) return { observedAt, resetTimeZone: timeZone }
  } catch {
    // An invalid calendar cannot establish the response's day.
  }
}

/** Compare an observation with the current day in the method's reset timezone. */
export function isCheckInObservationCurrent(
  observedAt: number,
  timeZone?: string,
  now = Date.now(),
) {
  if (!Number.isFinite(observedAt)) return false
  if (!timeZone)
    return (
      formatLocalDayKey(new Date(observedAt)) ===
      formatLocalDayKey(new Date(now))
    )
  const dayKey = createUnixDayKeyFormatter(timeZone)
  return (
    dayKey(Math.floor(observedAt / 1000)) === dayKey(Math.floor(now / 1000))
  )
}

/** Find the next reset for an admitted day, including days with clock changes. */
export function getCheckInDayDispatchDeadline(
  day: string,
  timeZone: string,
  now: number,
) {
  const formatDay = createUnixDayKeyFormatter(timeZone)
  let lastCurrentSecond = Math.floor(now / 1000)
  if (formatDay(lastCurrentSecond) !== day) return 0
  let firstLaterSecond = lastCurrentSecond + 48 * 60 * 60
  while (firstLaterSecond - lastCurrentSecond > 1) {
    const middle = Math.floor((lastCurrentSecond + firstLaterSecond) / 2)
    if (formatDay(middle) === day) lastCurrentSecond = middle
    else firstLaterSecond = middle
  }
  return firstLaterSecond * 1000
}

/** A dated read may return yesterday's status if the request crossed midnight. */
export async function readCurrentDatedCheckInObservation<
  T extends DatedCheckInObservation,
>(read: (requestedAt: number) => Promise<T>): Promise<T | undefined> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const status = await read(Date.now())
    if (isCheckInObservationCurrent(status.observedAt, status.resetTimeZone))
      return status
  }
  return undefined
}

/** Retry a read that crosses the site's reset boundary. */
export async function readDayStableCheckInObservation<T>(
  read: () => Promise<T | undefined>,
  timeZone?: string,
): Promise<CheckInStatusObservation<T> | undefined> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const startedAt = Date.now()
    const observation = await read()
    const observedAt = Date.now()
    if (isCheckInObservationCurrent(startedAt, timeZone, observedAt))
      return observation === undefined ? undefined : { observation, observedAt }
  }
  return undefined
}
