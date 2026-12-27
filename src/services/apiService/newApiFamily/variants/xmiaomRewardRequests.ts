import { HTTP_METHODS } from "~/services/apiTransport/httpMethods"
import type {
  ApiResponseErrorDecoder,
  ApiServiceRequest,
} from "~/services/apiTransport/type"
import { formatLocalMonthKey } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"

import type {
  NewApiCheckInRecord,
  NewApiCheckInResponse,
  NewApiCheckInStatus,
} from "../checkInDto"
import { createNewApiFamilyRequests } from "../request"
import { decodeNewApiResponseError } from "../responseError"
import {
  isXmiaomRewardRefusal,
  XMIAOM_DAILY_REWARD,
  XMIAOM_RULE_CONFIRMATION,
} from "./xmiaomCheckInProtocol"

/** Dashboard confirmation echoes the version from the current month read. */
export interface XmiaomRule {
  requires_confirmation?: boolean
  version?: string | number
}

export type XmiaomRewardResponse = NewApiCheckInResponse & {
  error_code?: string
}

// The dashboard reads error_code on both sides of the HTTP success boundary.
// A generic code or nested proxy error cannot authorize a second submission.
const decodeXmiaomRewardResponseError: ApiResponseErrorDecoder = (
  response,
  context,
) => {
  const decoded = decodeNewApiResponseError(response, context)
  if (!decoded || response.ok) return decoded
  const { body } = response
  if (
    isRecord(body) &&
    body.success === false &&
    isXmiaomRewardRefusal(body.error_code)
  )
    return { ...decoded, upstreamCode: body.error_code }
  return isXmiaomRewardRefusal(decoded.upstreamCode)
    ? { ...decoded, upstreamCode: undefined }
    : decoded
}

// Validate before data projection drops the envelope's success flag.
const decodeMonth: ApiResponseErrorDecoder = (response, context) => {
  if (
    response.ok &&
    (!isRecord(response.body) || typeof response.body.success !== "boolean")
  )
    return { kind: "business" }
  return decodeNewApiResponseError(response, context)
}

/** Read the dashboard month. Lost receipts require an uncached observation. */
export function readXmiaomMonth(
  request: ApiServiceRequest,
  options?: Pick<RequestInit, "signal" | "cache">,
) {
  return createNewApiFamilyRequests(decodeMonth).data<
    NewApiCheckInStatus & { rule?: XmiaomRule }
  >(request, {
    endpoint: `${XMIAOM_DAILY_REWARD}?month=${formatLocalMonthKey()}`,
    ...(options ? { options } : {}),
  })
}

/** Both direct and verification-assisted claims omit the body. */
export const xmiaomClaimOptions = { method: HTTP_METHODS.Post } as const

/** Claim once on the verified dashboard transport. */
export function claimXmiaomReward(
  request: ApiServiceRequest,
): Promise<XmiaomRewardResponse> {
  return createNewApiFamilyRequests(
    decodeXmiaomRewardResponseError,
  ).envelope<NewApiCheckInRecord>(request, {
    endpoint: XMIAOM_DAILY_REWARD,
    options: xmiaomClaimOptions,
  })
}

/** Only a positive confirmation allows a new eligibility read. */
export function confirmXmiaomRule(
  request: ApiServiceRequest,
  version: XmiaomRule["version"],
  beforeDispatch?: () => Promise<void>,
) {
  return createNewApiFamilyRequests(decodeXmiaomRewardResponseError).envelope(
    request,
    {
      endpoint: XMIAOM_RULE_CONFIRMATION,
      ...(beforeDispatch ? { beforeDispatch } : {}),
      options: {
        method: HTTP_METHODS.Post,
        body: JSON.stringify({ version, confirmed: true }),
      },
    },
  )
}
