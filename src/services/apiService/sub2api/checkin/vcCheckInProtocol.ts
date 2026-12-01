/** VC's dashboard reads and claims the daily gift on the same route. */
export const VC_CHECK_IN_ENDPOINT = "/api/v1/user/checkin"
export const VC_CHECK_IN_RESET_TIME_ZONE = "Asia/Shanghai"
export const VC_CHECK_IN_GIFT_WALLET_ID = "vc:gift"

/** A passive observation never represents a newly applied gift. */
export const VC_CHECK_IN_RESULT_KINDS = {
  Observed: "observed",
  Applied: "applied",
} as const

/** Mirror the native client's GET timezone parameter; the response owns the reset calendar. */
export function createVcCheckInStatusEndpoint() {
  return `${VC_CHECK_IN_ENDPOINT}?timezone=${encodeURIComponent(VC_CHECK_IN_RESET_TIME_ZONE)}`
}
