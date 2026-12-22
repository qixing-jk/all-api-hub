import { afterEach, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { withCheckInConfirmation } from "~/services/checkin/autoCheckin/confirmation"
import { accountCheckinRunWorkflow } from "~/services/checkin/autoCheckin/execution/runAccountWorkflow"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import { replaceCheckInMethodStatus } from "~/services/checkin/autoCheckin/state"
import { createKeyedTaskQueue } from "~/services/core/keyedTaskQueue"
import {
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_FEATURES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import type { SiteAccount } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import {
  automaticExecution,
  userCommandExecution,
} from "~~/tests/services/protectionBypass/fixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

afterEach(() => vi.restoreAllMocks())

it.each(["daily-first", "manual-first"] as const)(
  "%s: overlapping daily and manual admission sends one check-in mutation",
  async (order) => {
    const registration = autoCheckinMethodRegistry.resolveById(
      "new-api:daily-checkin",
    )
    if (!registration?.provider.getStatus)
      throw new Error("Missing New API provider")
    const account = buildSiteAccount({
      site_type: SITE_TYPES.NEW_API,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    let checked = false
    const statusRead = vi
      .spyOn(registration.provider, "getStatus")
      .mockImplementation(async () => ({
        outcome: "known",
        availability: "enabled",
        today: checked ? "checked" : "not_checked",
        evidence: { source: "probe", observedAt: Date.now() },
      }))
    const mutation = vi
      .spyOn(newApiFamilyRequests, "envelope")
      .mockImplementation(async () => {
        checked = true
        return { success: true, message: "checked", data: null }
      })
    const daily = {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: automaticExecution(
        PROTECTION_BYPASS_FEATURES.Checkin,
        PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
      ),
    }
    const manual = {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Options,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    }
    const contexts = order === "daily-first" ? [daily, manual] : [manual, daily]
    const results = await Promise.all(
      contexts.map((context) =>
        executeSelectedCheckIn({
          account,
          globalAutomaticExecutionEnabled: true,
          context,
        }),
      ),
    )
    expect(results).toHaveLength(2)
    expect(statusRead).toHaveBeenCalled()
    expect(
      mutation.mock.calls.map(([, request]) => ({
        endpoint: request.endpoint,
        method: request.options?.method,
      })),
    ).toEqual([{ endpoint: "/api/user/checkin", method: "POST" }])
  },
)

/** Controls when an in-flight provider attempt settles. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const dailyContext = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: automaticExecution(
    PROTECTION_BYPASS_FEATURES.Checkin,
    PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
  ),
}
const manualContext = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Options,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
}

/** Provides an account and a held mutation for overlapping public execution calls. */
function setup(readback = true, nonRepeatSafe = false) {
  const siteType = nonRepeatSafe
    ? SITE_TYPES.SUB2API
    : readback
      ? SITE_TYPES.NEW_API
      : SITE_TYPES.ANYROUTER
  const registration = autoCheckinMethodRegistry.resolveById(
    nonRepeatSafe
      ? "hiyo:daily-checkin"
      : readback
        ? "new-api:daily-checkin"
        : "anyrouter:daily-checkin",
  )!
  const account = buildSiteAccount({
    site_type: siteType,
    checkIn: createCompatibilityCheckInConfig({
      siteType,
      supported: true,
      automaticExecutionEnabled: true,
    }),
  })
  if (nonRepeatSafe) {
    account.checkIn = buildCheckInConfig({
      automaticExecutionEnabled: true,
      selection: { mode: "manual", methodId: "hiyo:daily-checkin" },
      methodKnowledge: {
        methods: {
          "hiyo:daily-checkin": {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 100 },
            },
          },
        },
      },
    })
    vi.spyOn(registration.provider, "getReadiness").mockReturnValue({
      ready: true,
    })
  }
  const status = readback
    ? vi.spyOn(registration.provider, "getStatus").mockResolvedValue({
        outcome: "known",
        availability: "enabled",
        today: "not_checked",
        evidence: { source: "probe", observedAt: Date.now() },
      })
    : undefined
  const started = deferred<void>()
  const completion = deferred<AutoCheckinProviderOutcome>()
  const checkIn = vi
    .spyOn(registration.provider, "checkIn")
    .mockImplementationOnce(async () => {
      started.resolve()
      return completion.promise
    })
    .mockResolvedValue({ status: "success" })
  const input = {
    account,
    context: manualContext,
    globalAutomaticExecutionEnabled: true,
  }
  return { registration, account, input, status, started, completion, checkIn }
}

it.each([true, false])(
  "coalesces three manual submissions even with stale or absent readback (%s)",
  async (readback) => {
    const { input, started, completion, checkIn } = setup(readback)
    const first = executeSelectedCheckIn(input)
    await started.promise
    const second = executeSelectedCheckIn(input)
    const third = executeSelectedCheckIn(input)
    completion.resolve({ status: "success" })
    const results = await Promise.all([first, second, third])
    expect(checkIn).toHaveBeenCalledOnce()
    expect(results.slice(1)).toMatchObject([
      { kind: "executed", result: { status: "success" }, reused: true },
      { kind: "executed", result: { status: "success" }, reused: true },
    ])
    const receipts = results.map((result) =>
      result.kind === "executed" ? result.executionReceiptId : undefined,
    )
    expect(receipts[0]).toEqual(expect.any(String))
    expect(new Set(receipts).size).toBe(1)
  },
)

it.each([true, false])(
  "does not replay an overlapping uncertain mutation (%s)",
  async (readback) => {
    const { input, started, completion, checkIn, status } = setup(readback)
    const first = executeSelectedCheckIn({ ...input, context: dailyContext })
    await started.promise
    status?.mockResolvedValue({
      outcome: "unknown",
      reason: "network",
      attemptedAt: Date.now(),
    })
    const second = executeSelectedCheckIn(input)
    completion.resolve({
      status: "uncertain",
      reasonCode: "checkin_unconfirmed",
    })
    const results = await Promise.all([first, second])
    expect(checkIn).toHaveBeenCalledOnce()
    expect(results[1]).toMatchObject({
      kind: "executed",
      result: { status: "uncertain" },
    })
  },
)

it.each(["automatic", "manual"])(
  "prevents a new %s caller from repeating a failed manual Hiyo write while a batch waits",
  async (caller) => {
    const { input, checkIn, completion } = setup(true, true)
    const batchQueue = createKeyedTaskQueue({ concurrency: 1 })
    const hold = deferred<void>()
    const blocker = batchQueue.run("blocker", () => hold.promise)
    const daily = { ...input, context: dailyContext }
    const waiting = executeSelectedCheckIn({ ...daily, batchQueue })
    completion.resolve({
      status: "failed",
      reasonCode: "authentication_required",
    })
    const failed = await executeSelectedCheckIn(input)
    const follower = await executeSelectedCheckIn(
      caller === "automatic" ? daily : input,
    )
    hold.resolve()
    await blocker
    const waited = await waiting
    expect(failed).toMatchObject({
      kind: "executed",
      result: { status: "failed" },
    })
    expect(follower).toMatchObject({ ...failed, reused: true })
    expect(waited).toMatchObject({ ...failed, reused: true })
    expect(checkIn).toHaveBeenCalledOnce()
  },
)

it.each([
  "during admission",
  "disabled cache",
  "unchanged disabled",
  "no safe calendar",
  "prior completion",
  "earlier attempt",
] as const)(
  "handles period changes with a waiting batch (%s)",
  async (scenario) => {
    const before = Date.parse("2026-01-01T06:00:00Z")
    const after = Date.parse("2026-01-02T06:00:00Z")
    const now = vi.spyOn(Date, "now").mockReturnValue(before)
    const unsafe = scenario === "no safe calendar"
    const { input, checkIn, completion, status } = setup(true, unsafe)
    const batchQueue = createKeyedTaskQueue({ concurrency: 1 })
    const hold = deferred<void>()
    const blocker = batchQueue.run("blocker", () => hold.promise)
    const waiting = executeSelectedCheckIn({
      ...input,
      context: dailyContext,
      batchQueue,
    })
    const prior =
      scenario === "prior completion" || scenario === "earlier attempt"
    if (prior) now.mockReturnValue(after)
    completion.resolve(
      prior
        ? withCheckInConfirmation(
            input.account,
            { status: "success" },
            {
              kind: "response",
              ...(scenario === "prior completion"
                ? { completedAt: before }
                : { attempt: { startedAt: before, resetTimeZone: "UTC" } }),
            },
          )
        : { status: "success" },
    )
    const first = await executeSelectedCheckIn(input)
    if (scenario !== "during admission") now.mockReturnValue(after)
    const disabled =
      scenario === "disabled cache" || scenario === "unchanged disabled"
    const disabledStatus = {
      outcome: "known" as const,
      availability: "disabled" as const,
      evidence: { source: "probe" as const, observedAt: after },
    }
    if (scenario === "unchanged disabled")
      status!.mockResolvedValue(disabledStatus)
    const config = disabled
      ? replaceCheckInMethodStatus({
          config: input.account.checkIn,
          methodId: "new-api:daily-checkin",
          status: disabledStatus,
        })
      : input.account.checkIn
    const next = await executeSelectedCheckIn({
      ...input,
      revalidateAccount: async (refreshed) => ({
        ...input.account,
        checkIn: refreshed ?? config,
      }),
      isAutomaticExecutionEnabled: async () => {
        now.mockReturnValue(after)
        return true
      },
    })
    hold.resolve()
    await blocker
    await waiting
    expect(first).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    if (unsafe) {
      expect(next).toMatchObject({ ...first, reused: true })
      expect(checkIn).toHaveBeenCalledOnce()
    } else if (scenario === "unchanged disabled") {
      expect(next).toMatchObject({ kind: "skipped", reason: "method_disabled" })
      expect(status!.mock.calls.length).toBeGreaterThan(1)
      expect(checkIn).toHaveBeenCalledOnce()
    } else {
      expect(next).toMatchObject({
        kind: "executed",
        result: { status: "success" },
      })
      expect(next).not.toHaveProperty("reused")
      expect(checkIn).toHaveBeenCalledTimes(2)
    }
  },
)

it.each([
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
    siteUrl: "https://ai.chatflowsai.com",
    reset: "2026-01-01T04:00:00Z",
    status: "success",
  },
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn,
    siteUrl: "https://api.wuxiankeneng.top",
    reset: "2026-01-01T16:00:00Z",
    status: "already_checked",
  },
] as const)(
  "expires a $methodId receipt at the provider reset while the batch remains queued",
  async ({ methodId, siteUrl, reset, status }) => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse(reset) - 1000)
    const registration = autoCheckinMethodRegistry.resolveById(methodId)!
    const account = buildSiteAccount({
      site_type: SITE_TYPES.SUB2API,
      site_url: siteUrl,
      checkIn: buildCheckInConfig({
        automaticExecutionEnabled: true,
        selection: { mode: "manual", methodId },
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: 100 },
              },
            },
          },
        },
      }),
    })
    vi.spyOn(registration.provider, "getReadiness").mockReturnValue({
      ready: true,
    })
    vi.spyOn(registration.provider, "getStatus").mockImplementation(
      async () => ({
        outcome: "known" as const,
        availability: "enabled" as const,
        today: "not_checked" as const,
        evidence: { source: "probe" as const, observedAt: Date.now() },
      }),
    )
    const checkIn = vi
      .spyOn(registration.provider, "checkIn")
      .mockImplementation(async (_account, context) => {
        context.mutationLifecycle?.onDispatch()
        return { status }
      })
    const input = {
      account,
      context: manualContext,
      globalAutomaticExecutionEnabled: true,
    }
    const batchQueue = createKeyedTaskQueue({ concurrency: 1 })
    const hold = deferred<void>()
    const blocker = batchQueue.run("blocker", () => hold.promise)
    const waiting = executeSelectedCheckIn({
      ...input,
      context: dailyContext,
      batchQueue,
    })
    const prior = await executeSelectedCheckIn(input)
    const same = await executeSelectedCheckIn(input)
    now.mockReturnValue(Date.parse(reset) + 1000)
    const later = await executeSelectedCheckIn(input)
    hold.resolve()
    await blocker
    expect(prior).toMatchObject({
      kind: "executed",
      result: { status },
    })
    expect(same).toMatchObject({ ...prior, reused: true })
    expect(later).not.toHaveProperty("reused")
    expect(await waiting).toMatchObject({ ...later, reused: true })
    expect(checkIn).toHaveBeenCalledTimes(2)
  },
)

it.each(["success", "already_checked"] as const)(
  "starts a fresh check after the site day changes while a batch holds yesterday's %s",
  async (status) => {
    const now = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.parse("2026-01-01T06:00:00Z"))
    const { input, checkIn, completion } = setup(false)
    const batchQueue = createKeyedTaskQueue({ concurrency: 1 })
    const hold = deferred<void>()
    const blocker = batchQueue.run("blocker", () => hold.promise)
    const waiting = executeSelectedCheckIn({
      ...input,
      context: dailyContext,
      batchQueue,
    })
    completion.resolve(
      status === "success"
        ? withCheckInConfirmation(
            input.account,
            { status },
            { kind: "unavailable" },
          )
        : { status },
    )
    const first = await executeSelectedCheckIn(input)
    now.mockReturnValue(Date.parse("2026-01-02T06:00:00Z"))
    const next = await executeSelectedCheckIn(input)
    hold.resolve()
    await blocker
    expect(await waiting).toMatchObject({ ...next, reused: true })
    expect(first).toMatchObject({ kind: "executed", result: { status } })
    expect(next).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    expect(next).not.toHaveProperty("reused")
    expect(checkIn).toHaveBeenCalledTimes(2)
  },
)

it("lets a waiting batch reuse the successful manual retry without another mutation", async () => {
  const { input, checkIn, completion } = setup()
  const batchQueue = createKeyedTaskQueue({ concurrency: 1 })
  const hold = deferred<void>()
  const blocker = batchQueue.run("blocker", () => hold.promise)
  const waiting = executeSelectedCheckIn({
    ...input,
    context: dailyContext,
    batchQueue,
  })
  completion.resolve({
    status: "failed",
    reasonCode: "authentication_required",
  })
  const failed = await executeSelectedCheckIn(input)
  const retry = await executeSelectedCheckIn(input)
  hold.resolve()
  await blocker
  expect(await waiting).toMatchObject({ ...retry, reused: true })
  expect(failed).toMatchObject({
    kind: "executed",
    result: { status: "failed" },
  })
  expect(retry).toMatchObject({
    kind: "executed",
    result: { status: "success" },
  })
  expect(checkIn).toHaveBeenCalledTimes(2)
})

it.each(["removed", "changed", "error"])(
  "skips provider reads after batch admission if account is %s",
  async (mode) => {
    const { input, status, checkIn, completion } = setup()
    completion.resolve({ status: "success" })
    const result = await executeSelectedCheckIn({
      ...input,
      batchQueue: createKeyedTaskQueue(),
      revalidateAccount: async () => {
        if (mode === "error") throw new Error("storage")
        return mode === "removed"
          ? null
          : { ...input.account, site_url: "https://changed.invalid" }
      },
    })
    expect(status).not.toHaveBeenCalled()
    expect(checkIn).not.toHaveBeenCalled()
    expect(result.kind).not.toBe("executed")
  },
)

it("bounds batch check-ins and reuses a manual write completed while the account waits", async () => {
  const { account, input, checkIn } = setup()
  const accounts = Array.from({ length: 33 }, (_, i) => ({
    ...account,
    id: String(i),
    site_url: `https://site-${i}.example.invalid`,
  }))
  const last = accounts[32]!
  const hold = deferred<void>()
  vi.spyOn(
    accountCheckInState,
    "prepareAccountForSelectedCheckIn",
  ).mockImplementation(async (_id, _config, snapshot) => snapshot ?? null)
  vi.spyOn(accountCheckInState, "markAccountAsSiteCheckedIn").mockResolvedValue(
    true,
  )
  checkIn.mockReset().mockImplementation(async (current) => {
    if (current.id !== last.id) await hold.promise
    return { status: "success" }
  })
  const batch = accountCheckinRunWorkflow.runAccountCheckins({
    accounts,
    accountDisplayNameById: new Map(),
    ...dailyContext,
    loginProviderOwners: new Map(),
  })
  try {
    await vi.waitFor(() =>
      expect(checkIn.mock.calls.length).toBeGreaterThanOrEqual(32),
    )
    expect(checkIn).toHaveBeenCalledTimes(32)
    const manual = await executeSelectedCheckIn({ ...input, account: last })
    expect(manual).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
  } finally {
    hold.resolve()
    await batch
  }
  const outcomes = await batch
  expect(outcomes.map(({ result }) => result.accountId)).toEqual(
    accounts.map(({ id }) => id),
  )
  expect(outcomes[32]).toMatchObject({
    reused: true,
    result: { status: "success" },
  })
  expect(checkIn).toHaveBeenCalledTimes(33)
})

it("keeps different accounts parallel and admits a later independent attempt", async () => {
  const { input, started, completion, checkIn } = setup()
  const first = executeSelectedCheckIn(input)
  await started.promise
  const other = await executeSelectedCheckIn({
    ...input,
    account: { ...input.account, id: "other" },
  })
  expect(other).toMatchObject({
    kind: "executed",
    result: { status: "success" },
  })
  completion.resolve({ status: "success" })
  const completed = await first
  const independent = await executeSelectedCheckIn(input)
  if (
    completed.kind !== "executed" ||
    independent.kind !== "executed" ||
    other.kind !== "executed"
  )
    throw new Error("Expected completed attempts")
  expect(
    new Set([
      completed.executionReceiptId,
      independent.executionReceiptId,
      other.executionReceiptId,
    ]).size,
  ).toBe(3)
  expect(checkIn).toHaveBeenCalledTimes(3)
})

it.each(["network", "authentication_required"] as const)(
  "shares the fresh command with a waiting batch after a manual %s read failure",
  async (reason) => {
    const { input, status, checkIn, completion } = setup()
    const batchQueue = createKeyedTaskQueue({ concurrency: 1 })
    const hold = deferred<void>()
    const blocker = batchQueue.run("blocker", () => hold.promise)
    const request = { ...input, requireStatusConfirmationBeforeMutation: true }
    const waiting = executeSelectedCheckIn({
      ...request,
      context: dailyContext,
      batchQueue,
    })
    status!.mockResolvedValueOnce({
      outcome: "unknown",
      reason,
      attemptedAt: Date.now(),
    })
    completion.resolve({ status: "success" })
    const failed = await executeSelectedCheckIn(request)
    const retry = await executeSelectedCheckIn(request)
    hold.resolve()
    await blocker
    expect(await waiting).toMatchObject({ ...retry, reused: true })
    expect(failed.kind).toBe(reason === "network" ? "blocked" : "skipped")
    expect(retry).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    expect(checkIn).toHaveBeenCalledOnce()
  },
)

it("shares one blocked status read without spending another retry attempt", async () => {
  const { input, status, checkIn } = setup()
  const entered = deferred<void>()
  const release = deferred<void>()
  status!.mockImplementationOnce(async () => {
    entered.resolve()
    await release.promise
    return { outcome: "unknown", reason: "network", attemptedAt: Date.now() }
  })
  const request = {
    ...input,
    context: dailyContext,
    requireStatusConfirmationBeforeMutation: true,
  }
  const first = executeSelectedCheckIn(request)
  await entered.promise
  const second = executeSelectedCheckIn(request)
  release.resolve()
  const [owner, waiter] = await Promise.all([first, second])
  expect(owner).toMatchObject({ kind: "blocked", retryable: true })
  expect(waiter).toMatchObject({ ...owner, reused: true })
  expect(status).toHaveBeenCalledOnce()
  expect(checkIn).not.toHaveBeenCalled()
})

it.each(["authentication_required", "manual_verification_required"] as const)(
  "allows a waiting manual command to recover an automatic %s failure with its own authority",
  async (reasonCode) => {
    const { input, started, completion, checkIn } = setup()
    const first = executeSelectedCheckIn({ ...input, context: dailyContext })
    await started.promise
    const second = executeSelectedCheckIn(input)
    completion.resolve({ status: "failed", reasonCode })
    const results = await Promise.all([first, second])
    expect(results[1]).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    expect(checkIn).toHaveBeenCalledTimes(2)
    expect(checkIn.mock.calls[1]?.[1]).toMatchObject(manualContext)
  },
)

it("requires fresh status for manual recovery after waiting", async () => {
  const { input, started, completion, checkIn, status } = setup()
  const first = executeSelectedCheckIn({ ...input, context: dailyContext })
  await started.promise
  status!.mockResolvedValue({
    outcome: "unknown",
    reason: "network",
    attemptedAt: Date.now(),
  })
  const second = executeSelectedCheckIn(input)
  completion.resolve({
    status: "failed",
    reasonCode: "manual_verification_required",
  })
  const results = await Promise.all([first, second])
  expect(results[1]).toMatchObject({ kind: "blocked", reason: "network_error" })
  expect(checkIn).toHaveBeenCalledOnce()
})

it("does not replay a failed non-repeat-safe method even when readback permits a claim", async () => {
  const { input, started, completion, checkIn } = setup(true, true)
  const first = executeSelectedCheckIn({ ...input, context: dailyContext })
  await started.promise
  const second = executeSelectedCheckIn(input)
  completion.resolve({
    status: "failed",
    reasonCode: "manual_verification_required",
  })
  await first
  await expect(second).resolves.toMatchObject({
    kind: "executed",
    result: { status: "failed" },
  })
  expect(checkIn).toHaveBeenCalledOnce()
})

it.each([false, true])(
  "allows a manual command after an automatic skip (non-repeat-safe %s)",
  async (nonRepeatSafe) => {
    const { input, checkIn } = setup(nonRepeatSafe, nonRepeatSafe)
    checkIn.mockReset().mockResolvedValue({ status: "success" })
    const enteredAdmission = deferred<void>()
    const automaticEnabled = deferred<boolean>()
    const first = executeSelectedCheckIn({
      ...input,
      context: dailyContext,
      isAutomaticExecutionEnabled: async () => {
        enteredAdmission.resolve()
        return automaticEnabled.promise
      },
    })
    await enteredAdmission.promise
    const second = executeSelectedCheckIn(input)
    automaticEnabled.resolve(false)
    await expect(first).resolves.toMatchObject({
      kind: "skipped",
      reason: "global_automatic_execution_disabled",
    })
    await expect(second).resolves.toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    expect(checkIn).toHaveBeenCalledOnce()
  },
)

it("refreshes a cached disabled method before a queued manual recovery", async () => {
  const { input, started, completion, checkIn } = setup()
  const first = executeSelectedCheckIn({ ...input, context: dailyContext })
  await started.promise
  const disabledConfig = replaceCheckInMethodStatus({
    config: input.account.checkIn,
    methodId: "new-api:daily-checkin",
    status: {
      outcome: "known",
      availability: "disabled",
      evidence: { source: "probe", observedAt: Date.now() },
    },
  })
  const second = executeSelectedCheckIn({
    ...input,
    revalidateAccount: async (refreshedConfig) => ({
      ...input.account,
      checkIn: refreshedConfig ?? disabledConfig,
    }),
  })
  completion.resolve({
    status: "failed",
    reasonCode: "authentication_required",
  })
  await first
  await expect(second).resolves.toMatchObject({
    kind: "executed",
    result: { status: "success" },
  })
  expect(checkIn).toHaveBeenCalledTimes(2)
})

it.each(["automatic-follower", "no-readback"])(
  "does not queue a second mutation for a failed %s",
  async (scenario) => {
    const { input, started, completion, checkIn } = setup(
      scenario !== "no-readback",
    )
    const first = executeSelectedCheckIn({
      ...input,
      context: scenario === "no-readback" ? dailyContext : manualContext,
    })
    await started.promise
    const second = executeSelectedCheckIn({
      ...input,
      context: scenario === "no-readback" ? manualContext : dailyContext,
    })
    completion.resolve({
      status: "failed",
      reasonCode: "manual_verification_required",
    })
    const results = await Promise.all([first, second])
    expect(results[1]).toMatchObject({
      kind: "executed",
      result: { status: "failed" },
    })
    expect(checkIn).toHaveBeenCalledOnce()
  },
)

it.each([
  ["removed", () => null, "account_unavailable"],
  [
    "identity",
    (account: SiteAccount) => ({
      ...account,
      site_url: "https://replacement.example",
    }),
    "account_unavailable",
  ],
  [
    "disabled",
    (account: SiteAccount) => ({ ...account, disabled: true }),
    "account_disabled",
  ],
  [
    "selection",
    (account: SiteAccount) => ({
      ...account,
      checkIn: {
        ...account.checkIn,
        selection: {
          mode: "manual" as const,
          methodId: "anyrouter:daily-checkin" as const,
        },
      },
    }),
    "method_unavailable",
  ],
] as const)(
  "revalidates a queued account before any stale status request when %s",
  async (_label, change, reason) => {
    const { input, started, completion, status, checkIn } = setup()
    const first = executeSelectedCheckIn({ ...input, context: dailyContext })
    await started.promise
    const second = executeSelectedCheckIn({
      ...input,
      revalidateAccount: async () => change(input.account),
    })
    completion.resolve({
      status: "failed",
      reasonCode: "authentication_required",
    })
    await first
    const result = await second
    expect(result).toMatchObject({ kind: "skipped", reason })
    // Only the first execution's initial and reconciliation reads are allowed.
    expect(status).toHaveBeenCalledTimes(2)
    expect(checkIn).toHaveBeenCalledOnce()
  },
)

it("honors disabled automatic intent after waiting without another network request", async () => {
  const { input, started, completion, status, checkIn } = setup()
  const first = executeSelectedCheckIn(input)
  await started.promise
  const second = executeSelectedCheckIn({
    ...input,
    context: dailyContext,
    isAutomaticExecutionEnabled: async () => false,
  })
  completion.resolve({
    status: "failed",
    reasonCode: "manual_verification_required",
  })
  const results = await Promise.all([first, second])
  expect(results[1]).toMatchObject({
    kind: "skipped",
    reason: "global_automatic_execution_disabled",
  })
  expect(status).toHaveBeenCalledTimes(2)
  expect(checkIn).toHaveBeenCalledOnce()
})

it("skips a queued reset whose saved account switched to another check-in method", async () => {
  const { input, registration, started, completion, checkIn } = setup(
    false,
    true,
  )
  const replacementId = AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn
  const replacement = autoCheckinMethodRegistry.resolveById(replacementId)!
  vi.spyOn(replacement.provider, "getReadiness").mockReturnValue({
    ready: true,
  })
  const readEligible = () =>
    vi.fn().mockResolvedValue({
      outcome: "known",
      availability: "enabled",
      today: "not_checked",
      evidence: { source: "probe", observedAt: Date.now() },
    })
  const readFirst = readEligible()
  vi.spyOn(registration.provider, "forExecution").mockReturnValue({
    getStatus: readFirst,
    getAuthenticatedStatus: readFirst,
    checkIn,
  })
  const readReplacement = readEligible()
  const claimReplacement = vi
    .spyOn(replacement.provider, "checkIn")
    .mockResolvedValue({ status: "success" })
  vi.spyOn(replacement.provider, "forExecution").mockReturnValue({
    getStatus: readReplacement,
    getAuthenticatedStatus: readReplacement,
    checkIn: claimReplacement,
  })
  const latest = {
    ...input.account,
    checkIn: buildCheckInConfig({
      automaticExecutionEnabled: true,
      selection: { mode: "manual", methodId: replacementId },
      methodKnowledge: {
        methods: {
          [replacementId]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: Date.now() },
            },
          },
        },
      },
    }),
  }

  const first = executeSelectedCheckIn(input)
  await started.promise
  const reset = {
    ...input,
    context: dailyContext,
    expectedMethodId: registration.id,
    revalidateAccount: async () => latest,
  }
  const queued = executeSelectedCheckIn(reset)
  completion.resolve({ status: "success" })
  await first

  await expect(queued).resolves.toMatchObject({
    kind: "skipped",
    reason: "status_unavailable",
  })
  expect(checkIn).toHaveBeenCalledOnce()
  expect(readReplacement).not.toHaveBeenCalled()
  expect(claimReplacement).not.toHaveBeenCalled()
})

it.each(["global", "automatic", "account"] as const)(
  "retains the completed reward when a queued caller becomes %s disabled",
  async (disabled) => {
    const { input, started, completion, checkIn } = setup()
    const first = executeSelectedCheckIn(input)
    await started.promise
    const second = executeSelectedCheckIn({
      ...input,
      context: dailyContext,
      isAutomaticExecutionEnabled: async () => disabled !== "global",
      revalidateAccount: async () => ({
        ...input.account,
        disabled: disabled === "account",
        checkIn: {
          ...input.account.checkIn,
          automaticExecutionEnabled: disabled !== "automatic",
        },
      }),
    })
    completion.resolve({ status: "success", reward: { quota: 95000 } })
    const [owner, waiter] = await Promise.all([first, second])
    expect(waiter).toMatchObject({ ...owner, reused: true })
    expect(checkIn).toHaveBeenCalledOnce()
  },
)

it("blocks a queued command when the saved account cannot be reloaded", async () => {
  const { input, started, completion, status, checkIn } = setup()
  const first = executeSelectedCheckIn({ ...input, context: dailyContext })
  await started.promise
  const second = executeSelectedCheckIn({
    ...input,
    revalidateAccount: async () => {
      throw new Error("Account storage unavailable")
    },
  })
  completion.resolve({
    status: "failed",
    reasonCode: "authentication_required",
  })
  await first
  await expect(second).resolves.toMatchObject({
    kind: "blocked",
    reason: "account_unavailable",
    retryable: false,
  })
  expect(status).toHaveBeenCalledTimes(2)
  expect(checkIn).toHaveBeenCalledOnce()
})

it("skips overlapping commands when the account has no selected method", async () => {
  const { input, status, checkIn } = setup()
  const account = {
    ...input.account,
    checkIn: createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: false,
      automaticExecutionEnabled: true,
    }),
  }
  const results = await Promise.all(
    [dailyContext, manualContext].map((context) =>
      executeSelectedCheckIn({ ...input, account, context }),
    ),
  )
  expect(results).toEqual([
    { kind: "skipped", reason: "no_selected_method" },
    { kind: "skipped", reason: "no_selected_method" },
  ])
  expect(status).not.toHaveBeenCalled()
  expect(checkIn).not.toHaveBeenCalled()
})

it("respects provider ownership before reusing an overlapping completion", async () => {
  const { input, started, completion, checkIn } = setup()
  const first = executeSelectedCheckIn(input)
  await started.promise
  const second = executeSelectedCheckIn({
    ...input,
    loginProviderClaimedByAnother: true,
  })
  completion.resolve({ status: "success" })
  await first
  await expect(second).resolves.toEqual({
    kind: "skipped",
    reason: "login_provider_in_use",
  })
  expect(checkIn).toHaveBeenCalledOnce()
})

it("does not share completion across account identities with the same saved id", async () => {
  const { input, started, completion, checkIn } = setup()
  const first = executeSelectedCheckIn(input)
  await started.promise
  const second = executeSelectedCheckIn({
    ...input,
    account: { ...input.account, site_url: "https://replacement.example" },
  })
  completion.resolve({ status: "success" })
  await Promise.all([first, second])
  expect(checkIn).toHaveBeenCalledTimes(2)
})

it("shares the method actually executed after selection changes during confirmation", async () => {
  const { input, started, completion, checkIn, status } = setup(true, true)
  const originalMethod = autoCheckinMethodRegistry.resolveById(
    "denxio:daily-checkin",
  )!
  const detection = {
    outcome: "matched" as const,
    evidence: { source: "probe" as const, observedAt: 100 },
  }
  vi.spyOn(originalMethod.provider, "detect").mockResolvedValue(detection)
  vi.spyOn(originalMethod.provider, "getStatus").mockResolvedValue({
    outcome: "known",
    availability: "enabled",
    today: "not_checked",
    evidence: { source: "probe", observedAt: 100 },
  })
  const latestAccount = {
    ...input.account,
    checkIn: {
      ...input.account.checkIn,
      methodKnowledge: {
        methods: {
          ...input.account.checkIn.methodKnowledge.methods,
          "denxio:daily-checkin": { detection },
        },
      },
    },
  }
  const first = executeSelectedCheckIn({
    ...input,
    account: {
      ...input.account,
      checkIn: buildCheckInConfig({
        automaticExecutionEnabled: true,
        selection: { mode: "manual", methodId: "denxio:daily-checkin" },
      }),
    },
    revalidateAccount: async () => latestAccount,
  })
  await started.promise
  status!.mockResolvedValueOnce({
    outcome: "unknown",
    reason: "network",
    attemptedAt: Date.now(),
  })
  const second = executeSelectedCheckIn({
    ...input,
    account: {
      ...input.account,
      checkIn: buildCheckInConfig({
        automaticExecutionEnabled: true,
        selection: { mode: "manual", methodId: "denxio:daily-checkin" },
      }),
    },
    revalidateAccount: async () => latestAccount,
  })
  completion.resolve({ status: "uncertain", reasonCode: "checkin_unconfirmed" })
  await expect(first).resolves.toMatchObject({
    kind: "executed",
    methodId: "hiyo:daily-checkin",
    result: { status: "uncertain" },
  })
  const secondResult = await second
  expect(checkIn).toHaveBeenCalledOnce()
  expect(secondResult).toMatchObject({
    kind: "executed",
    methodId: "hiyo:daily-checkin",
    result: { status: "uncertain" },
  })
})

it.each([false, true])(
  "retains the successful reward for overlapping callers (cached checked %s)",
  async (cachedChecked) => {
    const { input, started, completion, checkIn } = setup()
    const first = executeSelectedCheckIn(input)
    await started.promise
    const second = executeSelectedCheckIn({
      ...input,
      ...(cachedChecked
        ? {
            revalidateAccount: async () => ({
              ...input.account,
              checkIn: replaceCheckInMethodStatus({
                config: input.account.checkIn,
                methodId: "new-api:daily-checkin",
                status: {
                  outcome: "known",
                  availability: "enabled",
                  today: "checked",
                  evidence: { source: "probe", observedAt: Date.now() },
                },
              }),
            }),
          }
        : {}),
    })
    completion.resolve({ status: "success", reward: { quota: 95000 } })
    const [winner, follower] = await Promise.all([first, second])
    expect(follower).toMatchObject({
      kind: "executed",
      result: { status: "success", reward: { quota: 95000 } },
      reused: true,
    })
    expect(follower).toMatchObject({ ...winner, reused: true })
    expect(checkIn).toHaveBeenCalledOnce()
  },
)

it("retains a completed mutation when an intervening automatic waiter is disabled", async () => {
  const { input, started, completion, checkIn } = setup()
  const first = executeSelectedCheckIn(input)
  await started.promise
  const disabled = executeSelectedCheckIn({
    ...input,
    context: dailyContext,
    isAutomaticExecutionEnabled: async () => false,
  })
  const manual = executeSelectedCheckIn(input)
  completion.resolve({ status: "success" })
  const results = await Promise.all([first, disabled, manual])
  expect(results[2]).toMatchObject({
    kind: "executed",
    result: { status: "success" },
    reused: true,
  })
  expect(checkIn).toHaveBeenCalledOnce()
})

it("releases the account after provider crashes without replaying its overlapping attempt", async () => {
  const { input, started, completion, checkIn } = setup()
  checkIn
    .mockReset()
    .mockImplementationOnce(async () => {
      started.resolve()
      await completion.promise
      throw new Error("provider crashed")
    })
    .mockResolvedValue({ status: "success" })
  const first = executeSelectedCheckIn(input)
  await started.promise
  const second = executeSelectedCheckIn(input)
  const results = Promise.allSettled([first, second])
  completion.resolve({ status: "success" })
  const settled = await results
  expect(settled.map((result) => result.status)).toEqual([
    "rejected",
    "rejected",
  ])
  const failures = settled.map((result) =>
    result.status === "rejected" ? result.reason : undefined,
  )
  expect(failures[0]).toMatchObject({
    completedAt: expect.any(Number),
    reused: false,
    cause: expect.objectContaining({ message: "provider crashed" }),
  })
  expect(failures[1]).toMatchObject({
    completedAt: failures[0].completedAt,
    reused: true,
    cause: failures[0].cause,
  })
  expect(checkIn).toHaveBeenCalledOnce()
  await expect(executeSelectedCheckIn(input)).resolves.toMatchObject({
    kind: "executed",
    result: { status: "success" },
  })
  expect(checkIn).toHaveBeenCalledTimes(2)
})
