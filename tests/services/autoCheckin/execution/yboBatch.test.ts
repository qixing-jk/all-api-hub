import { http, HttpResponse } from "msw"
import { expect, it, onTestFinished, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import {
  runAutoCheckinNow,
  triggerAutoCheckinDailyAlarmNow,
  verifyAutoCheckinAccountStatus,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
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
  "tomorrow",
  "receipt",
  "unavailable",
  "batch failure",
])(
  "keeps pending YBO history and checks for a receipt before another run (%s)",
  async (scenario) => {
    const { account, path } = await prepareYboAccount()
    let day = "2026-12-22"
    let claimed = false
    const claim = vi.fn(() => HttpResponse.error())
    const read = vi.fn(() =>
      scenario === "unavailable" && claim.mock.calls.length > 0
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
    if (scenario === "identity" || scenario === "disabled") {
      await accountConfigStore.mutate((config) => {
        const saved = config.accounts[0]!
        if (scenario === "disabled") saved.disabled = true
        else saved.account_info.id = "another-user"
        return { changed: true, result: undefined }
      })
    }
    vi.setSystemTime(new Date(day + "T04:03:00Z"))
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
    if (scenario === "identity" || scenario === "tomorrow") {
      expect(claim).toHaveBeenCalledTimes(2)
      expect((await history())?.executionReceiptId).not.toBe(
        pending?.executionReceiptId,
      )
      expect((await history())?.siteDay).toBe(day)
      return
    }
    expect(claim).toHaveBeenCalledOnce()
    expect(read).toHaveBeenCalledTimes(scenario === "disabled" ? 0 : 1)
    if (scenario === "receipt") {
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
