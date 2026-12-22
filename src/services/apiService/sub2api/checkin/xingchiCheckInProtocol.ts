/** The native Xingchi dashboard reads and claims on this path. */
export {
  USER_CHECK_IN_ENDPOINT as XINGCHI_CHECK_IN_ENDPOINT,
  createUserCheckInEndpoint as createXingchiDailyCheckInStatusEndpoint,
  resolveUserCheckInTimezone as resolveXingchiCheckInTimezone,
} from "./userCheckInProtocol"
