import { resolveUserCheckInTimezone } from "./userCheckInProtocol"

export const XISHU_SOURCE_NAME = "熙数API"
export const XISHU_MESSAGE_LIMIT = 2000
export const XISHU_ACTIVITY_CODES = {
  AlreadyCheckedIn: "ACTIVITY_ALREADY_CHECKED_IN",
  Disabled: "ACTIVITY_DISABLED",
  MembershipRequired: "ACTIVITY_MEMBERSHIP_REQUIRED",
} as const

/** Only these terminal rejections can surface a sanitized site explanation. */
export function isXishuActivityRejection(code: string | undefined) {
  return (
    code === XISHU_ACTIVITY_CODES.Disabled ||
    code === XISHU_ACTIVITY_CODES.MembershipRequired
  )
}

export const XISHU_ACTIVITIES_ENDPOINT = "/api/v1/activities"
export const XISHU_CHECK_IN_ENDPOINT = `${XISHU_ACTIVITIES_ENDPOINT}/check-in`

/** The console adds the browser timezone to GETs but derives the activity day from the reply. */
export function createXishuApiStatusEndpoint() {
  return `${XISHU_ACTIVITIES_ENDPOINT}?timezone=${encodeURIComponent(resolveUserCheckInTimezone())}`
}
