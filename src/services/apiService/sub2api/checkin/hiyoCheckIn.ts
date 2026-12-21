import { postSub2ApiCheckIn } from "~/services/apiService/sub2api/checkin/mutationRequest"
import {
  ROOT_CHECK_IN_ENDPOINT,
  rootCheckInStatusRoute,
} from "~/services/apiService/sub2api/checkin/rootCheckInProtocol"
import {
  executeSub2ApiCheckInWithRecovery,
  type Sub2ApiCheckInRecoveryOptions,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import { readSub2ApiSessionBindingMismatch } from "~/services/apiService/sub2api/responseError"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"

import { ForeignCheckInContractError } from "./foreignCheckInContract"
import { isHiyoStatus, isYboStatus } from "./rootCheckInStatus"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import {
  getCheckInStatusResponse,
  type CheckInDiscoveryReads,
} from "./statusRequest"

const toRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const invalidResponse = () =>
  new ApiError(
    "Invalid Hiyo daily check-in response",
    undefined,
    ROOT_CHECK_IN_ENDPOINT,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )

/** Validate the native success envelope without concealing HTTP failures. */
function parseData(response: ApiTransportResponse<unknown>) {
  if (!response.ok) {
    throw new ApiError(
      `Hiyo daily check-in request failed with HTTP ${response.status}`,
      response.status,
      ROOT_CHECK_IN_ENDPOINT,
      response.status === 401
        ? API_ERROR_CODES.HTTP_401
        : response.status === 403
          ? API_ERROR_CODES.HTTP_403
          : response.status === 429
            ? API_ERROR_CODES.HTTP_429
            : API_ERROR_CODES.HTTP_OTHER,
      readSub2ApiSessionBindingMismatch(response.body),
    )
  }
  const envelope = toRecord(response.body)
  if (
    typeof envelope?.code !== "number" ||
    !Number.isFinite(envelope.code) ||
    typeof envelope.message !== "string"
  ) {
    throw invalidResponse()
  }
  if (envelope.code !== 0) {
    throw new ApiError(
      "Hiyo daily check-in business error",
      undefined,
      ROOT_CHECK_IN_ENDPOINT,
      API_ERROR_CODES.BUSINESS_ERROR,
    )
  }
  const data = toRecord(envelope.data)
  if (!data) throw invalidResponse()
  return data
}

/**
 * https://free.hiyo.top/dashboard, observed 2026-10-10. The native daily claim
 * is distinct from bonus claims exposed by the same endpoint and can_claim.
 */
function parseStatus(data: Record<string, unknown>) {
  if (!isHiyoStatus(data)) throw invalidResponse()
  return {
    enabled:
      data.enabled &&
      (data.daily_claimed ||
        (data.daily_available && data.can_claim && data.tokens_met)),
    checkedInToday: data.daily_claimed,
  }
}

/** Passive discovery never renews or recovers the account credentials. */
export async function fetchHiyoDailyCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
  discoveryReads?: CheckInDiscoveryReads,
) {
  return readAuthenticatedCheckInStatus(
    request,
    ROOT_CHECK_IN_ENDPOINT,
    async (authenticatedRequest) => {
      const response = await getCheckInStatusResponse(
        authenticatedRequest,
        rootCheckInStatusRoute(),
        discoveryReads,
      )
      // YBO can omit the success message required by Hiyo.
      const envelope = toRecord(response.body)
      const data = toRecord(envelope?.data)
      if (response.ok && envelope?.code === 0 && data && isYboStatus(data))
        throw new ForeignCheckInContractError(ROOT_CHECK_IN_ENDPOINT, data)
      return parseStatus(parseData(response))
    },
    auth,
  )
}

/**
 * Native user-B-g3wqMl.js posts {} without Turnstile. A claim can consume a
 * bonus after the daily grant, so a recovered 401 must recheck daily eligibility.
 * The shared recovery guard blocks retries once daily_claimed is true. Outer execution reconciles
 * uncertain replies with GET. Only an explicit daily award is a daily reward.
 */
export async function performHiyoDailyCheckIn(
  request: ApiServiceRequest,
  options: Sub2ApiCheckInRecoveryOptions = {},
) {
  return executeSub2ApiCheckInWithRecovery(
    request,
    ROOT_CHECK_IN_ENDPOINT,
    async (authenticatedRequest) => {
      const response = await postSub2ApiCheckIn(
        authenticatedRequest,
        ROOT_CHECK_IN_ENDPOINT,
        { body: "{}" },
      )
      const data = parseData(response)
      const status = toRecord(data.status)
      if (
        data.type !== "daily" ||
        typeof data.amount !== "number" ||
        !Number.isFinite(data.amount) ||
        data.amount < 0 ||
        !status ||
        !parseStatus(status).checkedInToday
      )
        throw invalidResponse()
      return { rewardAmount: data.amount }
    },
    fetchHiyoDailyCheckInStatus,
    options,
  )
}
