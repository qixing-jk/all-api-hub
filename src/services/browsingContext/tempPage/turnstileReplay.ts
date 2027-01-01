import {
  isValidTurnstileTokenHeaderName,
  TURNSTILE_DEFAULT_QUERY_PARAM_NAME,
} from "~/constants/turnstile"
import type { TurnstileTokenPlacement } from "~/types/tempWindowFetch"
import { appendQueryParam } from "~/utils/core/url"

export type TurnstileTokenRequestAttachment = {
  fetchUrl: string
  fetchOptions: RequestInit
}

/**
 * Attaches a page-borrowed verification token to the replay request.
 *
 * Query and JSON body placements keep their historical defaults; header
 * placement requires an explicit, non-reserved header name.
 */
export function applyTurnstileTokenToRequest(input: {
  fetchUrl: string
  fetchOptions: RequestInit
  token: string
  placement?: TurnstileTokenPlacement
  paramName?: string
}): TurnstileTokenRequestAttachment {
  const paramName =
    typeof input.paramName === "string" && input.paramName.trim()
      ? input.paramName.trim()
      : input.placement === "header"
        ? ""
        : TURNSTILE_DEFAULT_QUERY_PARAM_NAME

  if (input.placement === "header") {
    if (!isValidTurnstileTokenHeaderName(paramName))
      throw new Error("Invalid Turnstile token header name")
    const headers = new Headers(input.fetchOptions.headers)
    headers.set(paramName, input.token)
    return {
      fetchUrl: input.fetchUrl,
      fetchOptions: {
        ...input.fetchOptions,
        headers: Object.fromEntries(headers.entries()),
      },
    }
  }

  if (input.placement === "json-body") {
    const body =
      input.fetchOptions.body === undefined
        ? {}
        : JSON.parse(String(input.fetchOptions.body))
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("Turnstile JSON body must be an object")
    }
    const headers = new Headers(input.fetchOptions.headers)
    headers.set("Content-Type", "application/json")
    return {
      fetchUrl: input.fetchUrl,
      fetchOptions: {
        ...input.fetchOptions,
        headers: Object.fromEntries(headers.entries()),
        body: JSON.stringify({ ...body, [paramName]: input.token }),
      },
    }
  }

  return {
    fetchUrl: appendQueryParam(input.fetchUrl, paramName, input.token),
    fetchOptions: input.fetchOptions,
  }
}
