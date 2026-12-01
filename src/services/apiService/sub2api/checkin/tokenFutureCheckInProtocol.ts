/** TokenFuture's native Public Welfare panel reads and submits this same path. */
export const TOKEN_FUTURE_CHECK_IN_ENDPOINT = "/api/v1/user/checkin"
/** TokenFuture's native daily check-in resets at Beijing midnight. */
export const TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE = "Asia/Shanghai"

/** Request the native first history page using the verified reset calendar. */
export const tokenFutureStatusRoute = () =>
  `${TOKEN_FUTURE_CHECK_IN_ENDPOINT}?history_page=1&timezone=${encodeURIComponent(TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE)}`
