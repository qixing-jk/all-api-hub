import { SITE_TYPES } from "~/constants/siteType"
import { APIONE_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { ApiError } from "~/services/apiTransport/errors"
import {
  reportSiteRateLimitResponse,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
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
  const response = await fetch(APIONE_ORIGIN + "/maxx-api/square/models", {
    credentials: "omit",
    signal,
    cache: "no-store",
  })
  reportSiteRateLimitResponse(APIONE_ORIGIN, response)
  if (!response.ok)
    throw new ApiError("APIONE model catalogue unavailable", response.status)
  const items: unknown = (await response.json())?.data?.items
  if (!Array.isArray(items))
    throw new ApiError("Invalid APIONE model catalogue")
  return items.map((item: unknown) => {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id.trim())
      throw new ApiError("Invalid APIONE model")
    return {
      id: item.id,
      name: typeof item.name === "string" ? item.name : undefined,
      owner: typeof item.ownedBy === "string" ? item.ownedBy : undefined,
      available:
        typeof item.available === "boolean" ? item.available : undefined,
      price: isRecord(item.price) ? item.price : undefined,
    }
  })
}
