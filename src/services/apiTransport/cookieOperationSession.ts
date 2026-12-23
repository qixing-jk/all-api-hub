import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { CookieRequestSession } from "~/services/apiTransport/headerOverrides"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { hasCookieInterceptorPermissions } from "~/services/permissions/permissionManager"
import { AuthTypeEnum } from "~/types"
import {
  hasCookieReadPermissionForUrl,
  sameCookieScope,
} from "~/utils/browser/cookieHelper"
import { getCookiesForDomain } from "~/utils/browser/cookies"
import {
  extractSessionCookieHeader,
  isSessionCookieName,
  normalizeCookieHeaderValue,
  parseCookieHeader,
  parseCookiePairs,
} from "~/utils/browser/cookieString"
import { t } from "~/utils/i18n/core"

type BrowserSnapshot = {
  cookies: browser.cookies.Cookie[]
  loginCookie?: string
  sessionParts?: browser.cookies.Cookie[]
  rejectedHeader?: string
}
type Snapshot = { header: string } | BrowserSnapshot

/** Compare only the login, including consecutive chunks for a split session. */
function loginCredential(header: string, name: string) {
  return name === "session"
    ? extractSessionCookieHeader(header)
    : parseCookieHeader(header).get(name)
}

/** All URL matches reference one capture. Never add parts after verifying identity. */
function bindSessionParts(
  snapshot: BrowserSnapshot,
  cookies: browser.cookies.Cookie[],
  primary: browser.cookies.Cookie[],
) {
  const isPart = (cookie: browser.cookies.Cookie) =>
    cookie.name.startsWith("session_") && isSessionCookieName(cookie.name)
  // An empty list binds a single-part login even if another path has chunks.
  snapshot.sessionParts ??= cookies.filter(
    (cookie) =>
      isPart(cookie) && primary.some((login) => sameCookieScope(login, cookie)),
  )
  const parts = snapshot.sessionParts
  if (parts.length) {
    const [login] = primary
    if (
      !login ||
      primary.length !== 1 ||
      parts.some(
        (part) => !cookies.includes(part) || !sameCookieScope(login, part),
      )
    )
      return null
  }
  return cookies.filter((cookie) => !isPart(cookie) || parts.includes(cookie))
}

const scopeUnavailable = (path?: string) =>
  new ApiError(
    t("messages:cookieTransport.scopeUnavailable"),
    undefined,
    path,
    API_ERROR_CODES.COOKIE_REQUEST_UNAVAILABLE,
  )

const permissionRequired = (path?: string) =>
  new ApiError(
    t("messages:cookieTransport.permissionRequired"),
    undefined,
    path,
    API_ERROR_CODES.COOKIE_PERMISSION_REQUIRED,
  )

/** Resolve the same saved credential for both capture and provider retry policy. */
export function getSavedCookieHeader(request: ApiServiceRequest): string {
  return (
    normalizeCookieHeaderValue(request.auth.cookie ?? "") ||
    normalizeCookieHeaderValue(request.cookieAuthSessionCookie ?? "")
  )
}

/** Capture credentials once and resolve URL-scoped cookies for each request in that operation. */
export function createCookieOperationSession({
  origin: originPolicy,
  loginCookieName,
}: {
  origin: string | ((request: ApiServiceRequest) => string)
  loginCookieName: string | ((request: ApiServiceRequest) => string)
}) {
  const snapshots = new WeakMap<ApiServiceRequest, Snapshot>()
  const followUps = new WeakMap<ApiServiceRequest["auth"], Snapshot>()
  const resolveOrigin = (request: ApiServiceRequest) =>
    typeof originPolicy === "string" ? originPolicy : originPolicy(request)
  const resolveLoginName = (request: ApiServiceRequest) =>
    typeof loginCookieName === "string"
      ? loginCookieName
      : loginCookieName(request)

  /** Saved headers have no path metadata to disambiguate two logins. */
  function checkedSavedHeader(request: ApiServiceRequest): string {
    const header = getSavedCookieHeader(request)
    if (!header) return ""
    const name = resolveLoginName(request)
    const values = new Set(
      parseCookiePairs(header)
        .filter(([key]) => key === name)
        .map(([, value]) => value),
    )
    if (values.size > 1) throw scopeUnavailable()
    return header
  }

  /** Only an active operation can read its snapshot or pass it to a follow-up. */
  function requireSnapshot(request: ApiServiceRequest): Snapshot {
    const snapshot = snapshots.get(request)
    if (!snapshot) throw new Error("Cookie operation session was not prepared")
    return snapshot
  }

  /**
   * Status readers shallow-copy the request to attach cancellation. A fresh
   * auth object keeps the snapshot local without putting cookies on the DTO.
   */
  function forFollowUp(request: ApiServiceRequest): ApiServiceRequest {
    const snapshot = requireSnapshot(request)
    const auth = { ...request.auth }
    followUps.set(auth, snapshot)
    return { ...request, auth }
  }

  /** Saved credentials never borrow ambient cookies; callers own rotation policy. */
  async function withSession<TRequest extends ApiServiceRequest, T>(
    request: TRequest,
    run: (request: TRequest) => Promise<T>,
    rejectedHeader?: string,
  ): Promise<T> {
    if (snapshots.has(request)) return run(request)
    // Caller cancellation covers the operation; only Cookie preparation has an overall limit.
    return runAbortableTask(
      async (signal) => {
        request = { ...request, abortSignal: signal }
        const origin = resolveOrigin(request)
        if (
          new URL(request.baseUrl).origin !== origin ||
          request.auth.authType !== AuthTypeEnum.Cookie
        ) {
          throw new ApiError(
            "Operation requires its console cookie session",
            undefined,
            undefined,
            API_ERROR_CODES.FEATURE_UNSUPPORTED,
          )
        }
        request.abortSignal?.throwIfAborted()
        const snapshot = await runAbortableTask(
          async (preparationSignal) => {
            const header = checkedSavedHeader(request)
            let snapshot: Snapshot = { header }
            if (!header) {
              const continued = followUps.get(request.auth)
              if (continued) return continued
              if (
                request.fetchContext?.incognito &&
                !request.fetchContext.cookieStoreId
              ) {
                throw scopeUnavailable()
              }
              if (!(await hasCookieReadPermissionForUrl(origin))) {
                throw permissionRequired()
              }
              // Domain capture preserves API path scoping; it does not import other sites.
              const cookies = await runAbortableTask(
                () =>
                  getCookiesForDomain(
                    new URL(origin).hostname,
                    request.fetchContext?.cookieStoreId,
                  ),
                {
                  signals: [preparationSignal],
                  timeoutMs: request.requestTimeoutMs ?? 15_000,
                },
              )
              snapshot = {
                cookies: cookies.map((cookie) => ({ ...cookie })),
                rejectedHeader,
              }
            }
            preparationSignal?.throwIfAborted()
            return snapshot
          },
          { signals: [signal], timeoutMs: 60_000 },
        )
        request.abortSignal?.throwIfAborted()
        const scoped = { ...request, auth: { ...request.auth } }
        snapshots.set(scoped, snapshot)
        try {
          return await run(scoped)
        } finally {
          snapshots.delete(scoped)
        }
      },
      {
        signals: [request.abortSignal, request.abortDeadline?.signal],
      },
    )
  }

  /** Bind one login credential while preserving every Cookie's URL scope. */
  function getSession(
    request: ApiServiceRequest,
    url: URL,
  ): CookieRequestSession {
    const origin = resolveOrigin(request)
    if (url.origin !== origin) {
      throw new ApiError(
        "Cookie operation cannot cross deployment origins",
        undefined,
        url.pathname,
        API_ERROR_CODES.FEATURE_UNSUPPORTED,
      )
    }
    const snapshot = requireSnapshot(request)
    let cookieHeader: string
    if ("header" in snapshot) {
      cookieHeader = snapshot.header
    } else {
      const cookies = snapshot.cookies.filter((cookie) => {
        const domain = cookie.domain.replace(/^\./, "")
        return (
          !cookie.partitionKey &&
          (cookie.hostOnly
            ? url.hostname === domain
            : url.hostname === domain || url.hostname.endsWith(`.${domain}`)) &&
          (!cookie.secure || url.protocol === "https:") &&
          (!cookie.expirationDate ||
            cookie.expirationDate > Date.now() / 1000) &&
          (url.pathname === cookie.path ||
            (url.pathname.startsWith(cookie.path) &&
              (cookie.path.endsWith("/") ||
                url.pathname[cookie.path.length] === "/")))
        )
      })
      const expectedLoginCookieName = resolveLoginName(request)
      const primary = cookies.filter(
        (cookie) => cookie.name === expectedLoginCookieName,
      )
      const logins = new Set(primary.map((cookie) => cookie.value))
      const loginCookie = logins.values().next().value
      const scopedCookies =
        expectedLoginCookieName === "session" && loginCookie
          ? bindSessionParts(snapshot, cookies, primary)
          : cookies
      if (
        logins.size > 1 ||
        !scopedCookies ||
        (snapshot.loginCookie !== undefined &&
          loginCookie !== snapshot.loginCookie)
      ) {
        throw scopeUnavailable(url.pathname)
      }
      // WAF/analytics Cookies alone do not establish a console login.
      if (loginCookie) {
        snapshot.loginCookie = loginCookie
        cookieHeader = scopedCookies
          .sort((a, b) => b.path.length - a.path.length)
          .map((cookie) => `${cookie.name}=${cookie.value}`)
          .join("; ")
        if (
          snapshot.rejectedHeader &&
          loginCredential(snapshot.rejectedHeader, expectedLoginCookieName) ===
            loginCredential(cookieHeader, expectedLoginCookieName)
        )
          cookieHeader = ""
      } else {
        cookieHeader = ""
      }
    }
    if (!cookieHeader)
      throw new ApiError(
        t("messages:cookieTransport.sessionUnavailable"),
        401,
        url.pathname,
        API_ERROR_CODES.HTTP_401,
      )
    return { origin, cookieHeader }
  }

  /** Select the browser's isolated Cookie transport, without console bearer credentials. */
  async function prepareRequest<TRequest extends ApiServiceRequest>(
    request: TRequest,
    url: URL,
  ) {
    const cookieSession = getSession(request, url)
    const firefox = import.meta.env.BROWSER === "firefox"
    if (firefox && !(await hasCookieInterceptorPermissions()))
      throw permissionRequired(url.pathname)
    request.abortSignal?.throwIfAborted()
    return {
      request: {
        ...request,
        auth: {
          ...request.auth,
          accessToken: undefined,
          ...(firefox ? { cookie: cookieSession.cookieHeader } : {}),
        },
        ...(firefox
          ? {
              cookieSession: undefined,
              fetchContext: undefined,
              forceTempWindow: false,
            }
          : { cookieSession }),
      },
      transport: {
        currentTabTransport: "disabled" as const,
        ...(firefox ? { tempWindowFallback: {} } : {}),
      },
    }
  }

  return {
    withSession,
    checkedSavedHeader,
    getSession,
    prepareRequest,
    forFollowUp,
  }
}
