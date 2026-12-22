import { http, HttpResponse } from "msw"
import { expect, it, onTestFinished, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import * as mutationRequest from "~/services/apiService/sub2api/checkin/mutationRequest"
import { accountCheckinRunWorkflow } from "~/services/checkin/autoCheckin/execution/runAccountWorkflow"
import {
  runAutoCheckinNow,
  triggerAutoCheckinDailyAlarmNow,
  triggerAutoCheckinRetryAlarmNow,
  verifyAutoCheckinAccountStatus,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

async function prepareYboAccount() {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-22T04:00:00Z"))
  const refresh = vi
    .spyOn(accountRefresh, "refreshAccount")
    .mockResolvedValue(null)
  onTestFinished(() => {
    refresh.mockRestore()
    vi.useRealTimers()
  })
  const methodId = AUTO_CHECKIN_METHOD_IDS.YboDailyCheckIn
  const origin = "https://ybo50.cloud"
  const evidence = { source: "probe" as const, observedAt: Date.now() }
  const account = buildSiteAccount({
    configVersion: CURRENT_CONFIG_VERSION,
    site_url: origin,
    site_type: SITE_TYPES.SUB2API,
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: "automatic", methodId },
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: { outcome: "matched", evidence },
            status: {
              outcome: "known",
              availability: "disabled",
              today: "not_checked",
              resetTimeZone: "Asia/Shanghai",
              evidence,
            },
          },
        },
      },
    },
  })
  await accountConfigStore.mutate((config) => {
    config.accounts = [account]
    return { changed: true, result: undefined }
  })
  await userPreferences.savePreferences({
    autoCheckin: { ...DEFAULT_PREFERENCES.autoCheckin!, globalEnabled: true },
  })

  return { account, methodId, path: origin + "/api/v1/checkin" }
}

it("rechecks cached YBO ineligibility on Run now and claims only after eligibility returns on a scheduled run", async () => {
  const { account, methodId, path } = await prepareYboAccount()
  const server_date = "2026-12-22"
  let eligible = false
  const read = vi.fn(() =>
    HttpResponse.json({
      code: 0,
      data: { enabled: true, eligible, server_date, claimed_today: false },
    }),
  )
  const claim = vi.fn(() =>
    HttpResponse.json({
      code: 0,
      data: {
        server_date,
        replayed: false,
        record: { biz_date: server_date, reward_cents: 137 },
      },
    }),
  )
  server.use(http.get(path, read), http.post(path, claim))
  await runAutoCheckinNow({
    protectionBypassExecution: userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
    ),
  })
  expect(read).toHaveBeenCalledOnce()
  expect(claim).not.toHaveBeenCalled()
  expect(
    (await autoCheckinStorage.getStatus())?.perAccount?.[account.id],
  ).toMatchObject({
    status: "skipped",
    reasonCode: "method_disabled",
  })

  eligible = true
  read.mockClear()
  vi.setSystemTime(new Date("2026-12-22T05:00:00Z"))
  await triggerAutoCheckinDailyAlarmNow()
  expect(read).toHaveBeenCalledOnce()
  expect(read).toHaveBeenCalledBefore(claim)
  expect(claim).toHaveBeenCalledOnce()
  expect(
    (await autoCheckinStorage.getStatus())?.perAccount?.[account.id],
  ).toMatchObject({
    status: "success",
    methodId,
  })
})

it.each([
  { readDay: "2026-12-22", receiptDay: "2026-12-22" },
  { readDay: "2026-12-22", receiptDay: "2026-12-23" },
  { readDay: "2026-12-23", receiptDay: "2026-12-23" },
])(
  "only settles a lost YBO claim with its own day's receipt (readback $readDay, receipt $receiptDay)",
  async ({ readDay, receiptDay }) => {
    const { account, methodId, path } = await prepareYboAccount()
    let serverDay = "2026-12-22"
    let receipt: string | null = null
    vi.setSystemTime(new Date("2026-12-22T23:59:55+08:00"))
    const claim = vi.fn(() => {
      serverDay = readDay
      if (readDay === "2026-12-23")
        vi.setSystemTime(new Date("2026-12-23T00:00:01+08:00"))
      return HttpResponse.error()
    })
    server.use(
      http.get(path, () =>
        HttpResponse.json({
          code: 0,
          data: {
            enabled: true,
            eligible: true,
            claimed_today: Boolean(receipt),
            server_date: receipt ?? serverDay,
            today: receipt ? { biz_date: receipt, reward_cents: 137 } : null,
          },
        }),
      ),
      http.post(path, claim),
    )
    await runAutoCheckinNow({
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    })
    const history = async () =>
      (await autoCheckinStorage.getStatus())?.perAccount?.[account.id]
    const pending = await history()
    expect(pending).toMatchObject({
      methodId,
      status: "uncertain",
      retryable: false,
      siteDay: "2026-12-22",
    })
    const verify = () =>
      verifyAutoCheckinAccountStatus(
        account.id,
        userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
        ),
      )
    vi.setSystemTime(Date.now() + 1000)
    await expect(verify()).resolves.toMatchObject({
      success: true,
      verifiedStatus: "not_checked",
    })
    expect(
      (await accountQueries.getAccountById(account.id))?.checkIn.methodKnowledge
        .methods[methodId]?.status,
    ).toMatchObject({
      today: "not_checked",
      evidence: { observedAt: Date.now() },
    })
    expect(await history()).toEqual(pending)

    receipt = receiptDay
    vi.setSystemTime(new Date(receiptDay + "T23:59:58+08:00"))
    await expect(verify()).resolves.toMatchObject({
      success: true,
      verifiedStatus: "checked",
    })
    if (receiptDay === pending?.siteDay) {
      expect(await history()).toMatchObject({
        status: "success",
        siteDay: receiptDay,
      })
      expect((await history())?.awards).toBeUndefined()
      expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual([])
    } else {
      expect(await history()).toEqual(pending)
    }
    expect(claim).toHaveBeenCalledOnce()
    expect((await autoCheckinStorage.getStatus())?.pendingRetry).toBe(false)
  },
)

it.each([
  "repeat",
  "disabled",
  "identity",
  "identity unavailable",
  "identity verify",
  "verify with yesterday displayed",
  "identity retry",
  "tomorrow",
  "receipt",
  "unavailable",
  "batch failure",
  "empty snapshot",
  "different snapshot",
])(
  "keeps pending YBO history and checks for a receipt before another run (%s)",
  async (scenario) => {
    const { account, path } = await prepareYboAccount()
    let day = "2026-12-22"
    let claimed = false
    const claim = vi.fn(() => HttpResponse.error())
    const read = vi.fn(() =>
      (scenario === "unavailable" || scenario === "identity unavailable") &&
      claim.mock.calls.length > 0
        ? HttpResponse.error()
        : HttpResponse.json({
            code: 0,
            data: {
              enabled: true,
              eligible: true,
              claimed_today: claimed,
              server_date: day,
              today: claimed ? { biz_date: day, reward_cents: 137 } : null,
            },
          }),
    )
    server.use(http.get(path, read), http.post(path, claim))
    const run = () =>
      runAutoCheckinNow({
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
      })
    const history = async () =>
      (await autoCheckinStorage.getStatus())?.perAccount?.[account.id]
    vi.setSystemTime(new Date("2026-12-22T04:01:00Z"))
    await run()
    const pending = await history()
    expect(pending).toMatchObject({ status: "uncertain", siteDay: day })
    expect(claim).toHaveBeenCalledOnce()
    read.mockClear()

    if (scenario === "tomorrow") day = "2026-12-23"
    if (scenario === "receipt") claimed = true
    if (scenario.startsWith("identity") || scenario === "disabled") {
      await accountConfigStore.mutate((config) => {
        const saved = config.accounts[0]!
        if (scenario === "disabled") saved.disabled = true
        else saved.account_info.id = "another-user"
        return { changed: true, result: undefined }
      })
    }
    vi.setSystemTime(new Date(day + "T04:03:00Z"))
    if (scenario === "verify with yesterday displayed") {
      // A new claim was reserved but the batch has not published today's row yet.
      const yesterday = {
        ...pending!,
        executionReceiptId: "previous-execution",
        siteDay: "2026-12-21",
        timestamp: pending!.timestamp - 86_400_000,
      }
      await autoCheckinStorage.updateStatus(() => ({
        patch: { perAccount: { [account.id]: yesterday } },
      }))
      claimed = true
      await expect(
        verifyAutoCheckinAccountStatus(
          account.id,
          userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
          ),
        ),
      ).resolves.toMatchObject({ success: true, verifiedStatus: "checked" })
      expect(await history()).toEqual(yesterday)
      expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual([])
      expect(claim).toHaveBeenCalledOnce()
      return
    }
    if (scenario.endsWith("snapshot")) {
      const load = vi
        .spyOn(accountQueries, "getAllAccounts")
        .mockResolvedValueOnce(
          scenario === "empty snapshot"
            ? []
            : [{ ...account, id: "unrelated" }],
        )
      await run()
      load.mockRestore()
      expect(await history()).toEqual(pending)
      read.mockClear()
    }
    if (scenario === "identity retry") {
      claimed = true
      const earlier = vi
        .spyOn(accountQueries, "getAllAccounts")
        .mockResolvedValueOnce([account])
      onTestFinished(() => {
        earlier.mockRestore()
      })
      await userPreferences.savePreferences({
        autoCheckin: {
          ...DEFAULT_PREFERENCES.autoCheckin!,
          globalEnabled: true,
          retryStrategy: {
            enabled: true,
            intervalMinutes: 30,
            maxAttemptsPerDay: 3,
          },
        },
      })
      await autoCheckinStorage.updateStatus(() => ({
        patch: {
          retryState: {
            day: formatLocalDayKey(new Date()),
            attemptsByAccount: {},
            pendingAccountIds: [account.id],
          },
          pendingRetry: true,
        },
      }))
      await triggerAutoCheckinRetryAlarmNow()
      expect(read).toHaveBeenCalledOnce()
      expect((await history())?.reasonCode).toBe("already_checked_today")
      expect(
        (await autoCheckinStorage.getStatus())?.pendingClaims,
      ).toMatchObject([{ executionReceiptId: pending?.executionReceiptId }])
      return
    }
    if (scenario === "batch failure") {
      const load = vi
        .spyOn(accountQueries, "getAllAccounts")
        .mockRejectedValueOnce(new Error("accounts unavailable"))
      try {
        await run()
        expect(await history()).toEqual(pending)
      } finally {
        load.mockRestore()
      }
    }
    await run()
    if (scenario === "identity verify") {
      const other = await history()
      expect(claim).toHaveBeenCalledTimes(2)
      await accountConfigStore.mutate((config) => {
        config.accounts[0]!.account_info.id = account.account_info.id
        return { changed: true, result: undefined }
      })
      vi.setSystemTime(Date.now() + 2000)
      claimed = true
      await expect(
        verifyAutoCheckinAccountStatus(
          account.id,
          userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
          ),
        ),
      ).resolves.toMatchObject({ success: true, verifiedStatus: "checked" })
      expect(await history()).toEqual(other)
      expect(
        (await autoCheckinStorage.getStatus())?.pendingClaims,
      ).toMatchObject([{ executionReceiptId: other?.executionReceiptId }])
      return
    }
    if (scenario === "identity" || scenario === "tomorrow") {
      expect(claim).toHaveBeenCalledTimes(2)
      expect((await history())?.executionReceiptId).not.toBe(
        pending?.executionReceiptId,
      )
      expect((await history())?.siteDay).toBe(day)
      if (scenario === "tomorrow") {
        expect(
          (await autoCheckinStorage.getStatus())?.pendingClaims,
        ).toMatchObject([{ siteDay: day }])
      }
      if (scenario === "identity") {
        await accountConfigStore.mutate((config) => {
          config.accounts[0]!.account_info.id = account.account_info.id
          return { changed: true, result: undefined }
        })
        vi.setSystemTime(Date.now() + 2000)
        await run()
        expect(claim).toHaveBeenCalledTimes(2)
        expect((await history())?.executionReceiptId).toBe(
          pending?.executionReceiptId,
        )
        const both = (await autoCheckinStorage.getStatus())?.pendingClaims
        expect(both).toHaveLength(2)
        await autoCheckinStorage.pruneStatusForAccountIds([account.id])
        expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual(
          [],
        )
      }
      return
    }
    expect(claim).toHaveBeenCalledOnce()
    expect(read).toHaveBeenCalledTimes(scenario === "disabled" ? 0 : 1)
    if (scenario === "identity unavailable") {
      expect((await history())?.status).not.toBe("uncertain")
      expect((await history())?.pendingClaimIdentity).toBeUndefined()
      return
    }
    if (scenario === "receipt") {
      expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual([])
      expect(await history()).toMatchObject({
        status: "skipped",
        reasonCode: "already_checked_today",
      })
      return
    }
    expect(await history()).toEqual(pending)
    if (scenario === "disabled") {
      await autoCheckinStorage.markAccountsDisabledInStatus([
        { accountId: account.id },
      ])
      expect(await history()).toEqual(pending)
    }
  },
)

it("persists YBO admission before POST and prevents a second claim while a batch is still open", async () => {
  const { account, path, methodId } = await prepareYboAccount()
  const history = async () =>
    (await autoCheckinStorage.getStatus())?.perAccount?.[account.id]
  const admissions: Awaited<ReturnType<typeof history>>[] = []
  const claim = vi.fn(async () => {
    admissions.push((await autoCheckinStorage.getStatus())?.pendingClaims?.[0])
    return HttpResponse.error()
  })
  server.use(
    http.get(path, () =>
      HttpResponse.json({
        code: 0,
        data: {
          enabled: true,
          eligible: true,
          claimed_today: false,
          server_date: "2026-12-22",
          today: null,
        },
      }),
    ),
    http.post(path, claim),
  )
  const run = () =>
    runAutoCheckinNow({
      accountIds: [account.id],
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    })
  const done = createDeferred<void>()
  const release = createDeferred<void>()
  const workflow = accountCheckinRunWorkflow
  const execute = workflow.runAccountCheckins.bind(workflow)
  const batch = vi
    .spyOn(workflow, "runAccountCheckins")
    .mockImplementationOnce(async (params) => {
      const results = await execute(params)
      done.resolve()
      await release.promise
      return results
    })
  vi.setSystemTime(new Date("2026-12-22T04:01:00Z"))
  const first = run()
  try {
    await done.promise
    vi.setSystemTime(Date.now() + 2000)
    await run()
    expect(claim).toHaveBeenCalledOnce()
    expect(admissions[0]).toMatchObject({
      methodId,
      status: "uncertain",
      siteDay: "2026-12-22",
      retryable: false,
      pendingClaimIdentity: expect.any(String),
      executionReceiptId: expect.any(String),
    })
  } finally {
    release.resolve()
    await first
    batch.mockRestore()
  }
  expect((await history())?.executionReceiptId).toBe(
    admissions[0]?.executionReceiptId,
  )
})

it.each([
  "disable",
  "disable and release fails",
  "receiver retry",
  "after dispatch",
])("guards the YBO claim at dispatch (%s)", async (scenario) => {
  const { path, account } = await prepareYboAccount()
  vi.setSystemTime(Date.now() + 60_000)
  const claim = vi.fn(() => HttpResponse.error())
  server.use(
    http.get(path, () =>
      HttpResponse.json({
        code: 0,
        data: {
          enabled: true,
          eligible: true,
          claimed_today: false,
          server_date: "2026-12-22",
          today: null,
        },
      }),
    ),
    http.post(path, claim),
  )
  const run = () =>
    runAutoCheckinNow({
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    })
  const setDisabled = (disabled: boolean) =>
    accountConfigStore.mutate((config) => {
      config.accounts[0]!.disabled = disabled
      return { changed: true, result: undefined }
    })
  if (scenario.startsWith("disable")) {
    if (scenario === "disable and release fails") {
      const release = vi
        .spyOn(autoCheckinStorage, "releaseClaim")
        .mockResolvedValueOnce({ ok: false, result: null })
      onTestFinished(() => {
        release.mockRestore()
      })
    }
    const reserve = autoCheckinStorage.reserveClaim.bind(autoCheckinStorage)
    const spy = vi
      .spyOn(autoCheckinStorage, "reserveClaim")
      .mockImplementationOnce(async (row) => {
        const result = await reserve(row)
        await setDisabled(true)
        return result
      })
    onTestFinished(() => {
      spy.mockRestore()
    })
    await run()
    expect(claim).not.toHaveBeenCalled()
    expect(
      (await autoCheckinStorage.getStatus())?.perAccount?.[account.id]?.status,
    ).not.toBe("uncertain")
    await setDisabled(false)
    if (scenario === "disable and release fails") {
      expect(
        (await autoCheckinStorage.getStatus())?.perAccount?.[account.id],
      ).toMatchObject({
        status: "failed",
        retryable: false,
        reasonCode: "account_unavailable",
      })
    }
    expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual([])
  } else {
    const post = mutationRequest.postSub2ApiCheckIn
    const spy = vi
      .spyOn(mutationRequest, "postSub2ApiCheckIn")
      .mockImplementationOnce(async (request, endpoint, options) => {
        // A missing receiver reruns the guard before the first actual POST.
        await options?.beforeDispatch?.()
        if (scenario === "after dispatch") request.observer?.onDispatch?.()
        return post(request, endpoint, options)
      })
    onTestFinished(() => {
      spy.mockRestore()
    })
  }
  await run()
  await run()
  expect(claim).toHaveBeenCalledTimes(scenario === "after dispatch" ? 0 : 1)
  expect(
    (await autoCheckinStorage.getStatus())?.perAccount?.[account.id]?.status,
  ).toBe("uncertain")
})

it.each(["write failed", "midnight"])(
  "prevents YBO dispatch when the admission write cannot protect this day (%s)",
  async (scenario) => {
    const { path } = await prepareYboAccount()
    vi.setSystemTime(new Date("2026-12-22T23:59:55+08:00"))
    const reserve = vi
      .spyOn(autoCheckinStorage, "reserveClaim")
      .mockImplementationOnce(async () => {
        if (scenario === "midnight")
          vi.setSystemTime(new Date("2026-12-23T00:00:01+08:00"))
        return { ok: scenario === "midnight", result: null }
      })
    onTestFinished(() => {
      reserve.mockRestore()
    })
    const claim = vi.fn(() => HttpResponse.error())
    server.use(
      http.get(path, () =>
        HttpResponse.json({
          code: 0,
          data: {
            enabled: true,
            eligible: true,
            claimed_today: false,
            server_date: "2026-12-22",
            today: null,
          },
        }),
      ),
      http.post(path, claim),
    )
    await runAutoCheckinNow({
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    })
    expect(reserve).toHaveBeenCalledOnce()
    expect(claim).not.toHaveBeenCalled()
  },
)
