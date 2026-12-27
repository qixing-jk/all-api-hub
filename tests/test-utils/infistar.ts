import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"

/** Saved Rewards Center observation for account and check-in views. */
export function infistarCheckIn(
  messageKey:
    | typeof CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked
    | typeof CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired
    | typeof CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarChecked = CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
) {
  const config = createCompatibilityCheckInConfig({
    siteType: SITE_TYPES.NEW_API,
    supported: true,
    automaticExecutionEnabled: true,
  })
  const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
  const evidence = { source: "probe", observedAt: Date.now() } as const
  config.selection = { mode: "manual", methodId }
  config.methodKnowledge.methods[methodId] = {
    detection: { outcome: "matched", evidence },
    status: {
      outcome: "known",
      availability: "disabled",
      availabilityMessage: { messageKey },
      evidence,
      today:
        messageKey === CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarChecked
          ? "checked"
          : messageKey === CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked
            ? "not_checked"
            : undefined,
    },
  }
  return config
}
