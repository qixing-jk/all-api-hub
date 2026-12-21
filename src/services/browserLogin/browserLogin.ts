import {
  BROWSER_LOGIN_FAILURE_REASONS,
  BROWSER_LOGIN_PAGE_TIMEOUT_MS,
  BROWSER_LOGIN_STATUS,
  LOGIN_VERIFICATION_REASONS,
} from "~/constants/browserLogin"
import type {
  BrowserLoginFailureReason,
  BrowserLoginSessionMode,
  LoginVerificationReason,
} from "~/constants/browserLogin"
import { TURNSTILE_MANUAL_WAIT_MS } from "~/constants/turnstile"
import type {
  AccountAuthenticatedSession,
  AccountLoginCredential,
} from "~/services/apiAdapters/contracts/accountLogin"
import {
  composeAbortSignals,
  runAbortableTask,
} from "~/services/apiTransport/abortableTask"
import { resolveTempWindowSize } from "~/services/browsingContext/tempPage/windowSize"
import { createKeyedTaskQueue } from "~/services/core/keyedTaskQueue"
import { isAllowedIncognitoAccess } from "~/utils/browser/runtime"
import {
  isMessageReceiverUnavailableError,
  sendTabMessageWithRetry,
} from "~/utils/browser/runtimeMessages"
import {
  getTab,
  onTabRemoved,
  onTabUpdated,
  queryTabs,
  removeTab,
  updateTab,
} from "~/utils/browser/tabs"
import {
  createWindow,
  onWindowRemoved,
  removeWindow,
} from "~/utils/browser/windows"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

import { BrowserLoginResponseError } from "./contentResponse"
import { waitForBrowserLoginPageProtection } from "./pageProtection"
import {
  getLoginVerificationContext,
  registerLoginVerificationContext,
  requestLoginVerificationAssist,
} from "./verificationContexts"

const logger = createLogger("BrowserLogin")
const KEEPALIVE_INTERVAL_MS = 20 * 1000
const CLEANUP_TIMEOUT_MS = 3_000
/**
 * How long a queued login waits for the shared session. Its clock starts
 * together with the flow ahead of it, so it only has to outlive that flow's own
 * bound: initial loading, protection before and after authorization, one
 * reminder deadline extension, and the content-script round trips.
 */
const SESSION_WAIT_TIMEOUT_MS =
  3 * BROWSER_LOGIN_PAGE_TIMEOUT_MS +
  2 * 60 * 1000 +
  3 * TURNSTILE_MANUAL_WAIT_MS +
  30 * 1000

// Browser flows that share a concurrency key act on the same site session, so
// they cannot run at the same time. Queue the later request instead of rejecting
// it, otherwise batch logins (for example one Linux DO and one GitHub account)
// fail with a misleading "login required" result.
const authenticationQueue = createKeyedTaskQueue()

// Concurrent logins for the same provider account share one browser flow
// instead of opening a second popup for the same identity.
const inFlightAuthentications = new Map<string, Promise<unknown>>()

interface OpenedAuthContext {
  tabId: number
  windowId?: number
}

export interface BrowserLoginInput {
  /** Cancels this caller's queued or active login and its owned browser context. */
  abortSignal?: AbortSignal
  expectedIdentity?: string
  origin: string
  requestId: string
  /**
   * Whether a person is expected to complete the provider sign-in in the popup.
   * Absent means one is: only a run nobody can interact with passes `false`.
   */
  attended?: boolean
  sessionMode?: BrowserLoginSessionMode
  captureCredential?: boolean
  onAuthenticated?: (session: AccountAuthenticatedSession) => Promise<void>
}

type BrowserLoginProtocolFailureStatus =
  | typeof BROWSER_LOGIN_STATUS.Unsupported
  | typeof BROWSER_LOGIN_STATUS.Cancelled
  | typeof BROWSER_LOGIN_STATUS.Failed
  | typeof BROWSER_LOGIN_STATUS.IdentityMismatch
  | typeof BROWSER_LOGIN_STATUS.InteractionRequired
  | typeof BROWSER_LOGIN_STATUS.Uncertain

export type BrowserLoginFailureStatus =
  BrowserLoginProtocolFailureStatus | typeof BROWSER_LOGIN_STATUS.SessionBusy

export type BrowserLoginResult<Evidence> =
  | {
      status: typeof BROWSER_LOGIN_STATUS.Authenticated
      evidence: Evidence
      identity: string
      credential?: AccountLoginCredential
    }
  | {
      status: BrowserLoginFailureStatus
      message?: string
      reason?: BrowserLoginFailureReason
    }

export interface BrowserLoginContext<Evidence> {
  authenticate(input: BrowserLoginInput): Promise<BrowserLoginResult<Evidence>>
}

export interface BrowserLoginContextOptions {
  /**
   * How long a queued login waits for the shared session before it reports
   * `BROWSER_LOGIN_STATUS.SessionBusy` instead of opening another popup.
   * Defaults to a bound that outlives one interactive login ahead of it.
   */
  sessionWaitTimeoutMs?: number
}

export interface BrowserLoginSession extends AccountAuthenticatedSession {
  tabId: number
  input: BrowserLoginInput
  sendSiteAction<T = unknown>(
    action: string,
    details?:
      Record<string, unknown> | (() => Promise<Record<string, unknown>>),
  ): Promise<T>
  /** Reads native post-submission evidence without blocking on page protection. */
  observeSubmittedAction<T = unknown>(
    action: string,
    details?: Record<string, unknown>,
  ): Promise<T>
  /** Provider interaction is outside the account origin and is explicitly scoped. */
  sendAuthorizationAction<T = unknown>(
    action: string,
    authorizationUrl: string,
    details?: Record<string, unknown>,
  ): Promise<T>
  assertOrigin(): Promise<void>
  canResetSession(): Promise<boolean>
  requestAssist(reason?: LoginVerificationReason): Promise<boolean>
  interactionDeadline(): number
  waitForTab(
    predicate: (tab: browser.tabs.Tab) => boolean,
    timeoutMs: number,
    onPending?: (tab: browser.tabs.Tab) => void,
  ): Promise<browser.tabs.Tab>
}

export interface BrowserLoginProtocol<Evidence> {
  id: string
  concurrencyKey: string
  displayName: string
  loginPath: string
  clearEvidenceAction: string
  preferIncognito?: boolean
  joinConcurrent?: boolean
  /** The adapter owns which credential its verified login context can export. */
  captureCredential?: (
    tabId: number,
    origin: string,
  ) => Promise<AccountLoginCredential | null>
  execute(session: BrowserLoginSession): Promise<BrowserLoginResult<Evidence>>
  failure?(error: unknown): BrowserLoginResult<Evidence>
}

class AuthCancelledError extends Error {}
class AuthTimeoutError extends Error {}

/** The page left the required origin before a content action was dispatched. */
export class BrowserLoginOriginMismatchError extends Error {
  constructor() {
    super("The authentication tab left the account origin.")
  }
}

/** Opens the user-visible popup used for the configured account login flow. */
async function openVisibleAuthContext(
  origin: string,
  loginPath: string,
  preferIncognito = false,
  attended = true,
): Promise<OpenedAuthContext> {
  const loginUrl = new URL(loginPath, origin)
  if (loginUrl.origin !== origin) {
    throw new Error("The login page must use the account origin.")
  }
  const opened = await createWindow({
    ...(preferIncognito
      ? { incognito: (await isAllowedIncognitoAccess()) === true }
      : {}),
    url: loginUrl.href,
    type: "popup",
    focused: attended,
    ...(await resolveTempWindowSize()),
  })
  if (!opened) throw new Error("A visible browser window could not be opened.")

  const windowId = opened.id
  const initialTab = opened.tabs?.find((tab) => typeof tab.id === "number")
  const tab =
    initialTab ??
    (typeof windowId === "number"
      ? (await queryTabs({ windowId })).find(
          (candidate) => typeof candidate.id === "number",
        )
      : undefined)
  if (typeof tab?.id !== "number") {
    if (typeof windowId === "number") await removeWindow(windowId)
    throw new Error("The authentication tab could not be opened.")
  }

  return {
    tabId: tab.id,
    ...(typeof windowId === "number" ? { windowId } : {}),
  }
}

/** Closes the temporary authentication popup or tab. */
async function closeAuthContext(context: OpenedAuthContext): Promise<void> {
  try {
    if (typeof context.windowId === "number") {
      await removeWindow(context.windowId)
    } else {
      await removeTab(context.tabId)
    }
  } catch {
    // The user may already have closed the tab/window.
  }
}

/** Waits for a tab state while listening for cancellation and bounded timeout. */
async function waitForTab(
  context: OpenedAuthContext,
  predicate: (tab: browser.tabs.Tab) => boolean,
  timeoutMs: number,
  onPending?: (tab: browser.tabs.Tab) => void,
  signal?: AbortSignal,
): Promise<browser.tabs.Tab> {
  return await new Promise((resolve, reject) => {
    let settled = false
    const finish = (outcome: { tab: browser.tabs.Tab } | { error: Error }) => {
      if (settled) return
      settled = true
      globalThis.clearTimeout(timeoutId)
      globalThis.clearInterval(keepaliveId)
      removeUpdated()
      removeTabClosed()
      removeWindowClosed()
      signal?.removeEventListener("abort", onAbort)
      if ("tab" in outcome) resolve(outcome.tab)
      else reject(outcome.error)
    }
    const inspect = (tab: browser.tabs.Tab) => {
      if (tab.id !== context.tabId) return
      if (predicate(tab)) finish({ tab })
      else onPending?.(tab)
    }
    const removeUpdated = onTabUpdated((tabId, _changeInfo, tab) => {
      if (tabId === context.tabId) inspect(tab)
    })
    const removeTabClosed = onTabRemoved((tabId) => {
      if (tabId === context.tabId) {
        finish({
          error: new AuthCancelledError("Authentication was cancelled."),
        })
      }
    })
    const removeWindowClosed = onWindowRemoved((windowId) => {
      if (windowId === context.windowId) {
        finish({
          error: new AuthCancelledError("Authentication was cancelled."),
        })
      }
    })
    const timeoutId = globalThis.setTimeout(
      () =>
        finish({ error: new AuthTimeoutError("Authentication timed out.") }),
      timeoutMs,
    )

    // Chrome MV3 workers may otherwise be suspended while the user is on the
    // identity provider. A scoped tabs API poll observes completion and keeps this
    // bounded user-visible operation alive without persisting credentials.
    const keepaliveId = globalThis.setInterval(() => {
      void getTab(context.tabId)
        .then(inspect)
        .catch(() => {
          finish({
            error: new AuthCancelledError("Authentication was cancelled."),
          })
        })
    }, KEEPALIVE_INTERVAL_MS)

    const onAbort = () =>
      finish({ error: new AuthCancelledError("Authentication was cancelled.") })
    signal?.addEventListener("abort", onAbort, { once: true })
    if (signal?.aborted) onAbort()

    void getTab(context.tabId)
      .then(inspect)
      .catch(() => {
        finish({
          error: new AuthCancelledError("Authentication was cancelled."),
        })
      })
  })
}

/** Rejects navigation outside the configured account origin. */
async function assertTabOrigin(
  context: OpenedAuthContext,
  origin: string,
): Promise<void> {
  const tab = await getTab(context.tabId)
  if (!tab.url || new URL(tab.url).origin !== origin) {
    throw new BrowserLoginOriginMismatchError()
  }
}

/** Sends a fixed content-script action to the authentication tab. */
async function sendContentMessage<T>(
  tabId: number,
  action: string,
  requestId: string,
  details: Record<string, unknown> = {},
  abortSignal?: AbortSignal,
): Promise<T> {
  try {
    return await sendTabMessageWithRetry<T>(
      tabId,
      { ...details, action, requestId },
      {
        // Retry only when the receiver is unavailable, before the action can run.
        // The shared helper never replays a dispatched action after a lost response.
        maxAttempts: 8,
        delayMs: 400,
        ...(abortSignal ? { abortSignal } : {}),
      },
    )
  } catch (error) {
    abortSignal?.throwIfAborted()
    if (isMessageReceiverUnavailableError(error)) throw error
    // Once delivery is possible, losing the reply cannot prove the site action failed.
    throw new BrowserLoginResponseError(
      BROWSER_LOGIN_FAILURE_REASONS.NetworkError,
      true,
    )
  }
}

/** Owns browser lifetime and cleanup; protocols own execution and evidence. */
async function authenticateBrowserLogin<Evidence>(
  flow: BrowserLoginProtocol<Evidence>,
  input: BrowserLoginInput,
): Promise<BrowserLoginResult<Evidence>> {
  const ownerClosed = new AbortController()
  const cancellation = composeAbortSignals([
    input.abortSignal,
    ownerClosed.signal,
  ])
  const signal = cancellation.signal
  let disposeTabClosed: (() => void) | undefined
  let disposeWindowClosed: (() => void) | undefined
  let context: OpenedAuthContext | null = null
  let authenticated = false
  let disposeVerification: (() => void) | undefined
  let interactionDeadline = 0
  let openedReminder = false
  const active = <T>(task: () => Promise<T>) =>
    runAbortableTask(task, { signals: [signal] })
  try {
    signal?.throwIfAborted()
    if (input.onAuthenticated && !input.expectedIdentity)
      return { status: BROWSER_LOGIN_STATUS.Failed }
    context = await openVisibleAuthContext(
      input.origin,
      flow.loginPath,
      flow.preferIncognito,
      input.attended !== false,
    )
    await waitForTab(
      context,
      (tab) =>
        tab.status === "complete" &&
        Boolean(tab.url?.startsWith(`${input.origin}/`)),
      BROWSER_LOGIN_PAGE_TIMEOUT_MS,
      undefined,
      signal,
    )
    await assertTabOrigin(context, input.origin)
    const opened = context
    disposeTabClosed = onTabRemoved((id) => {
      if (id === opened.tabId) ownerClosed.abort()
    })
    disposeWindowClosed = onWindowRemoved((id) => {
      if (id === opened.windowId) ownerClosed.abort()
    })
    disposeVerification = registerLoginVerificationContext(input.requestId, {
      reason: LOGIN_VERIFICATION_REASONS.Login,
      tabId: opened.tabId,
      ownerWindowId: opened.windowId,
      onOpened: () => {
        if (!openedReminder) {
          openedReminder = true
          interactionDeadline = Date.now() + TURNSTILE_MANUAL_WAIT_MS
        }
      },
    })
    const sendSiteMessage = async <T>(
      action: string,
      details?: Record<string, unknown>,
    ): Promise<T> => {
      await active(() => assertTabOrigin(opened, input.origin))
      return await active(() =>
        sendContentMessage<T>(
          opened.tabId,
          action,
          input.requestId,
          details,
          signal,
        ),
      )
    }
    let interactivePageUrl: string | undefined
    let allowManualVerification: boolean | undefined
    const waitForSiteProtection = (document?: {
      url: string
      allowLoadedRedirect?: boolean
      timeoutMs?: number
    }) =>
      waitForBrowserLoginPageProtection({
        tabId: opened.tabId,
        origin: input.origin,
        requestId: input.requestId,
        signal,
        document,
        allowManualVerification,
        assertOrigin: () => active(() => assertTabOrigin(opened, input.origin)),
        interactionDeadline: () => interactionDeadline,
      })

    const session: BrowserLoginSession = {
      tabId: opened.tabId,
      abortSignal: signal,
      input,
      async sendSiteAction<T>(
        action: string,
        details?:
          Record<string, unknown> | (() => Promise<Record<string, unknown>>),
      ) {
        await waitForSiteProtection(
          interactivePageUrl
            ? { url: interactivePageUrl, allowLoadedRedirect: true }
            : undefined,
        )
        // Ownership and document-bound observation must use the page that
        // survived clearance, which can navigate or take manual interaction.
        const preparedDetails =
          typeof details === "function" ? await details() : details
        return await sendSiteMessage<T>(action, preparedDetails)
      },
      observeSubmittedAction: sendSiteMessage,
      async sendAuthorizationAction<T>(
        action: string,
        authorizationUrl: string,
        details?: Record<string, unknown>,
      ) {
        await active(() =>
          assertTabOrigin(opened, new URL(authorizationUrl).origin),
        )
        return await active(() =>
          sendContentMessage<T>(
            opened.tabId,
            action,
            input.requestId,
            details,
            signal,
          ),
        )
      },
      navigate: (url, options) =>
        active(async () => {
          interactivePageUrl = undefined
          if (options?.reuseCurrentPage) {
            const tab: browser.tabs.Tab & { pendingUrl?: string } =
              await getTab(opened.tabId)
            if (tab.url === new URL(url).href && !tab.pendingUrl) return tab
          }
          return updateTab(opened.tabId, { url, active: true })
        }),
      async waitForReadyPage(url) {
        const target = new URL(url)
        if (target.origin !== input.origin)
          throw new Error("Invalid account page origin")
        const tab = await waitForTab(
          opened,
          (tab) => {
            if (!tab.url || ("pendingUrl" in tab && tab.pendingUrl))
              return false
            const current = new URL(tab.url)
            return (
              current.origin === target.origin &&
              current.pathname === target.pathname
            )
          },
          BROWSER_LOGIN_PAGE_TIMEOUT_MS,
          undefined,
          signal,
        )
        if (tab.status !== "complete") {
          await waitForSiteProtection({
            url,
            timeoutMs: BROWSER_LOGIN_PAGE_TIMEOUT_MS,
          })
        }
        interactivePageUrl = url
      },
      setVerificationReason(reason, allowManual) {
        signal?.throwIfAborted()
        allowManualVerification = allowManual
        const context = getLoginVerificationContext(input.requestId)
        if (context) context.reason = reason
      },
      assertOrigin: () => active(() => assertTabOrigin(opened, input.origin)),
      async canResetSession() {
        signal?.throwIfAborted()
        const tab = await getTab(opened.tabId)
        if (!tab.incognito) return false
        const others = await queryTabs({})
        return !others.some(
          (other) =>
            other.id !== opened.tabId &&
            other.incognito === true &&
            other.url &&
            new URL(other.url).origin === input.origin,
        )
      },
      async requestAssist(reason) {
        signal?.throwIfAborted()
        const registered = getLoginVerificationContext(input.requestId)
        if (registered) registered.reason = reason
        return requestLoginVerificationAssist(input.requestId)
      },
      interactionDeadline: () => interactionDeadline,
      waitForTab: (predicate, timeoutMs, onPending) =>
        waitForTab(opened, predicate, timeoutMs, onPending, signal),
    }
    let result = await active(() => flow.execute(session))
    signal?.throwIfAborted()
    if (
      result.status === BROWSER_LOGIN_STATUS.Authenticated &&
      input.expectedIdentity &&
      result.identity !== input.expectedIdentity
    )
      return { status: BROWSER_LOGIN_STATUS.IdentityMismatch }
    if (
      result.status === BROWSER_LOGIN_STATUS.Authenticated &&
      input.captureCredential
    ) {
      await assertTabOrigin(opened, input.origin)
      const credential = await active(async () =>
        flow.captureCredential?.(opened.tabId, input.origin),
      )
      signal?.throwIfAborted()
      if (!credential) return { status: BROWSER_LOGIN_STATUS.Uncertain }
      result = { ...result, credential }
    }
    authenticated = result.status === BROWSER_LOGIN_STATUS.Authenticated
    if (authenticated && input.onAuthenticated) {
      await session.assertOrigin()
      await active(() => input.onAuthenticated!(session))
      signal?.throwIfAborted()
    }
    return result
  } catch (error) {
    if (signal?.aborted || error instanceof AuthCancelledError)
      return { status: BROWSER_LOGIN_STATUS.Cancelled }
    if (error instanceof AuthTimeoutError)
      return {
        status: BROWSER_LOGIN_STATUS.InteractionRequired,
        message: error.message,
      }
    if (flow.failure) return flow.failure(error)
    logger.warn(`${flow.displayName} authentication failed`, {
      error: getErrorMessage(error),
      flowId: flow.id,
      requestId: input.requestId,
    })
    return {
      status: BROWSER_LOGIN_STATUS.Failed,
      message: getErrorMessage(error),
    }
  } finally {
    if (!authenticated && context) {
      try {
        const cleanupContext = context
        await runAbortableTask(
          async (signal) => {
            await assertTabOrigin(cleanupContext, input.origin)
            signal?.throwIfAborted()
            await sendContentMessage(
              cleanupContext.tabId,
              flow.clearEvidenceAction,
              input.requestId,
              { origin: input.origin },
              signal,
            )
          },
          { timeoutMs: CLEANUP_TIMEOUT_MS },
        )
      } catch {
        // The document may already be closed or outside the account origin.
      }
    }
    disposeVerification?.()
    disposeTabClosed?.()
    disposeWindowClosed?.()
    ownerClosed.abort()
    cancellation.dispose()

    if (context) await closeAuthContext(context)
  }
}

/** Signals that a queued login never got the shared session in time. */
const SESSION_WAIT_EXPIRED = Symbol("session-wait-expired")
const SESSION_WAIT_CANCELLED = Symbol("session-wait-cancelled")

/**
 * Waits for the shared session, then either runs the flow or reports it busy.
 *
 * The wait bound only covers queueing: once the session is granted the bound is
 * cleared and the flow relies on its own interactive timeout.
 */
async function authenticateWithinSessionWait<Evidence>(
  flow: BrowserLoginProtocol<Evidence>,
  input: BrowserLoginInput,
  sessionWaitTimeoutMs: number,
): Promise<BrowserLoginResult<Evidence>> {
  let waitExpired = false
  let timeoutId: ReturnType<typeof globalThis.setTimeout> | undefined
  let cancelWait!: () => void
  const cancelled = new Promise<typeof SESSION_WAIT_CANCELLED>((resolve) => {
    cancelWait = () => resolve(SESSION_WAIT_CANCELLED)
    input.abortSignal?.addEventListener("abort", cancelWait, { once: true })
    if (input.abortSignal?.aborted) cancelWait()
  })
  const waitBound = new Promise<typeof SESSION_WAIT_EXPIRED>((resolve) => {
    timeoutId = globalThis.setTimeout(() => {
      waitExpired = true
      resolve(SESSION_WAIT_EXPIRED)
    }, sessionWaitTimeoutMs)
  })

  // Origins do not share a site session, so only one origin waits on this key.
  const queued = authenticationQueue.run(
    `${flow.concurrencyKey}:${input.origin}`,
    async () => {
      globalThis.clearTimeout(timeoutId)
      input.abortSignal?.removeEventListener("abort", cancelWait)
      if (input.abortSignal?.aborted) return SESSION_WAIT_CANCELLED
      if (waitExpired) return SESSION_WAIT_EXPIRED
      return await authenticateBrowserLogin(flow, input)
    },
  )

  const outcome = await Promise.race([queued, waitBound, cancelled]).finally(
    () => {
      globalThis.clearTimeout(timeoutId)
      input.abortSignal?.removeEventListener("abort", cancelWait)
    },
  )
  if (outcome === SESSION_WAIT_CANCELLED)
    return { status: BROWSER_LOGIN_STATUS.Cancelled }
  if (outcome === SESSION_WAIT_EXPIRED) {
    return {
      status: BROWSER_LOGIN_STATUS.SessionBusy,
      message: `${flow.displayName} is waiting for another login that is already in progress.`,
    }
  }
  return outcome
}

/** Identifies concurrent logins that target one provider account. */
function buildJoinKey<Evidence>(
  flow: BrowserLoginProtocol<Evidence>,
  input: BrowserLoginInput,
): string | null {
  // A cancellable caller owns its lifetime; it cannot cancel another caller's flow.
  if (
    !input.expectedIdentity ||
    flow.joinConcurrent === false ||
    input.onAuthenticated ||
    input.abortSignal
  )
    return null
  // Different interaction budgets cannot share one deadline. They still take
  // turns through the shared session queue.
  return `${flow.id}\u0000${input.origin}\u0000${input.expectedIdentity}\u0000${input.attended === false ? "unattended" : "attended"}\u0000${input.captureCredential === true ? "credential" : "identity"}`
}

/** Owns lifecycle and session scheduling for both native and OAuth protocols. */
export function createBrowserLoginContext<Evidence>(
  flow: BrowserLoginProtocol<Evidence>,
  options: BrowserLoginContextOptions = {},
): BrowserLoginContext<Evidence> {
  const sessionWaitTimeoutMs =
    options.sessionWaitTimeoutMs ?? SESSION_WAIT_TIMEOUT_MS

  return {
    async authenticate(input) {
      if (input.abortSignal?.aborted)
        return { status: BROWSER_LOGIN_STATUS.Cancelled }
      const joinKey = buildJoinKey(flow, input)
      const joined = joinKey ? inFlightAuthentications.get(joinKey) : undefined
      if (joined) return (await joined) as BrowserLoginResult<Evidence>

      const started = authenticateWithinSessionWait(
        flow,
        input,
        sessionWaitTimeoutMs,
      )
      if (joinKey) {
        inFlightAuthentications.set(joinKey, started)
        const releaseJoin = () => {
          if (inFlightAuthentications.get(joinKey) === started) {
            inFlightAuthentications.delete(joinKey)
          }
        }
        void started.then(releaseJoin, releaseJoin)
      }
      return await started
    },
  }
}
