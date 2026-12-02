import { afterEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { getChatflowsCheckInPeriodBounds } from "~/services/apiService/sub2api/checkin/chatflowsCheckInProtocol"
import { logger } from "~/services/checkin/autoCheckin/diagnostics"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import {
  cancelChatflowsResetAlarm,
  CHATFLOWS_RESET_ALARM_NAME,
  createChatflowsResetTarget,
  logChatflowsResetFailure,
  mergeChatflowsResetTargets,
  parseChatflowsResetTargets,
  partitionChatflowsResetTargets,
  readChatflowsResetAccountStatus,
  requeueChatflowsResetTargets,
  restoreChatflowsResetAlarm,
  scheduleChatflowsResetForCheckedAccounts,
  selectChatflowsResetStatusRetryTargets,
  selectRunnableChatflowsResetAccountIds,
  takeDueChatflowsResetTargets,
  type ChatflowsResetTarget,
} from "~/services/checkin/autoCheckin/scheduling/chatflowsResetAlarm"
import { autoCheckinScheduler } from "~/services/checkin/autoCheckin/scheduling/schedulerCore"
import { userPreferences } from "~/services/preferences/userPreferences"
import type { CheckInMethodStatus } from "~/types/checkIn"
import { clearAlarm, createAlarm, getAlarm } from "~/utils/browser/alarms"
import {
  getLocalStorageValues,
  removeLocalStorage,
  setLocalStorage,
} from "~/utils/browser/storage"
import {
  buildCheckInConfig,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"

vi.mock("~/utils/browser/storage", () => ({
  getLocalStorageValues: vi.fn(),
  removeLocalStorage: vi.fn(),
  setLocalStorage: vi.fn(),
}))

vi.mock("~/utils/browser/alarms", () => ({
  clearAlarm: vi.fn(),
  createAlarm: vi.fn(),
  getAlarm: vi.fn(),
}))

vi.mock("~/services/preferences/userPreferences", () => ({
  userPreferences: { getPreferences: vi.fn() },
}))

const methodId = AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn
const beforeReset = Date.parse("2026-11-25T03:59:00.000Z")
const afterReset = Date.parse("2026-11-25T04:01:00.000Z")

const makeAccount = (id: string, automaticExecutionEnabled = true) =>
  buildSiteAccount({
    id,
    site_url: "https://ai.chatflowsai.com",
    site_type: SITE_TYPES.SUB2API,
    checkIn: buildCheckInConfig({
      automaticExecutionEnabled,
      selection: { mode: "manual", methodId },
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: beforeReset },
            },
          },
        },
      },
    }),
  })

const knownStatus = (
  today: (typeof CHECK_IN_METHOD_TODAY_STATUSES)[keyof typeof CHECK_IN_METHOD_TODAY_STATUSES],
  observedAt: number,
): CheckInMethodStatus => ({
  outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
  availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
  today,
  evidence: { source: "execution", observedAt },
})

describe("Chatflows noon reset alarm", () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
  })

  it("stores only a checked selected account and runs that account once after the next period is eligible", () => {
    vi.spyOn(Date, "now").mockReturnValue(beforeReset)
    const target = createChatflowsResetTarget({
      accountId: "chatflows-account",
      methodId,
      automaticExecutionEnabled: true,
      accountDisabled: false,
      globalAutomaticExecutionEnabled: true,
      status: knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.Checked, beforeReset),
    })
    expect(target).toEqual({
      accountId: "chatflows-account",
      methodId,
      ...getChatflowsCheckInPeriodBounds(beforeReset),
    })

    const account = makeAccount("chatflows-account")
    const otherAccount = makeAccount("other-account", false)
    const runIds = selectRunnableChatflowsResetAccountIds({
      targets: [target!],
      now: afterReset,
      globalAutomaticExecutionEnabled: true,
      accounts: [account, otherAccount],
      statuses: new Map([
        [
          account.id,
          knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.NotChecked, afterReset),
        ],
      ]),
    })
    expect(runIds).toEqual([account.id])

    const alreadyClaimed = selectRunnableChatflowsResetAccountIds({
      targets: [target!],
      now: afterReset,
      globalAutomaticExecutionEnabled: true,
      accounts: [account, otherAccount],
      statuses: new Map([
        [
          account.id,
          knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.Checked, afterReset),
        ],
      ]),
    })
    expect(alreadyClaimed).toEqual([])

    const retries = selectChatflowsResetStatusRetryTargets({
      targets: [target!],
      now: afterReset,
      globalAutomaticExecutionEnabled: true,
      accounts: [account, otherAccount],
      statuses: new Map([
        [
          account.id,
          {
            outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
            reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Network,
            attemptedAt: afterReset,
          },
        ],
      ]),
    })
    expect(retries).toHaveLength(1)
    expect(retries[0]).toMatchObject({
      accountId: account.id,
      statusReadAttempts: 1,
      nextAttemptAt: afterReset + 30_000,
      nextResetAt: target!.nextResetAt,
    })
    expect(
      selectRunnableChatflowsResetAccountIds({
        targets: retries,
        now: afterReset + 30_000,
        globalAutomaticExecutionEnabled: true,
        accounts: [account],
        statuses: new Map([
          [
            account.id,
            {
              outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
              reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Network,
              attemptedAt: afterReset + 30_000,
            },
          ],
        ]),
      }),
    ).toEqual([])
    expect(
      selectChatflowsResetStatusRetryTargets({
        targets: retries,
        now: afterReset + 30_000,
        globalAutomaticExecutionEnabled: true,
        accounts: [account],
        statuses: new Map([
          [
            account.id,
            {
              outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
              reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Network,
              attemptedAt: afterReset + 30_000,
            },
          ],
        ]),
      }),
    ).toEqual([])
  })

  it("rejects stale periods, changed account intent, and a disabled global switch", () => {
    vi.spyOn(Date, "now").mockReturnValue(beforeReset)
    const target = createChatflowsResetTarget({
      accountId: "chatflows-account",
      methodId,
      automaticExecutionEnabled: true,
      accountDisabled: false,
      globalAutomaticExecutionEnabled: true,
      status: knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.Checked, beforeReset),
    })!
    const laterPeriod = Date.parse("2026-11-26T04:01:00.000Z")
    const account = makeAccount("chatflows-account")
    const status = knownStatus(
      CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      laterPeriod,
    )
    expect(
      selectRunnableChatflowsResetAccountIds({
        targets: [target],
        now: laterPeriod,
        globalAutomaticExecutionEnabled: true,
        accounts: [account],
        statuses: new Map([[account.id, status]]),
      }),
    ).toEqual([])
    expect(
      selectRunnableChatflowsResetAccountIds({
        targets: [target],
        now: afterReset,
        globalAutomaticExecutionEnabled: false,
        accounts: [account],
        statuses: new Map([
          [
            account.id,
            knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.NotChecked, afterReset),
          ],
        ]),
      }),
    ).toEqual([])
    expect(
      createChatflowsResetTarget({
        accountId: "other",
        methodId: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
        automaticExecutionEnabled: true,
        accountDisabled: false,
        globalAutomaticExecutionEnabled: true,
        status: knownStatus(
          CHECK_IN_METHOD_TODAY_STATUSES.Checked,
          beforeReset,
        ),
      }),
    ).toBeUndefined()
  })

  it.each(["removed", "disabled", "opted out", "switched method"] as const)(
    "neither admits a claim nor retries a status read when the reset account is %s",
    (change) => {
      const account = makeAccount("chatflows-account", change !== "opted out")
      account.disabled = change === "disabled"
      if (change === "switched method")
        account.checkIn.selection = { mode: "automatic" }
      const input = {
        targets: [
          {
            accountId: account.id,
            methodId,
            ...getChatflowsCheckInPeriodBounds(beforeReset),
          },
        ],
        now: afterReset,
        globalAutomaticExecutionEnabled: true,
        accounts: change === "removed" ? [] : [account],
        statuses: new Map([
          [
            account.id,
            knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.NotChecked, afterReset),
          ],
        ]),
      }
      expect(selectRunnableChatflowsResetAccountIds(input)).toEqual([])
      expect(
        selectChatflowsResetStatusRetryTargets({
          ...input,
          statuses: new Map(),
        }),
      ).toEqual([])
    },
  )

  it("discards a checked observation that has already passed its reset", () => {
    vi.spyOn(Date, "now").mockReturnValue(afterReset)
    expect(
      createChatflowsResetTarget({
        accountId: "chatflows-account",
        methodId,
        automaticExecutionEnabled: true,
        accountDisabled: false,
        globalAutomaticExecutionEnabled: true,
        status: knownStatus(
          CHECK_IN_METHOD_TODAY_STATUSES.Checked,
          beforeReset,
        ),
      }),
    ).toBeUndefined()
  })

  it("does not retry after global opt-out or when the delay would reach the following period", () => {
    const account = makeAccount("chatflows-account")
    const input = {
      targets: [
        {
          accountId: account.id,
          methodId,
          ...getChatflowsCheckInPeriodBounds(beforeReset),
        },
      ],
      now: afterReset,
      globalAutomaticExecutionEnabled: true,
      accounts: [account],
      statuses: new Map(),
    }
    expect(selectChatflowsResetStatusRetryTargets(input)).toHaveLength(1)
    expect(
      selectChatflowsResetStatusRetryTargets({
        ...input,
        globalAutomaticExecutionEnabled: false,
      }),
    ).toEqual([])
    const nextResetAt = getChatflowsCheckInPeriodBounds(afterReset).nextResetAt
    expect(
      selectChatflowsResetStatusRetryTargets({
        ...input,
        now: nextResetAt - 30_000,
      }),
    ).toEqual([])
  })

  it("validates persisted protocol identity and consumes due targets before execution", async () => {
    const bounds = getChatflowsCheckInPeriodBounds(beforeReset)
    const due = {
      accountId: "due-account",
      methodId,
      ...bounds,
    }
    const future = {
      ...due,
      accountId: "future-account",
      ...getChatflowsCheckInPeriodBounds(
        Date.parse("2026-11-25T04:01:00.000Z"),
      ),
    }
    expect(
      parseChatflowsResetTargets({
        version: 1,
        targets: [due, { ...due, periodKey: "stale" }],
      }),
    ).toEqual([due])
    expect(
      parseChatflowsResetTargets({
        version: 1,
        targets: [
          {
            ...due,
            accountId: "invalid",
            nextResetAt: Number.MAX_SAFE_INTEGER,
          },
          due,
        ],
      }),
    ).toEqual([due])
    expect(
      partitionChatflowsResetTargets([due, future], bounds.nextResetAt),
    ).toEqual({
      due: [due],
      future: [future],
    })

    vi.mocked(getLocalStorageValues).mockResolvedValue({
      autoCheckin_chatflowsResetQueue_v1: {
        version: 1,
        targets: [due, future],
      },
    })
    vi.mocked(getAlarm).mockResolvedValue(undefined)
    await expect(
      takeDueChatflowsResetTargets(bounds.nextResetAt),
    ).resolves.toEqual([due])
    expect(setLocalStorage).toHaveBeenCalledWith({
      autoCheckin_chatflowsResetQueue_v1: { version: 1, targets: [future] },
    })
    expect(createAlarm).toHaveBeenCalledWith("autoCheckinChatflowsReset", {
      when: future.nextResetAt,
    })
    expect(removeLocalStorage).not.toHaveBeenCalled()
    expect(clearAlarm).toHaveBeenCalledTimes(1)
  })

  it("discards malformed reset timestamps and retry metadata from persisted queues", () => {
    const bounds = getChatflowsCheckInPeriodBounds(beforeReset)
    const due = { accountId: "due-account", methodId, ...bounds }
    const malformed = [
      null,
      42,
      { ...due, nextResetAt: due.nextResetAt + 1 },
      { ...due, nextResetAt: 8_640_000_000_000_000 },
      { ...due, nextResetAt: -8_640_000_000_000_000 },
      {
        ...due,
        statusReadAttempts: 2,
        nextAttemptAt: due.nextResetAt + 30_000,
      },
    ]

    expect(
      parseChatflowsResetTargets({ version: 1, targets: [...malformed, due] }),
    ).toEqual([due])
    expect(parseChatflowsResetTargets({ version: 2, targets: [due] })).toEqual(
      [],
    )
  })

  it("keeps due targets persisted when synchronizing the next alarm fails", async () => {
    const bounds = getChatflowsCheckInPeriodBounds(beforeReset)
    const due = { accountId: "due-account", methodId, ...bounds }
    const future = {
      accountId: "future-account",
      methodId,
      ...getChatflowsCheckInPeriodBounds(bounds.nextResetAt + 1),
    }
    vi.mocked(getLocalStorageValues).mockResolvedValue({
      autoCheckin_chatflowsResetQueue_v1: {
        version: 1,
        targets: [due, future],
      },
    })
    vi.mocked(getAlarm).mockResolvedValue(undefined)
    vi.mocked(createAlarm).mockRejectedValueOnce(new Error("alarm unavailable"))

    await expect(
      takeDueChatflowsResetTargets(bounds.nextResetAt),
    ).rejects.toThrow("alarm unavailable")

    expect(setLocalStorage).not.toHaveBeenCalled()
    expect(removeLocalStorage).not.toHaveBeenCalled()
  })

  it("loads accounts before consuming due reset targets", async () => {
    vi.spyOn(Date, "now").mockReturnValue(afterReset)
    const due = {
      accountId: "due-account",
      methodId,
      ...getChatflowsCheckInPeriodBounds(beforeReset),
    }
    vi.mocked(userPreferences.getPreferences).mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    vi.spyOn(accountQueries, "getAllAccounts").mockRejectedValueOnce(
      new Error("account storage unavailable"),
    )
    vi.mocked(getLocalStorageValues).mockImplementation(async (key) => {
      if (typeof key !== "string") return {}
      return { [key]: { version: 1, targets: [due] } }
    })

    await expect(
      (autoCheckinScheduler as any).runChatflowsResetAlarm(),
    ).rejects.toThrow("account storage unavailable")

    expect(getLocalStorageValues).not.toHaveBeenCalled()
    expect(removeLocalStorage).not.toHaveBeenCalled()
    expect(setLocalStorage).not.toHaveBeenCalled()
    expect(clearAlarm).not.toHaveBeenCalled()
  })

  it("requeues due targets when a pre-dispatch step fails", async () => {
    vi.spyOn(Date, "now").mockReturnValue(afterReset)
    const due = {
      accountId: "chatflows-account",
      methodId,
      ...getChatflowsCheckInPeriodBounds(beforeReset),
    }
    const account = makeAccount(due.accountId)
    vi.mocked(userPreferences.getPreferences)
      .mockResolvedValueOnce({ autoCheckin: { globalEnabled: true } } as any)
      .mockRejectedValueOnce(new Error("pre-dispatch preference read failed"))
      .mockResolvedValueOnce({ autoCheckin: { globalEnabled: true } } as any)
    vi.spyOn(accountQueries, "getAllAccounts").mockResolvedValueOnce([account])
    vi.spyOn(autoCheckinMethodRegistry, "resolveById").mockReturnValue({
      id: methodId,
      provider: {
        getStatus: vi
          .fn()
          .mockResolvedValue(
            knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.NotChecked, afterReset),
          ),
      },
    } as any)
    vi.mocked(getLocalStorageValues).mockImplementation(async (key) => {
      if (typeof key !== "string") return {}
      return { [key]: { version: 1, targets: [due] } }
    })
    vi.mocked(getAlarm).mockResolvedValue(undefined)

    await expect(
      (autoCheckinScheduler as any).runChatflowsResetAlarm(),
    ).rejects.toThrow("pre-dispatch preference read failed")

    const queueKey = vi.mocked(getLocalStorageValues).mock.calls[0]?.[0]
    expect(typeof queueKey).toBe("string")
    expect(setLocalStorage).toHaveBeenLastCalledWith({
      [queueKey as string]: { version: 1, targets: [due] },
    })
    expect(createAlarm).toHaveBeenCalledWith(CHATFLOWS_RESET_ALARM_NAME, {
      when: afterReset + 1_000,
    })
  })

  it("restores an overdue target during its intended period with a near-term alarm", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(afterReset)
    const target = {
      accountId: "chatflows-account",
      methodId,
      ...getChatflowsCheckInPeriodBounds(beforeReset),
    }
    vi.mocked(userPreferences.getPreferences).mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    vi.mocked(getLocalStorageValues).mockResolvedValue({
      autoCheckin_chatflowsResetQueue_v1: { version: 1, targets: [target] },
    })
    vi.mocked(getAlarm).mockResolvedValue(undefined)

    await restoreChatflowsResetAlarm()

    expect(setLocalStorage).toHaveBeenCalledWith({
      autoCheckin_chatflowsResetQueue_v1: { version: 1, targets: [target] },
    })
    expect(createAlarm).toHaveBeenCalledWith(CHATFLOWS_RESET_ALARM_NAME, {
      when: afterReset + 1_000,
    })
    vi.useRealTimers()
  })

  it("leaves an already-correct alarm untouched during restoration", async () => {
    const target = {
      accountId: "chatflows-account",
      methodId,
      ...getChatflowsCheckInPeriodBounds(beforeReset),
    }
    vi.spyOn(Date, "now").mockReturnValue(beforeReset)
    vi.mocked(userPreferences.getPreferences).mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    vi.mocked(getLocalStorageValues).mockResolvedValue({
      autoCheckin_chatflowsResetQueue_v1: { version: 1, targets: [target] },
    })
    vi.mocked(getAlarm).mockResolvedValue({
      name: CHATFLOWS_RESET_ALARM_NAME,
      scheduledTime: target.nextResetAt,
    })

    await restoreChatflowsResetAlarm()

    expect(setLocalStorage).toHaveBeenCalledWith({
      autoCheckin_chatflowsResetQueue_v1: { version: 1, targets: [target] },
    })
    expect(clearAlarm).not.toHaveBeenCalled()
    expect(createAlarm).not.toHaveBeenCalled()
  })

  it("retains a pending reset across a daily scan until its claim period ends", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(afterReset)
    const target = {
      accountId: "chatflows-account",
      methodId,
      ...getChatflowsCheckInPeriodBounds(beforeReset),
    }
    vi.mocked(userPreferences.getPreferences).mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    vi.spyOn(accountQueries, "getAllAccounts").mockResolvedValue([
      makeAccount(target.accountId),
    ])
    vi.spyOn(autoCheckinMethodRegistry, "resolveById").mockReturnValue({
      id: methodId,
      provider: {
        getStatus: vi.fn().mockResolvedValue({
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
          reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Network,
          attemptedAt: afterReset,
        }),
      },
    } as any)
    vi.mocked(getLocalStorageValues).mockResolvedValue({
      autoCheckin_chatflowsResetQueue_v1: { version: 1, targets: [target] },
    })
    vi.mocked(getAlarm).mockResolvedValue(undefined)

    await scheduleChatflowsResetForCheckedAccounts()

    expect(setLocalStorage).toHaveBeenCalledWith({
      autoCheckin_chatflowsResetQueue_v1: { version: 1, targets: [target] },
    })
    vi.useRealTimers()
  })

  it.each([true, false])(
    "drops a scan result that expires before committing (retry queued: %s)",
    async (retryQueued) => {
      const clock = vi.spyOn(Date, "now").mockReturnValue(beforeReset)
      const account = makeAccount("chatflows-account")
      const retry = {
        accountId: account.id,
        methodId,
        ...getChatflowsCheckInPeriodBounds(beforeReset),
        statusReadAttempts: 1,
        nextAttemptAt: afterReset + 30_000,
      }
      const queueKey = "autoCheckin_chatflowsResetQueue_v1"
      vi.mocked(userPreferences.getPreferences).mockResolvedValue({
        autoCheckin: { globalEnabled: true },
      } as any)
      vi.spyOn(accountQueries, "getAllAccounts").mockResolvedValue([account])
      vi.spyOn(autoCheckinMethodRegistry, "resolveById").mockReturnValue({
        id: methodId,
        provider: {
          getStatus: vi
            .fn()
            .mockResolvedValue(
              knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.Checked, beforeReset),
            ),
        },
      } as any)
      vi.mocked(getLocalStorageValues).mockImplementationOnce(async () => {
        clock.mockReturnValue(afterReset)
        return {
          [queueKey]: { version: 1, targets: retryQueued ? [retry] : [] },
        }
      })
      vi.mocked(getAlarm).mockResolvedValue(undefined)

      await scheduleChatflowsResetForCheckedAccounts()

      if (retryQueued) {
        expect(setLocalStorage).toHaveBeenCalledExactlyOnceWith({
          [queueKey]: { version: 1, targets: [retry] },
        })
        expect(createAlarm).toHaveBeenCalledWith(CHATFLOWS_RESET_ALARM_NAME, {
          when: retry.nextAttemptAt,
        })
      } else {
        expect(setLocalStorage).not.toHaveBeenCalled()
        expect(removeLocalStorage).toHaveBeenCalledWith(queueKey)
        expect(createAlarm).not.toHaveBeenCalled()
      }
    },
  )

  it("keeps a later daily-scan reset when an older due target is requeued", () => {
    const oldPeriod = getChatflowsCheckInPeriodBounds(beforeReset)
    const afterResetNextDay = Date.parse("2026-11-26T04:01:00.000Z")
    const laterPeriod = getChatflowsCheckInPeriodBounds(afterResetNextDay)
    const oldRetry: ChatflowsResetTarget = {
      accountId: "chatflows-account",
      methodId,
      ...oldPeriod,
      statusReadAttempts: 1,
      nextAttemptAt: afterReset + 30_000,
    }
    const newerDailyTarget: ChatflowsResetTarget = {
      accountId: "chatflows-account",
      methodId,
      ...laterPeriod,
    }

    expect(mergeChatflowsResetTargets([newerDailyTarget], [oldRetry])).toEqual([
      newerDailyTarget,
    ])
    expect(
      mergeChatflowsResetTargets(
        [
          {
            ...oldRetry,
            nextAttemptAt: afterReset + 60_000,
          },
        ],
        [oldRetry],
      ),
    ).toEqual([oldRetry])
  })

  it("preserves retry progress in either order when the same reset is queued twice", () => {
    const original = {
      accountId: "chatflows-account",
      methodId,
      ...getChatflowsCheckInPeriodBounds(beforeReset),
    }
    const retry: ChatflowsResetTarget = {
      ...original,
      statusReadAttempts: 1,
      nextAttemptAt: afterReset + 30_000,
    }
    expect(mergeChatflowsResetTargets([original], [retry])).toEqual([retry])
    expect(mergeChatflowsResetTargets([retry], [original])).toEqual([retry])
  })

  it("clears the queue when the user disables automatic check-in during the daily scan", async () => {
    vi.spyOn(Date, "now").mockReturnValue(beforeReset)
    const account = makeAccount("chatflows-account")
    vi.mocked(userPreferences.getPreferences)
      .mockResolvedValueOnce({ autoCheckin: { globalEnabled: true } } as any)
      .mockResolvedValueOnce({ autoCheckin: { globalEnabled: false } } as any)
    vi.spyOn(accountQueries, "getAllAccounts").mockResolvedValue([account])
    vi.spyOn(autoCheckinMethodRegistry, "resolveById").mockReturnValue({
      id: methodId,
      provider: {
        getStatus: vi
          .fn()
          .mockResolvedValue(
            knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.Checked, beforeReset),
          ),
      },
    } as any)

    await scheduleChatflowsResetForCheckedAccounts()

    expect(setLocalStorage).not.toHaveBeenCalled()
    expect(removeLocalStorage).toHaveBeenCalledWith(
      "autoCheckin_chatflowsResetQueue_v1",
    )
    expect(clearAlarm).toHaveBeenCalledWith(CHATFLOWS_RESET_ALARM_NAME)
    expect(createAlarm).not.toHaveBeenCalled()
  })

  it("does not clear the queue if the global switch was re-enabled before lock acquisition", async () => {
    vi.mocked(userPreferences.getPreferences)
      .mockResolvedValueOnce({ autoCheckin: { globalEnabled: false } } as any)
      .mockResolvedValueOnce({ autoCheckin: { globalEnabled: true } } as any)

    await scheduleChatflowsResetForCheckedAccounts()

    expect(userPreferences.getPreferences).toHaveBeenCalledTimes(2)
    expect(removeLocalStorage).not.toHaveBeenCalled()
    expect(setLocalStorage).not.toHaveBeenCalled()
    expect(clearAlarm).not.toHaveBeenCalled()
  })

  it("clears queued reset targets when the global switch stays disabled", async () => {
    const getAccounts = vi.spyOn(accountQueries, "getAllAccounts")
    vi.mocked(userPreferences.getPreferences).mockResolvedValue({
      autoCheckin: { globalEnabled: false },
    } as any)

    await scheduleChatflowsResetForCheckedAccounts()

    expect(removeLocalStorage).toHaveBeenCalledWith(
      "autoCheckin_chatflowsResetQueue_v1",
    )
    expect(clearAlarm).toHaveBeenCalledWith(CHATFLOWS_RESET_ALARM_NAME)
    expect(getAccounts).not.toHaveBeenCalled()
  })

  it("drops reset targets when worker restoration finds the global switch disabled", async () => {
    vi.mocked(userPreferences.getPreferences).mockResolvedValue({
      autoCheckin: { globalEnabled: false },
    } as any)
    vi.mocked(getLocalStorageValues).mockResolvedValue({
      autoCheckin_chatflowsResetQueue_v1: {
        version: 1,
        targets: [
          {
            accountId: "chatflows-account",
            methodId,
            ...getChatflowsCheckInPeriodBounds(beforeReset),
          },
        ],
      },
    })

    await restoreChatflowsResetAlarm()

    expect(removeLocalStorage).toHaveBeenCalledWith(
      "autoCheckin_chatflowsResetQueue_v1",
    )
    expect(clearAlarm).toHaveBeenCalledWith(CHATFLOWS_RESET_ALARM_NAME)
    expect(createAlarm).not.toHaveBeenCalled()
  })

  it("skips reset scheduling when the registered provider cannot read status", async () => {
    const getAccounts = vi
      .spyOn(accountQueries, "getAllAccounts")
      .mockResolvedValue([])
    vi.mocked(userPreferences.getPreferences).mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    vi.spyOn(autoCheckinMethodRegistry, "resolveById").mockReturnValue({
      id: methodId,
      provider: {},
    } as any)

    await scheduleChatflowsResetForCheckedAccounts()
    await expect(
      readChatflowsResetAccountStatus(makeAccount("target")),
    ).resolves.toBeUndefined()

    expect(getAccounts).toHaveBeenCalledOnce()
    expect(getLocalStorageValues).not.toHaveBeenCalled()
    expect(setLocalStorage).not.toHaveBeenCalled()
  })

  it("persists checked accounts and schedules their exact next reset", async () => {
    vi.spyOn(Date, "now").mockReturnValue(beforeReset)
    const account = makeAccount("chatflows-account")
    vi.mocked(userPreferences.getPreferences).mockResolvedValue({
      autoCheckin: { globalEnabled: true },
    } as any)
    vi.spyOn(accountQueries, "getAllAccounts").mockResolvedValue([account])
    vi.spyOn(autoCheckinMethodRegistry, "resolveById").mockReturnValue({
      id: methodId,
      provider: {
        getStatus: vi
          .fn()
          .mockResolvedValue(
            knownStatus(CHECK_IN_METHOD_TODAY_STATUSES.Checked, beforeReset),
          ),
      },
    } as any)
    vi.mocked(getLocalStorageValues).mockResolvedValue({
      autoCheckin_chatflowsResetQueue_v1: undefined,
    })
    vi.mocked(getAlarm).mockResolvedValue(undefined)

    await scheduleChatflowsResetForCheckedAccounts()

    const expectedTarget = {
      accountId: account.id,
      methodId,
      ...getChatflowsCheckInPeriodBounds(beforeReset),
    }
    expect(setLocalStorage).toHaveBeenCalledWith({
      autoCheckin_chatflowsResetQueue_v1: {
        version: 1,
        targets: [expectedTarget],
      },
    })
    expect(createAlarm).toHaveBeenCalledWith(CHATFLOWS_RESET_ALARM_NAME, {
      when: expectedTarget.nextResetAt,
    })
  })

  it("clears only the Chatflows reset queue when requeueing is globally disabled", async () => {
    vi.mocked(userPreferences.getPreferences).mockResolvedValue({
      autoCheckin: { globalEnabled: false },
    } as any)

    await requeueChatflowsResetTargets([
      {
        accountId: "chatflows-account",
        methodId,
        ...getChatflowsCheckInPeriodBounds(beforeReset),
      },
    ])

    expect(removeLocalStorage).toHaveBeenCalledWith(
      "autoCheckin_chatflowsResetQueue_v1",
    )
    expect(clearAlarm).toHaveBeenCalledWith(CHATFLOWS_RESET_ALARM_NAME)
    expect(setLocalStorage).not.toHaveBeenCalled()
  })

  it("cancels the method-specific reset alarm and logs only the error type", async () => {
    await cancelChatflowsResetAlarm()

    expect(removeLocalStorage).toHaveBeenCalledWith(
      "autoCheckin_chatflowsResetQueue_v1",
    )
    expect(clearAlarm).toHaveBeenCalledWith(CHATFLOWS_RESET_ALARM_NAME)

    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {})
    logChatflowsResetFailure(new TypeError("private request details"))
    expect(warn).toHaveBeenCalledWith(
      "Chatflows period reset alarm processing failed",
      {
        errorType: "TypeError",
      },
    )
    logChatflowsResetFailure("private request details")
    expect(warn).toHaveBeenLastCalledWith(
      "Chatflows period reset alarm processing failed",
      {
        errorType: "Error",
      },
    )
  })
})
