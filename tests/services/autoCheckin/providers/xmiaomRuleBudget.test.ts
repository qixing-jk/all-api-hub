import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { getSiteRequestBudget } from "~/services/accountSiteDefinitions/requestLimits"
import { verifyNewApiSessionIdentity } from "~/services/apiAdapters/newApi/account/authenticatedSession"
import {
  reportSiteRateLimitResponse,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { executeTempWindowTurnstileFetch } from "~/services/browsingContext/tempPage/fetchTasks"
import { tempWindowBackgroundRuntime } from "~/services/browsingContext/tempPage/runtime"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { confirmCheckInRule } from "~/services/checkin/autoCheckin/providers/xmiaom/mutation"
import {
  PROTECTION_BYPASS_USER_COMMANDS,
  TEMP_CONTEXT_TASK_KINDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  TEMP_WINDOW_REQUEST_SOURCES,
  type TempWindowFetch,
} from "~/types/tempWindowFetch"
import {
  TURNSTILE_PRE_TRIGGER_KINDS,
  TURNSTILE_TOKEN_WAIT_STATUSES,
} from "~/types/turnstile"
import * as cookies from "~/utils/browser/cookieHelper"
import * as dnr from "~/utils/browser/dnrCookieInjector"
import { registerBackgroundProtectionBypassExecutor } from "~/utils/browser/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { isolateWebLocks } from "~~/tests/test-utils/webLocks"

vi.mock("~/utils/core/environment", async (load) => ({
  ...(await load()),
  isTestMode: () => false,
}))

const scenarios = {
  Same: "same",
  IdentityLimited: "identity GET returns 429",
  AfterToken: "cooldown during identity",
  Disabled: "disabled",
  Switched: "switched",
  Lost: "lost",
  MissingReceiver: "missing receiver",
  RemovalFailure: "rule removal failed",
  StaleRule: "removal failed after admission expired",
  UndeliveredRule: "removal failed after missing receiver",
  UpstreamLimit: "upstream 429",
  MissingRetryAfter: "upstream 429 without headers",
  LocalError: "local error",
  NoResponse: "no response",
  Rejected: "ordinary rejection",
  Aborted: "aborted",
  Replaced: "replaced",
  Lock: "lock",
  LockDisabled: "lock-disabled",
} as const

const origin = "https://ai.xmiaom.com"
const siteType = SITE_TYPES.NEW_API
const account = buildSiteAccount({
  site_url: origin,
  site_type: siteType,
  account_info: { ...buildSiteAccount().account_info, id: "82" },
})
const self = "/api/user/self"
const confirm = "/api/user/daily-reward/rules/confirm"
// Refill the untyped browser Cookie budget before testing server feedback.
const refillMs = Math.ceil(60_000 / getSiteRequestBudget().requestsPerMinute)
const replyDelayMs = 4 * refillMs
const request: ApiServiceRequest = {
  baseUrl: origin,
  siteType,
  accountId: account.id,
  auth: { authType: AuthTypeEnum.Cookie, userId: "82" },
  fetchContext: {
    kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
    tabId: 11,
    origin,
  },
  currentTabFallback: API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES.Forbid,
  directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
}

beforeEach(() => {
  isolateWebLocks()
  vi.useFakeTimers({ now: 0 })
})
afterEach(async () => {
  // Let the production origin queue expire before the next independent run.
  await vi.advanceTimersByTimeAsync(301_000)
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function pause() {
  reportSiteRateLimitResponse(
    origin + self,
    new Response(null, { status: 429, headers: { "Retry-After": "2" } }),
  )
}

async function runStandaloneVerification(
  scenario: (typeof scenarios)[keyof typeof scenarios],
  feedback?: {
    reply: () => Promise<TempWindowFetch>
    /** Browser Cookies need no override. Zero means immediate removal. */
    removalMs: number | null
    cooldownMs: number
  },
) {
  vi.stubGlobal("chrome", {
    runtime: { id: "extension-id" },
    permissions: { contains: async () => true },
    declarativeNetRequest: { updateSessionRules: async () => {} },
  })
  const checkIn = createCompatibilityCheckInConfig({
    siteType,
    supported: true,
    automaticExecutionEnabled: true,
  })
  checkIn.customCheckIn = {
    ...checkIn.customCheckIn,
    turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
  }
  const useBrowserCookie = feedback?.removalMs === null
  const saved = {
    ...account,
    checkIn,
    authType: useBrowserCookie ? AuthTypeEnum.Cookie : AuthTypeEnum.AccessToken,
    cookieAuth: useBrowserCookie
      ? undefined
      : { sessionCookie: "session=fixture" },
  }
  let verified = false
  let pausedAt: number | undefined
  let changed = false
  let posts = 0
  const ids: string[] = []
  const deliveries: number[] = []
  const readbacks: { path: string; at: number }[] = []
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (deliveries.length)
      readbacks.push({ path: new URL(String(url)).pathname, at: Date.now() })
    if (init?.method === "POST") {
      posts++
      return Response.json({
        success: false,
        message: "Turnstile token invalid",
      })
    }
    if (new URL(String(url)).pathname === self) {
      const id = changed && scenario === scenarios.Switched ? "96" : "82"
      if (verified) {
        ids.push(id)
        if (scenario === scenarios.IdentityLimited)
          return Response.json(
            { message: "Too Many Requests" },
            {
              status: 429,
              headers: { "Retry-After": "45" },
            },
          )
        if (scenario === scenarios.AfterToken) pause()
      }
      return Response.json({ success: true, data: { id } })
    }
    return Response.json({
      success: true,
      data: { enabled: true, stats: { checked_in_today: false } },
    })
  })
  vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue({
    tabId: 123,
    navigate: async () => {},
    ownerWindowId: undefined,
    inspect: async () => null,
    release: async () => {},
  })
  const release = vi
    .spyOn(tempWindowBackgroundRuntime, "release")
    .mockResolvedValue(undefined)
  vi.spyOn(cookies, "getCookieHeaderForUrl").mockResolvedValue("")
  const overrides: string[] = []
  const cannotRetry =
    scenario === scenarios.StaleRule || scenario === scenarios.UndeliveredRule
  const install = vi
    .spyOn(dnr, "applyTempWindowCookieRule")
    .mockImplementation(async () => {
      overrides.push("install")
      if (
        (scenario === scenarios.Lock || scenario === scenarios.StaleRule) &&
        overrides.length === 1
      )
        pause()
      return 998
    })
  vi.spyOn(dnr, "removeTempWindowCookieRule").mockImplementation(async (id) => {
    overrides.push(`remove ${id}`)
    const delay = feedback?.removalMs
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    return scenario !== scenarios.RemovalFailure && !cannotRetry
  })
  vi.spyOn(browser.tabs, "sendMessage").mockImplementation(async (_, msg) => {
    if (msg.action === RuntimeActionIds.ContentWaitForTurnstileToken) {
      // While the challenge is unresolved no token exists. The operator may
      // change accounts and the previous limit can expire before receipt.
      pausedAt = Date.now()
      pause()
      await new Promise((resolve) => setTimeout(resolve, 2000))
      verified = true
      return {
        success: true,
        status: TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained,
        token: "fixture",
      }
    }
    if (msg.action !== RuntimeActionIds.ContentPerformTempWindowFetch)
      throw Error("Unexpected tab message")
    overrides.push("send")
    if (
      (scenario === scenarios.MissingReceiver ||
        scenario === scenarios.UndeliveredRule) &&
      ids.length === 1
    )
      throw Error(
        "Could not establish connection. Receiving end does not exist.",
      )
    deliveries.push(Date.now())
    if (scenario === scenarios.Lost)
      throw Error("The message port closed before a response was received.")
    if (feedback) return feedback.reply()
    return {
      success: true,
      status: 200,
      data: { success: true, data: { quota_awarded: 10 } },
    }
  })
  onTestFinished(
    registerBackgroundProtectionBypassExecutor({
      async execute({ task }, hooks) {
        if (task.kind !== TEMP_CONTEXT_TASK_KINDS.TurnstileFetch)
          throw Error("Unexpected verification task")
        let reply
        await executeTempWindowTurnstileFetch(
          task.params,
          true,
          (response) => {
            reply = response
          },
          undefined,
          hooks,
        )
        return reply!
      },
    }),
  )
  const pending = executeSelectedCheckIn({
    account: saved,
    globalAutomaticExecutionEnabled: true,
    revalidateAccount: async (config) => ({
      ...saved,
      checkIn: config ?? checkIn,
      disabled: changed && scenario === scenarios.Disabled,
    }),
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })
  // The first execution loads the provider registry on a cold worker.
  // Browser Cookie preflights exhaust the initial burst before verification.
  for (let i = 0; useBrowserCookie && pausedAt === undefined && i < 3; i++)
    await vi.advanceTimersByTimeAsync(refillMs)
  await vi.waitFor(() => expect(pausedAt).toBeDefined(), { timeout: 5000 })
  await vi.advanceTimersByTimeAsync(300)
  changed = true
  await vi.advanceTimersByTimeAsync(pausedAt! + 1999 - Date.now())
  const early = [...deliveries]
  const earlyOverrides = [...overrides]
  // Receiver retries and delayed replies schedule timers after admission.
  // Wait for delivery before advancing past the reply and cooldown timers.
  if (scenario === scenarios.MissingReceiver || feedback)
    await vi.waitFor(() => expect(deliveries).toHaveLength(1), {
      timeout: 5000,
    })
  // Both the calendar and identity reads must finish before the cleanup jump.
  if (feedback) {
    await vi.advanceTimersByTimeAsync(replyDelayMs)
    await vi.advanceTimersByTimeAsync(feedback.cooldownMs)
    await vi.waitFor(() => expect(readbacks).toHaveLength(2), { timeout: 5000 })
  }
  await vi.advanceTimersByTimeAsync(60000)
  const outcome = await pending
  expect(posts).toBe(1)
  expect(early).toEqual([])
  // A lost reply can trigger an additional readback.
  if (
    scenario === scenarios.AfterToken ||
    scenario === scenarios.IdentityLimited ||
    scenario === scenarios.Lock
  ) {
    expect(deliveries).toEqual([])
    expect(ids).toEqual(["82"])
    expect(overrides).toEqual(
      scenario === scenarios.Lock ? ["install", "remove 998"] : [],
    )
    expect(outcome).toMatchObject({
      result: {
        status: "failed",
        messageKey: "common:siteWait.verifyLater",
        messageParams: {
          siteRetryAt:
            scenario === scenarios.IdentityLimited
              ? pausedAt! + 2000 + 45000
              : expect.any(Number),
        },
      },
    })
    return { outcome, blocked: true, readbacks }
  }
  expect(ids[0]).toBe(scenario === scenarios.Switched ? "96" : "82")
  if (scenario === scenarios.MissingReceiver) expect(ids).toHaveLength(2)
  if (cannotRetry) {
    expect(overrides).toEqual([
      "install",
      ...(scenario === scenarios.UndeliveredRule ? ["send"] : []),
      "remove 998",
      "remove 998",
    ])
    // One admission read, then read-only reconciliation of the original POST.
    expect(ids).toHaveLength(2)
    expect(deliveries).toEqual([])
    expect(release).toHaveBeenCalledWith(expect.any(String), {
      forceClose: true,
      reason: "cookieRuleRemovalFailed",
    })
    return { outcome, blocked: true, readbacks }
  }
  expect(earlyOverrides).toEqual([])
  for (const [rule] of install.mock.calls) {
    expect(rule).toMatchObject({
      tabId: 123,
      cookieHeader: "session=fixture",
      url: origin + "/api/user/daily-reward?turnstile=fixture",
      exactRequestMethod: "post",
    })
  }
  const blocked =
    scenario === scenarios.Disabled || scenario === scenarios.Switched
  expect(deliveries).toHaveLength(blocked ? 0 : 1)
  const attempt = useBrowserCookie
    ? ["send"]
    : ["install", "send", "remove 998"]
  if (scenario === scenarios.MissingReceiver)
    expect(overrides).toEqual([...attempt, ...attempt])
  else if (scenario === scenarios.RemovalFailure) {
    expect(overrides).toEqual([...attempt, "remove 998"])
    expect(release).toHaveBeenCalledWith(expect.any(String), {
      forceClose: true,
      reason: "cookieRuleRemovalFailed",
    })
  } else if (!blocked) expect(overrides).toEqual(attempt)
  else expect(overrides).toEqual([])
  return { outcome, blocked, readbacks }
}

it.each([
  scenarios.Same,
  scenarios.AfterToken,
  scenarios.IdentityLimited,
  scenarios.Disabled,
  scenarios.Switched,
  scenarios.Lost,
  scenarios.MissingReceiver,
  scenarios.Lock,
  scenarios.RemovalFailure,
  scenarios.StaleRule,
  scenarios.UndeliveredRule,
])(
  "checks identity and cooldown at standalone verification delivery (%s)",
  async (scenario) => {
    const { outcome, blocked } = await runStandaloneVerification(scenario)
    if (
      scenario === scenarios.Lost ||
      scenario === scenarios.StaleRule ||
      scenario === scenarios.UndeliveredRule
    )
      expect(outcome).toMatchObject({
        result: { status: "uncertain", retryable: false },
      })
    else if (!blocked)
      expect(outcome).toMatchObject({ result: { status: "success" } })
  },
)

it.each(
  [
    { removalMs: null, releaseMs: 5, retrySeconds: 1 },
    { removalMs: 0, releaseMs: 2200, retrySeconds: 10 },
    // The other slot frees up while the verified POST is still cleaning up.
    { removalMs: 20, releaseMs: 5, retrySeconds: 1 },
  ].flatMap((timing) =>
    [
      scenarios.UpstreamLimit,
      scenarios.MissingRetryAfter,
      scenarios.LocalError,
      scenarios.NoResponse,
      scenarios.Rejected,
    ].map((scenario) => ({ scenario, ...timing })),
  ),
)(
  "applies standalone verification feedback at reply time ($scenario, removalMs=$removalMs)",
  async ({ scenario, removalMs, releaseMs, retrySeconds }) => {
    const starts = { holder: NaN, queued: NaN, other: NaN }
    const tasks: Promise<void>[] = []
    let repliedAt = 0
    const noHeaders = scenario === scenarios.MissingRetryAfter
    if (noHeaders) vi.spyOn(Math, "random").mockReturnValue(0)
    // pause() already recorded one 429, so the next fallback doubles to 2s.
    const cooldownMs = noHeaders
      ? 2000
      : scenario === scenarios.UpstreamLimit
        ? retrySeconds * 1000
        : 0
    const { readbacks } = await runStandaloneVerification(scenario, {
      removalMs,
      cooldownMs,
      async reply() {
        // Hold the second slot so another task is already queued at reply time.
        const holder = createDeferred<void>()
        tasks.push(
          withSiteApiRequestTask(origin, async () => {
            starts.holder = Date.now()
            await holder.promise
          }),
        )
        tasks.push(
          withSiteApiRequestTask(origin, async () => {
            starts.queued = Date.now()
          }),
        )
        await new Promise((resolve) => setTimeout(resolve, replyDelayMs))
        repliedAt = Date.now()
        setTimeout(() => holder.resolve(), releaseMs)
        setTimeout(() => {
          tasks.push(
            withSiteApiRequestTask("https://other.example", async () => {
              starts.other = Date.now()
            }),
          )
        }, 1)
        const local = scenario === scenarios.LocalError
        return {
          success: false,
          status: scenario === scenarios.Rejected ? 400 : 429,
          ...(local ? { localError: { statusCode: 429 } } : {}),
          transportLifecycle: {
            upstreamRequestDispatched: !local,
            upstreamResponseReceived:
              !local && scenario !== scenarios.NoResponse,
          },
          headers: noHeaders
            ? undefined
            : { "retry-after": String(retrySeconds) },
          data: { success: false, message: "Rejected" },
        }
      },
    })
    await Promise.all(tasks)
    expect(starts.holder).toBeLessThan(repliedAt)
    expect(starts.other).toBe(repliedAt + 1)
    const calendar = "/api/user/daily-reward"
    expect(readbacks.map(({ path }) => path)).toEqual(
      removalMs === null ? [calendar, self] : [self, calendar],
    )
    const cleanupMs = removalMs ?? 0
    expect(starts.queued - repliedAt).toBe(
      cooldownMs || Math.min(releaseMs, cleanupMs),
    )
    for (const { at } of readbacks) {
      expect(at - repliedAt).toBeGreaterThanOrEqual(
        Math.max(cooldownMs, cleanupMs),
      )
      expect(at - repliedAt).toBeLessThan(cooldownMs + 2000)
    }
  },
)

function dashboard(onSend?: (path: string) => void) {
  const sent: string[] = []
  const state = { user: "82", enabled: true }
  vi.spyOn(browser.tabs, "sendMessage").mockImplementation(async (_, msg) => {
    const path = new URL(msg.fetchUrl).pathname
    sent.push(path)
    const id = state.user
    onSend?.(path)
    return {
      success: true,
      status: 200,
      data:
        path === self
          ? { success: true, data: { id } }
          : { success: false, error_code: "session_required" },
    }
  })
  const run = (abortSignal?: AbortSignal) =>
    confirmCheckInRule(
      account,
      { ...request, abortSignal },
      { version: 7, requires_confirmation: true },
      async () => state.enabled,
    )
  return { sent, state, run }
}

it("charges a token for each identity and confirmation even with both slots occupied", async () => {
  const { sent, run } = dashboard()
  const budget = getSiteRequestBudget(siteType, origin)
  for (let n = 0; n < budget.burst - 2; n++)
    await verifyNewApiSessionIdentity(request, "82")
  sent.length = 0
  const both = Promise.all([run(), run()])
  const refill = Math.ceil(60_000 / budget.requestsPerMinute)
  await vi.advanceTimersByTimeAsync(refill - 1)
  expect(sent).toEqual([])
  await vi.advanceTimersByTimeAsync(1)
  expect(sent).toEqual([self, confirm])
  await vi.advanceTimersByTimeAsync(refill)
  expect(sent).toEqual([self, confirm, self, confirm])
  await both
})

it.each([
  scenarios.Same,
  scenarios.Switched,
  scenarios.Disabled,
  scenarios.Aborted,
])(
  "rechecks after a cooldown on an undelivered confirmation (%s)",
  async (scenario) => {
    let first = true
    const { sent, state, run } = dashboard((path) => {
      if (path === confirm && first) {
        first = false
        setTimeout(pause, 100)
        throw Error(
          "Could not establish connection. Receiving end does not exist.",
        )
      }
    })
    const controller = new AbortController()
    const pending = run(controller.signal)
    await vi.advanceTimersByTimeAsync(1000)
    expect(sent).toEqual([self, confirm])
    if (scenario === scenarios.Switched) state.user = "96"
    if (scenario === scenarios.Disabled) state.enabled = false
    if (scenario === scenarios.Aborted) controller.abort()
    await vi.advanceTimersByTimeAsync(1099)
    expect(sent).toEqual([self, confirm])
    await vi.advanceTimersByTimeAsync(1)
    await expect(pending).resolves.toMatchObject({
      reasonCode:
        scenario === scenarios.Same
          ? "authentication_required"
          : "account_unavailable",
    })
    expect(sent.slice(2)).toEqual(
      scenario === scenarios.Same
        ? [self, confirm]
        : scenario === scenarios.Aborted
          ? []
          : [self],
    )
  },
)

it("waits for cooldown when the identity message itself needs a receiver retry", async () => {
  const { sent, run } = dashboard((path) => {
    if (path === self && sent.length === 1) {
      setTimeout(pause, 100)
      throw Error(
        "Could not establish connection. Receiving end does not exist.",
      )
    }
  })
  const pending = run()
  await vi.advanceTimersByTimeAsync(2099)
  expect(sent).toEqual([self])
  await vi.advanceTimersByTimeAsync(1)
  await pending
  expect(sent).toEqual([self, self, confirm])
})

it("refreshes identity if another request pauses the origin during the identity read", async () => {
  const { sent, state, run } = dashboard((path) => {
    if (path === self && sent.length === 1) pause()
  })
  const pending = run()
  await vi.advanceTimersByTimeAsync(1999)
  expect(sent).toEqual([self])
  state.user = "96"
  await vi.advanceTimersByTimeAsync(1)
  await expect(pending).resolves.toMatchObject({
    reasonCode: "account_unavailable",
  })
  expect(sent).toEqual([self, self])
})

it.each(
  [true, false].flatMap((rule) =>
    [
      scenarios.Disabled,
      scenarios.Replaced,
      scenarios.Switched,
      scenarios.Same,
      scenarios.Lock,
      scenarios.LockDisabled,
    ].map((change) => ({
      rule,
      change,
    })),
  ),
)(
  "revalidates a direct POST after cooldown (rule $rule, $change)",
  async ({ rule, change }) => {
    const pauseInLock =
      change === scenarios.Lock || change === scenarios.LockDisabled
    vi.stubGlobal("chrome", {
      runtime: { id: "extension-id" },
      permissions: { contains: async () => true },
      declarativeNetRequest: {
        updateSessionRules: async (update: {
          addRules?: Array<{ condition: { requestMethods: string[] } }>
        }) => {
          if (
            pauseInLock &&
            !paused &&
            update.addRules?.[0]?.condition.requestMethods.includes("post")
          )
            startCooldown()
        },
      },
    })
    const saved = {
      ...account,
      authType: AuthTypeEnum.AccessToken,
      cookieAuth: { sessionCookie: "session=fixture" },
      checkIn: createCompatibilityCheckInConfig({
        siteType,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    }
    const writes: string[] = []
    let changed = false
    let reads = 0
    let pausedAt = 0
    let paused = false
    const startCooldown = () => {
      paused = true
      pausedAt = Date.now()
      pause()
    }
    const claim = "/api/user/daily-reward"
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const path = new URL(String(url)).pathname
      if (init?.method === "POST") {
        writes.push(path)
        return Response.json({ success: true })
      }
      if (path === self) {
        if (++reads === 2 && !pauseInLock) startCooldown()
        return Response.json({
          success: true,
          data: { id: changed && change === scenarios.Switched ? "96" : "82" },
        })
      }
      return Response.json({
        success: true,
        data: {
          enabled: true,
          stats: { checked_in_today: false },
          rule: { requires_confirmation: rule && !writes.length, version: 7 },
        },
      })
    })
    const pending = executeSelectedCheckIn({
      account: saved,
      globalAutomaticExecutionEnabled: true,
      revalidateAccount: async (config) => ({
        ...saved,
        checkIn: config ?? saved.checkIn,
        disabled:
          changed &&
          (change === scenarios.Disabled || change === scenarios.LockDisabled),
        cookieAuth:
          changed && change === scenarios.Replaced
            ? { sessionCookie: "session=other" }
            : saved.cookieAuth,
      }),
      context: {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
      },
    })
    await vi.waitFor(() => expect(paused).toBe(true))
    await vi.advanceTimersByTimeAsync(300)
    changed = true
    await vi.advanceTimersByTimeAsync(pausedAt + 1999 - Date.now())
    const early = [...writes]
    await vi.advanceTimersByTimeAsync(60000)
    await pending
    expect(reads).toBeGreaterThanOrEqual(3)
    expect(early).toEqual([])
    expect(writes).toEqual(
      change === scenarios.Same || change === scenarios.Lock
        ? rule
          ? [confirm, claim]
          : [claim]
        : [],
    )
  },
)
