import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { getAccountBrowserSessionTabs } from "~/services/accountBrowserSession"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { getSub2ApiBrowserSessionPolicy } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import { ApiError } from "~/services/apiTransport/errors"
import { executePreparedRequest } from "~/services/apiTransport/requestExecution"
import {
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
  type ApiServiceRequest,
  type ApiTransportFetchContext,
} from "~/services/apiTransport/type"
import { sendTabMessageWithRetry } from "~/utils/browser/runtimeMessages"

import { SUB2API_AUTH_REFRESH_ENDPOINT } from "../type"

type Request = {
  baseUrl: string
  expectedUserId?: string
  fetchContext?: ApiTransportFetchContext
  abortSignal?: AbortSignal
  requestScheduling?: ApiServiceRequest["requestScheduling"]
}

type Reply = {
  session?: { id: string; userId: string; username: string } | null
  rateLimited?: boolean
  retryAfter?: string
}

/** Use only the selected, already open regular-store document. */
async function findBrowserSession(
  request: Request,
  intent: "describe" | "connect" | { checkInLeaseId: string },
) {
  const policy = getSub2ApiBrowserSessionPolicy({ url: request.baseUrl })
  if (!policy?.supported || request.fetchContext?.incognito) return null
  const { origin } = policy.deployment
  const context = request.fetchContext
  const binding =
    context?.kind === API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB
      ? context.browserSession
      : undefined
  if (
    context?.kind === API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB &&
    context.origin !== origin
  )
    return null
  const tabs = await getAccountBrowserSessionTabs(origin, {
    incognito: false,
    defaultCookieStoreOnly: true,
  })
  const candidates = tabs.filter(
    (tab) =>
      (context?.kind !== API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB ||
        context.tabId === tab.id) &&
      (!context?.cookieStoreId || context.cookieStoreId === tab.cookieStoreId),
  )
  const read = async (tab: (typeof candidates)[number], renew: boolean) => {
    if (typeof tab.id !== "number") return null
    const tabId = tab.id
    const send = (signal?: AbortSignal) =>
      sendTabMessageWithRetry<Reply>(
        tabId,
        {
          action: renew
            ? RuntimeActionIds.ContentConnectSub2ApiBrowserSession
            : RuntimeActionIds.ContentDescribeSub2ApiBrowserSession,
          origin,
          expectedUserId: request.expectedUserId,
          ...(typeof intent === "object" ? intent : {}),
        },
        { frameId: 0, maxAttempts: 1, abortSignal: signal },
      )
    const reply = renew
      ? await executePreparedRequest(
          {
            baseUrl: origin,
            siteType: SITE_TYPES.SUB2API,
            abortSignal: request.abortSignal,
            requestScheduling: request.requestScheduling,
          },
          {
            url: new URL(SUB2API_AUTH_REFRESH_ENDPOINT, origin).href,
            options: { method: "POST" },
          },
          async ({ options, onRateLimit }) => {
            const result = await send(options.signal ?? undefined)
            if (result?.rateLimited) onRateLimit(result.retryAfter)
            return result
          },
        )
      : await send(request.abortSignal)
    if (reply?.rateLimited)
      throw new ApiError(
        "Browser session rate limited",
        429,
        SUB2API_AUTH_REFRESH_ENDPOINT,
      )
    const session = reply?.session
    if (
      typeof session?.id !== "string" ||
      !session.id ||
      typeof session.username !== "string" ||
      !normalizeAccountIdentity(session.userId) ||
      (request.expectedUserId && session.userId !== request.expectedUserId) ||
      (typeof intent === "string" && binding && binding.id !== session.id)
    )
      return null
    return {
      userId: session.userId,
      username: session.username,
      fetchContext: {
        kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId,
        origin,
        ...(tab.cookieStoreId ? { cookieStoreId: tab.cookieStoreId } : {}),
        browserSession: { id: session.id, userId: session.userId },
      },
    }
  }
  // Only the admitted document can resume a check-in. Never try another tab.
  if (typeof intent === "object") {
    request.abortSignal?.throwIfAborted()
    return candidates[0] ? read(candidates[0], true) : null
  }
  for (const tab of candidates) {
    request.abortSignal?.throwIfAborted()
    const existing = await read(tab, false).catch(() => null)
    if (existing) return existing
  }
  request.abortSignal?.throwIfAborted()
  // Only a connect command selects a single tab to renew, even on failure.
  return intent === "connect" && candidates[0]
    ? await read(candidates[0], true)
    : null
}

/** Explicit dialog action. Passive callers must use resolveSub2ApiBrowserSession. */
export function connectSub2ApiBrowserSession(request: Request) {
  return findBrowserSession(request, "connect")
}

/** Revalidate the admitted document after the native check-in challenge. */
export async function resumeSub2ApiCheckInSession(request: ApiServiceRequest) {
  const context = request.fetchContext
  const expectedUserId = normalizeAccountIdentity(request.auth.userId)
  if (
    context?.kind !== API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB ||
    !context.browserSession?.id ||
    context.browserSession.userId !== expectedUserId ||
    !expectedUserId
  )
    return null
  const session = await findBrowserSession(
    {
      baseUrl: request.baseUrl,
      expectedUserId,
      fetchContext: context,
      requestScheduling: request.requestScheduling,
      abortSignal: request.abortSignal ?? request.abortDeadline?.signal,
    },
    { checkInLeaseId: context.browserSession.id },
  )
  return session?.fetchContext ?? null
}

/** Looks up an existing document lease for an expected saved identity. */
export async function resolveSub2ApiBrowserSession(request: Request) {
  return request.expectedUserId ? findBrowserSession(request, "describe") : null
}
