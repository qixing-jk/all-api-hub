import {
  createUserCheckInEndpoint,
  USER_CHECK_IN_ENDPOINT,
} from "./userCheckInProtocol"

/** VC's dashboard reads and claims the daily gift on the same route. */
export const VC_CHECK_IN_ENDPOINT = USER_CHECK_IN_ENDPOINT
export const VC_CHECK_IN_RESET_TIME_ZONE = "Asia/Shanghai"
export const VC_CHECK_IN_GIFT_WALLET_ID = "vc:gift"

/** A passive observation never represents a newly applied gift. */
export const VC_CHECK_IN_RESULT_KINDS = {
  Observed: "observed",
  Applied: "applied",
} as const

/** Mirror the native client's GET timezone parameter; the response owns the reset calendar. */
export function createVcCheckInStatusEndpoint() {
  return createUserCheckInEndpoint(VC_CHECK_IN_RESET_TIME_ZONE)
}
