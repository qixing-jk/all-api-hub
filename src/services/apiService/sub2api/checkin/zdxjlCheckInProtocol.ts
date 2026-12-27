import { resolveUserCheckInTimezone } from "./userCheckInProtocol"

export const ZDXJL_ACTIVITY_STATUS = "/api/v1/activity/state"
export const ZDXJL_CHECK_IN = "/api/v1/activity/checkin"

/** ActivityView's shared client adds the browser timezone to GETs only. */
export function zdxjlStatusRoute(timeZone = resolveUserCheckInTimezone()) {
  return `${ZDXJL_ACTIVITY_STATUS}?timezone=${encodeURIComponent(timeZone)}`
}
