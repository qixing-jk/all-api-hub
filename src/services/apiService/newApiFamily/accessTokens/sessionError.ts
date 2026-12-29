import { decodeNewApiResponseError } from "~/services/apiService/newApiFamily/responseError"
import {
  API_ERROR_CODES,
  ApiError,
  hasUnattributedMessage,
  isAuthenticationRequiredError,
} from "~/services/apiTransport/errors"
import type { ApiResponseErrorDecoder } from "~/services/apiTransport/type"
import { isMessageReceiverUnavailableError } from "~/utils/browser/runtimeMessages"
import { getErrorMessage } from "~/utils/core/error"

import {
  NEW_API_TOKEN_CREATION_ERRORS,
  NEW_API_TOKEN_VERIFICATION_ERRORS,
} from "./protocol"

/**
 * A standalone HTTP message can come from a gateway. Only a provider
 * envelope can authorize automatic recovery of the dashboard session.
 */
export const decodeTokenSessionError: ApiResponseErrorDecoder = (
  response,
  context,
) => {
  const decoded = decodeNewApiResponseError(response, context)
  return response.status === 401 && decoded?.kind === "http"
    ? { ...decoded, unattributedMessage: true }
    : decoded
}

/** Recognize protection responses from both the transport and the provider. */
export function isTokenSessionChallenge(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.code === API_ERROR_CODES.ROBOT_CHALLENGE ||
      error.upstreamCode === API_ERROR_CODES.ROBOT_CHALLENGE)
  )
}

/** These errors require a different user action even when the HTTP status is 401. */
function hasSpecificRejection(error: ApiError) {
  return [
    API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    API_ERROR_CODES.ROBOT_CHALLENGE,
    API_ERROR_CODES.REQUEST_PROOF_INVALID,
    NEW_API_TOKEN_CREATION_ERRORS.LIMIT,
    NEW_API_TOKEN_VERIFICATION_ERRORS.LOCKED,
    NEW_API_TOKEN_VERIFICATION_ERRORS.OAUTH_ACCOUNT_MISMATCH,
  ].some((code) => code === error.upstreamCode || code === error.code)
}

const AUTH_UNAUTHORIZED = "AUTH_UNAUTHORIZED"

/** Keep status echoes with gateway failures even when the JSON includes a message. */
export function classifyTokenSessionFailure(error: unknown) {
  if (
    !(error instanceof ApiError) ||
    error.statusCode !== 401 ||
    hasSpecificRejection(error)
  )
    return
  if (
    error.upstreamCode === String(error.statusCode) ||
    (!error.upstreamCode && hasUnattributedMessage(error))
  )
    return "unconfirmed"
  // New API can omit message while still returning its attributable code.
  if (error.upstreamCode === AUTH_UNAUTHORIZED) return "rejected"
  if (isAuthenticationRequiredError(error)) return "rejected"
}

/** Only an attributable rejection of the session permits automatic recovery. */
export function isTokenSessionRejected(error: unknown) {
  return classifyTokenSessionFailure(error) === "rejected"
}

/** A 401 echo from a gateway does not establish whether issuance was accepted. */
export function isTokenSessionUnconfirmed(error: unknown) {
  return classifyTokenSessionFailure(error) === "unconfirmed"
}

/**
 * The old document can report an interrupted fetch or leave sendMessage
 * without a reply. Only read-only setup before OAuth state may recover.
 */
export function isTokenTabReadInterrupted(error: unknown) {
  return (
    error instanceof ApiError &&
    error.statusCode === undefined &&
    !error.upstreamCode &&
    (error.code === API_ERROR_CODES.TAB_READ_INTERRUPTED ||
      (!error.code && error.message === "Current-tab content fetch failed"))
  )
}

/** A tab reload can remove the receiver or close a pending response channel. */
export function isTokenTabDisconnected(error: unknown) {
  return (
    (!(error instanceof ApiError) || error.statusCode === undefined) &&
    (isMessageReceiverUnavailableError(error) ||
      /(?:message port closed|message channel closed) before a response was received|SITE_TAB_ORIGIN_CHANGED|No tab with id/iu.test(
        getErrorMessage(error),
      ))
  )
}

export const NEW_API_TOKEN_SESSION_ERRORS = {
  IDENTITY_MISMATCH: "ACCOUNT_IDENTITY_MISMATCH",
  UNSUPPORTED: "SCOPED_TOKEN_UNSUPPORTED",
  LOGIN_REQUIRED: "SITE_LOGIN_REQUIRED",
  CHALLENGE: "SITE_CHALLENGE",
  UNAVAILABLE: "AUTH_SESSION_UNAVAILABLE",
  RELOAD_REQUIRED: "TAB_RELOAD_REQUIRED",
} as const

const contentErrorCodes = [
  NEW_API_TOKEN_SESSION_ERRORS.IDENTITY_MISMATCH,
  NEW_API_TOKEN_SESSION_ERRORS.UNSUPPORTED,
  NEW_API_TOKEN_SESSION_ERRORS.UNAVAILABLE,
  NEW_API_TOKEN_SESSION_ERRORS.LOGIN_REQUIRED,
  NEW_API_TOKEN_SESSION_ERRORS.CHALLENGE,
] as const

type TokenSessionContentErrorCode = (typeof contentErrorCodes)[number]
type TokenSessionErrorCode =
  | TokenSessionContentErrorCode
  | typeof NEW_API_TOKEN_SESSION_ERRORS.RELOAD_REQUIRED

/** Accept only the codes the content session handler is allowed to return. */
export function isTokenSessionContentErrorCode(
  code: unknown,
): code is TokenSessionContentErrorCode {
  return contentErrorCodes.some((known) => known === code)
}

/** A session failure with only the recovery data needed by the dialog. */
export class NewApiTokenSessionError extends Error {
  constructor(
    readonly code: TokenSessionErrorCode,
    readonly tabId?: number,
  ) {
    super(code)
    this.name = "NewApiTokenSessionError"
  }
}
