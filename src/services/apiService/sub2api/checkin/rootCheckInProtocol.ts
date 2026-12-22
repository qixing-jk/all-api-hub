import { resolveUserCheckInTimezone } from "./userCheckInProtocol"

/** Hiyo and YBO both use this path with browser timezone on GET and {} on POST. */
export const ROOT_CHECK_IN_ENDPOINT = "/api/v1/checkin"
export const YBO_CHECK_IN_RESET_TIME_ZONE = "Asia/Shanghai"

/** The timezone query follows the native client, independently of the reset calendar. */
export function rootCheckInStatusRoute() {
  return `${ROOT_CHECK_IN_ENDPOINT}?timezone=${encodeURIComponent(resolveUserCheckInTimezone())}`
}
