import type { TFunction } from "i18next"

import type { NewApiTokenVerification } from "~/services/apiService/newApiFamily/accessTokens/creation"
import {
  NEW_API_TOKEN_CREATION_ERRORS as CREATION_ERRORS,
  NEW_API_TOKEN_ENDPOINTS as ENDPOINTS,
  NEW_API_TOKEN_VERIFICATION_METHODS as METHODS,
  NEW_API_TOKEN_VERIFICATION_ERRORS as VERIFICATION_ERRORS,
} from "~/services/apiService/newApiFamily/accessTokens/protocol"
import {
  isTokenSessionChallenge,
  isTokenSessionRejected,
  isTokenTabDisconnected,
  NewApiTokenSessionError,
  NEW_API_TOKEN_SESSION_ERRORS as SESSION_ERRORS,
} from "~/services/apiService/newApiFamily/accessTokens/sessionError"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"

/** A challenge can interrupt a required reload before the site is ready. */
export type TokenConnectionFailure = {
  code: NewApiTokenSessionError["code"]
  tabId?: number
  reloadRequired: boolean
}

/** Successful list reads clear the warning while retaining a pending tab reload. */
export type TokenReviewConnection = Omit<TokenConnectionFailure, "code"> & {
  code?: TokenConnectionFailure["code"]
}

/** Match the post-challenge instructions to the retry action in the dialog. */
export function tokenChallengeMessage(
  t: TFunction<"accountDialog">,
  reloadRequired?: boolean,
) {
  return reloadRequired
    ? t("tokenCreation.connection.challengeReload", {
        action: t("tokenCreation.connection.reloadAndRetry"),
      })
    : t("tokenCreation.connection.challenge")
}

export const TOKEN_CREATION_FEEDBACK = {
  UNAVAILABLE: "unavailable",
  VALIDATION_FAILED: "validationFailed",
  UNCERTAIN: "uncertain",
  BUSY: "busy",
  FAILED: "failed",
  LOCKED: "locked",
  LIMIT: "limit",
  IDENTITY: "identity",
  SESSION: "session",
  UNCONFIRMED: "unconfirmed",
  CHALLENGE: "challenge",
  DISCONNECTED: "disconnected",
  RESTART: "restart",
  INVALID_PASSWORD: "invalidPassword",
  INVALID_CODE: "invalidCode",
  CANCELLED: "cancelled",
  TIMEOUT: "timeout",
} as const

export type TokenCreationError =
  (typeof TOKEN_CREATION_FEEDBACK)[keyof typeof TOKEN_CREATION_FEEDBACK]

export const connectionErrors = new Set<TokenCreationError>([
  TOKEN_CREATION_FEEDBACK.SESSION,
  TOKEN_CREATION_FEEDBACK.UNCONFIRMED,
  TOKEN_CREATION_FEEDBACK.CHALLENGE,
  TOKEN_CREATION_FEEDBACK.DISCONNECTED,
  TOKEN_CREATION_FEEDBACK.IDENTITY,
])
export const siteFallbackErrors = new Set<TokenCreationError>([
  TOKEN_CREATION_FEEDBACK.UNAVAILABLE,
  TOKEN_CREATION_FEEDBACK.FAILED,
  TOKEN_CREATION_FEEDBACK.LOCKED,
  TOKEN_CREATION_FEEDBACK.LIMIT,
  ...connectionErrors,
  TOKEN_CREATION_FEEDBACK.RESTART,
  TOKEN_CREATION_FEEDBACK.TIMEOUT,
])
export const secretErrors = new Set<TokenCreationError>([
  TOKEN_CREATION_FEEDBACK.FAILED,
  TOKEN_CREATION_FEEDBACK.INVALID_PASSWORD,
  TOKEN_CREATION_FEEDBACK.INVALID_CODE,
])
const nonCredentialRejections = new Set<string>([
  API_ERROR_CODES.ROBOT_CHALLENGE,
  API_ERROR_CODES.CONTENT_TYPE_MISMATCH,
  API_ERROR_CODES.JSON_PARSE_ERROR,
  API_ERROR_CODES.NETWORK_ERROR,
])

/** A protection, rate-limit, or transport error does not establish bad credentials. */
function isRejectedVerification(error: ApiError): boolean {
  const { endpoint, statusCode, code, upstreamCode, unattributedMessage } =
    error
  if (
    endpoint !== ENDPOINTS.VERIFY ||
    unattributedMessage ||
    statusCode === 401 ||
    statusCode === 408 ||
    statusCode === 429 ||
    (statusCode !== undefined && statusCode >= 500) ||
    (code && nonCredentialRejections.has(code)) ||
    (upstreamCode && nonCredentialRejections.has(upstreamCode))
  )
    return false
  return (
    statusCode === 400 ||
    statusCode === 403 ||
    statusCode === 422 ||
    code === API_ERROR_CODES.BUSINESS_ERROR
  )
}

/** Translate supported verification outcomes without surfacing raw site messages. */
export function classifyVerificationError(
  error: unknown,
  method: NewApiTokenVerification["method"],
): TokenCreationError {
  if (error instanceof NewApiTokenSessionError) {
    switch (error.code) {
      case SESSION_ERRORS.IDENTITY_MISMATCH:
        return TOKEN_CREATION_FEEDBACK.IDENTITY
      case SESSION_ERRORS.LOGIN_REQUIRED:
        return TOKEN_CREATION_FEEDBACK.SESSION
      case SESSION_ERRORS.CHALLENGE:
        return TOKEN_CREATION_FEEDBACK.CHALLENGE
      case SESSION_ERRORS.RELOAD_REQUIRED:
        return TOKEN_CREATION_FEEDBACK.DISCONNECTED
      default:
        return TOKEN_CREATION_FEEDBACK.UNCONFIRMED
    }
  }
  if (isTokenTabDisconnected(error)) return TOKEN_CREATION_FEEDBACK.DISCONNECTED
  if (error instanceof ApiError) {
    const code = error.upstreamCode ?? error.code
    if (code === VERIFICATION_ERRORS.LOCKED)
      return TOKEN_CREATION_FEEDBACK.LOCKED
    if (code === CREATION_ERRORS.LIMIT) return TOKEN_CREATION_FEEDBACK.LIMIT
    if (
      code === VERIFICATION_ERRORS.OAUTH_ACCOUNT_MISMATCH ||
      code === API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH
    )
      return TOKEN_CREATION_FEEDBACK.IDENTITY
    if (isTokenSessionChallenge(error)) return TOKEN_CREATION_FEEDBACK.CHALLENGE
    if (isTokenSessionRejected(error)) return TOKEN_CREATION_FEEDBACK.SESSION
    if (error.statusCode === 401) return TOKEN_CREATION_FEEDBACK.UNCONFIRMED
    if (isRejectedVerification(error)) {
      if (method === METHODS.PASSWORD)
        return TOKEN_CREATION_FEEDBACK.INVALID_PASSWORD
      if (method === METHODS.TWO_FACTOR)
        return TOKEN_CREATION_FEEDBACK.INVALID_CODE
    }
  } else if (error instanceof Error) {
    if (error.message === CREATION_ERRORS.BUSY)
      return TOKEN_CREATION_FEEDBACK.BUSY
    if (
      error.message === VERIFICATION_ERRORS.PASSKEY_CANCELLED ||
      error.message === VERIFICATION_ERRORS.OAUTH_CANCELLED
    )
      return TOKEN_CREATION_FEEDBACK.CANCELLED
    if (
      [
        VERIFICATION_ERRORS.OAUTH_CALLBACK_INVALID,
        VERIFICATION_ERRORS.OAUTH_CALLBACK_UNAVAILABLE,
        VERIFICATION_ERRORS.OAUTH_NAVIGATION_FAILED,
        VERIFICATION_ERRORS.OAUTH_TAB_UNAVAILABLE,
        VERIFICATION_ERRORS.OAUTH_STATE_INVALID,
      ].some((code) => code === error.message)
    )
      return TOKEN_CREATION_FEEDBACK.RESTART
    if (error.message === VERIFICATION_ERRORS.OAUTH_TIMEOUT)
      return TOKEN_CREATION_FEEDBACK.TIMEOUT
  }
  return TOKEN_CREATION_FEEDBACK.FAILED
}
