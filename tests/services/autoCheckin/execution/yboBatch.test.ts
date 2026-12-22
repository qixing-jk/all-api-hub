import { http, HttpResponse } from "msw"
import { expect, it, onTestFinished, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import {
  runAutoCheckinNow,
  triggerAutoCheckinDailyAlarmNow,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

it("rechecks cached YBO ineligibility on Run now and claims only after eligibility returns on a scheduled run", async () => {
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

  const path = origin + "/api/v1/checkin"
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
