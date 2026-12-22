import type { TFunction } from "i18next"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"

/** JarvisAI's disabled status means user.banned, not a site-wide setting. */
export function getDisabledMethodMessage(t: TFunction, methodId?: string) {
  if (methodId === AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn) {
    return t("autoCheckin:providerJarvisAi.disabled")
  }
  return undefined
}
