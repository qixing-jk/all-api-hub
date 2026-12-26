import {
  API_CREDENTIAL_TELEMETRY_QUOTA_WINDOW_TYPES as WINDOWS,
  type ApiCredentialTelemetryQuotaWindowFact,
} from "~/types/apiCredentialProfiles"

import { getQuotaWindowRemainingPercent } from "./apiCredentialAllowance"

const HOUR = 3600000
const FAST_DELTA = 20
const NORMAL_TOLERANCE = 2
export const QUOTA_PACE = {
  Fast: "fast",
  Ahead: "ahead",
  Normal: "normal",
  Roomy: "roomy",
  Idle: "idle",
} as const

/** A calendar month cannot be inferred uniquely from a clipped end date. */
function duration({ type, resetTime }: ApiCredentialTelemetryQuotaWindowFact) {
  if (type === WINDOWS.FiveHour) return 5 * HOUR
  if (type === WINDOWS.Weekly) return 7 * 24 * HOUR
  if (type !== WINDOWS.Monthly || !resetTime) return
  const start = new Date(resetTime)
  const day = start.getUTCDate()
  if (day >= 28 && new Date(resetTime + 24 * HOUR).getUTCDate() === 1) return
  start.setUTCMonth(start.getUTCMonth() - 1)
  if (start.getUTCDate() === day) return resetTime - start.getTime()
}

/** Freeze speed at observation time. Only deadlines advance on the UI clock. */
export function quotaPace(
  window: ApiCredentialTelemetryQuotaWindowFact,
  now: number,
) {
  const left = getQuotaWindowRemainingPercent(window)
  const period = duration(window)
  const { resetTime, observedAt } = window
  if (
    !period ||
    left === undefined ||
    !Number.isFinite(left) ||
    left <= 0 ||
    left > 100
  )
    return
  if (resetTime === undefined && left === 100)
    return { status: QUOTA_PACE.Idle }
  if (!observedAt || observedAt > now || !resetTime || resetTime <= now) return
  const elapsed = observedAt + period - resetTime
  if (!(elapsed > 0 && elapsed < period)) return
  const used = 100 - left
  const elapsedPercent = Math.round((100 * elapsed) / period)
  const usedPercent = Math.round(used)
  const delta = usedPercent - elapsedPercent
  const status =
    delta >= FAST_DELTA
      ? QUOTA_PACE.Fast
      : delta > NORMAL_TOLERANCE
        ? QUOTA_PACE.Ahead
        : delta < -NORMAL_TOLERANCE
          ? QUOTA_PACE.Roomy
          : QUOTA_PACE.Normal
  const projected = observedAt + (elapsed * left) / used
  const exhaustAt =
    projected < resetTime && projected - now >= 60000 ? projected : undefined
  return { status, elapsedPercent, usedPercent, exhaustAt }
}
