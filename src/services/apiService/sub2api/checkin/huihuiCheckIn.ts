import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { ForeignCheckInContractError } from "./foreignCheckInContract"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  classifySiblingStatusDto,
  SIBLING_DTO_VERDICTS,
} from "./siblingStatusContracts"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import {
  executeSub2ApiCheckInWithRecovery,
  type Sub2ApiCheckInRecoveryOptions,
} from "./unauthorizedRecovery"
import {
  createUserCheckInStatusEndpoint,
  resolveUserCheckInTimezone,
  USER_CHECK_IN_STATUS_ENDPOINT,
} from "./userCheckInProtocol"

export const HUIHUI_CHECK_IN_ENDPOINT = "/api/v1/user/checkin"

const { parseEnvelopeData, invalidResponse } =
  createCheckInCodeEnvelopeParser("Huihui")

/**
 * api.huihuiyun.top/affiliate gates the daily claim on `unlocked`, not an
 * installation-wide `enabled` flag. Its returned timezone owns the day even
 * when the console sends a different timezone query (#1875).
 */
export async function fetchHuihuiCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    USER_CHECK_IN_STATUS_ENDPOINT,
    async (authenticated) => {
      const startedAt = Date.now()
      const response = await fetchApiResponse<unknown>(authenticated, {
        endpoint: createUserCheckInStatusEndpoint(resolveUserCheckInTimezone()),
        options: { method: "GET", cache: "no-store" },
      })
      const data = parseEnvelopeData(response, USER_CHECK_IN_STATUS_ENDPOINT)
      const verdict = classifySiblingStatusDto(
        AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn,
        data,
      )
      if (
        !Object.hasOwn(data, "unlocked") &&
        verdict === SIBLING_DTO_VERDICTS.Foreign
      )
        throw new ForeignCheckInContractError(
          USER_CHECK_IN_STATUS_ENDPOINT,
          data,
        )
      if (
        verdict !== SIBLING_DTO_VERDICTS.Own ||
        typeof data.timezone !== "string"
      ) {
        throw invalidResponse(USER_CHECK_IN_STATUS_ENDPOINT)
      }
      let observedAt: number | undefined
      try {
        observedAt = [Date.now(), startedAt].find(
          (instant) =>
            getDayKeyFromUnixSeconds(
              instant / 1000,
              data.timezone as string,
            ) === data.today,
        )
      } catch {
        /* An invalid calendar cannot establish today's status. */
      }
      if (observedAt === undefined)
        throw invalidResponse(USER_CHECK_IN_STATUS_ENDPOINT)
      return {
        enabled: data.unlocked as boolean,
        checkedInToday: data.checked_in_today as boolean,
        resetTimeZone: data.timezone,
        observedAt,
        ...(!data.unlocked &&
        typeof data.locked_message === "string" &&
        data.locked_message.trim()
          ? { availabilityMessage: data.locked_message.trim().slice(0, 2000) }
          : {}),
      }
    },
    auth,
  )
}

/** The native AffiliateView submits an empty POST and reads `reward_amount` from its code-0 data. */
export function performHuihuiCheckIn(
  request: ApiServiceRequest,
  options: Sub2ApiCheckInRecoveryOptions = {},
) {
  return executeSub2ApiCheckInWithRecovery(
    request,
    HUIHUI_CHECK_IN_ENDPOINT,
    async (authenticated) => {
      const response = await postSub2ApiCheckIn(
        authenticated,
        HUIHUI_CHECK_IN_ENDPOINT,
      )
      const data = parseEnvelopeData(response, HUIHUI_CHECK_IN_ENDPOINT)
      const amount = parseDecimal(data.reward_amount)
      return {
        rewardAmount:
          amount !== undefined && compareDecimal(amount, "0") >= 0
            ? amount
            : undefined,
      }
    },
    fetchHuihuiCheckInStatus,
    options,
  )
}
