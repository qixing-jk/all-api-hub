import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import type { NewApiDashboardAuthBundle } from "~/services/apiService/newApi/dashboardAuth"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
} from "~/services/apiTransport/type"
import {
  assertSiteTabOrigin,
  focusSiteTab,
  reloadSiteTabAndWait,
  resolveOrCreateSiteTab,
  SITE_TAB_REINJECT_RETRY_OPTIONS,
  waitForSiteTabReady,
} from "~/services/browsingContext/siteTabRecovery"
import {
  checkTempContextProtectionGuards,
  ProtectionPageTimeoutError,
} from "~/services/browsingContext/tempPage/tempContextProtectionGuards"
import { AuthTypeEnum } from "~/types"
import { sendTabMessageWithRetry } from "~/utils/browser/runtimeMessages"
import { injectContentScript } from "~/utils/browser/scripting"

import { createNewApiTokenInteraction } from "./browser"
import { NewApiAccessTokenCreation } from "./creation"
import { createTokenIssuanceJournal } from "./issuanceJournal"
import { NEW_API_TOKEN_VERIFICATION_ERRORS as VERIFICATION_ERRORS } from "./protocol"
import {
  isTokenSessionContentErrorCode,
  isTokenTabDisconnected,
  NewApiTokenSessionError,
  NEW_API_TOKEN_SESSION_ERRORS as SESSION_ERRORS,
} from "./sessionError"

/** Restore a missing receiver before checking a loaded page for challenges. */
async function ensureSessionReceiver(
  tabId: number,
  origin: string,
  checkProtection: boolean,
  abortSignal?: AbortSignal,
) {
  let injected = false
  const probe = (retry: boolean) =>
    sendTabMessageWithRetry(
      tabId,
      {
        action: RuntimeActionIds.ContentNewApiDashboardSessionAuth,
        expectedOrigin: origin,
      },
      {
        ...(retry ? SITE_TAB_REINJECT_RETRY_OPTIONS : { maxAttempts: 1 }),
        frameId: 0,
        abortSignal,
      },
    )
  try {
    // Preserve the existing document's verified session and avoid duplicate listeners.
    await probe(false)
  } catch (error) {
    if (!isTokenTabDisconnected(error)) throw error
    injected = await injectContentScript(tabId, origin)
    if (!injected)
      throw new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, tabId)
  }
  if (checkProtection) {
    if (injected) {
      try {
        await probe(true)
      } catch (error) {
        if (!isTokenTabDisconnected(error)) throw error
        throw new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, tabId)
      }
    }
    abortSignal?.throwIfAborted()
    const { verificationRequired } = await checkTempContextProtectionGuards({
      tabId,
    })
    if (verificationRequired)
      throw new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, tabId)
  }
  return injected
}

/** Reacquire within the selected tab only. Never rediscover a different tab automatically. */
async function prepareSession(
  tabId: number,
  origin: string,
  userId: string,
  {
    reconnect,
    checkProtection,
  }: { reconnect: boolean; checkProtection: boolean },
  abortSignal?: AbortSignal,
) {
  const injected = await ensureSessionReceiver(
    tabId,
    origin,
    checkProtection,
    abortSignal,
  )
  abortSignal?.throwIfAborted()
  let response:
    | { success: boolean; data?: NewApiDashboardAuthBundle; code?: unknown }
    | undefined
  const requestId = abortSignal ? crypto.randomUUID() : undefined
  const cancel = () => {
    // Stopping the local message wait does not stop the site's fetch or cache write.
    void sendTabMessageWithRetry(
      tabId,
      {
        action: RuntimeActionIds.ContentCancelNewApiTokenSession,
        expectedOrigin: origin,
        requestId,
      },
      { maxAttempts: 1, frameId: 0 },
    ).catch(() => undefined)
  }
  abortSignal?.addEventListener("abort", cancel, { once: true })
  try {
    response = await sendTabMessageWithRetry(
      tabId,
      {
        action: RuntimeActionIds.ContentPrepareNewApiTokenSession,
        expectedOrigin: origin,
        expectedIdentity: userId,
        requestId,
        ...(reconnect && { reconnect: true }),
      },
      {
        ...(injected ? SITE_TAB_REINJECT_RETRY_OPTIONS : { maxAttempts: 1 }),
        frameId: 0,
        abortSignal,
      },
    )
  } catch (error) {
    if (isTokenTabDisconnected(error))
      throw new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, tabId)
    throw error
  } finally {
    abortSignal?.removeEventListener("abort", cancel)
  }
  if (!response?.success)
    throw new NewApiTokenSessionError(
      isTokenSessionContentErrorCode(response?.code)
        ? response.code
        : SESSION_ERRORS.UNAVAILABLE,
      tabId,
    )
  const session = response.data
  if (
    !session?.token ||
    !session.sessionId ||
    !Number.isFinite(session.expiresAt) ||
    session.expiresAt <= Date.now() / 1000 ||
    session.user?.id == null
  )
    throw new NewApiTokenSessionError(SESSION_ERRORS.UNAVAILABLE, tabId)
  if (String(session.user.id) !== userId)
    throw new NewApiTokenSessionError(SESSION_ERRORS.IDENTITY_MISMATCH, tabId)
  return session
}

/** Focus the selected site tab so the user can sign in or switch accounts. */
export async function focusNewApiTokenTab(
  siteUrl: string,
  preferredTabId?: number,
) {
  await focusSiteTab(siteUrl, preferredTabId)
}

/** Keep the affected tab available for manual verification and reconnect. */
function handleTabWaitError(error: unknown, tabId?: number): never {
  if (error instanceof ProtectionPageTimeoutError)
    throw new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, tabId)
  throw error
}

/** Refresh the affected tab and return its ID once the site has loaded. */
export async function reloadNewApiTokenTab(
  siteUrl: string,
  preferredTabId?: number,
) {
  return reloadSiteTabAndWait({
    siteUrl,
    preferredTabId,
    createIfMissing: true,
  }).catch((error) => handleTabWaitError(error, preferredTabId))
}

/** Open a session-bound creator; only its independently checked PAT may enter the account form. */
export async function openNewApiAccessTokenCreation(
  siteUrl: string,
  userId: string,
  preferredTabId?: number,
) {
  if (!userId) throw new Error(VERIFICATION_ERRORS.INVALID_CONTEXT)
  const { tabId, origin, existing } = await resolveOrCreateSiteTab(
    siteUrl,
    preferredTabId,
  )
  const prepare = async (
    mode: "new" | "existing" | "reconnect" | "recover",
    signal?: AbortSignal,
  ) => {
    const existingTab =
      mode === "new" ? undefined : await assertSiteTabOrigin(tabId, origin)
    const waitForPage = !existingTab || existingTab.status === "loading"
    if (waitForPage)
      await waitForSiteTabReady(tabId, origin, signal, existingTab?.url).catch(
        (error) => handleTabWaitError(error, tabId),
      )
    signal?.throwIfAborted()
    return prepareSession(
      tabId,
      origin,
      userId,
      {
        reconnect: mode === "reconnect",
        checkProtection:
          !waitForPage && (mode === "recover" || mode === "reconnect"),
      },
      signal,
    )
  }
  // Only the user's retry targets a previous tab. Automatic recovery stays read-first.
  const session = await prepare(
    !existing ? "new" : preferredTabId === tabId ? "reconnect" : "existing",
  )
  const abort = new AbortController()
  const flow = new NewApiAccessTokenCreation(
    {
      baseUrl: origin,
      siteType: SITE_TYPES.NEW_API,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        userId,
        accessToken: session.token,
      },
      newApiSessionId: session.sessionId,
      fetchContext: {
        kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
        tabId,
        origin,
      },
      currentTabFallback: API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES.Forbid,
      directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
      allowAccountCredentialRecovery: false,
      abortSignal: abort.signal,
    },
    userId,
    {
      ...createNewApiTokenInteraction(tabId, origin),
      recover: (signal) => prepare("recover", signal),
    },
    createTokenIssuanceJournal(origin, userId),
  )
  return { tabId, flow, cancel: () => abort.abort() }
}
