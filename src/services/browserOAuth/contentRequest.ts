import { BROWSER_LOGIN_FAILURE_REASONS } from "~/constants/browserLogin"
import {
  BROWSER_OAUTH_REQUEST_FAILURE_REASONS,
  type BrowserOAuthRequestFailureReason,
} from "~/constants/browserOAuth"
import {
  fetchSameOriginSession,
  InvalidBrowserSessionEndpointError,
} from "~/services/apiTransport/browserSessionRequest"
import { BrowserLoginResponseError } from "~/services/browserLogin/contentResponse"
import { isProtectionResponse } from "~/services/protectionBypass/response"

const BROWSER_OAUTH_REQUEST_TIMEOUT_MS = 15_000
const NON_MUTATING_OAUTH_METHODS = new Set(["GET", "HEAD"])

export class BrowserOAuthRequestError extends Error {
  constructor(
    readonly reason: BrowserOAuthRequestFailureReason,
    /** Present only when an actual HTTP response was received. */
    readonly responseStatus?: number,
  ) {
    super(reason)
  }

  /** A lost or unusable mutation response cannot establish that the request failed. */
  static fromMutationRisk(
    mutationRisk: boolean,
    responseStatus?: number,
  ): BrowserOAuthRequestError {
    return new BrowserOAuthRequestError(
      mutationRisk
        ? BROWSER_OAUTH_REQUEST_FAILURE_REASONS.Uncertain
        : BROWSER_OAUTH_REQUEST_FAILURE_REASONS.RequestFailed,
      responseStatus,
    )
  }
}

type BrowserOAuthContentReply = (response: unknown) => void

/** Safe failure details shared by content replies and request diagnostics. */
export function getBrowserOAuthContentFailure(error: unknown) {
  if (error instanceof BrowserLoginResponseError) {
    return {
      success: false as const,
      reason: error.reason,
      ...(error.mutationRisk ? { mutationRisk: true } : {}),
    }
  }
  return {
    success: false as const,
    reason:
      error instanceof BrowserOAuthRequestError
        ? error.reason
        : BROWSER_OAUTH_REQUEST_FAILURE_REASONS.RequestFailed,
  }
}

/** Settles one asynchronous content action without exposing upstream payloads. */
export function runBrowserOAuthContentAction(
  reply: BrowserOAuthContentReply,
  work: () => Promise<Record<string, unknown>>,
): true {
  void work()
    .then(reply)
    .catch((error: unknown) => reply(getBrowserOAuthContentFailure(error)))
  return true
}

/**
 * Runs a bounded same-origin request from an OAuth content action. A lost
 * mutation response is uncertain because the server may already have applied it.
 */
export async function fetchBrowserOAuthRequest(
  path: string,
  init: RequestInit = {},
  options: { mutationRisk?: boolean } = {},
): Promise<Response> {
  const { origin } = location
  const mutationRisk =
    options.mutationRisk ??
    !NON_MUTATING_OAUTH_METHODS.has((init.method ?? "GET").toUpperCase())
  let response: Response
  let challenged: boolean
  try {
    response = await fetchSameOriginSession(origin, path, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(BROWSER_OAUTH_REQUEST_TIMEOUT_MS),
    })
    // Inspect a clone so callers retain their response status and readable body.
    challenged =
      isProtectionResponse(undefined, response.headers) ||
      isProtectionResponse(await response.clone().text(), response.headers)
  } catch (error) {
    if (error instanceof InvalidBrowserSessionEndpointError)
      throw new BrowserOAuthRequestError(
        BROWSER_OAUTH_REQUEST_FAILURE_REASONS.RequestFailed,
      )
    throw BrowserOAuthRequestError.fromMutationRisk(mutationRisk)
  }
  if (challenged) {
    throw new BrowserLoginResponseError(
      BROWSER_LOGIN_FAILURE_REASONS.VerificationRequired,
      mutationRisk,
    )
  }
  return response
}
