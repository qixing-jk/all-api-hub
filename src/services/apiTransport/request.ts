import { resolveDeploymentApiOrigin } from "~/constants/deploymentApiOrigins"
import { getRequestProtocol } from "~/services/apiAdapters/requestProtocol"
import { buildCompatUserIdHeaders } from "~/services/apiTransport/compatHeaders"
import { mapCompatibilityResponse } from "~/services/apiTransport/compatibilityResponse"
import { REQUEST_CONFIG } from "~/services/apiTransport/constant"
import {
  executeWithCurrentTabContentPreference,
  resolveCurrentTabFetchContext,
} from "~/services/apiTransport/currentTabTransport"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { HTTP_METHODS } from "~/services/apiTransport/httpMethods"
import { createMinIntervalLimiter } from "~/services/apiTransport/minIntervalLimiter"
import { isReplaySafeRemoteFetch } from "~/services/apiTransport/remoteLifecycle"
import { executePreparedRequest } from "~/services/apiTransport/requestExecution"
import {
  assertNotDirectProtectionResponse,
  assertNotProtectionResponse,
  DIRECT_HTML_CHALLENGE,
  extractDataFromApiResponseBody,
  isApiResponseBody,
  isClassifiedProtectionResponseError,
  isReplaySafeDirectHtmlResponseError,
} from "~/services/apiTransport/response"
import { withSafariNativeCookieSession } from "~/services/apiTransport/safariNativeCookie"
import type {
  ApiAuthTokenMode,
  ApiResponse,
  ApiTransportRequest,
  ApiTransportResponse,
  AuthConfig,
  FetchApiOptions,
} from "~/services/apiTransport/type"
import {
  API_AUTH_TOKEN_MODES,
  API_OPERATION_SEMANTICS,
  API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES,
  summarizeApiTransportFetchContext,
} from "~/services/apiTransport/type"
import { observePricingWire } from "~/services/modelPricing/audit/session"
import { AuthTypeEnum } from "~/types"
import {
  TEMP_WINDOW_RESPONSE_TYPES as RESPONSE_TYPES,
  type TempWindowFetch,
  type TempWindowResponseType,
} from "~/types/tempWindowFetch"
import {
  addAuthMethodHeader,
  addExtensionHeader,
  AUTH_MODE,
  COOKIE_AUTH_HEADER_NAME,
  COOKIE_SESSION_OVERRIDE_HEADER_NAME,
} from "~/utils/browser/cookieHelper"
import {
  normalizeHeaderInit,
  type DispatchBoundRequestInit,
} from "~/utils/browser/requestInitMessage"
import {
  executeWithTempWindowFallback,
  matchesTempWindowFallbackAllowlist,
} from "~/utils/browser/tempWindowFetch"
import { isTestMode } from "~/utils/core/environment"
import { createLogger } from "~/utils/core/logger"
import { joinUrl } from "~/utils/core/url"
import {
  normalizeUrlForOriginKey,
  tryParseHttpUrl,
  tryParseOrigin,
} from "~/utils/core/urlParsing"
import { t } from "~/utils/i18n/core"

export { notifyApiTransportObserver } from "~/services/apiTransport/requestExecution"

/** JSON is the default for both direct and temporary-page API reads. */
function resolveResponseType(options: FetchApiOptions) {
  return options.responseType ?? RESPONSE_TYPES.Json
}

type JsonFetchApiOptions = Omit<FetchApiOptions, "responseType"> & {
  responseType?: typeof RESPONSE_TYPES.Json
}

type NonJsonFetchApiOptions = Omit<FetchApiOptions, "responseType"> & {
  responseType: Exclude<TempWindowResponseType, typeof RESPONSE_TYPES.Json>
}

type NormalizedAuthContext = Pick<
  AuthConfig,
  "authType" | "userId" | "accessToken" | "cookie"
>

interface AcquiredTransportResponse<T> extends ApiTransportResponse<T> {
  decodeError?: ApiError
}

type TransportResponseMapper<T, TResult> = (
  response: AcquiredTransportResponse<T>,
) => TResult | Promise<TResult>

type MessageResponseMapper<TResult> = (
  response: TempWindowFetch,
) => TResult | Promise<TResult>

const logger = createLogger("ApiTransportRequest")

// Throttle log endpoints (`/api/log*`) to reduce burst traffic that can trigger
// upstream rate limits (e.g. concurrent paging for usage + income).
const LOG_REQUEST_MIN_INTERVAL_MS = 200

const logRequestRateLimiter = createMinIntervalLimiter({
  minIntervalMs: isTestMode() ? 0 : LOG_REQUEST_MIN_INTERVAL_MS,
})

/**
 * Determine if a given endpoint string matches log API patterns.
 * - Accepts raw paths (e.g. "/api/log") or full URLs (e.g. "https://example.com/api/log").
 * - Matches only the exact "/api/log" path or paths under it.
 * - Ignores leading/trailing whitespace and query parameters.
 * @param endpoint Endpoint string to evaluate.
 * @returns true if the endpoint is a log API; false otherwise.
 */
function isLogApiEndpoint(endpoint: string | undefined): boolean {
  if (!endpoint) return false
  const trimmed = endpoint.trim()
  if (!trimmed) return false

  const [rawPath = ""] = trimmed.split("?")
  const normalizedPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`
  if (normalizedPath === "/api/log" || normalizedPath.startsWith("/api/log/")) {
    return true
  }

  try {
    const parsed = new URL(trimmed)
    return (
      parsed.pathname === "/api/log" || parsed.pathname.startsWith("/api/log/")
    )
  } catch {
    return false
  }
}
/**
 * Extract the origin (scheme + host + port) from a base URL for rate limiting keys.
 */
function resolveLogRateLimitKey(baseUrl: string): string {
  return normalizeUrlForOriginKey(baseUrl, { stripTrailingSlashes: true })
}

/**
 * Enforce rate limits on log API requests to prevent upstream throttling.
 */
async function enforceLogRequestRateLimit(options: {
  baseUrl: string
  endpoint?: string
}): Promise<void> {
  if (!isLogApiEndpoint(options.endpoint)) return

  const key = resolveLogRateLimitKey(options.baseUrl)
  if (!key) return

  await logRequestRateLimiter(key)
}

/**
 * Build request headers for upstream API calls.
 *
 * Behavior:
 * - Adds extension + auth method headers (via cookieHelper).
 * - Injects multiple compatible user-id headers so different backends can read the user context.
 * - Adds Bearer token when provided.
 * - Optionally includes Cookie header when provided (best-effort; may be ignored by browser).
 * @param auth Auth context describing authentication and optional user identifier.
 * @returns Headers object ready for fetch.
 */
const createRequestHeaders = async (
  auth: NormalizedAuthContext,
  authTokenMode: ApiAuthTokenMode,
): Promise<Record<string, string>> => {
  const baseHeaders = {
    "Content-Type": REQUEST_CONFIG.HEADERS.CONTENT_TYPE,
    Pragma: REQUEST_CONFIG.HEADERS.PRAGMA,
  }

  // Some deployments expect different header names; keep a fan-out map for compatibility.
  const userHeaders = buildCompatUserIdHeaders(auth.userId)

  let headers: Record<string, string> = { ...baseHeaders, ...userHeaders }

  headers = addExtensionHeader(headers)

  if (auth.authType === AuthTypeEnum.Cookie) {
    headers = await addAuthMethodHeader(headers, AUTH_MODE.COOKIE_AUTH_MODE)
  } else if (auth.authType === AuthTypeEnum.AccessToken) {
    headers = await addAuthMethodHeader(headers, AUTH_MODE.TOKEN_AUTH_MODE)
  }

  if (auth.accessToken) {
    headers["Authorization"] =
      authTokenMode === API_AUTH_TOKEN_MODES.Raw
        ? auth.accessToken
        : `Bearer ${auth.accessToken}`
  }

  if (auth.authType === AuthTypeEnum.Cookie && auth.cookie) {
    headers["Cookie"] = auth.cookie

    // Preserve per-account session cookies when the Firefox interceptor is active.
    const hasCookieInterceptorHeader =
      COOKIE_AUTH_HEADER_NAME in headers &&
      headers[COOKIE_AUTH_HEADER_NAME] === AUTH_MODE.COOKIE_AUTH_MODE
    if (hasCookieInterceptorHeader) {
      headers[COOKIE_SESSION_OVERRIDE_HEADER_NAME] = auth.cookie
    }
  }

  return headers
}

/**
 * Build a base RequestInit with defaults.
 * @param headers Default headers to seed the request with.
 * @param credentials Fetch credentials policy (include/omit for cookies).
 * @param options Caller-provided overrides (method, body, headers, etc.).
 * @returns RequestInit merged with sensible defaults.
 */
const createBaseRequest = (
  headers: HeadersInit,
  credentials: RequestCredentials,
  options: RequestInit = {},
): RequestInit => {
  const method = (options.method ?? HTTP_METHODS.Get).toUpperCase()
  const requestOptions = { ...options }
  delete requestOptions.credentials
  delete requestOptions.headers
  delete requestOptions.method

  const defaultHeaders: Record<string, string> = {
    ...normalizeHeaderInit(headers),
    // 非 GET 请求自动加 Content-Type
    ...(method !== HTTP_METHODS.Get
      ? { "Content-Type": "application/json" }
      : {}),
  }
  const callerHeaders = normalizeHeaderInit(options.headers)
  const callerHeaderNames = new Set(
    Object.keys(callerHeaders).map((name) => name.toLowerCase()),
  )
  // Header names are case-insensitive. A capitalized default next to a
  // lowercased caller value reaches the network as one comma-joined header,
  // which strict gateways reject as an unreadable body.
  const mergedHeaders = Object.fromEntries(
    Object.entries(defaultHeaders).filter(
      ([name]) => !callerHeaderNames.has(name.toLowerCase()),
    ),
  )

  return {
    method,
    headers: {
      ...mergedHeaders,
      ...callerHeaders, // 用户自定义 headers 可覆盖默认值
    },
    credentials,
    ...requestOptions,
  }
}

/**
 * Create a RequestInit with the selected account authentication and cookie policy.
 * @param auth Auth context used to compute headers.
 * @param options Additional fetch options to merge.
 */
const createAuthRequest = async (
  auth: NormalizedAuthContext,
  options: RequestInit = {},
  authTokenMode: ApiAuthTokenMode = API_AUTH_TOKEN_MODES.Bearer,
): Promise<RequestInit> => {
  const credentials: RequestCredentials =
    auth.authType === AuthTypeEnum.Cookie ? "include" : "omit"

  const normalizedOptions: RequestInit = {
    ...options,
    headers: normalizeHeaderInit(options.headers),
  }

  return createBaseRequest(
    await createRequestHeaders(auth, authTokenMode),
    credentials,
    normalizedOptions,
  )
}

/** Collects response headers into the message-safe transport contract. */
function collectResponseHeaders(headers: Headers): Record<string, string> {
  return Object.fromEntries(headers.entries())
}

/**
 * Consumes one HTTP response and preserves the parsed body regardless of status.
 */
const readApiResponse = async <T>(
  response: Response,
  endpoint: string | undefined,
  responseType: TempWindowResponseType,
  retryReadOnScriptChallenge: boolean,
): Promise<AcquiredTransportResponse<T>> => {
  const contentType = response.headers.get("content-type") || ""

  if (responseType === RESPONSE_TYPES.Json) {
    assertNotDirectProtectionResponse(response, endpoint)
    if (response.ok && contentType && !/\bjson\b/i.test(contentType)) {
      const body = await response.text()
      assertNotDirectProtectionResponse(
        response,
        endpoint,
        body,
        retryReadOnScriptChallenge ? responseType : undefined,
      )
      const error = new ApiError(
        `响应 content type mismatch: expected JSON but got ${contentType}`,
        response.status,
        endpoint,
        API_ERROR_CODES.CONTENT_TYPE_MISMATCH,
      )
      throw error
    }
  }

  let body: T
  try {
    body =
      responseType === RESPONSE_TYPES.Json &&
      !response.ok &&
      contentType &&
      !/\bjson\b/i.test(contentType)
        ? ((await response.text()) as T)
        : ((await parseResponseByType<T>(
            response,
            responseType,
            endpoint,
          )) as T)
  } catch (error) {
    if (
      !response.ok &&
      error instanceof ApiError &&
      error.code === API_ERROR_CODES.JSON_PARSE_ERROR
    ) {
      return {
        ok: false,
        status: response.status,
        headers: collectResponseHeaders(response.headers),
        body: undefined as T,
        decodeError: error,
      }
    }
    throw error
  }

  if (responseType === RESPONSE_TYPES.Json)
    assertNotProtectionResponse(body, response.status, endpoint)
  else if (responseType === RESPONSE_TYPES.Text && retryReadOnScriptChallenge)
    assertNotDirectProtectionResponse(response, endpoint, body, responseType)
  return {
    ok: response.ok,
    status: response.status,
    headers: collectResponseHeaders(response.headers),
    body,
  }
}

/** Normalizes a message-channel fetch result without discarding its body. */
function normalizeMessageFetchResponse<T>(
  response: TempWindowFetch,
  endpoint: string,
): AcquiredTransportResponse<T> {
  const status = response.status ?? (response.success ? 200 : undefined)
  if (status === undefined || (!response.success && response.localError)) {
    throw new ApiError(
      response.error || "Extension fetch failed",
      response.localError?.statusCode,
      endpoint,
      response.code,
      response.localError?.upstreamCode,
    )
  }

  return {
    ok: response.success,
    status,
    headers: response.headers ?? {},
    body: response.data as T,
  }
}

/** Check the final API destination before allowing same-origin Bearer recovery. */
function isSameOriginBearerRequest(
  request: ApiTransportRequest,
  options: FetchApiOptions,
  requestUrl: string,
): boolean {
  if (
    request.fetchContext ||
    request.auth?.authType !== AuthTypeEnum.AccessToken ||
    !request.auth.accessToken?.trim() ||
    (options.authTokenMode ?? API_AUTH_TOKEN_MODES.Bearer) !==
      API_AUTH_TOKEN_MODES.Bearer
  )
    return false

  const browserOrigin = tryParseHttpUrl(request.baseUrl)
  return (
    browserOrigin?.protocol === "https:" &&
    !browserOrigin.username &&
    !browserOrigin.password &&
    browserOrigin.origin === tryParseHttpUrl(requestUrl)?.origin
  )
}

/** JSON GET already permits fallback. POST and text reads require explicit read intent. */
function canRecoverReadScriptChallenge(
  request: ApiTransportRequest,
  options: FetchApiOptions,
  url: string,
  fetchOptions: RequestInit,
): boolean {
  const jsonGet =
    resolveResponseType(options) === RESPONSE_TYPES.Json &&
    fetchOptions.method === HTTP_METHODS.Get &&
    options.operationSemantics !== API_OPERATION_SEMANTICS.Mutation
  const explicitRead =
    options.operationSemantics === API_OPERATION_SEMANTICS.Read &&
    (fetchOptions.method === HTTP_METHODS.Post ||
      (options.responseType === RESPONSE_TYPES.Text &&
        fetchOptions.method === HTTP_METHODS.Get))
  if (
    (!jsonGet && !explicitRead) ||
    options.browserSessionFallback ||
    options.options?.useNativeSessionCookies ||
    !isSameOriginBearerRequest(request, options, url) ||
    (!options.tempWindowFallback?.scriptChallengeReadOnly &&
      !matchesTempWindowFallbackAllowlist(
        DIRECT_HTML_CHALLENGE,
        options.tempWindowFallback,
      ))
  )
    return false

  // Caller headers can replace the generated Bearer or request session cookies.
  const headers = new Headers(fetchOptions.headers)
  return (
    headers.get("authorization") === `Bearer ${request.auth.accessToken}` &&
    !headers.has("cookie") &&
    !headers.has(COOKIE_SESSION_OVERRIDE_HEADER_NAME) &&
    headers.get(COOKIE_AUTH_HEADER_NAME) !== AUTH_MODE.COOKIE_AUTH_MODE
  )
}

/**
 * Core fetch helper that wires authentication, temp-window fallback, and
 * response parsing for all upstream API calls.
 * @param request Unified request DTO.
 * @param options Fetch options (endpoint/method/body/responseType).
 * @param onlyData When true, returns the `data` field directly (JSON only).
 * @returns ApiResponse<T>, raw payload, or data field based on flags.
 */
const _fetchApiWithMapper = async <T, TResult>(
  request: ApiTransportRequest,
  options: FetchApiOptions,
  onlyData: boolean,
  mapResponse: TransportResponseMapper<T, TResult>,
  mapTempWindowResponse: MessageResponseMapper<TResult>,
): Promise<TResult> => {
  if (!request.protectionBypassExecution && !request.directRequestReason) {
    throw new ApiError(
      t("messages:errors.api.missingRecoveryPolicy"),
      undefined,
      options.endpoint,
      API_ERROR_CODES.REQUEST_RECOVERY_POLICY_MISSING,
    )
  }
  request = withSafariNativeCookieSession(request)
  const responseType = resolveResponseType(options)
  const { baseUrl, accountId } = request
  const userId = request.auth?.userId

  // Split-origin deployments answer their API on a different origin than the
  // dashboard they are addressed by. `request.baseUrl` keeps the browser origin:
  // session reading, temporary-window fallback and the current-tab origin guard
  // all depend on it.
  const url = joinUrl(
    request.managementApiBaseUrl ?? resolveDeploymentApiOrigin(baseUrl),
    options.endpoint,
  )
  const fetchContext = resolveCurrentTabFetchContext({ request, url, options })

  const resolvedAuth: NormalizedAuthContext = {
    authType: request.auth?.authType ?? AuthTypeEnum.None,
    userId: userId,
    accessToken: request.auth?.accessToken,
    cookie: request.firefoxCookieBinding ? undefined : request.auth?.cookie,
  }

  const browserSessionFallback =
    options.browserSessionFallback &&
    isSameOriginBearerRequest(request, options, url)
      ? options.browserSessionFallback
      : undefined
  const fetchOptions = await createAuthRequest(
    resolvedAuth,
    {
      ...options.options,
      signal: options.options?.signal ?? request.abortSignal,
    },
    options.authTokenMode,
  )

  await enforceLogRequestRateLimit({ baseUrl, endpoint: options.endpoint })

  const context = {
    siteType: request.siteType,
    firefoxCookieBinding: request.firefoxCookieBinding,
    baseUrl: baseUrl,
    url,
    endpoint: options.endpoint,
    fetchOptions,
    onlyData,
    responseType,
    tempWindowRequestSource: request.tempWindowRequestSource,
    tempWindowFallback: options.tempWindowFallback,
    operationSemantics: options.operationSemantics,
    accountId,
    authType: resolvedAuth.authType,
    cookieAuthSessionCookie:
      request.auth?.cookie ?? request.cookieAuthSessionCookie,
    useIncognito: request.fetchContext?.incognito === true,
    cookieStoreId: request.fetchContext?.cookieStoreId,
    forceTempWindow:
      request.fetchContext?.incognito === true ||
      Boolean(request.fetchContext?.cookieStoreId) ||
      request.forceTempWindow === true,
  }

  if (context.forceTempWindow) {
    logger.debug("Forcing temp-window fetch for protected request context", {
      endpoint: options.endpoint,
      url,
      fetchContext: summarizeApiTransportFetchContext(request.fetchContext),
    })
  }

  const shouldReplayMutation =
    browserSessionFallback?.beforeMutationReplay &&
    !context.forceTempWindow &&
    !isReplaySafeRemoteFetch(fetchOptions, options.operationSemantics)
      ? browserSessionFallback.shouldReplayMutation
      : undefined
  let pendingChallenge: ApiError | undefined
  const executeWithReadback = async (
    run: Parameters<typeof executePreparedRequest<TResult>>[2],
  ) => {
    const execute = (init: DispatchBoundRequestInit = fetchOptions) =>
      executePreparedRequest(
        request,
        {
          url,
          options: init,
          beforeDispatch: options.beforeDispatch,
          operationSemantics: options.operationSemantics,
        },
        run,
      )
    try {
      return await execute()
    } catch (error) {
      // Status readback needs its own site slot and may itself need the temp page.
      // Release the direct request's lease before either operation.
      if (
        !shouldReplayMutation ||
        !pendingChallenge ||
        error !== pendingChallenge
      )
        throw error
      if (isReplaySafeDirectHtmlResponseError(error)) return await execute()
      const replay = await shouldReplayMutation()
      if (!replay) throw error
      return await execute(
        replay === true
          ? fetchOptions
          : {
              ...fetchOptions,
              dispatchDeadlineAt: replay.dispatchDeadlineAt,
            },
      )
    }
  }

  return await executeWithReadback(
    async ({
      options: dispatchedFetchOptions,
      beforeDispatch,
      beforeLocalDispatch,
      beforeHandoff,
      dispatch,
      onDispatch,
      onResponse,
      onRateLimit,
    }) => {
      const dispatchedContext = {
        ...context,
        fetchOptions: dispatchedFetchOptions,
      }
      const observeResponse = (
        response: AcquiredTransportResponse<T>,
        raw?: Response,
      ) => {
        if (response.status === 429)
          onRateLimit(response.headers["retry-after"])
        if (responseType === RESPONSE_TYPES.Json)
          assertNotProtectionResponse(
            response.body,
            response.status,
            options.endpoint,
            response.headers,
          )
        // A redirect target cannot attest to the requested API origin.
        if (
          options.onParsedResponse &&
          (!raw?.url || tryParseOrigin(raw.url) === tryParseOrigin(url))
        )
          options.onParsedResponse(structuredClone(response))
        if (
          (import.meta.env.MODE === "development" ||
            import.meta.env.MODE === "test") &&
          response.ok
        )
          observePricingWire(request.siteType, url, response.body)
      }
      const mapObservedResponse: typeof mapResponse = (response) => {
        observeResponse(response)
        return mapResponse(response)
      }
      const primaryRequest = async (retryReadOnScriptChallenge = false) => {
        // On resumption, give the original response to the normal policy and
        // browser fallback. Never send the direct mutation a second time.
        if (pendingChallenge) throw pendingChallenge
        const raw = await dispatch()
        // Browsers hide the redirect target and status. Native transports may expose the status.
        if (
          fetchOptions.redirect === "manual" &&
          (raw.type === "opaqueredirect" ||
            [301, 302, 303, 307, 308].includes(raw.status))
        ) {
          throw new ApiError(
            "HTTP redirect",
            raw.status,
            options.endpoint,
            API_ERROR_CODES.HTTP_REDIRECT,
          )
        }
        const response = await readApiResponse<T>(
          raw,
          options.endpoint,
          responseType,
          retryReadOnScriptChallenge,
        )
        observeResponse(response, raw)
        return await mapResponse(response)
      }
      // Private credentials must never degrade to ambient cookies or a page.
      if (request.cookieSession) return await primaryRequest()
      // Credential-bound protocols can require the extension's execution context.
      if (
        await (
          await getRequestProtocol(request.siteType)
        )?.requiresExtensionContext(
          request.baseUrl,
          resolvedAuth.accessToken ?? "",
        )
      )
        return await primaryRequest()
      const fallback = async () => {
        const execution = request.protectionBypassExecution
        if (!execution) {
          if (dispatchedContext.forceTempWindow) {
            throw new ApiError(
              t("messages:background.tempWindowPolicyContextInvalid"),
              undefined,
              options.endpoint,
              API_ERROR_CODES.TEMP_WINDOW_POLICY_CONTEXT_INVALID,
            )
          }
          return await primaryRequest()
        }

        if (shouldReplayMutation && !pendingChallenge) {
          try {
            return await primaryRequest()
          } catch (error) {
            if (
              error instanceof ApiError &&
              isClassifiedProtectionResponseError(error)
            )
              pendingChallenge = error
            throw error
          }
        }
        // Only requests admitted to this fallback may reclassify text as a
        // challenge. Private, signed and direct-only requests keep the raw body.
        const retryReadOnScriptChallenge =
          !dispatchedContext.forceTempWindow &&
          canRecoverReadScriptChallenge(
            request,
            options,
            url,
            dispatchedFetchOptions,
          )
        return await executeWithTempWindowFallback(
          {
            ...dispatchedContext,
            protectionBypassExecution: execution,
            browserSessionFallback,
            beforeDispatch,
            beforeHandoff,
            // A fingerprint can replace only its own guard, never another local check.
            savedRead: options.beforeDispatch
              ? undefined
              : request.beforeDispatch?.savedRead,
            repairHandoff:
              options.beforeDispatch || request.beforeDispatch
                ? undefined
                : request.beforeMutationDispatch?.repairHandoff,
            transportLifecycleObserver: { onDispatch, onResponse },
          },
          () => primaryRequest(retryReadOnScriptChallenge),
          (response) => {
            if (
              retryReadOnScriptChallenge &&
              responseType === RESPONSE_TYPES.Text &&
              response.status === DIRECT_HTML_CHALLENGE.statusCode
            )
              assertNotProtectionResponse(
                response.data,
                response.status,
                options.endpoint,
                response.headers,
              )
            observeResponse(
              normalizeMessageFetchResponse<T>(response, options.endpoint),
            )
            return mapTempWindowResponse(response)
          },
        )
      }

      // Credential overrides are owned by extension fetch. Do not silently
      // retry through a page context that cannot honor their UA isolation.
      if (
        request.requestHeaders &&
        Object.keys(request.requestHeaders).length
      ) {
        if (dispatchedContext.forceTempWindow) {
          throw new ApiError(
            t("messages:background.tempWindowPolicyContextInvalid"),
            undefined,
            options.endpoint,
            API_ERROR_CODES.TEMP_WINDOW_POLICY_CONTEXT_INVALID,
          )
        }
        return await primaryRequest()
      }
      const requiresCurrentTab =
        fetchContext &&
        request.currentTabFallback ===
          API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES.Forbid
      if (
        pendingChallenge ||
        (dispatchedContext.forceTempWindow && !requiresCurrentTab)
      )
        return await fallback()

      return await executeWithCurrentTabContentPreference<T, TResult>(
        {
          request,
          fetchContext,
          url,
          endpoint: options.endpoint,
          fetchOptions: dispatchedFetchOptions,
          responseType,
          options: beforeLocalDispatch
            ? { ...options, beforeDispatch: beforeLocalDispatch }
            : options,
          onDispatch,
          onResponse,
        },
        mapObservedResponse,
        fallback,
      )
    },
  )
}

/** Runs the existing compatibility semantics above the raw response result. */
const _fetchApi = async <T>(
  request: ApiTransportRequest,
  options: FetchApiOptions,
  onlyData: boolean = false,
  decodeApplicationError: boolean = onlyData,
): Promise<T | ApiResponse<T>> => {
  const responseType = resolveResponseType(options)
  const compatibilityContext = {
    endpoint: options.endpoint,
    responseType,
    onlyData,
    decodeApplicationError,
    errorResponseDecoder: options.errorResponseDecoder,
  }

  return await _fetchApiWithMapper<T, T | ApiResponse<T>>(
    request,
    options,
    onlyData,
    (response) => mapCompatibilityResponse(response, compatibilityContext),
    (response) =>
      mapCompatibilityResponse(
        normalizeMessageFetchResponse<T>(response, options.endpoint),
        compatibilityContext,
      ),
  )
}

/**
 * Returns the parsed response body and HTTP facts without provider semantics.
 */
export async function fetchApiResponse<T = unknown>(
  request: ApiTransportRequest,
  options: FetchApiOptions,
  /** Preserve HTTP status and headers for callers that do not consume error bodies. */
  allowUndecodableErrorBody = false,
): Promise<ApiTransportResponse<T>> {
  return await _fetchApiWithMapper<T, ApiTransportResponse<T>>(
    request,
    options,
    false,
    (response) => {
      if (response.decodeError && !allowUndecodableErrorBody)
        throw response.decodeError
      return {
        ok: response.ok,
        status: response.status,
        headers: response.headers,
        body: response.body,
      }
    },
    (response) => normalizeMessageFetchResponse<T>(response, options.endpoint),
  )
}

/**
 * Public helper: fetch API and return data (JSON only).
 */
export async function fetchApiData<T>(
  request: ApiTransportRequest,
  options: FetchApiOptions,
): Promise<T> {
  if (options.responseType && options.responseType !== RESPONSE_TYPES.Json) {
    throw new ApiError(
      t("messages:errors.api.onlyJsonSupported"),
      undefined,
      options.endpoint,
    )
  }
  return (await _fetchApi(
    request,
    { ...options, responseType: RESPONSE_TYPES.Json },
    true,
  )) as T
}

/**
 * Public helper: fetch API.
 *
 * - Default: returns ApiResponse<T> for JSON, or the raw parsed value for non-JSON response types.
 * - When `_normalResponseType` is true: returns the "normal" payload type `T`. If upstream responds
 *   with a `{ success, message, data }` envelope, this unwraps and returns `data`.
 */
export function fetchApi<T>(
  request: ApiTransportRequest,
  options: FetchApiOptions,
  _normalResponseType: true,
): Promise<T>
export function fetchApi<T>(
  request: ApiTransportRequest,
  options: JsonFetchApiOptions,
  _normalResponseType?: false,
): Promise<ApiResponse<T>>
export function fetchApi<T>(
  request: ApiTransportRequest,
  options: NonJsonFetchApiOptions,
  _normalResponseType?: false,
): Promise<T>
export function fetchApi<T>(
  request: ApiTransportRequest,
  options: FetchApiOptions,
  _normalResponseType?: false,
): Promise<ApiResponse<T> | T>
export async function fetchApi<T>(
  request: ApiTransportRequest,
  options: FetchApiOptions,
  _normalResponseType?: boolean,
): Promise<T | ApiResponse<T>> {
  const response = await _fetchApi<T>(
    request,
    options,
    false,
    _normalResponseType === true,
  )
  const responseType = resolveResponseType(options)
  if (!_normalResponseType) {
    if (responseType !== RESPONSE_TYPES.Json) {
      return response as T
    }
    return response as ApiResponse<T>
  }

  if (responseType !== RESPONSE_TYPES.Json) {
    return response as T
  }

  if (isApiResponseBody(response)) {
    return extractDataFromApiResponseBody<T>(response, options.endpoint)
  }

  return response as T
}

/**
 * Parse a fetch Response into the expected shape based on responseType.
 * @param response Raw fetch response.
 * @param responseType Desired output type (json/text/blob/arrayBuffer).
 * @returns Parsed payload typed to caller expectation.
 */
async function parseResponseByType<T>(
  response: Response,
  responseType: TempWindowResponseType,
  endpoint?: string,
): Promise<ApiResponse<T> | T> {
  switch (responseType) {
    case RESPONSE_TYPES.Text:
      return (await response.text()) as T
    case RESPONSE_TYPES.ArrayBuffer:
      return (await response.arrayBuffer()) as T
    case RESPONSE_TYPES.Blob:
      return (await response.blob()) as T
    case RESPONSE_TYPES.Json:
    default: {
      const text = await response.text()
      try {
        return JSON.parse(text) as ApiResponse<T>
      } catch {
        assertNotProtectionResponse(text, response.status, endpoint)
        throw new ApiError(
          t("messages:errors.api.invalidResponseFormat"),
          response.status,
          endpoint,
          API_ERROR_CODES.JSON_PARSE_ERROR,
        )
      }
    }
  }
}
