import {
  composeForRequest,
  selectForStorage,
  type ConsoleCookieBinding,
} from "~/services/accountSiteDefinitions/accountCookies"
import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { CookieRequestSession } from "~/services/apiTransport/headerOverrides"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { hasCookieInterceptorPermissions } from "~/services/permissions/permissionManager"
import { AuthTypeEnum } from "~/types"
import {
  getCookieHeaderForUrl,
  hasCookieReadPermissionForUrl,
  matchesConsoleCookieScope,
  sameCookieScope,
  serializeBrowserCookies,
} from "~/utils/browser/cookieHelper"
import { getCookiesForDomain } from "~/utils/browser/cookies"
import {
  GENERIC_SESSION_COOKIE_NAME,
  isSessionCookieName,
  normalizeCookieHeaderValue,
  parseCookieHeader,
} from "~/utils/browser/cookieString"
import { t } from "~/utils/i18n/core"

type BrowserSnapshot = {
  cookies: browser.cookies.Cookie[]
  loginCookie?: string
  sessionParts?: browser.cookies.Cookie[]
  rejectedHeader?: string
}
type Snapshot = { header: string } | BrowserSnapshot

/** No new request was dispatched, so the original provider rejection still applies. */
export class UnchangedRejectedCookieError extends ApiError {}

/** Compare only the bound login fields, ignoring unrelated Cookies and header order. */
function sameRejectedLogin(
  rejected: string,
  candidate: string,
  name: string,
  companion?: string,
) {
  if (name === GENERIC_SESSION_COOKIE_NAME)
    return (
      selectForStorage(undefined, "", rejected) ===
      selectForStorage(undefined, "", candidate)
    )
  const saved = parseCookieHeader(rejected)
  const candidateCookies = parseCookieHeader(candidate)
  return (
    saved.get(name) === candidateCookies.get(name) &&
    (!companion || saved.get(companion) === candidateCookies.get(companion))
  )
}

/** All URL matches reference one capture. Never add parts after verifying identity. */
function bindSessionParts(
  snapshot: BrowserSnapshot,
  cookies: browser.cookies.Cookie[],
  primary: browser.cookies.Cookie[],
) {
  const isPart = (cookie: browser.cookies.Cookie) =>
    cookie.name.startsWith(`${GENERIC_SESSION_COOKIE_NAME}_`) &&
    isSessionCookieName(cookie.name)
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

/** A saved login or browser store cannot be bound to the requested deployment. */
export const cookieScopeUnavailable = (path?: string) =>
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

/** Only browser paths that already supplement a login may request extra Cookies. */
export async function composeBrowserCookieSession(
  binding: ConsoleCookieBinding,
  target: URL,
  storeId?: string,
): Promise<CookieRequestSession> {
  if (!composeForRequest(binding, target))
    throw cookieScopeUnavailable(target.pathname)
  if (
    import.meta.env.BROWSER === "firefox" &&
    !(await hasCookieInterceptorPermissions())
  )
    throw permissionRequired(target.pathname)
  const browserHeader = await getCookieHeaderForUrl(target.href, {
    includeSession: false,
    storeId,
    consoleScope: true,
  })
  const cookieHeader = composeForRequest(binding, target, browserHeader)
  if (!cookieHeader) throw cookieScopeUnavailable(target.pathname)
  return { origin: binding.origin, cookieHeader }
}

/** Capture credentials once and resolve URL-scoped cookies for each request in that operation. */
export function createCookieOperationSession({
  siteType,
  origin: originPolicy,
  loginCookieName,
  companion,
}: {
  siteType: NonNullable<ApiServiceRequest["siteType"]>
  companion?: string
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
    if (
      !composeForRequest(
        {
          origin: resolveOrigin(request),
          loginCookieName: resolveLoginName(request),
          cookieHeader: header,
        },
        new URL(request.baseUrl),
      )
    )
      throw cookieScopeUnavailable()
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
                throw cookieScopeUnavailable()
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
      const cookies = snapshot.cookies.filter((cookie) =>
        matchesConsoleCookieScope(
          cookie,
          url,
          request.fetchContext?.cookieStoreId,
        ),
      )
      const expectedLoginCookieName = resolveLoginName(request)
      const primary = cookies.filter(
        (cookie) => cookie.name === expectedLoginCookieName,
      )
      const logins = new Set(primary.map((cookie) => cookie.value))
      const loginCookie = logins.values().next().value
      const scopedCookies =
        expectedLoginCookieName === GENERIC_SESSION_COOKIE_NAME && loginCookie
          ? bindSessionParts(snapshot, cookies, primary)
          : cookies
      if (
        logins.size > 1 ||
        !scopedCookies ||
        (snapshot.loginCookie !== undefined &&
          loginCookie !== snapshot.loginCookie)
      ) {
        throw cookieScopeUnavailable(url.pathname)
      }
      // WAF/analytics Cookies alone do not establish a console login.
      if (loginCookie) {
        snapshot.loginCookie = loginCookie
        cookieHeader = serializeBrowserCookies(
          scopedCookies.sort((a, b) => b.path.length - a.path.length),
        )
        if (
          snapshot.rejectedHeader &&
          sameRejectedLogin(
            snapshot.rejectedHeader,
            cookieHeader,
            expectedLoginCookieName,
            companion,
          )
        )
          throw new UnchangedRejectedCookieError(
            t("messages:cookieTransport.sessionUnavailable"),
            401,
            url.pathname,
            API_ERROR_CODES.HTTP_401,
          )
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

  /** Select the browser's isolated Cookie transport, deriving a Bearer only where required. */
  async function prepareRequest<TRequest extends ApiServiceRequest>(
    request: TRequest,
    url: URL,
    deriveAccessToken?: (header: string) => string,
  ) {
    const cookieSession = getSession(request, url)
    const accessToken = deriveAccessToken?.(cookieSession.cookieHeader)
    const firefox = import.meta.env.BROWSER === "firefox"
    if (
      firefox &&
      request.fetchContext?.incognito &&
      !request.fetchContext.cookieStoreId
    )
      throw cookieScopeUnavailable(url.pathname)
    if (firefox && !(await hasCookieInterceptorPermissions()))
      throw permissionRequired(url.pathname)
    request.abortSignal?.throwIfAborted()
    return {
      request: {
        ...request,
        auth: {
          ...request.auth,
          accessToken,
          ...(firefox ? { cookie: cookieSession.cookieHeader } : {}),
        },
        ...(firefox
          ? {
              cookieSession: undefined,
              firefoxCookieBinding: {
                ...cookieSession,
                siteType,
                loginCookieName: resolveLoginName(request),
                companion,
                storeId: request.fetchContext?.cookieStoreId,
                incognito: request.fetchContext?.incognito,
              },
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
