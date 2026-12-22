/** Some deployments read and claim on one path. Only GET carries a timezone. */
export const USER_CHECK_IN_ENDPOINT = "/api/v1/user/checkin"

/** Build the dated GET route used by discovery, readback and feedback. */
export function createUserCheckInEndpoint(timezone: string): string {
  return `${USER_CHECK_IN_ENDPOINT}?timezone=${encodeURIComponent(timezone)}`
}

/** Shared user check-in paths. Each deployment owns its response and claim semantics. */
export const USER_DAILY_CHECK_IN_ENDPOINT = "/api/v1/user/daily-checkin"
export const USER_CHECK_IN_STATUS_ENDPOINT = "/api/v1/user/checkin/status"

/** Resolve the native dashboard timezone independently of path construction. */
export function resolveUserCheckInTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

/** AI-ROUTER and 无限可能 send the browser timezone even when the campaign has its own reset. */
export function createUserDailyCheckInStatusEndpoint(): string {
  return `${USER_DAILY_CHECK_IN_ENDPOINT}?timezone=${encodeURIComponent(resolveUserCheckInTimezone())}`
}

/** Build the read-only status path without reading runtime state. */
export function createUserCheckInStatusEndpoint(timezone: string): string {
  return `${USER_CHECK_IN_STATUS_ENDPOINT}?timezone=${encodeURIComponent(timezone)}`
}
