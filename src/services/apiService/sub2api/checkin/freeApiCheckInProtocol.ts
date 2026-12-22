/**
 * Shared read/write path; only the GET carries the dashboard's timezone.
 *
 * `CheckInView` loads the status with GET and claims the reward with POST on
 * this one path, unlike the Clawhud sibling whose read lives on
 * `/api/v1/user/checkin/status`.
 */
export {
  USER_CHECK_IN_ENDPOINT as FREE_API_CHECK_IN_ENDPOINT,
  createUserCheckInEndpoint as createFreeApiDailyCheckInStatusEndpoint,
  resolveUserCheckInTimezone as resolveFreeApiCheckInTimezone,
} from "./userCheckInProtocol"
