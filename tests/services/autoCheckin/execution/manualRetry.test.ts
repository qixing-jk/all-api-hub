import { CURRENCIES } from "~/constants/money"

// Install shared mocks before loading scheduler dependencies.
import "~~/tests/services/autoCheckin/schedulerTestHarness"

import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import type { ConfirmedAward } from "~/services/amounts/awards"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
  BALANCE_VALIDITY_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_SUBJECT_KINDS,
  OBSERVATION_STATUSES,
  SCOPE_SELECTION_KINDS,
} from "~/services/amounts/financialConstants"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import { autoCheckinAlarmSchedule } from "~/services/checkin/autoCheckin/scheduling/alarmSchedule"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import {
  mockedAccountStorage,
  mockedAutoCheckinStorage,
  mockedMethods,
  mockedUserPreferences,
  resolveProviderForTest,
  retryAccountExecution,
  retryAccountForTest,
  runnableCheckIn,
  schedulerTestState,
} from "~~/tests/services/autoCheckin/schedulerTestHarness"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

describe("autoCheckinScheduler.retryAccount", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it.each([
    { methodId: "vc:daily-checkin", at: "2026-11-29T16:01:00Z", retains: true },
    {
      methodId: "loxo:daily-checkin",
      at: "2026-11-29T15:01:00Z",
      retains: false,
    },
  ] as const)(
    "keeps only the selected method's same-day awards on a disabled retry ($methodId)",
    async ({ methodId, at, retains }) => {
      const timestamp = Date.parse(at)
      vi.spyOn(Date, "now").mockReturnValue(timestamp + 1000)
      const account = buildSiteAccount({
        id: "vc-disabled",
        site_type: SITE_TYPES.SUB2API,
        disabled: true,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "manual", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: timestamp },
                },
                status: {
                  outcome: "unknown",
                  reason: "network",
                  attemptedAt: timestamp,
                  lastKnown: {
                    outcome: "known",
                    availability: "enabled",
                    today: "checked",
                    resetTimeZone: "Etc/UTC",
                    evidence: { source: "probe", observedAt: timestamp - 1000 },
                  },
                },
              },
            },
          },
        },
      })
      const award = accountAward(account, {
        id: "vc-grant",
        operation: "/checkin",
        field: "amount",
        value: "0.9",
        asset: { kind: "currency", code: "USD" },
        observedAt: timestamp,
      })
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      schedulerTestState.storedStatus = {
        perAccount: {
          [account.id]: {
            accountId: account.id,
            accountName: account.site_name,
            status: "success",
            methodId: "vc:daily-checkin",
            timestamp,
            siteDay: "2026-11-29",
            awards: [award],
          },
        },
      }
      await retryAccountForTest(account.id)
      expect(mockedAutoCheckinStorage.updateStatus).toHaveBeenCalled()
      const stored = schedulerTestState.storedStatus
      const result = stored?.perAccount?.[account.id]
      expect(result).toMatchObject({ status: "skipped", methodId })
      expect(result?.awards).toEqual(retains ? [award] : undefined)
      if (retains) expect(result?.siteDay).toBe("2026-11-29")
    },
  )

  it("refreshes the account balance after a successful FreeGG allowance claim", async () => {
    const account = buildSiteAccount({
      id: "freegg-refresh",
      site_url: "https://freegg.app",
      site_type: SITE_TYPES.NEW_API,
      checkIn: runnableCheckIn(),
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: "executed",
      methodId: "freegg:daily-allowance",
      result: { status: "success" },
      retryable: false,
      completedAt: Date.now(),
    })

    const response = await retryAccountForTest(account.id)

    expect(response.result.status).toBe("success")
    expect(mockedAccountStorage.refreshAccount).toHaveBeenCalledWith(
      account.id,
      true,
      expect.any(Object),
    )
  })

  it.each([{ order: ["A1", "A2", "A1"] }, { order: ["A2", "A1", "A1"] }])(
    "keeps award-bearing receipt provenance across out-of-order results: $order",
    async ({ order }) => {
      const account = buildSiteAccount({
        id: "receipt-order",
        site_type: SITE_TYPES.VELOERA,
        checkIn: runnableCheckIn(),
      })
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      const timestamp = Date.now() - 1000
      for (const receipt of order) {
        const isLater = receipt === "A2"
        const awards: ConfirmedAward[] = [
          {
            id: "grant",
            asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
            amount: {
              status: OBSERVATION_STATUSES.Known,
              value: isLater ? "2" : "1",
              observedAt: timestamp,
              source: {
                adapter: "veloera",
                operation: "claim",
                contractVersion: "1",
                kind: EVIDENCE_KINDS.Reported,
              },
            },
            scope: {
              subject: {
                kind: FINANCIAL_SUBJECT_KINDS.Account,
                accountId: account.id,
              },
              authority: account.site_url,
              models: { kind: SCOPE_SELECTION_KINDS.Unknown },
              keys: { kind: SCOPE_SELECTION_KINDS.Unknown },
              projects: { kind: SCOPE_SELECTION_KINDS.Unknown },
              groups: { kind: SCOPE_SELECTION_KINDS.Unknown },
            },
            validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
            target: AWARD_TARGETS.Wallet,
            fulfillment: AWARD_FULFILLMENT.Credited,
          },
        ]
        mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
          kind: "executed",
          methodId: "veloera:daily-checkin",
          executionReceiptId: receipt,
          completedAt: timestamp + (isLater ? 1 : 0),
          retryable: false,
          result: {
            status: isLater ? "success" : "failed",
            awards: structuredClone(awards),
          },
        })
        await retryAccountForTest(account.id)
        schedulerTestState.storedStatus = structuredClone(
          schedulerTestState.storedStatus,
        )
      }
      const result = schedulerTestState.storedStatus.perAccount[account.id]
      expect(result).toMatchObject({
        status: "success",
        executionReceiptId: "A2",
        timestamp: timestamp + 1,
      })
      expect(
        result.awards
          .map((award: ConfirmedAward) =>
            award.amount.status === "known" ? award.amount.value : "unknown",
          )
          .sort(),
      ).toEqual(["1", "2"])
      expect(result.awardExecutionReceiptIds.sort()).toEqual(["A1", "A2"])
    },
  )

  it.each([
    { timestampLead: 0, alreadyIncluded: false },
    { timestampLead: 1, alreadyIncluded: false },
    { timestampLead: 1, alreadyIncluded: true },
  ])(
    "keeps confirmed partial awards when a fresher successful result wins: %j",
    async ({ timestampLead, alreadyIncluded }) => {
      const account = buildSiteAccount({
        id: "late-awards",
        site_type: SITE_TYPES.VELOERA,
        checkIn: runnableCheckIn(),
      })
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      const timestamp = Date.now() - 1000
      const awards: ConfirmedAward[] = [
        {
          id: "partial-grant",
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value: "0",
            observedAt: timestamp,
            source: {
              adapter: "veloera",
              operation: "claim",
              contractVersion: "1",
              kind: EVIDENCE_KINDS.Reported,
            },
          },
          scope: {
            subject: {
              kind: FINANCIAL_SUBJECT_KINDS.Account,
              accountId: account.id,
            },
            authority: account.site_url,
            models: { kind: SCOPE_SELECTION_KINDS.Unknown },
            keys: { kind: SCOPE_SELECTION_KINDS.Unknown },
            projects: { kind: SCOPE_SELECTION_KINDS.Unknown },
            groups: { kind: SCOPE_SELECTION_KINDS.Unknown },
          },
          validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
          target: AWARD_TARGETS.Wallet,
          fulfillment: AWARD_FULFILLMENT.Credited,
        },
      ]
      const retainedAwards = alreadyIncluded
        ? [
            {
              ...awards[0]!,
              id: "legacy-reward",
              asset: {
                kind: ASSET_KINDS.Quota,
                id: "legacy:checkin:quota",
                label: "quota",
                displayScale: 1,
                displayLabel: "quota",
              } as const,
              amount: {
                ...awards[0]!.amount,
                status: OBSERVATION_STATUSES.Known,
                value: "95000",
                observedAt: timestamp - 1000,
                source: {
                  adapter: "legacy",
                  operation: "stored-checkin-reward",
                  contractVersion: "1",
                  kind: EVIDENCE_KINDS.Legacy,
                },
              },
            },
            ...awards,
          ]
        : awards
      const success = {
        accountId: account.id,
        accountName: "Late Awards",
        methodId: "veloera:daily-checkin",
        status: "success",
        timestamp: timestamp + timestampLead,
        ...(alreadyIncluded
          ? {
              awards: structuredClone(retainedAwards),
              awardExecutionReceiptIds: ["late-partial-receipt"],
            }
          : {}),
      }
      schedulerTestState.storedStatus = {
        perAccount: { [account.id]: success },
        accountsSnapshot: [{ accountId: account.id, lastResult: success }],
      }
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: "executed",
        methodId: "veloera:daily-checkin",
        completedAt: timestamp,
        executionReceiptId: "late-partial-receipt",
        retryable: false,
        result: { status: "failed", awards },
      })
      const response = await retryAccountForTest(account.id)
      expect(response.result).toMatchObject({
        ...success,
        awards: retainedAwards,
      })
      expect(
        schedulerTestState.storedStatus.perAccount[account.id],
      ).toMatchObject({ ...success, awards: retainedAwards })
      expect(
        schedulerTestState.storedStatus.accountsSnapshot[0].lastResult,
      ).toMatchObject({ ...success, awards: retainedAwards })
      expect(response.summary).toMatchObject({
        successCount: 1,
        failedCount: 0,
        needsRetry: false,
      })
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: "executed",
        methodId: "veloera:daily-checkin",
        completedAt: timestamp,
        executionReceiptId: "late-partial-receipt",
        retryable: false,
        reused: true,
        result: { status: "failed", awards: structuredClone(awards) },
      })
      const repeated = await retryAccountForTest(account.id)
      expect(repeated.result).toMatchObject({
        ...success,
        awards: retainedAwards,
      })
    },
  )

  it.each([
    { reused: true, sameReceipt: true, expectedCount: 1 },
    { reused: false, sameReceipt: true, expectedCount: 1 },
    { reused: false, sameReceipt: false, expectedCount: 2 },
    { reused: true, sameReceipt: false, expectedCount: 2 },
  ])(
    "uses admission receipt identity to preserve uncorrelated grants during retry: %j",
    async ({ reused, sameReceipt, expectedCount }) => {
      const account = buildSiteAccount({
        id: "awarded-retry",
        site_type: SITE_TYPES.VELOERA,
        checkIn: runnableCheckIn(),
      })
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      const timestamp = Date.now() - 1000
      const awards: ConfirmedAward[] = [
        {
          id: "grant",
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value: "2",
            observedAt: timestamp,
            source: {
              adapter: "veloera",
              operation: "claim",
              contractVersion: "1",
              kind: EVIDENCE_KINDS.Reported,
            },
          },
          scope: {
            subject: {
              kind: FINANCIAL_SUBJECT_KINDS.Account,
              accountId: account.id,
            },
            authority: account.site_url,
            models: { kind: SCOPE_SELECTION_KINDS.Unknown },
            keys: { kind: SCOPE_SELECTION_KINDS.Unknown },
            projects: { kind: SCOPE_SELECTION_KINDS.Unknown },
            groups: { kind: SCOPE_SELECTION_KINDS.Unknown },
          },
          validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
          target: AWARD_TARGETS.Wallet,
          fulfillment: AWARD_FULFILLMENT.Credited,
        },
      ]
      const storedResult = {
        accountId: account.id,
        accountName: "Awarded Retry",
        methodId: "veloera:daily-checkin",
        executionReceiptId: "stored-receipt",
        status: "failed",
        timestamp,
        awards: structuredClone(awards),
      }
      schedulerTestState.storedStatus = {
        perAccount: { [account.id]: storedResult },
        accountsSnapshot: [
          { accountId: account.id, lastResult: structuredClone(storedResult) },
        ],
      }
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: "executed",
        methodId: "veloera:daily-checkin",
        executionReceiptId: sameReceipt ? "stored-receipt" : "other-receipt",
        ...(reused ? { reused: true } : {}),
        retryable: false,
        completedAt: timestamp,
        result: { status: "failed", awards: structuredClone(awards) },
      })
      const response = await retryAccountForTest(account.id)
      const expectedAwards =
        expectedCount === 1 ? awards : [...awards, ...awards]
      expect(response.result).toMatchObject({ awards: expectedAwards })
      expect(
        schedulerTestState.storedStatus.perAccount[account.id].awards,
      ).toEqual(expectedAwards)
      expect(
        schedulerTestState.storedStatus.accountsSnapshot[0].lastResult.awards,
      ).toEqual(expectedAwards)
      expect(mockedMethods.executeSelectedCheckIn).toHaveBeenCalledTimes(1)
    },
  )

  it("keeps a newer result when a single-account retry finishes persistence late", async () => {
    const account = buildSiteAccount({
      id: "recovering",
      site_type: SITE_TYPES.VELOERA,
      checkIn: runnableCheckIn(),
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    const timestamp = Date.now()
    const success = {
      accountId: account.id,
      accountName: "Recovering",
      status: "success",
      reward: { quota: 95000 },
      timestamp: timestamp + 1,
    }
    schedulerTestState.storedStatus = {
      perAccount: { [account.id]: success },
      accountsSnapshot: [{ accountId: account.id, lastResult: success }],
    }
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: "executed",
      methodId: "veloera:daily-checkin",
      result: { status: "failed", reasonCode: "network_error" },
      retryable: true,
      completedAt: timestamp,
    })
    const response = await retryAccountForTest(account.id)
    expect(response.result).toEqual(success)
    expect(schedulerTestState.storedStatus.perAccount[account.id]).toEqual(
      success,
    )
    expect(
      schedulerTestState.storedStatus.accountsSnapshot[0].lastResult,
    ).toEqual(success)
    expect(response.summary).toMatchObject({
      successCount: 1,
      failedCount: 0,
      needsRetry: false,
    })
  })

  it("throws when retrying an account that no longer exists", async () => {
    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([])

    await expect(retryAccountForTest("missing-account")).rejects.toThrow()
  })

  it("skips disabled accounts with an explicit skip reason", async () => {
    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([
      {
        id: "disabled-1",
        disabled: true,
        site_name: "Disabled",
        account_info: { username: "user" },
      },
    ])
    mockedAutoCheckinStorage.getStatus.mockResolvedValueOnce({
      perAccount: {},
      summary: {
        executed: 0,
        skippedCount: 0,
        successCount: 0,
        failedCount: 0,
      },
    } as any)

    const result = await retryAccountForTest("disabled-1")

    expect(result.result.status).toBe("skipped")
    expect(result.result.reasonCode).toBe("account_disabled")
    expect(schedulerTestState.statusWriteCount).toBeGreaterThan(0)
  })

  it("returns a fallback summary when retry status persistence fails", async () => {
    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([
      {
        id: "disabled-1",
        disabled: true,
        site_name: "Disabled",
        account_info: { username: "user" },
      },
    ])
    mockedAutoCheckinStorage.updateStatus.mockResolvedValueOnce({
      ok: false,
      result: null,
    })
    vi.spyOn(
      autoCheckinAlarmSchedule as any,
      "scheduleRetryAlarm",
    ).mockResolvedValueOnce(undefined)

    const result = await retryAccountForTest("disabled-1")

    expect(result.summary).toMatchObject({
      executed: 0,
      failedCount: 0,
      skippedCount: 1,
    })
    expect(result.pendingRetry).toBe(false)
  })

  it("removes a disabled queued account from today's retry queue", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    const disabledAccount: any = {
      id: "disabled-1",
      disabled: true,
      site_name: "Disabled",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user" },
      checkIn: runnableCheckIn(),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([disabledAccount])
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      perAccount: {
        "disabled-1": {
          accountId: "disabled-1",
          accountName: "Disabled · user",
          status: "failed",
          timestamp: Date.now() - 1_000,
        },
      },
      summary: {
        totalEligible: 1,
        executed: 1,
        successCount: 0,
        failedCount: 1,
        skippedCount: 0,
        needsRetry: true,
      },
      retryState: {
        day: "2026-01-23",
        pendingAccountIds: ["disabled-1"],
        attemptsByAccount: { "disabled-1": 1 },
      },
      pendingRetry: true,
      accountsSnapshot: [
        {
          accountId: "disabled-1",
          accountName: "Disabled · user",
        },
      ],
    } as any

    const scheduleRetrySpy = vi
      .spyOn(autoCheckinAlarmSchedule as any, "scheduleRetryAlarm")
      .mockResolvedValue(undefined)

    const result = await retryAccountForTest("disabled-1")

    expect(result.result.status).toBe("skipped")
    expect(result.result.reasonCode).toBe("account_disabled")
    expect(result.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.lastRunResult).toBe("skipped")
    // The work list is empty; the day's spent attempts are not forgotten.
    expect(
      schedulerTestState.storedStatus.retryState?.pendingAccountIds,
    ).toEqual([])
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      successCount: 0,
      failedCount: 0,
      skippedCount: 1,
      needsRetry: false,
    })
    expect(scheduleRetrySpy).toHaveBeenCalledTimes(1)

    vi.useRealTimers()
  })

  it("removes a successful manual retry from today's retry queue and clears pendingRetry when it was the last account", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    const account: any = {
      id: "retry-1",
      disabled: false,
      site_name: "Retry Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user" },
      checkIn: runnableCheckIn(),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([account])
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      perAccount: {
        "retry-1": {
          accountId: "retry-1",
          accountName: "Retry Site · user",
          status: "failed",
          timestamp: Date.now() - 1_000,
        },
      },
      summary: {
        totalEligible: 1,
        executed: 1,
        successCount: 0,
        failedCount: 1,
        skippedCount: 0,
        needsRetry: true,
      },
      retryState: {
        day: "2026-01-23",
        pendingAccountIds: ["retry-1"],
        attemptsByAccount: { "retry-1": 1 },
      },
      pendingRetry: true,
      accountsSnapshot: [
        {
          accountId: "retry-1",
          accountName: "Retry Site · user",
        },
      ],
    } as any

    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({ status: "success" })),
    }
    resolveProviderForTest.mockReturnValue(provider)
    const scheduleRetrySpy = vi
      .spyOn(autoCheckinAlarmSchedule as any, "scheduleRetryAlarm")
      .mockResolvedValue(undefined)

    const result = await retryAccountForTest(
      "retry-1",
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
    )

    expect(result.result.status).toBe("success")
    expect(result.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.lastRunResult).toBe("success")
    // The work list is empty; the day's spent attempts are not forgotten.
    expect(
      schedulerTestState.storedStatus.retryState?.pendingAccountIds,
    ).toEqual([])
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      successCount: 1,
      failedCount: 0,
      needsRetry: false,
    })
    expect(provider.checkIn).toHaveBeenCalledWith(account, {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      protectionBypassExecution: retryAccountExecution(
        TEMP_WINDOW_REQUEST_SOURCES.Popup,
      ),
    })
    expect(scheduleRetrySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      }),
    )

    vi.useRealTimers()
  })

  it("persists the successful retry result before surfacing a retry-reschedule failure", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    const account: any = {
      id: "retry-1",
      disabled: false,
      site_name: "Retry Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user" },
      checkIn: runnableCheckIn(),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([account])
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      perAccount: {
        "retry-1": {
          accountId: "retry-1",
          accountName: "Retry Site · user",
          status: "failed",
          timestamp: Date.now() - 1_000,
        },
      },
      summary: {
        totalEligible: 1,
        executed: 1,
        successCount: 0,
        failedCount: 1,
        skippedCount: 0,
        needsRetry: true,
      },
      retryState: {
        day: "2026-01-23",
        pendingAccountIds: ["retry-1"],
        attemptsByAccount: { "retry-1": 1 },
      },
      pendingRetry: true,
      accountsSnapshot: [
        {
          accountId: "retry-1",
          accountName: "Retry Site · user",
        },
      ],
    } as any

    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({ status: "success" })),
    }
    resolveProviderForTest.mockReturnValue(provider)

    vi.spyOn(
      autoCheckinAlarmSchedule as any,
      "scheduleRetryAlarm",
    ).mockRejectedValueOnce(new Error("retry reschedule failed"))

    await expect(retryAccountForTest("retry-1")).rejects.toThrow(
      "retry reschedule failed",
    )

    expect(schedulerTestState.storedStatus.lastRunResult).toBe("success")
    // The work list is empty; the day's spent attempts are not forgotten.
    expect(
      schedulerTestState.storedStatus.retryState?.pendingAccountIds,
    ).toEqual([])
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      successCount: 1,
      failedCount: 0,
      needsRetry: false,
    })
    expect(schedulerTestState.statusWriteCount).toBeGreaterThan(0)

    vi.useRealTimers()
  })

  it("removes only the retried account from today's retry queue when other failures still need retry", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    const account: any = {
      id: "retry-1",
      disabled: false,
      site_name: "Retry Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user" },
      checkIn: runnableCheckIn(),
    }
    const remainingAccount: any = {
      id: "retry-2",
      disabled: false,
      site_name: "Still Failing",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "other" },
      checkIn: runnableCheckIn(),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([
      account,
      remainingAccount,
    ])
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      perAccount: {
        "retry-1": {
          accountId: "retry-1",
          accountName: "Retry Site · user",
          status: "failed",
          timestamp: Date.now() - 1_000,
        },
        "retry-2": {
          accountId: "retry-2",
          accountName: "Still Failing · other",
          status: "failed",
          timestamp: Date.now() - 500,
        },
      },
      summary: {
        totalEligible: 2,
        executed: 2,
        successCount: 0,
        failedCount: 2,
        skippedCount: 0,
        needsRetry: true,
      },
      retryState: {
        day: "2026-01-23",
        pendingAccountIds: ["retry-1", "retry-2"],
        attemptsByAccount: { "retry-1": 1, "retry-2": 2 },
      },
      pendingRetry: true,
      accountsSnapshot: [
        {
          accountId: "retry-1",
          accountName: "Retry Site · user",
        },
        {
          accountId: "retry-2",
          accountName: "Still Failing · other",
        },
      ],
    } as any

    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({ status: "success" })),
    }
    resolveProviderForTest.mockReturnValue(provider)
    const scheduleRetrySpy = vi
      .spyOn(autoCheckinAlarmSchedule as any, "scheduleRetryAlarm")
      .mockResolvedValue(undefined)

    const result = await retryAccountForTest("retry-1")

    expect(result.result.status).toBe("success")
    expect(result.pendingRetry).toBe(true)
    expect(schedulerTestState.storedStatus.lastRunResult).toBe("partial")
    expect(schedulerTestState.storedStatus.retryState).toEqual({
      day: "2026-01-23",
      pendingAccountIds: ["retry-2"],
      attemptsByAccount: { "retry-1": 1, "retry-2": 2 },
    })
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(true)
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      totalEligible: 2,
      successCount: 1,
      failedCount: 1,
      needsRetry: true,
    })
    expect(scheduleRetrySpy).toHaveBeenCalledTimes(1)

    vi.useRealTimers()
  })

  it("keeps a failed manual retry in today's retry queue and preserves pendingRetry", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    const account: any = {
      id: "retry-1",
      disabled: false,
      site_name: "Retry Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user" },
      checkIn: runnableCheckIn(),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([account])
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      perAccount: {
        "retry-1": {
          accountId: "retry-1",
          accountName: "Retry Site · user",
          status: "failed",
          timestamp: Date.now() - 1_000,
        },
      },
      summary: {
        totalEligible: 1,
        executed: 1,
        successCount: 0,
        failedCount: 1,
        skippedCount: 0,
        needsRetry: true,
      },
      retryState: {
        day: "2026-01-23",
        pendingAccountIds: ["retry-1", "retry-2"],
        attemptsByAccount: { "retry-1": 1, "retry-2": 2 },
      },
      pendingRetry: true,
      accountsSnapshot: [
        {
          accountId: "retry-1",
          accountName: "Retry Site · user",
        },
      ],
    } as any

    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({
        status: "failed",
        rawMessage: "retry still failing",
      })),
    }
    resolveProviderForTest.mockReturnValue(provider)
    const scheduleRetrySpy = vi
      .spyOn(autoCheckinAlarmSchedule as any, "scheduleRetryAlarm")
      .mockResolvedValue(undefined)

    const result = await retryAccountForTest("retry-1")

    expect(result.result.status).toBe("failed")
    expect(result.pendingRetry).toBe(true)
    expect(schedulerTestState.storedStatus.lastRunResult).toBe("failed")
    expect(schedulerTestState.storedStatus.retryState).toEqual({
      day: "2026-01-23",
      pendingAccountIds: ["retry-1", "retry-2"],
      attemptsByAccount: { "retry-1": 1, "retry-2": 2 },
    })
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(true)
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      successCount: 0,
      failedCount: 1,
      needsRetry: true,
    })
    expect(scheduleRetrySpy).toHaveBeenCalledTimes(1)

    vi.useRealTimers()
  })

  it("does not mutate today's retry queue when manually retrying an account outside it", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-23T09:00:00"))

    const adhocAccount: any = {
      id: "adhoc-1",
      disabled: false,
      site_name: "Adhoc Retry",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "adhoc" },
      checkIn: runnableCheckIn(),
    }
    const queuedAccount: any = {
      id: "retry-2",
      disabled: false,
      site_name: "Queued Retry",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "queued" },
      checkIn: runnableCheckIn(),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([
      adhocAccount,
      queuedAccount,
    ])
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    schedulerTestState.storedStatus = {
      perAccount: {
        "retry-2": {
          accountId: "retry-2",
          accountName: "Queued Retry · queued",
          status: "failed",
          timestamp: Date.now() - 1_000,
        },
      },
      summary: {
        totalEligible: 1,
        executed: 1,
        successCount: 0,
        failedCount: 1,
        skippedCount: 0,
        needsRetry: true,
      },
      retryState: {
        day: "2026-01-23",
        pendingAccountIds: ["retry-2"],
        attemptsByAccount: { "retry-2": 2 },
      },
      pendingRetry: true,
      accountsSnapshot: [
        {
          accountId: "retry-2",
          accountName: "Queued Retry · queued",
        },
      ],
    } as any

    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({ status: "success" })),
    }
    resolveProviderForTest.mockReturnValue(provider)
    const scheduleRetrySpy = vi
      .spyOn(autoCheckinAlarmSchedule as any, "scheduleRetryAlarm")
      .mockResolvedValue(undefined)

    const result = await retryAccountForTest("adhoc-1")

    expect(result.result.status).toBe("success")
    expect(result.pendingRetry).toBe(true)
    expect(schedulerTestState.storedStatus.lastRunResult).toBe("partial")
    expect(schedulerTestState.storedStatus.retryState).toEqual({
      day: "2026-01-23",
      pendingAccountIds: ["retry-2"],
      attemptsByAccount: { "retry-2": 2 },
    })
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(true)
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      totalEligible: 1,
      successCount: 1,
      failedCount: 1,
      needsRetry: true,
    })
    expect(scheduleRetrySpy).toHaveBeenCalledTimes(1)

    vi.useRealTimers()
  })
})
