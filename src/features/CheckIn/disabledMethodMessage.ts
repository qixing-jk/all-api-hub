import type { TFunction } from "i18next"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
} from "~/constants/checkIn"
import type { CheckInSkipMessage } from "~/types/autoCheckin"
import type { CheckInAvailabilityMessage } from "~/types/checkIn"

/** Only extension-owned keys are translated. Never interpret upstream prose as a key. */
export function translateCheckInAvailabilityKey(t: TFunction, key: string) {
  switch (key) {
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.MonthlyRechargeRequired:
      return t("autoCheckin:methods.stellaisle.monthlyRecharge")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked:
      return t("autoCheckin:methods.infistar.blocked")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarChecked:
      return t("autoCheckin:methods.infistar.checked")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarExhausted:
      return t("autoCheckin:methods.infistar.exhausted")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual:
      return t("autoCheckin:methods.infistar.manual")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired:
      return t("autoCheckin:methods.infistar.paymentRequired")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiHold:
      return t("autoCheckin:methods.hanhegufei.hold")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiMigration:
      return t("autoCheckin:methods.hanhegufei.migration")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible:
      return t("autoCheckin:methods.hanhegufei.ineligible")
  }
}

/** An execution gate can also describe a normal manual or completed check-in. */
export function isManualRewardAvailable(message?: CheckInAvailabilityMessage) {
  return (
    typeof message === "object" &&
    message.messageKey === CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual
  )
}

/** Map a normal outcome to an informational or success indicator. */
export function getAvailabilityMessageTone(
  message?: CheckInAvailabilityMessage,
): "info" | "success" | "warning" {
  if (isManualRewardAvailable(message)) return "info"
  if (
    typeof message === "object" &&
    message.messageKey === CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarChecked
  )
    return "success"
  return "warning"
}

/** JarvisAI's disabled status means user.banned, not a site-wide setting. */
export function getDisabledMethodMessage(
  t: TFunction,
  methodId?: string,
  message?: CheckInSkipMessage,
) {
  if (methodId === AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn) {
    return t("autoCheckin:providerJarvisAi.disabled")
  }
  return typeof message === "string"
    ? message
    : message && translateCheckInAvailabilityKey(t, message.messageKey)
}
