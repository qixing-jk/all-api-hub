import type { TFunction } from "i18next"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
} from "~/constants/checkIn"
import type { CheckInSkipMessage } from "~/types/autoCheckin"
import type { CheckInAvailabilityMessage } from "~/types/checkIn"

const CHECK_IN_RESTRICTION_MESSAGE_KEYS = new Set<string>([
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS.MonthlyRechargeRequired,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarExhausted,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiHold,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiMigration,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible,
])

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

/** Stable local keys distinguish known eligibility gates from site-wide disablement. */
export function isExplicitCheckInRestrictionMessage(
  message?: CheckInAvailabilityMessage,
) {
  return (
    typeof message === "object" &&
    message !== null &&
    CHECK_IN_RESTRICTION_MESSAGE_KEYS.has(message.messageKey)
  )
}

/** Compact cause labels for account rows, with full detail retained in the disclosure. */
export function getCheckInRestrictionShortReason(
  t: TFunction,
  message?: CheckInAvailabilityMessage,
) {
  if (!message || typeof message !== "object") return undefined
  switch (message.messageKey) {
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.MonthlyRechargeRequired:
      return t("account:filter.checkIn.reason.monthlyRechargeRequired")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked:
      return t("account:filter.checkIn.reason.accountRestricted")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarExhausted:
      return t("account:filter.checkIn.reason.rewardPoolEmpty")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired:
      return t("account:filter.checkIn.reason.paymentRequired")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiHold:
      return t("account:filter.checkIn.reason.accountOnHold")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiMigration:
      return t("account:filter.checkIn.reason.migrationPending")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible:
      return t("account:filter.checkIn.reason.accountIneligible")
    default:
      return undefined
  }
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
