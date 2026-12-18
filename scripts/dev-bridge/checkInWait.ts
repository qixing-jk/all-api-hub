import {
  expect,
  type BrowserContext,
  type Request,
  type Worker,
} from "@playwright/test"

import { TURNSTILE_MESSAGE_ORIGIN } from "../../src/constants/turnstile.ts"
import type { CheckinAccountResult } from "../../src/types/autoCheckin.ts"
import { summarizeCheckInHistory } from "./checkInHistory.ts"
import { summarizeCheckIn } from "./checkInResult.ts"

const ROW_STATE = {
  Unread: "unread",
  ReadError: "read-error",
  Missing: "missing",
  Mismatch: "mismatch",
  Stale: "stale",
  Fresh: "fresh",
} as const
type RowState = (typeof ROW_STATE)[keyof typeof ROW_STATE]

const REQUEST_PATH = {
  Login: "/api/user/login",
  CheckIn: "/api/user/checkin",
  SignIn: "/api/user/sign_in",
} as const
const PROGRESS_INTERVAL_MS = 15_000
const DEFAULT_RESULT_TIMEOUT_MS = 60_000

/** Count only observable events. Never retain a request, URL, header or body. */
function watchActivity(
  context: BrowserContext,
  worker: Worker,
  origin: string,
) {
  const counts = {
    pagesOpened: 0,
    siteRequests: 0,
    siteFailures: 0,
    loginPosts: 0,
    checkInReads: 0,
    checkInPosts: 0,
    workerCheckInReads: 0,
    workerCheckInPosts: 0,
    turnstileRequests: 0,
    turnstileFailures: 0,
    otherOriginRequests: 0,
    otherOriginFailures: 0,
  }
  const count = (request: Request, failed: boolean) => {
    const url = URL.parse(request.url())
    if (!url || !["http:", "https:"].includes(url.protocol)) return
    if (url.origin === origin) {
      if (failed) {
        counts.siteFailures++
        return
      }
      counts.siteRequests++
      const method = request.method()
      if (url.pathname === REQUEST_PATH.Login && method === "POST")
        counts.loginPosts++
      if (url.pathname === REQUEST_PATH.CheckIn && method === "GET") {
        counts.checkInReads++
        if (request.serviceWorker() === worker) counts.workerCheckInReads++
      }
      if (
        (url.pathname === REQUEST_PATH.CheckIn ||
          url.pathname === REQUEST_PATH.SignIn) &&
        method === "POST"
      ) {
        counts.checkInPosts++
        if (request.serviceWorker() === worker) counts.workerCheckInPosts++
      }
    } else if (url.origin === TURNSTILE_MESSAGE_ORIGIN) {
      counts[failed ? "turnstileFailures" : "turnstileRequests"]++
    } else {
      counts[failed ? "otherOriginFailures" : "otherOriginRequests"]++
    }
  }
  const onPage = () => {
    counts.pagesOpened++
  }
  const onRequest = (request: Request) => count(request, false)
  const onFailure = (request: Request) => count(request, true)
  context.on("page", onPage)
  context.on("request", onRequest)
  context.on("requestfailed", onFailure)
  return {
    counts,
    stop() {
      context.off("page", onPage)
      context.off("request", onRequest)
      context.off("requestfailed", onFailure)
    },
  }
}

interface CheckInObservation {
  timedOut: boolean
  polls: number
  rowState: RowState
  protectionHistory: ReturnType<typeof summarizeCheckInHistory>
}

type CheckInDiagnostics = CheckInObservation &
  ReturnType<typeof watchActivity>["counts"] & {
    timeoutMs: number
    elapsedMs: number
  }

/** Click once and accept only this account's fresh result. */
export async function observeCheckIn({
  report,
  context,
  worker,
  siteUrl,
  accountId,
  click,
  readState,
  timeoutMs = DEFAULT_RESULT_TIMEOUT_MS,
  onProgress,
}: {
  report: {
    stage: string
    checkIn?: ReturnType<typeof summarizeCheckIn>
    checkInDiagnostics?: CheckInDiagnostics
  }
  context: BrowserContext
  worker: Worker
  siteUrl: string
  accountId: string
  click: () => Promise<void>
  readState: () => Promise<{ row?: CheckinAccountResult; history?: unknown }>
  timeoutMs?: number
  onProgress?: (snapshot: CheckInDiagnostics) => void
}) {
  const origin = new URL(siteUrl).origin
  const activity = onProgress && watchActivity(context, worker, origin)
  const started = Date.now()
  const observation: CheckInObservation = {
    rowState: ROW_STATE.Unread,
    polls: 0,
    timedOut: false,
    protectionHistory: [],
  }
  const snapshot = (
    observer: ReturnType<typeof watchActivity>,
  ): CheckInDiagnostics => ({
    timeoutMs,
    elapsedMs: Date.now() - started,
    ...observation,
    ...observer.counts,
  })
  let progressTimer
  try {
    await click()
    report.stage = "checkin-result"
    if (onProgress && activity) {
      onProgress(snapshot(activity))
      progressTimer = setInterval(
        () => onProgress(snapshot(activity)),
        PROGRESS_INTERVAL_MS,
      )
    }
    let row: CheckinAccountResult | undefined
    try {
      await expect
        .poll(
          async () => {
            observation.polls++
            try {
              const state = await readState()
              row = state.row
              if (activity)
                observation.protectionHistory = summarizeCheckInHistory(
                  state.history,
                  origin,
                  started,
                )
            } catch (error) {
              observation.rowState = ROW_STATE.ReadError
              throw error
            }
            observation.rowState = !row
              ? ROW_STATE.Missing
              : row.accountId !== accountId
                ? ROW_STATE.Mismatch
                : row.timestamp >= started
                  ? ROW_STATE.Fresh
                  : ROW_STATE.Stale
            return observation.rowState === ROW_STATE.Fresh
          },
          { timeout: timeoutMs },
        )
        .toBe(true)
    } catch (error) {
      observation.timedOut = observation.rowState !== ROW_STATE.ReadError
      throw error
    }
    report.checkIn = summarizeCheckIn(row!)
  } finally {
    clearInterval(progressTimer)
    activity?.stop()
    if (activity) report.checkInDiagnostics = snapshot(activity)
  }
}
