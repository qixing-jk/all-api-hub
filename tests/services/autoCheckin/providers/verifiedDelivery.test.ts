import { afterEach, expect, it, vi } from "vitest"

import {
  getSiteCooldown,
  reportSiteRateLimit,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  sub2ApiVerificationFailure,
  verifiedDelivery,
  verifiedRefusal,
} from "~/services/checkin/autoCheckin/providers/verifiedDelivery"
import { deliverVerifiedReward } from "~/services/checkin/autoCheckin/providers/xmiaom/mutation"
import { verifySavedDashboardIdentity } from "~/services/checkin/autoCheckin/providers/xmiaom/session"
import { AuthTypeEnum } from "~/types/auth"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { TEMP_WINDOW_TURNSTILE_STATUSES } from "~/types/tempWindowFetch"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/checkin/autoCheckin/providers/xmiaom/session", () => ({
  verifySavedDashboardIdentity: vi.fn(),
}))
vi.mock("~/utils/core/environment", async (original) => ({
  ...(await original<typeof import("~/utils/core/environment")>()),
  isTestMode: () => false,
}))
afterEach(() => vi.useRealTimers())

it.each([true, false, undefined])(
  "preserves uncertainty for a missing verified Sub2API reply unless dispatch was ruled out (%s)",
  (dispatched) => {
    const outcome = sub2ApiVerificationFailure("https://lost.example", {
      success: false,
      turnstile: {
        status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
        hasTurnstile: true,
        replayDispatchedAt: Date.now(),
      },
      transportLifecycle:
        dispatched === undefined
          ? undefined
          : {
              upstreamRequestDispatched: dispatched,
              upstreamResponseReceived: false,
            },
    })
    if (dispatched === false) expect(outcome).toBeUndefined()
    else
      expect(outcome).toEqual({
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN,
      })
  },
)

it("reports a trusted verification 429 before releasing the slot, and never repeats the rejected POST", async () => {
  vi.useFakeTimers()
  const url = "https://verified.example"
  const reply = {
    status: 429,
    headers: { "retry-after": "60" },
    transportLifecycle: {
      upstreamRequestDispatched: true,
      upstreamResponseReceived: true,
    },
  }
  const guard = vi.fn(async () => {})
  const post = vi.fn(async (_guard, onReply) => {
    onReply(reply)
    return reply
  })
  const response = await verifiedDelivery(url, async () => guard)(
    post,
    Date.now(),
  )
  expect(verifiedRefusal(url, response)).toMatchObject({
    status: "failed",
    reasonCode: "upstream_rejected",
    messageParams: { siteRetryAt: Date.now() + 60000 },
  })
  expect(guard).toHaveBeenCalledOnce()
  expect(getSiteCooldown(url)).toBe(Date.now() + 60000)
  await vi.advanceTimersByTimeAsync(60000)
  expect(post).toHaveBeenCalledOnce()
})
it("discards a verification received on the previous day even within the admission deadline", async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 27, 0, 0, 1))
  const send = vi.fn()
  await expect(
    verifiedDelivery("https://midnight.example", async () => async () => {})(
      send,
      Date.now() - 2000,
    ),
  ).rejects.toMatchObject({ dispatched: false })
  expect(send).not.toHaveBeenCalled()
})

it("drops an expired token and a token outlived by a later cooldown without posting", async () => {
  vi.useFakeTimers()
  const url = "https://expired.example"
  const post = vi.fn()
  const deliver = verifiedDelivery(url, async () => async () => {})
  await expect(deliver(post, Date.now() - 300001)).rejects.toMatchObject({
    dispatched: false,
  })
  reportSiteRateLimit(url, "60")
  await expect(deliver(post, Date.now())).rejects.toMatchObject({
    dispatched: false,
    retryAt: Date.now() + 60000,
  })
  await vi.advanceTimersByTimeAsync(60000)
  expect(post).not.toHaveBeenCalled()
})
it("lets a lost POST result escape exactly once and does not deadlock two parallel status checks", async () => {
  const url = "https://lost.example"
  const post = vi.fn().mockRejectedValue(new Error("lost reply"))
  const deliver = verifiedDelivery(url, () =>
    withSiteApiRequestTask(url, async () => async () => {}),
  )
  await Promise.all(
    [1, 2].map(() =>
      expect(deliver(post, Date.now())).rejects.toThrow("lost reply"),
    ),
  )
  expect(post).toHaveBeenCalledTimes(2)
})

it("admits a verified replay after an 11.12s pre-replay status read while still on the same day", async () => {
  vi.useFakeTimers()
  const url = "https://slow-read.example"
  const now = Date.now()
  const post = vi.fn(async (recheck) => {
    await recheck()
    return { status: 200, success: true }
  })
  const deliver = verifiedDelivery(url, async () => {
    vi.setSystemTime(now + 11_120)
    return async () => {}
  })
  await expect(deliver(post, now)).resolves.toMatchObject({
    status: 200,
    success: true,
  })
  expect(post).toHaveBeenCalledOnce()
})

it.each(["expired", "cooldown", "identity delayed", "delivery delayed"])(
  "discards a dashboard verification proof (%s)",
  async (scenario) => {
    vi.useFakeTimers()
    const url = "https://dashboard-" + scenario.replace(" ", "-") + ".example"
    const now = Date.now()
    const send = vi.fn()
    vi.mocked(verifySavedDashboardIdentity)
      .mockReset()
      .mockImplementationOnce(async () => {
        if (scenario === "cooldown") reportSiteRateLimit(url, "60")
        if (scenario === "identity delayed") vi.setSystemTime(now + 30_001)
      })
    const outcome = deliverVerifiedReward(
      buildSiteAccount({ site_url: url }),
      {
        baseUrl: url,
        auth: { authType: AuthTypeEnum.Cookie },
        directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
      },
      undefined,
      url,
      async (recheck) => {
        if (scenario === "delivery delayed") vi.setSystemTime(now + 30_001)
        await recheck()
        send()
      },
      scenario === "expired" ? now - 30_000 : now,
    ).catch((error) => error)
    await vi.advanceTimersByTimeAsync(60001)
    expect(await outcome).toMatchObject({
      dispatched: false,
      ...(scenario === "cooldown" ? { retryAt: now + 60000 } : {}),
    })
    expect(send).not.toHaveBeenCalled()
    vi.mocked(verifySavedDashboardIdentity).mockReset()
  },
)
