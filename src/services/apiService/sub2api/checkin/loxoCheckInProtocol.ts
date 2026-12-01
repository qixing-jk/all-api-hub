import { resolveUserCheckInTimezone } from "./userCheckInProtocol"

/** The native /check-in page uses the same route for status (GET) and claim (POST). */
export const LOXO_CHECK_IN_ENDPOINT = "/api/v1/user/check-in"

export const LOXO_CHECK_IN_ERROR_CODES = {
  AlreadyDone: "CHECK_IN_ALREADY_DONE",
  CaptchaRequired: "CHECK_IN_CAPTCHA_REQUIRED",
  Disabled: "CHECK_IN_DISABLED",
} as const

/** The native shared Axios interceptor appends the browser timezone to every GET. */
export function createLoxoCheckInStatusEndpoint(
  timezone = resolveUserCheckInTimezone(),
): string {
  return `${LOXO_CHECK_IN_ENDPOINT}?timezone=${encodeURIComponent(timezone)}`
}
