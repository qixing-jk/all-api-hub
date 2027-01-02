import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { dispatchFirefoxCookieRequest } from "~/services/apiTransport/firefoxCookieSession"
import {
  fetchSafariNativeCookie,
  isSafariNativeCookieEnabled,
} from "~/services/apiTransport/safariNativeCookie"
import { isChromium } from "~/utils/browser"
import { getChromiumRequestHeaderApi } from "~/utils/browser/requestHeaderApi"
import {
  assertFetchDispatchDeadline,
  type DispatchBoundRequestInit,
} from "~/utils/browser/requestInitMessage"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { sanitizeSensitiveErrorText } from "~/utils/core/sanitizeSensitiveErrorText"
import { t } from "~/utils/i18n/core"

const logger = createLogger("RequestHeaderOverrides")

/** User-maintained headers can contain secrets; never log their values. */
type HeaderOverrides = Record<string, string>

/** Trusted transport credentials, separate from user-editable headers. */
export interface CookieRequestSession {
  origin: string
  cookieHeader: string
}

interface HeaderFetchExecution {
  beforeDispatch?: () => Promise<void>
  cookieSession?: CookieRequestSession
  /** Apply runtime compatibility for servers requiring a matching Origin. */
  matchRequestOrigin?: boolean
  onDispatch?: () => void
  /** The caller supplied a product fingerprint, not a required credential override. */
  omitUserAgentWhenUnavailable?: boolean
}

const HEADER_FETCH_LOCK = "all-api-hub:request-header-overrides"
// Separate from the per-tab Cookie and download rules (1M and 2M).
const HEADER_OVERRIDE_RULE_ID = 3_000_000

/**
 * Chromium extension fetches omit Fetch Metadata on non-trustworthy HTTP URLs.
 * Runtime scheme identifies that behavior without a browser-brand allowlist;
 * the existing DNR capability checks still decide whether it can be applied.
 * https://www.w3.org/TR/secure-contexts/#is-origin-trustworthy
 * https://www.w3.org/TR/fetch-metadata/
 */
function shouldOverrideRequestOrigin(url: URL): boolean {
  if (url.protocol !== "http:") return false
  const hostname = url.hostname.replace(/\.$/, "")
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "[::1]" ||
    /^127(?:\.\d{1,3}){3}$/.test(hostname)
  )
    return false
  return isChromium()
}

const forbiddenHeaders = new Set([
  "accept-charset",
  "accept-encoding",
  "access-control-request-headers",
  "access-control-request-method",
  "connection",
  "content-length",
  "cookie",
  "cookie2",
  "date",
  "dnt",
  "expect",
  "host",
  "keep-alive",
  "origin",
  "referer",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "via",
  "x-http-method",
  "x-http-method-override",
  "x-method-override",
  "all-api-hub",
  "all-api-hub-cookie-auth",
  "all-api-hub-session-cookie",
])

/** Validate at form, persistence and transport boundaries, without exposing values. */
export function normalizeHeaderOverrides(raw: unknown): HeaderOverrides {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(
      t("apiCredentialProfiles:dialog.errors.requestHeadersInvalid"),
    )
  }
  const result: HeaderOverrides = {}
  for (const [rawName, rawValue] of Object.entries(raw)) {
    const name = rawName.trim().toLowerCase()
    if (
      !/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(name) ||
      forbiddenHeaders.has(name) ||
      name.startsWith("sec-") ||
      name.startsWith("proxy-") ||
      typeof rawValue !== "string" ||
      /[^\t\x20-\x7e\x80-\xff]/.test(rawValue) ||
      Object.hasOwn(result, name)
    ) {
      throw new Error(
        t("apiCredentialProfiles:dialog.errors.requestHeadersInvalid"),
      )
    }
    Object.defineProperty(result, name, {
      value: rawValue.trim(),
      enumerable: true,
      configurable: true,
      writable: true,
    })
  }
  return Object.fromEntries(
    Object.entries(result).sort(([a], [b]) => a.localeCompare(b)),
  )
}

/** Strip reflected custom values before logging upstream model-discovery errors. */
export function sanitizeHeaderOverrideError(
  error: unknown,
  overrides?: HeaderOverrides,
  additionalSecrets: string[] = [],
): string {
  const secrets = [...Object.values(overrides ?? {}), ...additionalSecrets]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
  return sanitizeSensitiveErrorText(
    secrets.reduce(
      (message, secret) => message.split(secret).join("[REDACTED]"),
      getErrorMessage(error),
    ),
  )
}

/**
 * Chromium-controlled headers require DNR. Ordinary API/SDK fetches take a
 * shared Web Lock; UA, Origin and private Cookie fetches take it exclusively, so
 * other extension requests cannot inherit a concurrent account's headers.
 * The lock is released after response headers and rule cleanup, so SSE
 * bodies remain native streams. Web Locks also coordinate MV3/UI contexts.
 */
export async function fetchWithHeaderOverrides(
  input: RequestInfo | URL,
  init?: DispatchBoundRequestInit,
  overrides?: HeaderOverrides,
  execution?: HeaderFetchExecution,
): Promise<Response> {
  const custom = normalizeHeaderOverrides(overrides)
  const hasOverrides = Object.keys(custom).length > 0
  // Read the current entries after auth replacement, including when SDK/Fetch
  // adapters retain a different internal header list on a cloned Request.
  const headers = new Headers(
    init?.headers ??
      (input instanceof Request ? [...input.headers] : undefined),
  )
  for (const [name, value] of Object.entries(custom)) headers.set(name, value)
  const session = execution?.cookieSession
  // Safari private Cookies use the bundled native session, never browser-wide
  // DNR rules or ambient browser credentials. The bridge fails closed.
  if (session && isSafariNativeCookieEnabled()) {
    if (execution?.beforeDispatch) await execution.beforeDispatch()
    return fetchSafariNativeCookie(
      input,
      init,
      headers,
      session,
      execution?.onDispatch,
    )
  }
  if (session) {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (
      url.origin !== session.origin ||
      !session.cookieHeader.trim() ||
      /[\r\n]/.test(session.cookieHeader)
    )
      throw new ApiError(
        t("messages:cookieTransport.scopeUnavailable"),
        undefined,
        undefined,
        API_ERROR_CODES.COOKIE_REQUEST_UNAVAILABLE,
      )
  }
  let requestOrigin = session?.origin
  if (execution?.matchRequestOrigin) {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new ApiError(
        "Request origin override requires an HTTP URL",
        undefined,
        undefined,
        API_ERROR_CODES.FEATURE_UNSUPPORTED,
      )
    }
    if (shouldOverrideRequestOrigin(url)) requestOrigin = url.origin
  }
  const options = session
    ? {
        ...init,
        headers,
        credentials: "omit" as const,
        // A caller may inspect a blocked redirect, but credentials must never follow it.
        redirect:
          init?.redirect === "manual"
            ? ("manual" as const)
            : ("error" as const),
      }
    : hasOverrides || requestOrigin
      ? { ...init, headers, redirect: "error" as const }
      : init
  const dispatch = async () => {
    if (execution?.beforeDispatch) await execution.beforeDispatch()
    assertFetchDispatchDeadline(options)
    execution?.onDispatch?.()
    return fetch(input, options)
  }
  if (session && import.meta.env.BROWSER === "firefox") {
    const url = new URL(input instanceof Request ? input.url : String(input))
    return dispatchFirefoxCookieRequest(
      url,
      headers,
      session.cookieHeader,
      dispatch,
    )
  }
  let userAgent: string | undefined = custom["user-agent"]
  const chromeApi = getChromiumRequestHeaderApi()
  const dnr = chromeApi?.declarativeNetRequest
  const locks = globalThis.navigator?.locks
  const canCoordinate = Boolean(locks && chromeApi?.runtime?.id)
  const hasDnrApi = typeof dnr?.updateSessionRules === "function"
  let hasDnrPermission = false
  let permissionInspectionFailed = false
  try {
    hasDnrPermission =
      hasDnrApi &&
      Boolean(
        await chromeApi?.permissions?.contains({
          permissions: ["declarativeNetRequestWithHostAccess"],
        }),
      )
  } catch {
    // An inspection failure does not prove that an old credential rule is
    // inactive. Ordinary requests must still establish cleanup before dispatch.
    permissionInspectionFailed = hasDnrApi
  }
  const canUseRules = canCoordinate && hasDnrPermission
  if (
    !canUseRules &&
    import.meta.env.BROWSER !== "firefox" &&
    execution?.omitUserAgentWhenUnavailable &&
    userAgent !== undefined
  ) {
    headers.delete("user-agent")
    userAgent = undefined
  }
  const needsRule =
    Boolean(requestOrigin) ||
    (userAgent !== undefined && import.meta.env.BROWSER !== "firefox")

  if (needsRule && !canUseRules) {
    if (session)
      throw new ApiError(
        t("messages:cookieTransport.permissionRequired"),
        undefined,
        undefined,
        API_ERROR_CODES.COOKIE_PERMISSION_REQUIRED,
      )
    if (requestOrigin)
      throw new ApiError(
        "Request origin override is unavailable",
        undefined,
        undefined,
        API_ERROR_CODES.FEATURE_UNSUPPORTED,
      )
    throw new Error(
      t("apiCredentialProfiles:dialog.errors.userAgentPermission"),
    )
  }
  if (!canCoordinate) return dispatch()

  const signal =
    init?.signal ?? (input instanceof Request ? input.signal : undefined)
  return locks!.request(
    HEADER_FETCH_LOCK,
    { mode: needsRule ? "exclusive" : "shared", ...(signal ? { signal } : {}) },
    async () => {
      signal?.throwIfAborted()
      if (!needsRule) {
        // A terminated owner may leave an install pending in the browser's
        // native update queue. A rule query can still report [] at that point;
        // enqueue removal unconditionally so it completes after earlier updates.
        // No live exclusive owner can be installing a rule under this shared lock.
        if (hasDnrPermission || permissionInspectionFailed) {
          await dnr!.updateSessionRules({
            removeRuleIds: [HEADER_OVERRIDE_RULE_ID],
          })
        }
        signal?.throwIfAborted()
        return dispatch()
      }

      const url = new URL(input instanceof Request ? input.url : String(input))
      url.hash = ""
      const regexFilter = `^${url.href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`
      try {
        await dnr!.updateSessionRules({
          removeRuleIds: [HEADER_OVERRIDE_RULE_ID],
          addRules: [
            {
              id: HEADER_OVERRIDE_RULE_ID,
              priority: 1,
              action: {
                type: "modifyHeaders",
                requestHeaders: [
                  ...(userAgent !== undefined
                    ? [
                        {
                          header: "user-agent",
                          operation: "set" as const,
                          value: userAgent,
                        },
                      ]
                    : []),
                  ...(session
                    ? [
                        {
                          header: "cookie",
                          operation: "set" as const,
                          value: session.cookieHeader,
                        },
                      ]
                    : []),
                  ...(requestOrigin
                    ? [
                        {
                          header: "origin",
                          operation: "set" as const,
                          value: requestOrigin,
                        },
                      ]
                    : []),
                ],
              },
              condition: {
                regexFilter,
                isUrlFilterCaseSensitive: true,
                initiatorDomains: [chromeApi!.runtime.id!],
                ...(requestOrigin
                  ? {
                      requestMethods: [
                        (
                          init?.method ??
                          (input instanceof Request ? input.method : "GET")
                        ).toLowerCase() as NonNullable<
                          browser.declarativeNetRequest.Rule["condition"]["requestMethods"]
                        >[number],
                      ],
                    }
                  : {}),
                resourceTypes: ["xmlhttprequest", "other"],
              },
            },
          ],
        })
      } catch {
        if (session)
          throw new ApiError(
            t("messages:cookieTransport.requestUnavailable"),
            undefined,
            undefined,
            API_ERROR_CODES.COOKIE_REQUEST_UNAVAILABLE,
          )
        if (requestOrigin)
          throw new ApiError(
            "Request origin override is unavailable",
            undefined,
            undefined,
            API_ERROR_CODES.FEATURE_UNSUPPORTED,
          )
        throw new Error(
          t("apiCredentialProfiles:dialog.errors.userAgentPermission"),
        )
      }
      try {
        signal?.throwIfAborted()
        return await dispatch()
      } finally {
        // Native DNR calls are not cancellable. Keep the lease until cleanup
        // settles even if the caller already timed out; a late add must not
        // overlap the next account. A new owner repairs orphaned rules above.
        try {
          await dnr!.updateSessionRules({
            removeRuleIds: [HEADER_OVERRIDE_RULE_ID],
          })
        } catch (error) {
          logger.warn(
            "Failed to remove request header rule; next request must recover it",
            session
              ? "Private Cookie rule cleanup failed"
              : sanitizeHeaderOverrideError(error, custom),
          )
        }
      }
    },
  )
}

/** Bind credential headers once for an SDK, including auth-fallback retries. */
export function createHeaderOverrideFetch(overrides?: HeaderOverrides) {
  return (input: RequestInfo | URL, init?: RequestInit) =>
    fetchWithHeaderOverrides(input, init, overrides)
}
