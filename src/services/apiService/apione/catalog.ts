import { SITE_TYPES } from "~/constants/siteType"
import {
  APIONE_ORIGIN,
  APIONE_SQUARE_PATH,
} from "~/services/accountSiteDefinitions/identifiers"
import { ApiError } from "~/services/apiTransport/errors"
import {
  reportSiteRateLimitResponse,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { observePricingWire } from "~/services/modelPricing/audit/session"
import { isRecord } from "~/utils/core/object"

/** The square includes generation models omitted from the web chat picker. */
export function fetchSquare(
  request: Pick<ApiServiceRequest, "abortSignal" | "requestScheduling">,
) {
  return withSiteApiRequestTask(
    APIONE_ORIGIN,
    () => readSquare(request.abortSignal),
    request.abortSignal,
    request.requestScheduling,
    SITE_TYPES.APIONE,
  )
}

/** Read the anonymous catalogue without sending console credentials. */
async function readSquare(signal?: AbortSignal) {
  const url = APIONE_ORIGIN + APIONE_SQUARE_PATH
  const response = await fetch(url, {
    credentials: "omit",
    signal,
    cache: "no-store",
  })
  reportSiteRateLimitResponse(APIONE_ORIGIN, response)
  if (!response.ok)
    throw new ApiError("APIONE model catalogue unavailable", response.status)
  const raw: unknown = await response.json()
  if (import.meta.env.MODE === "development" || import.meta.env.MODE === "test")
    observePricingWire(SITE_TYPES.APIONE, url, raw)
  return parseSquare(isRecord(raw) ? raw.data : undefined)
}

/** Parse the public response payload shared with the offline pricing audit. */
export function parseSquare(payload: unknown) {
  const items = isRecord(payload) ? payload.items : undefined
  if (!Array.isArray(items))
    throw new ApiError("Invalid APIONE model catalogue")
  return items.map((item: unknown) => {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id.trim())
      throw new ApiError("Invalid APIONE model")
    return {
      id: item.id,
      family: typeof item.family === "string" ? item.family : undefined,
      name: typeof item.name === "string" ? item.name : undefined,
      owner: typeof item.ownedBy === "string" ? item.ownedBy : undefined,
      available:
        typeof item.available === "boolean" ? item.available : undefined,
      groups: parseGroups(item.groups),
      price: isRecord(item.price) ? item.price : undefined,
    }
  })
}

/** Eligible suppliers determine the public offers, independently of probe health. */
function parseGroups(value: unknown) {
  if (!Array.isArray(value)) return []
  return value
    .flatMap((group: unknown) => {
      if (
        !isRecord(group) ||
        typeof group.groupId !== "number" ||
        !Number.isSafeInteger(group.groupId) ||
        typeof group.eligibleProviderCount !== "number" ||
        !(group.eligibleProviderCount > 0) ||
        typeof group.multiplier !== "number" ||
        !Number.isSafeInteger(group.multiplier) ||
        group.multiplier <= 0
      )
        return []
      const id = String(group.groupId)
      return [
        {
          id,
          label:
            typeof group.groupName === "string" && group.groupName.trim()
              ? group.groupName.trim()
              : id,
          ratio: group.multiplier / 10_000,
        },
      ]
    })
    .sort((a, b) => a.ratio - b.ratio)
}
