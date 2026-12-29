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
  TabLoadTimeoutError,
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

/** A tab can leave the site while a guard runs or before its wait expires. */
async function siteChallengeError(
  tabId: number,
  origin: string,
  verificationMatchesOrigin: boolean,
  fallback:
    | typeof SESSION_ERRORS.UNAVAILABLE
    | typeof SESSION_ERRORS.RELOAD_REQUIRED = SESSION_ERRORS.UNAVAILABLE,
) {
  if (!verificationMatchesOrigin)
    return new NewApiTokenSessionError(fallback, tabId)
  try {
    await assertSiteTabOrigin(tabId, origin)
  } catch {
    return new NewApiTokenSessionError(fallback, tabId)
  }
  return new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, tabId)
}

/** Restore a missing receiver before document or protection checks depend on it. */
async function ensureSessionReceiver(
  tabId: number,
  origin: string,
  checkProtection: boolean,
  abortSignal?: AbortSignal,
) {
  const probe = async (retry: boolean) => {
    try {
      const response = await sendTabMessageWithRetry(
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
      // A receiver with no cached session explicitly replies null. Chromium
      // can resolve without a reply when the listener has been removed.
      return response !== undefined
    } catch (error) {
      if (!isTokenTabDisconnected(error)) throw error
      return false
    }
  }
  const missing = !(await probe(false))
  if (missing) {
    const injected = await injectContentScript(
      tabId,
      origin,
      () => !abortSignal?.aborted,
    )
    if (!injected || (checkProtection && !(await probe(true))))
      throw new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, tabId)
  }
  if (checkProtection) {
    abortSignal?.throwIfAborted()
    const guards = await checkTempContextProtectionGuards({
      tabId,
      expectedOrigin: origin,
    })
    if (guards.verificationRequired)
      throw await siteChallengeError(
        tabId,
        origin,
        guards.verificationMatchesOrigin === true,
      )
  }
  return missing
}

/** Reacquire within the selected tab only. Never rediscover a different tab automatically. */
async function prepareSession(
  tabId: number,
  origin: string,
  userId: string,
  { reconnect, injected }: { reconnect: boolean; injected: boolean },
  abortSignal?: AbortSignal,
) {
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
        // The document receiving preparation can already be a protection page.
        checkPage: true,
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
  cookieStoreId?: string,
  signal?: AbortSignal,
) {
  await focusSiteTab(siteUrl, preferredTabId, cookieStoreId, signal)
}

/** Refresh the affected tab and return its ID once the site has loaded. */
export async function reloadNewApiTokenTab(
  siteUrl: string,
  preferredTabId?: number,
  cookieStoreId?: string,
  setupSignal?: AbortSignal,
) {
  return reloadSiteTabAndWait({
    siteUrl,
    preferredTabId,
    cookieStoreId,
    signal: setupSignal,
    createIfMissing: true,
    mapWaitError: (error, tabId, origin) =>
      error instanceof ProtectionPageTimeoutError
        ? siteChallengeError(
            tabId,
            origin,
            error.verificationMatchesOrigin,
            SESSION_ERRORS.RELOAD_REQUIRED,
          )
        : new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, tabId),
  })
}

/** Open a session-bound creator; only its independently checked PAT may enter the account form. */
export async function openNewApiAccessTokenCreation(
  siteUrl: string,
  userId: string,
  reconnect?: { preferredTabId?: number; cookieStoreId?: string },
  onTabSelected?: (tabId: number, cookieStoreId?: string) => void,
  setupSignal?: AbortSignal,
) {
  if (!userId) throw new Error(VERIFICATION_ERRORS.INVALID_CONTEXT)
  setupSignal?.throwIfAborted()
  const { tabId, origin, existing, cookieStoreId } =
    await resolveOrCreateSiteTab(
      siteUrl,
      reconnect?.preferredTabId,
      reconnect?.cookieStoreId,
      setupSignal,
    )
  setupSignal?.throwIfAborted()
  // Publish the target before a browser error can interrupt setup.
  onTabSelected?.(tabId, cookieStoreId)
  const prepare = async (
    mode: "new" | "existing" | "reconnect" | "recover",
    signal?: AbortSignal,
  ) => {
    const existingTab =
      mode === "new" ? undefined : await assertSiteTabOrigin(tabId, origin)
    const recovering = mode === "recover" || mode === "reconnect"
    let injected = false
    const onWaitError = async (error: unknown) => {
      // Keep both recovery actions bound to the selected tab even before
      // the first session exists. A reconnect must check that page again.
      if (error instanceof TabLoadTimeoutError)
        throw new NewApiTokenSessionError(SESSION_ERRORS.UNAVAILABLE, tabId)
      if (error instanceof ProtectionPageTimeoutError)
        throw await siteChallengeError(
          tabId,
          origin,
          error.verificationMatchesOrigin,
        )
      throw error
    }
    if (existingTab?.status === "loading") {
      // Injection can itself wait for document_idle while a script blocks parsing.
      await waitForSiteTabReady(tabId, origin, signal, {
        url: existingTab.url,
        prepareForProbe: async (waitSignal) => {
          injected = await ensureSessionReceiver(
            tabId,
            origin,
            false,
            waitSignal,
          )
        },
      }).catch(onWaitError)
    } else {
      if (!existingTab)
        await waitForSiteTabReady(tabId, origin, signal).catch(onWaitError)
      signal?.throwIfAborted()
      injected = await ensureSessionReceiver(tabId, origin, recovering, signal)
    }
    return prepareSession(
      tabId,
      origin,
      userId,
      {
        reconnect: mode === "reconnect",
        injected,
      },
      signal,
    )
  }
  // A manual retry stays explicit even if the original tab closed or navigated away.
  const session = await prepare(
    !existing ? "new" : reconnect ? "reconnect" : "existing",
    setupSignal,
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
        reportPageHide: true,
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
