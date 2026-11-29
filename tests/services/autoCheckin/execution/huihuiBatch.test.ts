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
  triggerAutoCheckinRetryAlarmNow,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const methodId = AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn
const origin = "https://huihui.example"

it.each([
  {
    entry: "Run Now batch",
    run: () =>
      runAutoCheckinNow({
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
      }),
    sameDay: false,
  },
  {
    entry: "scheduled daily alarm",
    run: triggerAutoCheckinDailyAlarmNow,
    sameDay: false,
  },
  {
    entry: "same-day retry alarm",
    run: async (accountId: string) => {
      // A locked result settles its queue entry. Seed a pending retry for each status.
      const { ok } = await autoCheckinStorage.updateStatus(() => ({
        patch: {
          retryState: {
            day: formatLocalDayKey(),
            pendingAccountIds: [accountId],
            attemptsByAccount: { [accountId]: 1 },
          },
          pendingRetry: true,
        },
      }))
      expect(ok).toBe(true)
      return triggerAutoCheckinRetryAlarmNow()
    },
    sameDay: true,
  },
])("rechecks a cached Huihui lock on the $entry", async ({ run, sameDay }) => {
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const postRunRefresh = vi
    .spyOn(accountRefresh, "refreshAccount")
    .mockResolvedValue(null)
  onTestFinished(() => postRunRefresh.mockRestore())

  const cachedEvidence = {
    source: "probe" as const,
    observedAt: Date.parse("2026-11-26T04:00:00Z"),
  }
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
            detection: { outcome: "matched", evidence: cachedEvidence },
            status: {
              outcome: "known",
              availability: "disabled",
              today: "not_checked",
              availabilityMessage: "Previous unlock instructions",
              evidence: cachedEvidence,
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

  let currentDay = "2026-11-29"
  let inviteCount = 0
  const lockedMessage = "Invite 5 friends or redeem 5 yuan to unlock"
  const readStatus = vi.fn(() =>
    HttpResponse.json({
      code: 0,
      message: "success",
      data: {
        unlocked: inviteCount >= 5,
        invite_count: inviteCount,
        invite_required: 5,
        redeemed_amount: 0,
        redeem_required: 5,
        checked_in_today: false,
        timezone: "Asia/Shanghai",
        today: currentDay,
        locked_message: lockedMessage,
      },
    }),
  )
  const claim = vi.fn(() =>
    HttpResponse.json({
      code: 0,
      message: "success",
      data: { reward_amount: 0.4 },
    }),
  )
  const unexpectedRequest = vi.fn(() => new HttpResponse(null, { status: 404 }))
  server.use(
    http.get(`${origin}/api/v1/user/checkin/status`, readStatus),
    http.post(`${origin}/api/v1/user/checkin`, claim),
    http.all(`${origin}/*`, unexpectedRequest),
  )

  vi.setSystemTime(new Date(`${currentDay}T04:00:00Z`))
  await expect(run(account.id)).resolves.toMatchObject({ success: true })
  expect(claim).not.toHaveBeenCalled()
  expect(readStatus).toHaveBeenCalledOnce()
  expect(postRunRefresh).not.toHaveBeenCalled()
  expect(
    (await autoCheckinStorage.getStatus())?.perAccount?.[account.id],
  ).toMatchObject({
    status: "skipped",
    reasonCode: "method_disabled",
    rawMessage: lockedMessage,
  })

  readStatus.mockClear()
  inviteCount = 5
  if (!sameDay) currentDay = "2026-11-30"
  vi.setSystemTime(new Date(`${currentDay}T${sameDay ? "04:30" : "04:00"}:00Z`))
  await expect(run(account.id)).resolves.toMatchObject({ success: true })
  expect(readStatus).toHaveBeenCalledOnce()
  expect(claim).toHaveBeenCalledOnce()
  expect(readStatus).toHaveBeenCalledBefore(claim)
  expect(unexpectedRequest).not.toHaveBeenCalled()
  expect(
    (await autoCheckinStorage.getStatus())?.perAccount?.[account.id],
  ).toMatchObject({ status: "success", methodId })
  expect(
    (await accountQueries.getAccountById(account.id))?.checkIn.methodKnowledge
      .methods[methodId]?.status,
  ).toMatchObject({ availability: "enabled", today: "checked" })
})
