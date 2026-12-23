import { afterEach, expect, it, vi } from "vitest"

import { BROWSER_LOGIN_FAILURE_REASONS } from "~/constants/browserLogin"
import {
  createLoginPageProtection,
  getBrowserLoginPageFailureReason,
  waitForBrowserLoginPageProtection,
} from "~/services/browserLogin/pageProtection"
import * as notices from "~/services/browserLogin/verificationContexts"
import * as guards from "~/services/browsingContext/tempPage/tempContextProtectionGuards"
import * as messages from "~/utils/browser/runtimeMessages"
import * as tabs from "~/utils/browser/tabs"

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it("reserves one independent Open extension each for authorization and site verification", () => {
  vi.useFakeTimers()
  const requestId = "separate-waits"
  const protection = createLoginPageProtection({
    requestId,
    tabId: 1,
    origin: "https://checkin.example",
    assertOrigin: vi.fn(),
    waitForTab: vi.fn(),
  })
  try {
    const context = notices.getLoginVerificationContext(requestId)!
    context.authorization = {
      site: "Gateway",
      provider: "GitHub",
      account: "member",
      checkIn: true,
      deadline: Date.now() + 5_000,
    }
    const providerDeadline = Date.now() + 45_000
    expect(context.reserveManualWait?.()).toBe(providerDeadline)
    vi.advanceTimersByTime(1_000)
    expect(context.reserveManualWait?.()).toBe(providerDeadline)
    notices.clearAuthorizationNotice(requestId)
    expect(protection.interactionDeadline()).toBe(0)
    vi.advanceTimersByTime(40_000)
    const siteDeadline = Date.now() + 45_000
    expect(context.reserveManualWait?.()).toBe(siteDeadline)
    vi.advanceTimersByTime(1_000)
    expect(context.reserveManualWait?.()).toBe(siteDeadline)
    expect(protection.interactionDeadline()).toBe(siteDeadline)
  } finally {
    protection.dispose()
  }
})

it.each([
  "stable",
  "stable-tab",
  "reading",
  "checking",
  "slow",
  "between",
  "still-blocked",
  "stalled",
  "replaced",
  "blocked",
  "cancelled",
  "lost",
] as const)(
  "finishes only the cleared check-in document when reminder delivery fails (%s)",
  async (state) => {
    vi.useFakeTimers()
    const origin = "https://checkin.example"
    const url = `${origin}/checkin`
    const controller = new AbortController()
    let timeOrigin = 1
    let presenting = false
    let lost = false
    vi.spyOn(tabs, "getTab").mockResolvedValue({
      url,
      status: "complete",
    } as Awaited<ReturnType<typeof tabs.getTab>>)
    vi.spyOn(messages, "sendTabMessageWithRetry").mockImplementation(
      async () => {
        if (presenting && state === "reading" && !guard.mock.calls.length)
          await new Promise((resolve) => setTimeout(resolve, 300))
        return { url, readyState: "complete", timeOrigin }
      },
    )
    const guard = vi
      .spyOn(guards, "checkTempContextProtectionGuards")
      .mockImplementation(async () => {
        if (
          presenting &&
          ["checking", "slow", "still-blocked", "stalled"].includes(state)
        )
          await new Promise((resolve) =>
            setTimeout(
              resolve,
              state === "stalled" ? 10_000 : state === "slow" ? 2_500 : 300,
            ),
          )
        const passed =
          presenting &&
          state !== "blocked" &&
          state !== "still-blocked" &&
          (state !== "between" || guard.mock.calls.length > 1)
        return {
          passed,
          verificationRequired: !passed,
          capPassed: true,
          cloudflarePassed: passed,
          aliyunPassed: true,
        }
      })
    const notice = vi
      .spyOn(notices, "requestLoginVerificationAssist")
      .mockImplementation(async () => {
        presenting = true
        guard.mockClear()
        await new Promise((resolve) => setTimeout(resolve, 250))
        if (state === "replaced") timeOrigin++
        if (state === "lost") lost = true
        return false
      })
    const ready = vi.fn()
    const failed = vi.fn()
    const run = waitForBrowserLoginPageProtection({
      tabId: 1,
      requestId: "checkin-document",
      origin,
      signal: controller.signal,
      document: state === "stable-tab" ? undefined : { url, timeoutMs: 500 },
      allowManualVerification: true,
      assertOrigin: async () => {
        if (lost) throw new Error("Page unavailable")
      },
      interactionDeadline: () => 0,
    }).then(ready, failed)
    // Full-tab loading uses 20 seconds. The shorter document wait includes
    // a three-second fallback budget. Delivery fails 250 ms into the fresh probe.
    await vi.advanceTimersByTimeAsync(state === "stable-tab" ? 20_300 : 3_800)
    expect(notice).toHaveBeenCalledOnce()
    expect(ready).not.toHaveBeenCalled()
    if (state === "cancelled") controller.abort()
    await vi.advanceTimersByTimeAsync(
      ["stalled", "slow"].includes(state) ? 3_300 : 800,
    )
    // Only a retry already scheduled before the failed delivery can still run.
    expect(guard).toHaveBeenCalledTimes(
      ["between", "blocked"].includes(state) ? 2 : 1,
    )
    if (
      [
        "stable",
        "stable-tab",
        "reading",
        "checking",
        "slow",
        "between",
      ].includes(state)
    )
      expect(ready).toHaveBeenCalledOnce()
    else if (state === "lost")
      expect(getBrowserLoginPageFailureReason(failed.mock.calls[0]?.[0])).toBe(
        BROWSER_LOGIN_FAILURE_REASONS.PageUnavailable,
      )
    else if (state === "cancelled")
      expect(failed).toHaveBeenCalledWith(
        expect.objectContaining({ name: "AbortError" }),
      )
    else
      expect(failed).toHaveBeenCalledWith(
        expect.any(guards.ProtectionPageTimeoutError),
      )
    await run
  },
)
