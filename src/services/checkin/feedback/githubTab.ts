import { RuntimeActionIds } from "~/constants/runtimeActions"
import { CHECKIN_FEEDBACK_TAB_HINT_PREFIX } from "~/services/core/storageKeys"
import {
  clearAlarm,
  createAlarm,
  hasAlarmsAPI,
  onAlarm,
} from "~/utils/browser/alarms"
import { sendTabMessageWithRetry } from "~/utils/browser/runtimeMessages"
import {
  getSessionStorageValues,
  removeSessionStorageValues,
  setSessionStorageValues,
} from "~/utils/browser/storage"
import {
  createTab,
  onTabRemoved,
  onTabUpdated,
  updateTab,
} from "~/utils/browser/tabs"
import { createLogger } from "~/utils/core/logger"

import {
  CHECKIN_FEEDBACK_ISSUE_LIMITS,
  CHECKIN_FEEDBACK_ISSUE_URL,
  checkInFeedbackComposerKey,
  type GitHubFeedbackHint,
} from "./githubIssue"

const logger = createLogger("CheckInFeedbackTab")
const target = new URL(CHECKIN_FEEDBACK_ISSUE_URL)
type PendingHint = {
  hint: GitHubFeedbackHint
  expiresAt: number
  composerKey: string
}
const keyForTab = (tabId: number) =>
  `${CHECKIN_FEEDBACK_TAB_HINT_PREFIX}${tabId}`

// This optional acknowledgement is only for the still-open extension dialog.
// The actual handoff survives worker suspension independently in storage.session.
const acknowledgements = new Map<number, (presented?: boolean) => void>()

// Cancel unsent retries and stale storage reads as soon as dismissal starts.
// Keep the cancellation until tab closure even if session removal fails.
type Replay = {
  controller: AbortController
  composerKey?: string
  initialBlank?: boolean
}
const replays = new Map<number, Replay>()

/** Share cancellation between tab updates and the content script's dismissal. */
function replayForTab(tabId: number) {
  let replay = replays.get(tabId)
  if (!replay) {
    replay = { controller: new AbortController() }
    replays.set(tabId, replay)
  }
  return replay
}

/** Bound the wait for an acknowledgement while GitHub loads. */
function waitForPresentation(tabId: number) {
  return new Promise<boolean | undefined>((resolve) => {
    // The tab may still fill later. Only a confirmed failure means unavailable.
    const timer = setTimeout(
      () => finish(),
      CHECKIN_FEEDBACK_ISSUE_LIMITS.presentationTimeoutMs,
    )
    /** Settle once on delivery, navigation, closure or timeout. */
    function finish(presented?: boolean) {
      clearTimeout(timer)
      acknowledgements.delete(tabId)
      resolve(presented)
    }
    acknowledgements.set(tabId, finish)
  })
}

/** Background owns opening and arming, so closing the originating popup cannot interrupt it. */
export async function openCheckInFeedbackIssueTab(
  url: string,
  hint: GitHubFeedbackHint,
) {
  const composerKey = checkInFeedbackComposerKey(url)
  if (
    !composerKey ||
    url.length > CHECKIN_FEEDBACK_ISSUE_LIMITS.urlLength ||
    !hint ||
    ![hint.report, hint.feedback].every(
      (value) => typeof value === "string" && value.length > 0,
    )
  ) {
    throw new Error("Invalid feedback destination or guidance")
  }
  const tab = await createTab("about:blank", false)
  if (typeof tab?.id !== "number")
    throw new Error("Feedback tab was not created")
  const tabId = tab.id
  const key = keyForTab(tabId)
  replays.delete(tabId)
  const expiresAt = Date.now() + CHECKIN_FEEDBACK_ISSUE_LIMITS.hintLifetimeMs
  let armed = false
  if (hasAlarmsAPI()) {
    // An interrupted worker may leave an empty alarm, never an unscheduled report.
    const replay = {
      controller: new AbortController(),
      composerKey,
      initialBlank: true,
    }
    replays.set(tabId, replay)
    const current = () =>
      replays.get(tabId) === replay && !replay.controller.signal.aborted
    try {
      await createAlarm(key, { when: expiresAt })
      armed =
        current() &&
        (await setSessionStorageValues({
          [key]: {
            hint: { report: hint.report, feedback: hint.feedback },
            expiresAt,
            composerKey,
          },
        }))
    } catch {
      // Opening the page for manual paste remains available.
    }
    // The user may have closed or left the tab during either asynchronous step.
    if (!current()) {
      await removeStoredHint(tabId).catch(() => {})
      throw new Error("Feedback tab opening cancelled")
    }
    if (!armed) {
      replays.delete(tabId)
      await clearAlarm(key).catch(() => {})
    }
  }
  const delivery = armed ? waitForPresentation(tabId) : Promise.resolve(false)
  try {
    await updateTab(tabId, { url, active: true })
    return { delivery }
  } catch (error) {
    acknowledgements.get(tabId)?.(false)
    await dismissCheckInFeedbackTabHint(tabId).catch(() => {})
    throw error
  }
}

/** Stop replay synchronously, including while the session write is pending. */
export async function dismissCheckInFeedbackTabHint(tabId: number) {
  const replay = replayForTab(tabId)
  replay.controller.abort()
  delete replay.composerKey
  await removeStoredHint(tabId)
}

/** Removing one independent tab key requires no read-modify-write transaction. */
async function removeStoredHint(tabId: number) {
  await removeSessionStorageValues(keyForTab(tabId))
  if (hasAlarmsAPI()) await clearAlarm(keyForTab(tabId)).catch(() => {})
}

/** The login flow can span multiple pages, including two-factor verification. */
function isLoginPage(page: URL) {
  return (
    page.origin === target.origin &&
    /^\/(login|session|sessions)(\/|$)/.test(page.pathname)
  )
}

/** A draft can survive reload or sign-in, but must not follow the tab elsewhere. */
async function showHint(tabId: number, url: string, signal: AbortSignal) {
  let page: URL
  try {
    page = new URL(url)
  } catch {
    return
  }
  const replay = replays.get(tabId)
  const composerKey = checkInFeedbackComposerKey(url)
  const login = isLoginPage(page)
  const leaving =
    !login &&
    (!composerKey ||
      (replay?.composerKey !== undefined && composerKey !== replay.composerKey))
  // Known tabs can be retired by key immediately. After a worker restart,
  // avoid writing to storage for every unrelated navigation in the browser.
  let pending: PendingHint | undefined
  if (!leaving || !replay?.composerKey) {
    const key = keyForTab(tabId)
    const values = await getSessionStorageValues(key).catch(async (error) => {
      if (leaving) await removeStoredHint(tabId)
      throw error
    })
    pending = values[key] as PendingHint | undefined
    if (!pending) return
    if (!replay) replayForTab(tabId).composerKey = pending.composerKey
  }
  if (!pending || !composerKey || pending.composerKey !== composerKey) {
    acknowledgements.get(tabId)?.()
    if (!login) await dismissCheckInFeedbackTabHint(tabId).catch(() => {})
    if (page.origin !== target.origin) return
    // SPA navigation preserves the content runtime; withdraw its existing toast.
    await sendTabMessageWithRetry(
      tabId,
      {
        action: RuntimeActionIds.ContentCheckInFeedbackHint,
        hint: { withdraw: true },
      },
      { frameId: 0, maxAttempts: 1 },
    ).catch(() => {})
    return
  }
  if (pending.expiresAt <= Date.now()) {
    await dismissCheckInFeedbackTabHint(tabId)
    return
  }
  if (signal.aborted) return
  const retrySignal = replayForTab(tabId).controller.signal
  if (retrySignal.aborted) return
  const result = await sendTabMessageWithRetry<{ presented: boolean }>(
    tabId,
    {
      action: RuntimeActionIds.ContentCheckInFeedbackHint,
      hint: { ...pending.hint, expiresAt: pending.expiresAt, composerKey },
    },
    { frameId: 0, maxAttempts: 3, abortSignal: signal, retrySignal },
  ).catch(() => undefined)
  if (!signal.aborted) acknowledgements.get(tabId)?.(result?.presented === true)
}

/** Register synchronously on each worker start; session markers survive worker suspension. */
export function setupCheckInFeedbackTabHints() {
  const inFlight = new Map<
    number,
    { controller: AbortController; done: Promise<void> }
  >()
  const stopExpiry = hasAlarmsAPI()
    ? onAlarm(async ({ name }) => {
        if (!name.startsWith(CHECKIN_FEEDBACK_TAB_HINT_PREFIX)) return
        const tabId = Number(
          name.slice(CHECKIN_FEEDBACK_TAB_HINT_PREFIX.length),
        )
        replays.get(tabId)?.controller.abort()
        replays.delete(tabId)
        await removeSessionStorageValues(name)
          .catch(() => removeSessionStorageValues(name))
          .catch((error) =>
            logger.debug("Could not expire feedback guidance", { error }),
          )
      })
    : undefined
  const stopUpdates = onTabUpdated((tabId, change, tab) => {
    const url = change.url ?? tab.url
    if (!url) return
    const replay = replays.get(tabId)
    if (replay?.initialBlank) {
      if (url === "about:blank") return
      replay.initialBlank = false
    }
    if (change.status !== "complete" && !change.url) return
    const previous = inFlight.get(tabId)
    previous?.controller.abort()
    if (tab.status === "loading") {
      const composerKey = checkInFeedbackComposerKey(url)
      if (
        composerKey &&
        (!replay?.composerKey || replay.composerKey === composerKey)
      )
        return
    }
    const controller = new AbortController()
    // Stop pending sends immediately, but let a previous navigation finish
    // clearing the session key before another composer can read it.
    const done = (previous?.done ?? Promise.resolve())
      .then(() => showHint(tabId, url, controller.signal))
      .catch((error) =>
        logger.debug("Could not show feedback guidance", { error }),
      )
      .finally(() => {
        if (inFlight.get(tabId)?.controller === controller)
          inFlight.delete(tabId)
      })
    inFlight.set(tabId, { controller, done })
  })
  const stopRemoved = onTabRemoved((tabId) => {
    inFlight.get(tabId)?.controller.abort()
    acknowledgements.get(tabId)?.(false)
    replays.delete(tabId)
    void removeStoredHint(tabId).catch(() => {})
  })
  return () => {
    stopExpiry?.()
    stopUpdates()
    stopRemoved()
  }
}
