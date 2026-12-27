import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_SELECTION_MODES,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS as messages,
  CHECK_IN_METHOD_TODAY_STATUSES as todayStatuses,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import { refreshSelectedStatus } from "~/services/checkin/autoCheckin/scheduling/refresh"
import {
  runAutoCheckinNow,
  triggerAutoCheckinDailyAlarmNow,
  triggerAutoCheckinRetryAlarmNow,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import type { SiteAccount } from "~/types"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { isolateWebLocks } from "~~/tests/test-utils/webLocks"

beforeEach(isolateWebLocks)
afterEach(() => {
  vi.restoreAllMocks()
})

const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
const origin = "https://infistar.cc"
const midnight = Date.parse("2026-12-31T16:00:00Z")
const observedAt = midnight - 1000

const claimable = {
  eligible: true,
  checked_today: false,
  reward_blocked: false,
  budget_used_up: false,
} as const
const disabledStates = [
  [messages.InfistarPaymentRequired, undefined, { eligible: false }],
  [
    messages.InfistarBlocked,
    todayStatuses.NotChecked,
    { ...claimable, reward_blocked: true },
  ],
  [
    messages.InfistarExhausted,
    todayStatuses.NotChecked,
    { ...claimable, budget_used_up: true },
  ],
  [
    messages.InfistarChecked,
    todayStatuses.Checked,
    { ...claimable, checked_today: true },
  ],
] as const

const triggers = ["manual", "daily", "retry"] as const
const modes = [
  CHECK_IN_SELECTION_MODES.Manual,
  CHECK_IN_SELECTION_MODES.Automatic,
] as const

function setClock(now: number) {
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  vi.setSystemTime(now)
}

/** Account whose saved status is the given observation. */
function rewardAccount(input: {
  id: string
  mode: (typeof modes)[number]
  status:
    | {
        outcome: "known"
        availability: "enabled" | "disabled"
        today?: (typeof todayStatuses)[keyof typeof todayStatuses]
        availabilityMessage: {
          messageKey: (typeof messages)[keyof typeof messages]
        }
      }
    | { outcome: "unknown"; reason: "timeout"; attemptedAt: number }
  observedAt?: number
  lastUnknownAttempt?: { attemptedAt: number; reason: "timeout" }
}) {
  const at = input.observedAt ?? observedAt
  const evidence = { source: "probe", observedAt: at } as const
  return buildSiteAccount({
    id: input.id,
    configVersion: CURRENT_CONFIG_VERSION,
    site_url: origin,
    site_type: SITE_TYPES.NEW_API,
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: input.mode, methodId },
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: {
              outcome: "matched",
              evidence,
              ...(input.lastUnknownAttempt
                ? { lastUnknownAttempt: input.lastUnknownAttempt }
                : {}),
            },
            status:
              input.status.outcome === "known"
                ? {
                    outcome: "known",
                    availability: input.status.availability,
                    evidence,
                    ...(input.status.today
                      ? { today: input.status.today }
                      : {}),
                    availabilityMessage: input.status.availabilityMessage,
                  }
                : {
                    outcome: "unknown",
                    reason: input.status.reason,
                    attemptedAt: input.status.attemptedAt,
                  },
          },
        },
      },
    },
  })
}

/** A claimable account with a fresh, enabled status. */
function claimableAccount(mode: (typeof modes)[number], id = `claim-${mode}`) {
  return rewardAccount({
    id,
    mode,
    status: {
      outcome: "known",
      availability: "enabled",
      today: todayStatuses.NotChecked,
      availabilityMessage: { messageKey: messages.InfistarManual },
    },
  })
}

async function runBatch(
  run: (typeof triggers)[number],
  accounts: SiteAccount[],
) {
  await accountConfigStore.mutate((config) => {
    config.accounts = accounts
    return { changed: true, result: undefined }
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
  if (run === "retry") {
    await autoCheckinStorage.updateStatus(() => ({
      patch: {
        retryState: {
          day: formatLocalDayKey(new Date()),
          attemptsByAccount: {},
          pendingAccountIds: accounts.map((account) => account.id),
        },
        pendingRetry: true,
      },
    }))
    await triggerAutoCheckinRetryAlarmNow()
  } else if (run === "daily") {
    await triggerAutoCheckinDailyAlarmNow()
  } else {
    await runAutoCheckinNow({
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    })
  }
}

it.each(triggers)(
  "%s run claims a claimable Infistar reward once through the Rewards Center endpoint",
  async (run) => {
    setClock(midnight - 1)
    const requests: string[] = []
    server.use(
      http.all(origin + "/*", async ({ request }) => {
        requests.push(request.method + " " + new URL(request.url).pathname)
        if (request.method === "POST") {
          return HttpResponse.json({
            success: true,
            message: "签到成功",
            data: { amount: 0.1, streak: 2, streak_bonus: 0.15 },
          })
        }
        return HttpResponse.json({
          success: true,
          message: "",
          data: claimable,
        })
      }),
    )
    const account = claimableAccount(CHECK_IN_SELECTION_MODES.Automatic)
    await runBatch(run, [account])
    expect(requests.slice(0, 2)).toEqual([
      "GET /api/user/rewards",
      "POST /api/user/rewards/checkin",
    ])
    expect(requests.filter((entry) => entry.startsWith("POST"))).toEqual([
      "POST /api/user/rewards/checkin",
    ])
    const status = await autoCheckinStorage.getStatus()
    expect(status?.summary).toMatchObject({
      executed: 1,
      successCount: 1,
      failedCount: 0,
      skippedCount: 0,
      needsRetry: false,
    })
    expect(status?.perAccount?.[account.id]).toMatchObject({
      status: "success",
      methodId,
      rawMessage: "签到成功",
      awards: [
        {
          id: "reward",
          amount: { status: "known", value: "0.1" },
          asset: { kind: "currency", code: "CNY" },
        },
        {
          id: "streak_bonus",
          amount: {
            status: "known",
            value: "0.15",
            source: { inputs: ["data.streak_bonus"] },
          },
          asset: { kind: "currency", code: "CNY" },
        },
      ],
    })
  },
)

it.each(
  triggers.flatMap((run) =>
    modes.flatMap((mode) =>
      disabledStates.map(([messageKey, today, data]) => ({
        run,
        mode,
        messageKey,
        today,
        data,
      })),
    ),
  ),
)(
  "$run run ($mode selection) skips $messageKey without claiming",
  async ({ run, mode, messageKey, today, data }) => {
    setClock(midnight - 1)
    const requests: string[] = []
    server.use(
      http.all(origin + "/*", ({ request }) => {
        requests.push(request.method + " " + new URL(request.url).pathname)
        return HttpResponse.json({ success: true, message: "", data })
      }),
    )
    const account = rewardAccount({
      id: `${run}-${mode}-${messageKey}`,
      mode,
      status: {
        outcome: "known",
        availability: "disabled",
        ...(today ? { today } : {}),
        availabilityMessage: { messageKey },
      },
    })
    await runBatch(run, [account])
    // The run revalidates the saved restriction before declining to claim.
    expect(requests).toEqual(["GET /api/user/rewards"])
    const status = await autoCheckinStorage.getStatus()
    expect(status?.summary).toMatchObject({
      executed: 0,
      skippedCount: 1,
      needsRetry: false,
    })
    expect(status?.perAccount?.[account.id]).toMatchObject({
      status: "skipped",
      reasonCode: "method_disabled",
      messageKey,
    })
  },
)

it("does not mark the account checked when the monthly budget is exhausted during a claim", async () => {
  setClock(midnight - 1)
  const message = "The monthly reward budget has already been exhausted"
  server.use(
    http.get(origin + "/api/user/rewards", () =>
      HttpResponse.json({ success: true, message: "", data: claimable }),
    ),
    http.post(origin + "/api/user/rewards/checkin", () =>
      HttpResponse.json({ success: false, message, data: null }),
    ),
  )
  const account = claimableAccount(CHECK_IN_SELECTION_MODES.Automatic)
  await runBatch("manual", [account])
  const [saved] = await accountConfigStore.readAccounts()
  expect
    .soft(saved?.checkIn.methodKnowledge.methods[methodId]?.status)
    .toMatchObject({
      today: todayStatuses.NotChecked,
    })
  const status = await autoCheckinStorage.getStatus()
  expect(status?.perAccount?.[account.id]).toMatchObject({
    status: "failed",
    reasonCode: "upstream_rejected",
    rawMessage: message,
  })
})

it.each(triggers)(
  "%s run never claims when the status read fails",
  async (run) => {
    setClock(midnight - 1)
    const requests: string[] = []
    server.use(
      http.all(origin + "/*", ({ request }) => {
        requests.push(request.method + " " + new URL(request.url).pathname)
        return HttpResponse.error()
      }),
    )
    const account = claimableAccount(CHECK_IN_SELECTION_MODES.Automatic)
    await runBatch(run, [account])
    expect(requests).toEqual(["GET /api/user/rewards"])
    const status = await autoCheckinStorage.getStatus()
    expect(status?.summary).toMatchObject({
      executed: 1,
      successCount: 0,
      failedCount: 1,
      needsRetry: true,
    })
    expect(status?.perAccount?.[account.id]).toMatchObject({
      status: "failed",
      reasonCode: "network_error",
      retryable: true,
    })
  },
)

it.each([false, true])(
  "keeps a lost claim pending without a second POST (blocked readback: %s)",
  async (blocked) => {
    setClock(observedAt)
    let posts = 0
    server.use(
      http.all(origin + "/*", ({ request }) => {
        if (request.method === "POST") {
          posts++
          return HttpResponse.error()
        }
        return HttpResponse.json({
          success: true,
          data: { ...claimable, reward_blocked: posts > 0 && blocked },
        })
      }),
    )
    const account = claimableAccount(CHECK_IN_SELECTION_MODES.Automatic)
    await runBatch("daily", [account])
    const status = await autoCheckinStorage.getStatus()
    expect(status?.perAccount?.[account.id]).toMatchObject({
      status: "uncertain",
      retryable: false,
    })
    expect(status?.summary?.needsRetry).toBe(false)
    await runBatch("manual", [account])
    expect(posts).toBe(1)
  },
)

it.each(["disabled", "credentials"])(
  "cancels a queued claim after an account edit (%s) and releases it for a new run",
  async (edit) => {
    setClock(observedAt)
    const account = claimableAccount(CHECK_IN_SELECTION_MODES.Automatic)
    let posts = 0
    server.use(
      http.all(origin + "/*", ({ request }) => {
        if (request.method === "POST") posts++
        return HttpResponse.json({ success: true, data: claimable })
      }),
    )
    const reserve = autoCheckinStorage.reserveClaim.bind(autoCheckinStorage)
    const reservation = vi
      .spyOn(autoCheckinStorage, "reserveClaim")
      .mockImplementationOnce(async (claim) => {
        const result = await reserve(claim)
        await accountConfigStore.mutate((config) => {
          const saved = config.accounts.find((row) => row.id === account.id)!
          if (edit === "disabled") saved.disabled = true
          else saved.account_info.access_token = "replacement-fixture"
          return { changed: true, result: undefined }
        })
        return result
      })
    onTestFinished(() => {
      reservation.mockRestore()
    })
    await runBatch("daily", [account])
    expect(reservation).toHaveBeenCalledOnce()
    expect(posts).toBe(0)
    await runBatch("manual", [account])
    expect(posts).toBe(1)
  },
)

it.each([true, false])(
  "does not credit a replacement account with a previous identity's amountless completion (success: %s)",
  async (success) => {
    setClock(observedAt)
    const account = claimableAccount(CHECK_IN_SELECTION_MODES.Automatic)
    let posts = 0
    server.use(
      http.all(origin + "/*", async ({ request }) => {
        if (request.method === "GET")
          return HttpResponse.json({ success: true, data: claimable })
        posts++
        await accountConfigStore.mutate((config) => {
          config.accounts.find(
            (saved) => saved.id === account.id,
          )!.account_info.id = "222"
          return { changed: true, result: undefined }
        })
        return HttpResponse.json({
          success,
          message: success ? "签到成功" : "今日已签到",
        })
      }),
    )
    await runBatch("daily", [account])
    expect(posts).toBe(1)
    const status = await autoCheckinStorage.getStatus()
    expect(status?.perAccount?.[account.id]).toMatchObject({
      status: "skipped",
      reasonCode: "account_unavailable",
    })
    expect(status?.summary?.successCount).toBe(0)
  },
)

it("expires eligibility if reserving a claim crosses Beijing midnight", async () => {
  setClock(midnight - 1)
  const requests: string[] = []
  server.use(
    http.all(origin + "/*", ({ request }) => {
      if (new URL(request.url).pathname.startsWith("/api/user/rewards"))
        requests.push(request.method)
      return HttpResponse.json({ success: true, data: claimable })
    }),
  )
  const reserve = autoCheckinStorage.reserveClaim.bind(autoCheckinStorage)
  const slowReservation = vi
    .spyOn(autoCheckinStorage, "reserveClaim")
    .mockImplementationOnce(async (claim) => {
      const result = await reserve(claim)
      vi.setSystemTime(midnight)
      return result
    })
  onTestFinished(() => {
    slowReservation.mockRestore()
  })
  const account = claimableAccount(CHECK_IN_SELECTION_MODES.Automatic)
  await runBatch("manual", [account])
  expect(requests).toContain("GET")
  expect(requests).not.toContain("POST")
  requests.length = 0
  await runBatch("manual", [account])
  expect(requests.slice(0, 2)).toEqual(["GET", "POST"])
  expect(requests.filter((method) => method === "POST")).toHaveLength(1)
})

it("revalidates a stale Beijing-day status and claims on the new day", async () => {
  setClock(midnight + 1000)
  const requests: string[] = []
  const fresh = {
    eligible: true,
    checked_today: false,
    reward_blocked: false,
    budget_used_up: false,
  }
  server.use(
    http.all(origin + "/*", ({ request }) => {
      requests.push(request.method + " " + new URL(request.url).pathname)
      if (request.method === "POST") {
        return HttpResponse.json({
          success: true,
          message: "",
          data: { amount: 0.1, streak: 1 },
        })
      }
      return HttpResponse.json({ success: true, message: "", data: fresh })
    }),
  )
  // Previous day's payment restriction is stale after Beijing midnight.
  const account = rewardAccount({
    id: "stale-disabled",
    mode: CHECK_IN_SELECTION_MODES.Automatic,
    status: {
      outcome: "known",
      availability: "disabled",
      availabilityMessage: { messageKey: messages.InfistarPaymentRequired },
    },
  })
  const snapshotBefore =
    await import("~/services/checkin/autoCheckin/accountSnapshot").then(
      ({ buildAutoCheckinAccountSnapshot }) =>
        buildAutoCheckinAccountSnapshot(account, "Rewards"),
    )
  expect(snapshotBefore.skipMessage).toBeUndefined()
  expect(snapshotBefore.isCheckedInToday).toBeUndefined()

  await runBatch("manual", [account])
  expect(requests.slice(0, 2)).toEqual([
    "GET /api/user/rewards",
    "POST /api/user/rewards/checkin",
  ])
  const status = await autoCheckinStorage.getStatus()
  expect(status?.perAccount?.[account.id]).toMatchObject({
    status: "success",
    methodId,
  })
})

it.each(modes)(
  "a newer failed recheck hides the previous claimable evidence and the run re-reads before claiming (%s)",
  async (mode) => {
    setClock(midnight - 1)
    const requests: string[] = []
    let reads = 0
    server.use(
      http.all(origin + "/*", ({ request }) => {
        requests.push(request.method + " " + new URL(request.url).pathname)
        if (request.method === "POST") {
          return HttpResponse.json({
            success: true,
            message: "",
            data: { amount: 0.1, streak: 1 },
          })
        }
        reads += 1
        return HttpResponse.json({
          success: true,
          message: "",
          data: claimable,
        })
      }),
    )
    const account = rewardAccount({
      id: `failed-recheck-${mode}`,
      mode,
      status: {
        outcome: "known",
        availability: "enabled",
        today: todayStatuses.NotChecked,
        availabilityMessage: { messageKey: messages.InfistarManual },
      },
      lastUnknownAttempt: { attemptedAt: observedAt + 1, reason: "timeout" },
    })
    const refreshed = await refreshSelectedStatus({
      account,
      config: account.checkIn,
      siteType: SITE_TYPES.NEW_API,
    })
    expect(refreshed.methodKnowledge.methods[methodId]?.status).toMatchObject({
      outcome: "known",
      availability: "enabled",
    })
    reads = 0
    requests.length = 0
    await runBatch("manual", [{ ...account, checkIn: refreshed }])
    expect(reads).toBeGreaterThanOrEqual(1)
    expect(requests).toContain("POST /api/user/rewards/checkin")
    const status = await autoCheckinStorage.getStatus()
    expect(status?.perAccount?.[account.id]).toMatchObject({
      status: "success",
      methodId,
    })
  },
)
