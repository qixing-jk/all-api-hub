import { t } from "~/utils/i18n/core"

/** Old checks only stored display text. Keep unrecognized errors out of smart retry. */
export function announcementFailureReason(message = "") {
  const error = message.trim()
  if (
    error === t("messages:sub2api.refreshTokenInvalid") ||
    /刷新令牌已无法续期|refresh token (?:can no longer renew|expired|invalid)|invalid refresh token/i.test(
      error,
    )
  )
    return "expired"
  if (
    error === t("messages:sub2api.loginRequired") ||
    error === t("messages:sub2api.independentSessionRequired") ||
    /请登录 Sub2API|sign in to the Sub2API website|not logged in|\bunauthorized\b|\b401\b/i.test(
      error,
    )
  )
    return "login"
  if (/token refresh failed|failed to refresh token/i.test(error))
    return "refresh"
  if (/\b(?:52\d|530)\b/.test(error)) return "gateway"
  return "unknown"
}

/** Only known transient failures qualify for the one-click action. */
export function classifyAnnouncementCheckFailure(message?: string) {
  const reason = announcementFailureReason(message)
  if (reason === "expired" || reason === "login") return "auth"
  return reason === "unknown" ? "unknown" : "retry"
}
