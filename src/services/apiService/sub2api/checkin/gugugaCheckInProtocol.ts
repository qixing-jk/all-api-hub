import { resolveUserCheckInTimezone } from "./userCheckInProtocol"

export const GUGUGA_CHECK_IN_STATUS_ENDPOINT = "/api/v1/activities/checkin"
// The console compares participation_date to the server clock shifted by UTC+8.
export const GUGUGA_CHECK_IN_TIME_ZONE = "Asia/Shanghai"

/** The shared console client also includes the viewer's timezone on GETs. */
export function createGugugaCheckInStatusEndpoint() {
  return `${GUGUGA_CHECK_IN_STATUS_ENDPOINT}?timezone=${encodeURIComponent(resolveUserCheckInTimezone())}`
}
