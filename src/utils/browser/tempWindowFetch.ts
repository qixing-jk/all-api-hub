import { RuntimeActionIds } from "~/constants/runtimeActions"
import {
  API_ERROR_CODES,
  ApiError,
  isTempWindowUnsupportedErrorCode,
  type ApiErrorCode,
} from "~/services/apiTransport/errors"
import {
  inspectRemoteFetchLifecycleEvidence,
  isReplaySafeRemoteFetch,
  observeRemoteFetchLifecycle,
  type RemoteFetchLifecycleAssessment,
} from "~/services/apiTransport/remoteLifecycle"
import {
  extractDataFromApiResponseBody,
  isClassifiedProtectionResponseError,
  isReadScriptChallengeError,
  isReplaySafeDirectHtmlResponseError,
} from "~/services/apiTransport/response"
import type { TempContextTaskLocalHooks } from "~/services/browsingContext/tempPage/contracts"
import {
  COOKIE_INTERCEPTOR_PERMISSIONS,
  hasCookieInterceptorPermissions,
} from "~/services/permissions/permissionManager"
import type { TempWindowFallbackPreferences } from "~/services/preferences/tempWindowFallbackPreferences"
import {
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  TEMP_CONTEXT_TASK_KINDS,
  type ProtectionBypassExecuteRequest,
  type TempContextTask,
  type TempContextTaskResult,
  type TempWindowNewApiSessionReadParams,
} from "~/services/protectionBypass/contracts"
import { isAutomaticProtectionBypassEnabled } from "~/services/protectionBypass/policy"
import { AuthTypeEnum } from "~/types"
import {
  TEMP_WINDOW_HEALTH_STATUS_CODES,
  type TempWindowHealthStatusCode,
} from "~/types/tempWindow"
import {
  TEMP_WINDOW_RESPONSE_TYPES,
  type TempWindowCheckinPageAction,
  type TempWindowCheckinPageActionParams,
  type TempWindowFallbackAllowlist,
  type TempWindowFallbackContext,
  type TempWindowFetch,
  type TempWindowFetchParams,
  type TempWindowRenderedTitleParams,
  type TempWindowRenderedTitleResponse,
  type TempWindowTurnstileFetch,
  type TempWindowTurnstileFetchParams,
} from "~/types/tempWindowFetch"
import { isProtectionBypassFirefoxEnv } from "~/utils/browser/protectionBypass"
import { normalizeRequestInitForMessage } from "~/utils/browser/requestInitMessage"
import {
  isMessageReceiverUnavailableError,
  sendRuntimeMessage,
} from "~/utils/browser/runtimeMessages"
import { safeRandomUUID } from "~/utils/core/identifier"
import { createLogger } from "~/utils/core/logger"
import { isHttpUrl } from "~/utils/core/urlParsing"

/**
 * Unified logger scoped to temp window fetch helpers and fallback behavior.
 */
const logger = createLogger("TempWindowFetch")
const TEMP_WINDOW_POLICY_BLOCK_CODES = new Set<ApiErrorCode>([
  API_ERROR_CODES.TEMP_WINDOW_DISABLED,
  API_ERROR_CODES.TEMP_WINDOW_PERMISSION_REQUIRED,
  API_ERROR_CODES.TEMP_WINDOW_POLICY_CONTEXT_INVALID,
])

/** A policy or platform restriction prevented the requested page from opening. */
export function isTempWindowUnavailableCode(code?: ApiErrorCode): boolean {
  return (
    !!code &&
    (TEMP_WINDOW_POLICY_BLOCK_CODES.has(code) ||
      isTempWindowUnsupportedErrorCode(code))
  )
}

/** Recognizes remote failures that structurally prove fetch was never reached. */
function hasAffirmativeTempWindowPreDispatchEvidence(
  response: TempWindowFetch,
  lifecycleAssessment: RemoteFetchLifecycleAssessment,
): boolean {
  if (response.success !== false) return false
  if (lifecycleAssessment.affirmativePreDispatch) return true
  if (lifecycleAssessment.hasTransportLifecycle) return false

  return isTempWindowUnavailableCode(response.code)
}

/** Copies the controlled temp-window response fields from an unknown boundary. */
function snapshotTempWindowFetchResponse(value: unknown): TempWindowFetch {
  if (!value || typeof value !== "object") {
    throw new TypeError("Invalid temp-window fetch response")
  }
  const response = value as TempWindowFetch
  return {
    success: response.success,
    status: response.status,
    code: response.code,
    localError: response.localError,
    headers: response.headers,
    data: response.data,
    error: response.error,
  }
}

interface BackgroundProtectionBypassExecutor {
  execute<TTask extends TempContextTask>(
    request: ProtectionBypassExecuteRequest<TTask>,
    localHooks?: TempContextTaskLocalHooks,
  ): Promise<TempContextTaskResult<TTask>>
}

let backgroundProtectionBypassExecutor:
  BackgroundProtectionBypassExecutor | undefined

/** Installs the local coordinator before the background begins handling events. */
export function registerBackgroundProtectionBypassExecutor(
  executor: BackgroundProtectionBypassExecutor,
): () => void {
  backgroundProtectionBypassExecutor = executor
  return () => {
    if (backgroundProtectionBypassExecutor === executor) {
      backgroundProtectionBypassExecutor = undefined
    }
  }
}

/** Sends one canonical protected-task envelope through the active context. */
export async function executeProtectionBypassTask<
  TTask extends TempContextTask,
>(
  request: ProtectionBypassExecuteRequest<TTask>,
  localHooks?: TempContextTaskLocalHooks,
): Promise<TempContextTaskResult<TTask>> {
  // Shared Firefox chunks can carry another entrypoint's build-time value.
  const executor = backgroundProtectionBypassExecutor
  if (executor) {
    return localHooks
      ? await executor.execute(request, localHooks)
      : await executor.execute(request)
  }
  if (localHooks?.beforeNativePageAction)
    throw new Error("Native mutation guards require background execution")
  if (
    localHooks?.beforeFetchDispatch ||
    localHooks?.withFetchDispatch ||
    localHooks?.boundCheckIn
  )
    throw new Error("Browser fetch guards require background execution")
  return await sendRuntimeMessage({
    action: RuntimeActionIds.ProtectionBypassExecuteTask,
    ...request,
  })
}

/**
 * Type guard to validate the shape of a temp window rendered title response.
 */
function isTempWindowRenderedTitleResponse(
  value: unknown,
): value is TempWindowRenderedTitleResponse {
  if (!value || typeof value !== "object") return false
  const record = value as Record<string, unknown>

  if (typeof record.success !== "boolean") return false
  if (record.title !== undefined && typeof record.title !== "string")
    return false
  if (record.error !== undefined && typeof record.error !== "string")
    return false

  return true
}

/**
 * Checks whether the temp window fetch flow can be used in the current browser.
 * Firefox requires cookie interceptor permissions; other browsers always allow.
 */
export async function canUseTempWindowFetch() {
  if (isProtectionBypassFirefoxEnv()) {
    return await hasCookieInterceptorPermissions()
  } else {
    return true
  }
}

type TempWindowFallbackBlockedReason =
  | "master_disabled"
  | "automatic_account_refresh_disabled"
  | "permission_required"

type TempWindowFallbackBlockStatus =
  | {
      kind: "available"
      code: null
      reason: null
    }
  | {
      kind: "blocked"
      code: TempWindowHealthStatusCode
      reason: TempWindowFallbackBlockedReason
    }

/**
 * Evaluates the known automatic account-refresh fallback, used by its health reminder.
 */
export async function getTempWindowFallbackBlockStatus(params: {
  preferences: TempWindowFallbackPreferences
}): Promise<TempWindowFallbackBlockStatus> {
  const { preferences } = params
  const policy = {
    automaticMasterEnabled: preferences.enabled,
    automaticFeatureBypass: preferences.automaticFeatureBypass,
  }
  if (!policy.automaticMasterEnabled) {
    return {
      kind: "blocked",
      code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
      reason: "master_disabled",
    }
  }
  if (
    !isAutomaticProtectionBypassEnabled(
      policy,
      PROTECTION_BYPASS_AUTOMATIC_FEATURES.AccountRefresh,
    )
  ) {
    return {
      kind: "blocked",
      code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
      reason: "automatic_account_refresh_disabled",
    }
  }

  if (!(await canUseTempWindowFetch())) {
    return {
      kind: "blocked",
      code: TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED,
      reason: "permission_required",
    }
  }

  return {
    kind: "available",
    code: null,
    reason: null,
  }
}

/**
 * Performs a network request via the background "temp window" channel.
 * - In background context: delegates to a handler that executes the request.
 * - In other contexts: sends a runtime message to the background to perform it.
 * @param params Request configuration forwarded to the temp window handler.
 */
export async function tempWindowFetch(
  params: TempWindowFetchParams,
  localHooks?: TempContextTaskLocalHooks,
): Promise<TempWindowFetch> {
  const payload: TempWindowFetchParams = {
    ...params,
    ...(params.fetchOptions
      ? { fetchOptions: normalizeRequestInitForMessage(params.fetchOptions) }
      : {}),
  }
  const {
    protectionBypassExecution: execution,
    tempWindowRequestSource: _ignoredSource,
    ...taskParams
  } = payload
  if (
    payload.tempContextTaskKind === TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch
  ) {
    return await executeProtectionBypassTask(
      {
        execution,
        task: {
          kind: TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch,
          params: taskParams,
        },
      },
      localHooks,
    )
  }
  if (
    payload.tempContextTaskKind === TEMP_CONTEXT_TASK_KINDS.ProfileIsolatedFetch
  ) {
    return await executeProtectionBypassTask(
      {
        execution,
        task: {
          kind: TEMP_CONTEXT_TASK_KINDS.ProfileIsolatedFetch,
          params: taskParams,
        },
      },
      localHooks,
    )
  }
  return await executeProtectionBypassTask(
    {
      execution,
      task: {
        kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
        params: taskParams,
      },
    },
    localHooks,
  )
}

/** Executes the closed New API cookie-session read through the Coordinator. */
export async function tempWindowNewApiSessionRead(
  params: TempWindowNewApiSessionReadParams,
): Promise<TempWindowFetch> {
  const {
    protectionBypassExecution: execution,
    tempWindowRequestSource: _ignoredSource,
    ...taskParams
  } = params
  return await executeProtectionBypassTask({
    execution,
    task: {
      kind: TEMP_CONTEXT_TASK_KINDS.NewApiSessionRead,
      params: taskParams,
    },
  })
}

/**
 * Performs a Turnstile-assisted network request via the background "temp window" channel.
 */
export async function tempWindowTurnstileFetch(
  params: TempWindowTurnstileFetchParams,
  localHooks?: TempContextTaskLocalHooks,
): Promise<TempWindowTurnstileFetch> {
  const payload: TempWindowTurnstileFetchParams = {
    ...params,
    ...(params.fetchOptions
      ? { fetchOptions: normalizeRequestInitForMessage(params.fetchOptions) }
      : {}),
  }
  const {
    protectionBypassExecution: execution,
    tempWindowRequestSource: _ignoredSource,
    ...taskParams
  } = payload
  return await executeProtectionBypassTask(
    {
      execution,
      task: {
        kind: TEMP_CONTEXT_TASK_KINDS.TurnstileFetch,
        params: taskParams,
      },
    },
    localHooks,
  )
}

/**
 * Triggers the site page's native check-in action in a temporary browser context.
 * @param params Native page action trigger configuration forwarded to the background handler.
 */
export async function tempWindowTriggerCheckinPageAction(
  params: TempWindowCheckinPageActionParams,
  localHooks?: TempContextTaskLocalHooks,
): Promise<TempWindowCheckinPageAction> {
  const {
    protectionBypassExecution: execution,
    tempWindowRequestSource: _ignoredSource,
    ...taskParams
  } = params
  return await executeProtectionBypassTask(
    {
      execution,
      task: {
        kind: TEMP_CONTEXT_TASK_KINDS.NativePageAction,
        params: taskParams,
      },
    },
    localHooks,
  )
}

/**
 * Reads the rendered document.title via the temp window flow.
 */
export async function tempWindowGetRenderedTitle(
  params: TempWindowRenderedTitleParams,
): Promise<TempWindowRenderedTitleResponse> {
  const {
    protectionBypassExecution: execution,
    tempWindowRequestSource: _ignoredSource,
    ...taskParams
  } = params
  const response = await executeProtectionBypassTask({
    execution,
    task: { kind: TEMP_CONTEXT_TASK_KINDS.RenderedTitle, params: taskParams },
  })
  return isTempWindowRenderedTitleResponse(response)
    ? response
    : { success: false, error: "Invalid tempWindowGetRenderedTitle response" }
}

const TEMP_WINDOW_FALLBACK_STATUS = new Set([403])
const TEMP_WINDOW_FALLBACK_CODES = new Set<ApiErrorCode>([
  API_ERROR_CODES.HTTP_403,
  API_ERROR_CODES.CONTENT_TYPE_MISMATCH,
  API_ERROR_CODES.ROBOT_CHALLENGE,
])

/**
 * Determines whether a given error matches the status codes or error codes that should trigger temp window fallback.
 * @param error The error thrown by the primary request, which may contain a `statusCode` and/or `code` property.
 * @param error.statusCode Optional HTTP status code from the failed request, if available.
 * @param error.code Optional API error code from the failed request, if available.
 * @param allowlist Optional allowlist of status codes and error codes that should trigger temp window fallback. When omitted, defaults to HTTP 403 and `CONTENT_TYPE_MISMATCH` (plus `HTTP_403`) allowlisting. When provided, it fully overrides defaults: omitted fields (e.g. `statusCodes` or `codes`) are treated as empty lists.
 */
export function matchesTempWindowFallbackAllowlist(
  error: { statusCode?: number; code?: ApiErrorCode },
  allowlist?: TempWindowFallbackAllowlist,
): boolean {
  const statusAllowlist = allowlist
    ? new Set(allowlist.statusCodes ?? [])
    : TEMP_WINDOW_FALLBACK_STATUS
  const codeAllowlist = allowlist
    ? new Set(allowlist.codes ?? [])
    : TEMP_WINDOW_FALLBACK_CODES

  const hasCodeFallback = !!error.code && codeAllowlist.has(error.code)
  const hasStatusFallback =
    !!error.statusCode && statusAllowlist.has(error.statusCode)

  return hasCodeFallback || hasStatusFallback
}

/**
 * Matches the default 401 fallback for cookie-auth requests that can replay a
 * stored account cookie. Explicit request allowlists are handled separately.
 */
function isCookieAuthUnauthorizedFallback(
  error: ApiError,
  context: TempWindowFallbackContext,
): boolean {
  if (context.authType !== AuthTypeEnum.Cookie) return false
  if (!context.cookieAuthSessionCookie?.trim()) return false

  return error.statusCode === 401 || error.code === API_ERROR_CODES.HTTP_401
}

/**
 * Mutates an {@link ApiError} to preserve its original code and attach a more
 * specific failure reason.
 *
 * This is used when temp-window fallback would have been applicable, but is
 * blocked by user configuration or insufficient permissions.
 */
function tagTempWindowFallbackBlocked(
  error: ApiError,
  code: ApiErrorCode,
): void {
  if (!error.originalCode) {
    error.originalCode = error.code
  }
  error.code = code
}

/**
 * Logs why temp-window fallback is skipped; errors inside logger are ignored.
 * @param message Human-friendly skip reason.
 * @param context Request context for diagnostics.
 * @param extra Optional extra metadata.
 */
function logSkipTempWindowFallback(
  message: string,
  context: TempWindowFallbackContext,
  extra?: Record<string, unknown>,
): void {
  try {
    logger.debug("Temp window fallback skipped", {
      reason: message,
      endpoint: context.endpoint,
      url: context.url,
      baseUrl: context.baseUrl,
      responseType: context.responseType,
      onlyData: context.onlyData,
      authType: context.authType,
      ...(extra && Object.keys(extra).length > 0 ? { extra } : null),
    })
  } catch {
    // ignore logging errors
  }
}

/**
 * Tries a primary API request and transparently falls back to the temp-window flow when needed.
 * @param context Metadata describing the request and fallback behavior.
 * @param primaryRequest Function executing the original request.
 */
export async function executeWithTempWindowFallback<TResult>(
  context: TempWindowFallbackContext,
  primaryRequest: () => Promise<TResult>,
  mapTempWindowResponse?: (
    response: TempWindowFetch,
  ) => TResult | Promise<TResult>,
): Promise<TResult> {
  if (context.forceTempWindow) {
    return await fetchViaTempWindow<TResult>(context, mapTempWindowResponse)
  }

  try {
    return await primaryRequest()
  } catch (primaryError) {
    const replaySafe = isReplaySafeRemoteFetch(
      context.fetchOptions,
      context.operationSemantics,
    )
    const browserFallback = isClassifiedProtectionResponseError(primaryError)
      ? context.browserSessionFallback
      : undefined
    const beforeMutationReplay = replaySafe
      ? undefined
      : browserFallback?.beforeMutationReplay
    if (
      !replaySafe &&
      !beforeMutationReplay &&
      !isReplaySafeDirectHtmlResponseError(primaryError)
    ) {
      throw primaryError
    }
    if (!(primaryError instanceof ApiError)) {
      logSkipTempWindowFallback(
        "Error is not an ApiError instance; treating as normal network/other error.",
        context,
        { error: primaryError },
      )
      throw primaryError
    }
    if (!(await shouldUseTempWindowFallback(primaryError, context))) {
      throw primaryError
    }

    try {
      const beforeDispatch = context.beforeDispatch
      return await fetchViaTempWindow<TResult>(
        browserFallback && (replaySafe || beforeMutationReplay)
          ? {
              ...context,
              beforeDispatch: beforeMutationReplay
                ? async () => {
                    await beforeDispatch?.()
                    await beforeMutationReplay()
                  }
                : beforeDispatch,
              fetchOptions: {
                ...context.fetchOptions,
                credentials: "include",
                redirect: "error",
                useNativeSessionCookies: true,
              },
            }
          : context,
        mapTempWindowResponse,
        primaryError,
      )
    } catch (fallbackError) {
      if (
        fallbackError instanceof ApiError &&
        fallbackError.code &&
        TEMP_WINDOW_POLICY_BLOCK_CODES.has(fallbackError.code)
      ) {
        tagTempWindowFallbackBlocked(primaryError, fallbackError.code)
        throw primaryError
      }
      throw fallbackError
    }
  }
}

/**
 * Determines whether the temp-window fallback should be invoked for a failed request.
 * @param error Error thrown by the primary request.
 * @param context Network context describing endpoint, URL, and fetch options.
 */
async function shouldUseTempWindowFallback(
  error: ApiError,
  context: TempWindowFallbackContext,
): Promise<boolean> {
  if (error.statusCode === 429) {
    logSkipTempWindowFallback(
      "Site rate limited the request; skipping automatic replay.",
      context,
    )
    return false
  }

  if (error.code === API_ERROR_CODES.BUSINESS_ERROR) {
    logSkipTempWindowFallback(
      "Error is a backend business error; temp window fallback cannot recover it.",
      context,
      {
        statusCode: error.statusCode,
        code: error.code,
      },
    )
    return false
  }

  if (
    context.tempWindowFallback?.scriptChallengeReadOnly &&
    !isReadScriptChallengeError(error)
  )
    return false

  const matchesAllowlist = matchesTempWindowFallbackAllowlist(
    error,
    context.tempWindowFallback,
  )
  const isReplaySafeDirectHtml = isReplaySafeDirectHtmlResponseError(error)
  const matchesDefaultCookieAuthFallback =
    typeof context.tempWindowFallback === "undefined" &&
    isCookieAuthUnauthorizedFallback(error, context)

  if (
    !matchesAllowlist &&
    !matchesDefaultCookieAuthFallback &&
    !isReplaySafeDirectHtml
  ) {
    logSkipTempWindowFallback(
      "Error does not match any temp window fallback codes or statuses.",
      context,
      {
        statusCode: error.statusCode,
        code: error.code ?? null,
        allowlist: context.tempWindowFallback ?? null,
      },
    )
    return false
  }

  if (!isHttpUrl(context.baseUrl)) {
    logSkipTempWindowFallback(
      "Base URL is not HTTP/HTTPS; temp window fallback only supports http(s).",
      context,
      {
        baseUrl: context.baseUrl,
      },
    )
    return false
  }

  if (!context.fetchOptions) {
    logSkipTempWindowFallback(
      "Missing fetch options; cannot safely re-issue request via temp window.",
      context,
    )
    return false
  }

  if (!(await canUseTempWindowFetch())) {
    tagTempWindowFallbackBlocked(
      error,
      API_ERROR_CODES.TEMP_WINDOW_PERMISSION_REQUIRED,
    )
    logSkipTempWindowFallback(
      "Cookie interceptor permissions not granted; skipping temp window fallback.",
      context,
      {
        permissions: COOKIE_INTERCEPTOR_PERMISSIONS,
      },
    )
    return false
  }

  return true
}

/**
 * Issues the network request via the temp-window channel once fallback is approved.
 * @param context Context describing the original request configuration.
 */
async function fetchViaTempWindow<TResult>(
  context: TempWindowFallbackContext,
  mapResponse?: (response: TempWindowFetch) => TResult | Promise<TResult>,
  primaryError?: ApiError,
): Promise<TResult> {
  const { fetchOptions, responseType } = context

  if (!fetchOptions) {
    throw new ApiError(
      "Temp window fetch fallback is not supported for current request",
      undefined,
      context.endpoint,
    )
  }

  const requestId = safeRandomUUID()
  // Apply the operation's trusted deployment and profile only to the page
  // request. They do not force a page or change the reason for the retry.
  const binding = context.firefoxCookieBinding
  const siteType = binding?.siteType ?? context.siteType
  const payload: TempWindowFetchParams = {
    ...(siteType ? { siteType } : {}),
    originUrl: context.baseUrl,
    fetchUrl: context.url,
    fetchOptions,
    requestId,
    responseType,
    tempWindowRequestSource: context.tempWindowRequestSource,
    protectionBypassExecution: context.protectionBypassExecution,
    // Forcing a page request (for example, AnyRouter check-in) does not
    // imply browser-profile isolation. Preserve isolation only when requested.
    tempContextTaskKind:
      context.useIncognito === true || Boolean(context.cookieStoreId)
        ? TEMP_CONTEXT_TASK_KINDS.ProfileIsolatedFetch
        : context.forceTempWindow
          ? TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch
          : TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
    ...(primaryError
      ? {
          fallbackDiagnostic: {
            statusCode: primaryError.statusCode,
            code: primaryError.code,
          },
        }
      : {}),
    ...(isReadScriptChallengeError(primaryError)
      ? { scriptChallengeRead: true }
      : {}),
    accountId: context.accountId,
    authType: context.authType,
    cookieAuthSessionCookie:
      binding?.cookieHeader ?? context.cookieAuthSessionCookie,
    useIncognito: binding?.incognito ?? context.useIncognito,
    cookieStoreId: binding?.storeId ?? context.cookieStoreId,
  }

  // Only guards the background can reconstruct may cross the message boundary.
  const replaySafe = isReplaySafeRemoteFetch(
    fetchOptions,
    context.operationSemantics,
  )
  const guard = context.beforeDispatch
  const remoteRead =
    !backgroundProtectionBypassExecutor && replaySafe
      ? context.savedRead
      : undefined
  const remoteRepair =
    !backgroundProtectionBypassExecutor && !replaySafe
      ? context.repairHandoff
      : undefined
  if (guard && (remoteRead || remoteRepair)) {
    if (remoteRead)
      payload.savedReadFingerprint = await remoteRead.fingerprint(requestId)
    if (remoteRepair) {
      const handoff = await remoteRepair(requestId)
      payload.repairFingerprint = handoff.repairFingerprint
      payload.repairRequirementKey = handoff.repairRequirementKey
    }
    await guard()
  }
  context.beforeHandoff?.()

  logger.debug("Using temp window fetch fallback", {
    endpoint: context.endpoint,
    url: context.url,
  })

  const lifecycle = context.transportLifecycleObserver
    ? observeRemoteFetchLifecycle(requestId, context.transportLifecycleObserver)
    : null
  const abortSignal = fetchOptions.signal
  let hasAffirmativePreDispatchEvidence = false
  const disposeLifecycle = () => lifecycle?.dispose()
  const disposeAfterAbort = () => {
    if (!replaySafe && !hasAffirmativePreDispatchEvidence) {
      lifecycle?.markPossiblyDispatched()
    }
    disposeLifecycle()
  }
  abortSignal?.addEventListener("abort", disposeAfterAbort, { once: true })
  let response: TempWindowFetch
  let guardRejected: { error: unknown } | undefined
  const localHooks =
    guard && !remoteRead && !remoteRepair
      ? {
          beforeFetchDispatch: async () => {
            try {
              await guard()
            } catch (error) {
              guardRejected = { error }
              throw error
            }
          },
        }
      : undefined
  try {
    let remoteResponse: unknown
    try {
      const result = await tempWindowFetch(payload, localHooks)
      if (remoteRead && result?.savedReadSuperseded === true)
        remoteRead.supersede()
      remoteResponse = result
    } catch (error) {
      if (guardRejected) throw guardRejected.error
      if (!replaySafe && !isMessageReceiverUnavailableError(error)) {
        lifecycle?.markPossiblyDispatched()
      }
      throw error
    }
    if (guardRejected) throw guardRejected.error
    try {
      const lifecycleAssessment = lifecycle
        ? lifecycle.applyResultEvidence(remoteResponse)
        : inspectRemoteFetchLifecycleEvidence(remoteResponse)
      hasAffirmativePreDispatchEvidence =
        lifecycleAssessment.affirmativePreDispatch
      response = snapshotTempWindowFetchResponse(remoteResponse)
      if (
        !replaySafe &&
        !hasAffirmativeTempWindowPreDispatchEvidence(
          response,
          lifecycleAssessment,
        )
      ) {
        lifecycle?.markPossiblyDispatched()
      }
    } catch (error) {
      if (!replaySafe && !hasAffirmativePreDispatchEvidence) {
        lifecycle?.markPossiblyDispatched()
      }
      throw error
    }
  } finally {
    abortSignal?.removeEventListener("abort", disposeAfterAbort)
    disposeLifecycle()
  }

  logger.debug("Temp window fetch response received", {
    endpoint: context.endpoint,
    url: context.url,
    success: response.success,
    status: response.status,
  })

  if (mapResponse) {
    return await mapResponse(response)
  }

  if (!response.success) {
    throw new ApiError(
      response.error || "Temp window fetch failed",
      response.localError?.statusCode ?? response.status,
      context.endpoint,
      response.code,
      response.localError?.upstreamCode,
    )
  }

  const responseBody = response.data

  if (responseType === TEMP_WINDOW_RESPONSE_TYPES.Json) {
    if (context.onlyData) {
      return extractDataFromApiResponseBody<TResult>(
        responseBody,
        context.endpoint,
      )
    }
    return responseBody as TResult
  }

  return responseBody as TResult
}
