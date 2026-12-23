import { LOGIN_VERIFICATION_REASONS } from "~/constants/browserLogin"
import type { LoginVerificationReason } from "~/constants/browserLogin"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import type { NotificationOptions } from "~/lib/notify"
import type { VerificationContext } from "~/services/browserLogin/verificationContexts"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { t } from "~/utils/i18n/core"

const DEFAULT_NOTICE_DURATION_MS = 60_000

export type TurnstileAssistPageNotice = {
  action: typeof RuntimeActionIds.TurnstileAssistPageNotice
  requestId: string
  reason?: LoginVerificationReason
  authorization?: VerificationContext["authorization"]
  dismiss?: boolean
}

/** Include the account only for a provider reminder delivered to an extension page. */
function noticeTitle(
  authorization: TurnstileAssistPageNotice["authorization"],
) {
  if (!authorization) return t("shieldBypass:notification.turnstileAssistTitle")
  const { site, account, checkIn } = authorization
  return checkIn
    ? t("shieldBypass:notification.checkInAuthorization", { site, account })
    : t("shieldBypass:notification.loginAuthorization", { site, account })
}

/** Shares the actionable reminder between extension toasts and the isolated content UI. */
export function showTurnstileAssistPageNotice(
  request: TurnstileAssistPageNotice,
  notify: {
    info: (message: string, options: NotificationOptions) => unknown
    dismiss: (id: string) => void
  },
): boolean {
  if (typeof request.requestId !== "string" || !request.requestId.trim())
    return false
  const id = `turnstile-assist:${request.requestId}`
  if (request.dismiss) {
    notify.dismiss(id)
    return true
  }
  if (document.visibilityState !== "visible" || !document.hasFocus())
    return false
  const authorization = request.authorization
  const duration = authorization
    ? authorization.deadline - Date.now()
    : DEFAULT_NOTICE_DURATION_MS
  if (duration <= 0) return false
  notify.info(
    authorization
      ? t("shieldBypass:notification.authorizationBody", {
          provider: authorization.provider,
          deadline: new Date(authorization.deadline).toLocaleTimeString(),
        })
      : request.reason === LOGIN_VERIFICATION_REASONS.Session
        ? t("shieldBypass:notification.loginSessionBody")
        : request.reason === LOGIN_VERIFICATION_REASONS.Login
          ? t("shieldBypass:notification.loginAssistBody")
          : t("shieldBypass:notification.turnstilePageBody"),
    {
      id,
      title: noticeTitle(authorization),
      duration,
      ...(authorization
        ? {
            position: "top-center" as const,
            banner: true,
            style: { alignItems: "flex-start", maxWidth: "min(52rem, 100%)" },
          }
        : {}),
      secondaryAction: {
        label: t("shieldBypass:notification.reminderSettings"),
        onClick: async () => {
          const response = await sendRuntimeMessage({
            action: RuntimeActionIds.OpenSettingsTurnstileAssist,
          })
          if (response?.success !== true)
            throw new Error("Reminder settings could not be opened")
        },
      },
      action: {
        label:
          request.reason === LOGIN_VERIFICATION_REASONS.Login ||
          request.reason === LOGIN_VERIFICATION_REASONS.Session
            ? t("shieldBypass:notification.openLogin")
            : t("shieldBypass:notification.openVerification"),
        onClick: async () => {
          const response = await sendRuntimeMessage({
            action: RuntimeActionIds.TurnstileAssistOpen,
            requestId: request.requestId,
          })
          if (response?.presented !== true) {
            notify.dismiss(id)
            notify.info(
              response?.reason === "focus_failed"
                ? t("shieldBypass:notification.loginFocusFailed")
                : t("shieldBypass:notification.verificationEnded"),
              {
                duration: 5000,
              },
            )
          }
        },
      },
    },
  )
  return true
}
