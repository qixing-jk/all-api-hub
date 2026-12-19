import {
  readIdentityCookie,
  readIdentityJwtExpiry,
  readIdentityStorageRecord,
  readIdentityStorageString,
} from "~/services/accountBrowserSession/localIdentityState"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { getSub2ApiBrowserSessionDeployment } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import {
  parseSub2ApiEnvelope,
  parseSub2ApiUserIdentity,
} from "~/services/apiService/sub2api/parsing"
import {
  SUB2API_AUTH_ME_ENDPOINT,
  SUB2API_AUTH_REFRESH_ENDPOINT,
} from "~/services/apiService/sub2api/type"
import type { ApiTransportBrowserSessionBinding } from "~/services/apiTransport/type"

type Deployment = NonNullable<
  ReturnType<typeof getSub2ApiBrowserSessionDeployment>
>

const COOKIE_BEARER_READ_PATHS = new Set([
  SUB2API_AUTH_ME_ENDPOINT,
  "/api/v1/usage/stats",
  "/api/v1/user/points",
])

const CONNECTION_TIMEOUT_MS = 30_000

// Wei-Shaw/sub2api/frontend/src/stores/auth.ts: website-owned session storage.
export const SUB2API_AUTH_STORAGE_KEYS = {
  accessToken: "auth_token",
  refreshToken: "refresh_token",
  tokenExpiresAt: "token_expires_at",
  authUser: "auth_user",
  pendingAuthSession: "pending_auth_session",
} as const

/** Reads the website session and earliest known expiry without rotating it. */
export function readSub2ApiBrowserToken() {
  const storedExpiry = readIdentityStorageString(
    SUB2API_AUTH_STORAGE_KEYS.tokenExpiresAt,
  )
  const storedExpiresAt = storedExpiry ? Number.parseInt(storedExpiry, 10) : NaN
  const token = readIdentityStorageString(SUB2API_AUTH_STORAGE_KEYS.accessToken)
  const jwtExpiresAt = token ? readIdentityJwtExpiry(token) : undefined
  return {
    token,
    expiresAt:
      Number.isFinite(storedExpiresAt) && typeof jwtExpiresAt === "number"
        ? Math.min(storedExpiresAt, jwtExpiresAt)
        : Number.isFinite(storedExpiresAt)
          ? storedExpiresAt
          : jwtExpiresAt,
  }
}

/** Clears the website's local session after its logout endpoint has completed. */
export function clearSub2ApiBrowserSession() {
  for (const key of Object.values(SUB2API_AUTH_STORAGE_KEYS)) {
    localStorage.removeItem(key)
  }
}

/** Keeps all website credentials within the original isolated content document. */
export function createSub2ApiCookieBearerSession(deployment: Deployment) {
  let lease:
    | {
        id: string
        userId: string
        username: string
        bearer: string
        csrf: string
        expiresAt: number
      }
    | undefined
  let uncertainRefresh: { csrf: string; deadline: AbortSignal } | undefined

  const readUserId = () =>
    normalizeAccountIdentity(
      readIdentityStorageRecord(SUB2API_AUTH_STORAGE_KEYS.authUser)?.id,
    )
  const csrfCookie = () => readIdentityCookie(deployment.csrfCookie)
  const currentIdentity = () => {
    if (
      lease &&
      (location.origin !== deployment.origin ||
        lease.expiresAt <= Date.now() ||
        readUserId() !== lease.userId)
    ) {
      lease = undefined
    }
    return lease
  }
  const current = () => {
    const session = currentIdentity()
    // Rotation revokes the bearer. Keep the document identity for a pending challenge.
    if (session && csrfCookie() !== session.csrf) session.bearer = ""
    return session?.bearer ? session : undefined
  }
  const describe = (expectedUserId?: string) => {
    const session = current()
    if (!session || (expectedUserId && session.userId !== expectedUserId))
      return null
    return {
      id: session.id,
      userId: session.userId,
      username: session.username,
    }
  }

  return {
    describe,
    async connect(
      expectedUserId?: string,
      onRateLimit?: (retryAfter?: string) => void,
      checkInLeaseId?: string,
    ) {
      // The native challenge can rotate CSRF. Only the still-live document
      // that admitted this check-in may exchange that rotation for a new lease.
      if (checkInLeaseId !== undefined) {
        const prior = currentIdentity()
        if (
          !deployment.checkIn ||
          prior?.id !== checkInLeaseId ||
          prior.userId !== expectedUserId
        )
          return null
      }
      const existing = describe(expectedUserId)
      if (existing) return existing
      if (location.origin !== deployment.origin || !navigator.locks?.request)
        return null

      const signal = AbortSignal.timeout(CONNECTION_TIMEOUT_MS)
      return navigator.locks.request(
        deployment.renewalLock,
        { ifAvailable: true },
        async (lock) => {
          const csrf = csrfCookie()
          const userId = readUserId()
          // A lost response may hide a committed refresh. Only a new user command
          // can retry the same cookie once the original connection deadline passes.
          if (
            !lock ||
            !csrf ||
            (csrf === uncertainRefresh?.csrf &&
              (checkInLeaseId !== undefined ||
                !uncertainRefresh.deadline.aborted)) ||
            !userId ||
            (expectedUserId && userId !== expectedUserId) ||
            location.origin !== deployment.origin
          )
            return null
          const assertResponse = (response: Response) => {
            if (response.status === 401) lease = undefined
            if (response.status === 429) {
              uncertainRefresh = undefined
              onRateLimit?.(response.headers.get("Retry-After") ?? undefined)
            }
            if (!response.ok) throw new Error("Browser session request failed")
            return response.json() as Promise<unknown>
          }
          uncertainRefresh = { csrf, deadline: signal }
          try {
            const refreshResponse = await fetch(
              new URL(SUB2API_AUTH_REFRESH_ENDPOINT, deployment.origin).href,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "X-CSRF-Token": csrf,
                },
                body: "{}",
                credentials: "include",
                redirect: "error",
                cache: "no-store",
                signal,
              },
            )
            if (
              refreshResponse.status === 401 ||
              refreshResponse.status === 403
            )
              uncertainRefresh = undefined
            const refresh = parseSub2ApiEnvelope<{
              access_token?: unknown
              expires_in?: unknown
            }>(
              await assertResponse(refreshResponse),
              SUB2API_AUTH_REFRESH_ENDPOINT,
            )
            const bearer =
              typeof refresh.access_token === "string"
                ? refresh.access_token.trim()
                : ""
            const expiresIn = refresh.expires_in
            if (
              !bearer ||
              /\s/.test(bearer) ||
              typeof expiresIn !== "number" ||
              !Number.isFinite(expiresIn) ||
              expiresIn <= 0
            )
              return null
            const expiresAt = Date.now() + expiresIn * 1000
            const refreshedCsrf = csrfCookie()
            if (!refreshedCsrf || readUserId() !== userId) return null
            const identity = parseSub2ApiUserIdentity(
              parseSub2ApiEnvelope(
                await assertResponse(
                  await fetch(
                    new URL(SUB2API_AUTH_ME_ENDPOINT, deployment.origin).href,
                    {
                      method: "GET",
                      headers: { Authorization: `Bearer ${bearer}` },
                      credentials: "omit",
                      redirect: "error",
                      cache: "no-store",
                      signal,
                    },
                  ),
                ),
                SUB2API_AUTH_ME_ENDPOINT,
              ),
            )
            if (
              String(identity.userId) !== userId ||
              readUserId() !== userId ||
              csrfCookie() !== refreshedCsrf ||
              location.origin !== deployment.origin
            )
              return null
            lease = {
              id: crypto.randomUUID(),
              userId,
              username: identity.username,
              bearer,
              csrf: refreshedCsrf,
              expiresAt,
            }
            uncertainRefresh = undefined
            return describe(expectedUserId)
          } catch {
            return null
          }
        },
      )
    },
    async read(
      url: URL,
      binding: ApiTransportBrowserSessionBinding,
      options: RequestInit,
      dispatch: (options: RequestInit) => Promise<Response>,
    ) {
      const active = current()
      if (
        !active ||
        active.id !== binding.id ||
        active.userId !== binding.userId ||
        url.origin !== deployment.origin ||
        url.username ||
        url.password ||
        !(
          COOKIE_BEARER_READ_PATHS.has(url.pathname) ||
          deployment.readPaths?.some(
            (path) =>
              url.pathname === path || url.pathname.startsWith(`${path}/`),
          )
        ) ||
        (options.method ?? "GET").toUpperCase() !== "GET"
      )
        return new Response(null, { status: 401 })
      const headers = new Headers(options.headers)
      headers.set("Authorization", `Bearer ${active.bearer}`)
      const response = await dispatch({
        ...options,
        headers,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
      })
      if (response.status === 401 && lease === active) lease = undefined
      if (current() !== active) return new Response(null, { status: 401 })
      return response
    },
    async write(
      url: URL,
      binding: ApiTransportBrowserSessionBinding,
      options: RequestInit,
      dispatch: (options: RequestInit) => Promise<Response>,
    ) {
      const active = current()
      const pathAllowed = deployment.writePaths?.some(
        (path) => url.pathname === path || url.pathname.startsWith(`${path}/`),
      )
      const method = (options.method ?? "GET").toUpperCase()
      if (
        !active ||
        active.id !== binding.id ||
        active.userId !== binding.userId ||
        url.origin !== deployment.origin ||
        url.username ||
        url.password ||
        !(
          pathAllowed ||
          (method === "POST" && url.pathname === deployment.checkIn?.path)
        ) ||
        !["POST", "PUT", "PATCH", "DELETE"].includes(method)
      )
        return new Response(null, { status: 401 })
      const headers = new Headers(options.headers)
      headers.set("Authorization", `Bearer ${active.bearer}`)
      headers.set("X-CSRF-Token", active.csrf)
      const response = await dispatch({
        ...options,
        headers,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
      })
      // A completed mutation belongs to its caller even if the lease has expired.
      if (response.status === 401 && lease === active) lease = undefined
      return response
    },
  }
}

let documentSession:
  ReturnType<typeof createSub2ApiCookieBearerSession> | undefined

/** Resolves the capability from the live document, independently of the sender. */
export function getSub2ApiDocumentCookieBearerSession() {
  const deployment = getSub2ApiBrowserSessionDeployment(location.origin)
  if (!deployment) return
  return (documentSession ??= createSub2ApiCookieBearerSession(deployment))
}
