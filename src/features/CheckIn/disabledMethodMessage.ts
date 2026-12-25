import type { TFunction } from "i18next"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
} from "~/constants/checkIn"
import type { CheckInAvailabilityMessage } from "~/types/checkIn"

/** Only extension-owned keys are translated. Never interpret upstream prose as a key. */
export function translateCheckInAvailabilityKey(t: TFunction, key: string) {
  switch (key) {
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.MonthlyRechargeRequired:
      return t("autoCheckin:methods.stellaisle.monthlyRecharge")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiHold:
      return t("autoCheckin:methods.hanhegufei.hold")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiMigration:
      return t("autoCheckin:methods.hanhegufei.migration")
    case CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible:
      return t("autoCheckin:methods.hanhegufei.ineligible")
  }
}

/** JarvisAI's disabled status means user.banned, not a site-wide setting. */
export function getDisabledMethodMessage(
  t: TFunction,
  methodId?: string,
  message?: CheckInAvailabilityMessage,
) {
  if (methodId === AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn) {
    return t("autoCheckin:providerJarvisAi.disabled")
  }
  return typeof message === "string"
    ? message
    : message && translateCheckInAvailabilityKey(t, message.messageKey)
}
