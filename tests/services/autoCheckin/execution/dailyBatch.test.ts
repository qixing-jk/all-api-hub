import { CURRENCIES } from "~/constants/money"

// Install shared mocks before loading scheduler dependencies.
import "~~/tests/services/autoCheckin/schedulerTestHarness"

import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { createAccountBatchQueue } from "~/services/accounts/accountBatch"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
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
import { prepareAutomaticCheckIn } from "~/services/checkin/autoCheckin/discovery/automaticDiscovery"
import { CheckInExecutionError } from "~/services/checkin/autoCheckin/errors"
import { accountCheckinRunWorkflow } from "~/services/checkin/autoCheckin/execution/runAccountWorkflow"
import { autoCheckinScheduler } from "~/services/checkin/autoCheckin/scheduling/schedulerCore"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FAILURE_REASONS,
  PRODUCT_ANALYTICS_FAILURE_STAGES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import {
  AUTO_CHECKIN_RUN_TYPE,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import {
  createDeferred,
  expectRecordedRetryDecision,
  mockedAccountStorage,
  mockedAutoCheckinStorage,
  mockedBrowserApi,
  mockedMethods,
  mockedNotifyTaskResult,
  mockedProductAnalytics,
  mockedUserPreferences,
  resolveProviderForTest,
  retryAccountForTest,
  runCheckinsForTest,
  runnableCheckIn,
  SCHEDULED_EXECUTION,
  schedulerTestState,
  siteTypeObservationMocks,
} from "~~/tests/services/autoCheckin/schedulerTestHarness"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

describe("dailyBatch", () => {
  it.each([
    "manual retry",
    "batch",
    "same identity",
    "read unavailable",
    "after manual write",
    "after batch write",
    "after retry write",
    "automatic recovery",
  ])(
    "checks a late grant against the account before publishing history (%s)",
    async (run) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.OpenMindsDailyCheckIn
      const account = buildSiteAccount({
        site_type: SITE_TYPES.SUB2API,
        site_url: "https://openminds.one",
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "automatic", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: Date.now() },
                },
              },
            },
          },
        },
      })
      const grant = accountAward(account, {
        id: "amount",
        operation: "/claim/api/daily",
        field: "amount",
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        value: "1",
      })
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      resolveProviderForTest.mockReturnValue({
        getReadiness: () => ({ ready: true }),
      })
      const afterWrite = run.startsWith("after")
      const recovered = run === "automatic recovery"
      const latest = structuredClone(account)
      if (run !== "same identity") latest.account_info.id = "other-user"
      if (recovered) {
        mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
          kind: "skipped",
          reason: "method_unsupported",
        })
        mockedAccountStorage.getAccountById
          .mockResolvedValueOnce(latest)
          .mockResolvedValueOnce(latest)
        vi.mocked(prepareAutomaticCheckIn)
          .mockResolvedValueOnce({ account, discovered: false })
          .mockResolvedValueOnce({ account: latest, discovered: true })
      }
      const readback = run === "batch" || run === "after batch write"
      const writer = readback
        ? mockedAccountStorage.prepareAccountForSelectedCheckIn
        : mockedAccountStorage.markAccountAsSiteCheckedIn
      writer.mockImplementationOnce(async () => {
        mockedAccountStorage.getAllAccounts.mockResolvedValue(
          run === "read unavailable" ? [] : [latest],
        )
        mockedAccountStorage.getAccountById.mockResolvedValue(
          run === "read unavailable" ? null : latest,
        )
        if (afterWrite || recovered) return readback ? account : true
        return readback ? null : false
      })
      mockedMethods.executeSelectedCheckIn.mockImplementationOnce(async () => {
        return {
          kind: "executed",
          methodId,
          result: { status: "success", awards: [grant] },
          executionReceiptId: "original",
          reused: readback,
          ...(readback
            ? {
                confirmation: {
                  kind: "observed",
                  observedAt: Date.now(),
                  status: {
                    outcome: "known",
                    today: "checked",
                    evidence: { source: "probe", observedAt: Date.now() },
                  },
                },
              }
            : {}),
          retryable: false,
          completedAt: Date.now(),
        }
      })
      if (afterWrite || recovered) {
        schedulerTestState.storedStatus = {
          perAccount: {
            [account.id]: {
              accountId: account.id,
              accountName: "Original",
              methodId,
              timestamp: Date.now() - 1,
              status: "success",
              awards: [grant],
              executionReceiptId: "previous",
              awardExecutionReceiptIds: ["previous"],
            },
          },
        }
      }
      if (recovered) {
        await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })
        expect(
          vi.mocked(prepareAutomaticCheckIn).mock.calls[1]?.[0].account,
        ).toEqual(latest)
        expect(
          mockedMethods.executeSelectedCheckIn.mock.calls[1]?.[0].account,
        ).toEqual(latest)
      } else if (run === "after retry write") {
        mockedAccountStorage.getAccountById.mockResolvedValueOnce(account)
        mockedUserPreferences.getPreferences.mockResolvedValue({
          autoCheckin: {
            ...DEFAULT_PREFERENCES.autoCheckin!,
            globalEnabled: true,
            retryStrategy: {
              enabled: true,
              maxAttemptsPerDay: 3,
              intervalMinutes: 30,
            },
          },
        })
        schedulerTestState.storedStatus = {
          ...schedulerTestState.storedStatus,
          retryState: {
            day: formatLocalDayKey(),
            pendingAccountIds: [account.id],
            attemptsByAccount: { [account.id]: 1 },
          },
        }
        await (autoCheckinScheduler as any).runRetryCheckins()
      } else if (readback)
        await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.MANUAL })
      else await retryAccountForTest(account.id)
      expect(writer).toHaveBeenCalledOnce()
      const saved = schedulerTestState.storedStatus.perAccount[account.id]
      if (run === "same identity" || run === "read unavailable" || recovered) {
        expect(saved).toMatchObject({ status: "success", awards: [grant] })
        expect(saved.awardExecutionReceiptIds).toEqual(["original"])
      } else {
        expect(saved).toMatchObject({
          status: "skipped",
          reasonCode: "account_unavailable",
        })
        expect(saved.awards).toBeUndefined()
        expect(saved.executionReceiptId).toBeUndefined()
        expect(saved.awardExecutionReceiptIds).toBeUndefined()
        expect(mockedAccountStorage.refreshAccount).not.toHaveBeenCalled()
      }
    },
  )

  it("rechecks a cached Gogogo claim on a daily run because the device cannot establish the server day", async () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn
    const account = buildSiteAccount({
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: "automatic", methodId },
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: Date.now() },
              },
              status: {
                outcome: "known",
                availability: "enabled",
                today: "checked",
                evidence: {
                  source: "execution",
                  observedAt: Date.now(),
                  periodKey: "2026-12-17",
                },
              },
            },
          },
        },
      },
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    resolveProviderForTest.mockReturnValue({
      forExecution: vi.fn(),
      getReadiness: () => ({ ready: true }),
    })
    mockedMethods.executeSelectedCheckIn.mockResolvedValue({
      kind: "skipped",
      methodId,
      reason: "already_checked",
      siteDay: "2026-12-17",
    })
    await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })
    expect(mockedMethods.executeSelectedCheckIn).toHaveBeenCalledOnce()
    expect(
      schedulerTestState.storedStatus.perAccount[account.id],
    ).toMatchObject({ siteDay: "2026-12-17", status: "skipped" })
  })

  it.each([
    ["2026-11-24T03:59:30Z", false],
    ["2026-11-24T04:01:00Z", true],
  ] as const)(
    "admits cached ChatflowsAI status at %s only after noon (%s)",
    async (now, runnable) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(now))
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const methodId = AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn
      const account = buildSiteAccount({
        id: "chatflows-noon",
        site_type: SITE_TYPES.SUB2API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "automatic", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: 1 },
                },
                status: {
                  outcome: "known",
                  availability: "enabled",
                  today: "checked",
                  evidence: {
                    source: "probe",
                    observedAt: Date.parse("2026-11-24T03:59:00Z"),
                  },
                },
              },
            },
          },
        },
      })
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      resolveProviderForTest.mockReturnValue({
        getReadiness: () => ({ ready: true }),
      })
      mockedMethods.executeSelectedCheckIn.mockResolvedValue({
        kind: "executed",
        methodId,
        result: { status: "success" },
        retryable: false,
        completedAt: Date.now(),
      })
      await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })
      expect(mockedMethods.executeSelectedCheckIn).toHaveBeenCalledTimes(
        runnable ? 1 : 0,
      )
      expect(
        schedulerTestState.storedStatus.perAccount[account.id].status,
      ).toBe(runnable ? "success" : "skipped")
    },
  )

  it.each(["blocked", "executed", "invalid site"])(
    "reports limited accounts in the manual response without changing persisted retry counts (%s)",
    async (kind) => {
      const account = buildSiteAccount({
        site_url:
          kind === "invalid site" ? "invalid" : "https://limited.example/path",
        site_type: SITE_TYPES.VELOERA,
        checkIn: runnableCheckIn(),
      })
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      mockedAccountStorage.getAccountById.mockResolvedValue(account)
      resolveProviderForTest.mockReturnValue({
        getReadiness: () => ({ ready: true }),
      })
      mockedMethods.executeSelectedCheckIn.mockResolvedValue(
        kind !== "executed"
          ? {
              kind: "blocked",
              reason: "status_unavailable",
              retryAt: Date.now() + 45000,
              retryable: true,
              completedAt: Date.now(),
            }
          : {
              kind: "executed",
              methodId: "veloera:daily-checkin",
              result: {
                status: CHECKIN_RESULT_STATUS.FAILED,
                messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.VerifyLater,
                messageParams: { siteRetryAt: Date.now() + 45000 },
              },
              retryable: true,
              completedAt: Date.now(),
            },
      )
      const response = await runCheckinsForTest({
        runType: AUTO_CHECKIN_RUN_TYPE.MANUAL,
      })
      expect(response.summary).toMatchObject({
        failedCount: 1,
        limitedCount: 1,
        needsRetry: true,
      })
      expect(
        schedulerTestState.storedStatus.perAccount[account.id].siteRetryOrigin,
      ).toBe(kind === "invalid site" ? undefined : "https://limited.example")
      expect(schedulerTestState.storedStatus.summary).not.toHaveProperty(
        "limitedCount",
      )
    },
  )

  it("refreshes a manual retry's shared success exactly once", async () => {
    const account = buildSiteAccount({
      id: "manual-owner",
      site_type: SITE_TYPES.VELOERA,
      checkIn: runnableCheckIn(),
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    mockedAccountStorage.getAccountById.mockResolvedValue(account)
    resolveProviderForTest.mockReturnValue({
      getReadiness: () => ({ ready: true }),
    })
    const completion = {
      kind: "executed" as const,
      methodId: "veloera:daily-checkin" as const,
      result: { status: "success" as const, reward: { quota: 95000 } },
      retryable: false,
      completedAt: Date.now(),
    }
    mockedMethods.executeSelectedCheckIn
      .mockResolvedValueOnce(completion)
      .mockResolvedValueOnce({ ...completion, reused: true })
    await retryAccountForTest(account.id)
    await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.MANUAL })
    expect(mockedAccountStorage.refreshAccount).toHaveBeenCalledOnce()
    expect(mockedAccountStorage.refreshAccount.mock.calls[0]?.[0]).toBe(
      account.id,
    )
  })

  it.each([
    ["manual retry", true],
    ["automatic retry", true],
    ["manual retry", false],
    ["automatic retry", false],
    ["manual retry", "blocked"],
    ["automatic retry", "blocked"],
    ["manual retry", "thrown"],
    ["automatic retry", "thrown"],
  ] as const)(
    "does not spend another attempt or repeat effects for a reused %s (successful %s)",
    async (runKind, outcomeKind) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2024, 0, 1, 9))
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const successful = outcomeKind === true
      const account = buildSiteAccount({
        id: "reused",
        site_type: SITE_TYPES.VELOERA,
        checkIn: runnableCheckIn(),
      })
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      mockedAccountStorage.getAccountById.mockResolvedValue(account)
      resolveProviderForTest.mockReturnValue({
        getReadiness: () => ({ ready: true }),
      })
      mockedUserPreferences.getPreferences.mockResolvedValue({
        autoCheckin: {
          ...DEFAULT_PREFERENCES.autoCheckin!,
          globalEnabled: true,
          notifyUiOnCompletion: false,
          retryStrategy: {
            enabled: true,
            intervalMinutes: 30,
            maxAttemptsPerDay: 3,
          },
        },
      })
      const timestamp = Date.now() - 1000
      schedulerTestState.storedStatus = {
        retryState: {
          day: formatLocalDayKey(),
          pendingAccountIds: [account.id],
          attemptsByAccount: { [account.id]: 1 },
        },
        perAccount: {
          [account.id]: {
            accountId: account.id,
            accountName: "Reused",
            status: "failed",
            retryable: true,
            timestamp: timestamp - 1,
          },
        },
      }
      const sharedCompletion = {
        kind: "executed",
        methodId: "veloera:daily-checkin",
        result: successful
          ? { status: "success", reward: { quota: 95000 } }
          : { status: "failed", reasonCode: "network_error" },
        retryable: !successful,
        reused: true,
        completedAt: timestamp,
      } as const
      if (outcomeKind === "thrown") {
        mockedMethods.executeSelectedCheckIn.mockRejectedValueOnce(
          new CheckInExecutionError(
            new TypeError("Failed to fetch"),
            timestamp,
            true,
          ),
        )
      } else
        mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce(
          outcomeKind === "blocked"
            ? {
                kind: "blocked",
                reason: "network_error",
                retryable: true,
                reused: true,
                completedAt: timestamp,
              }
            : sharedCompletion,
        )
      const successes = vi
        .spyOn(accountCheckinRunWorkflow, "recordStarPromotionCheckinSuccesses")
        .mockResolvedValue()
      if (runKind === "manual retry") await retryAccountForTest(account.id)
      else await (autoCheckinScheduler as any).runRetryCheckins()
      const status = schedulerTestState.storedStatus
      expect(status.perAccount[account.id]).toMatchObject({
        status: successful ? "success" : "failed",
        timestamp,
      })
      expect(status.perAccount[account.id].reward).toEqual(
        successful ? { quota: 95000 } : undefined,
      )
      expect(status.retryState).toMatchObject({
        pendingAccountIds: successful ? [] : [account.id],
        attemptsByAccount: { [account.id]: 1 },
      })
      expect(
        successes.mock.calls.reduce((sum, [count]) => sum + count, 0),
      ).toBe(0)
      expect(
        mockedAccountStorage.refreshAccount.mock.calls.map(([id]) => id),
      ).toEqual([])
    },
  )

  it.each([false, true])(
    "preserves one rewarded completion in either persistence order (waiter first %s)",
    async (waiterFirst) => {
      const account = buildSiteAccount({
        id: "rewarded",
        site_type: SITE_TYPES.VELOERA,
        checkIn: runnableCheckIn(),
      })
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      resolveProviderForTest.mockReturnValue({
        getReadiness: () => ({ ready: true }),
      })
      const awards: ConfirmedAward[] = [
        {
          id: "grant",
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value: "0.19",
            observedAt: Date.now() - 1000,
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
      const completion = {
        kind: "executed" as const,
        methodId: "veloera:daily-checkin" as const,
        result: {
          status: "success" as const,
          reward: { quota: 95000 },
          awards,
        },
        executionReceiptId: "shared-receipt",
        retryable: false,
        completedAt: Date.now() - 1000,
      }
      const reused = { ...completion, reused: true as const }
      mockedMethods.executeSelectedCheckIn
        .mockResolvedValueOnce(
          structuredClone(waiterFirst ? reused : completion),
        )
        .mockResolvedValueOnce(
          structuredClone(waiterFirst ? completion : reused),
        )
      const successes = vi
        .spyOn(accountCheckinRunWorkflow, "recordStarPromotionCheckinSuccesses")
        .mockResolvedValue()
      await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.MANUAL })
      await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.MANUAL })
      const status = schedulerTestState.storedStatus
      expect(status.perAccount[account.id]).toMatchObject({
        status: "success",
        reward: { quota: 95000 },
        awards,
        timestamp: completion.completedAt,
      })
      expect(status.accountsSnapshot[0].lastResult).toEqual(
        status.perAccount[account.id],
      )
      expect(status.summary).toMatchObject({
        successCount: 1,
        skippedCount: 0,
        executed: 1,
      })
      expect(
        successes.mock.calls.reduce((sum, [count]) => sum + count, 0),
      ).toBe(1)
      expect(
        mockedAccountStorage.refreshAccount.mock.calls.map(([id]) => id),
      ).toEqual([account.id])
    },
  )

  it.each([
    [-1, false],
    [0, false],
    [1, false],
    [1, true],
  ] as const)(
    "selects the freshest result when a batch commits after manual recovery (timestamp delta %s, disabled account %s)",
    async (timestampDelta, includeDisabled) => {
      const now = Date.now()
      const accounts = ["recovering", "slow"].map((id) =>
        buildSiteAccount({
          id,
          site_type: SITE_TYPES.VELOERA,
          checkIn: runnableCheckIn(),
        }),
      )
      if (includeDisabled) {
        accounts.push(buildSiteAccount({ id: "disabled", disabled: true }))
      }
      mockedAccountStorage.getAllAccounts.mockResolvedValue(accounts)
      resolveProviderForTest.mockReturnValue({
        getReadiness: () => ({ ready: true }),
      })
      mockedUserPreferences.getPreferences.mockResolvedValue({
        autoCheckin: {
          ...DEFAULT_PREFERENCES.autoCheckin!,
          globalEnabled: true,
          notifyUiOnCompletion: false,
          retryStrategy: {
            enabled: true,
            intervalMinutes: 30,
            maxAttemptsPerDay: 3,
          },
        },
      })
      const started = createDeferred<void>()
      const finishBatch = createDeferred<void>()
      vi.spyOn(accountCheckinRunWorkflow, "runAccountCheckins")
        .mockImplementationOnce(async () => {
          started.resolve()
          await finishBatch.promise
          return [
            {
              result: {
                accountId: "recovering",
                accountName: "Recovering",
                status: "failed",
                retryable: true,
                timestamp: now,
              },
            },
            {
              result: {
                accountId: "slow",
                accountName: "Slow",
                status: "success",
                timestamp: now + 2,
              },
            },
          ]
        })
        .mockResolvedValueOnce([
          {
            result: {
              accountId: "recovering",
              accountName: "Recovering",
              status: "success",
              timestamp: now + timestampDelta,
            },
          },
        ])
      const daily = runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })
      await started.promise
      await runCheckinsForTest({
        runType: AUTO_CHECKIN_RUN_TYPE.MANUAL,
        targetAccountIds: ["recovering"],
      })
      expect(schedulerTestState.storedStatus.perAccount.recovering.status).toBe(
        "success",
      )
      finishBatch.resolve()
      await daily
      const status = schedulerTestState.storedStatus
      expect(status.perAccount.recovering.status).toBe(
        timestampDelta < 0 ? "failed" : "success",
      )
      expect(
        status.accountsSnapshot.find(
          (snapshot: { accountId: string }) =>
            snapshot.accountId === "recovering",
        ).lastResult.status,
      ).toBe(timestampDelta < 0 ? "failed" : "success")
      expect(status.summary).toMatchObject({
        totalEligible: 2,
        successCount: timestampDelta < 0 ? 1 : 2,
        failedCount: timestampDelta < 0 ? 1 : 0,
        skippedCount: 0,
        needsRetry: timestampDelta < 0,
      })
      if (includeDisabled) {
        expect(status.perAccount.disabled).toMatchObject({
          status: "skipped",
          reasonCode: "account_disabled",
        })
      }
      expect(status.pendingRetry).toBe(timestampDelta < 0)
      if (timestampDelta < 0) {
        expect(status.retryState).toMatchObject({
          pendingAccountIds: ["recovering"],
          attemptsByAccount: { recovering: 1 },
        })
      }
    },
  )

  beforeEach(() => {
    vi.clearAllMocks()
    mockedBrowserApi.hasAlarmsAPI.mockReturnValue(true)
  })
  it("tracks daily scheduled completion with sanitized product analytics counts", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        notifyUiOnCompletion: false,
        retryStrategy: {
          enabled: false,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    const successAccount: any = {
      id: "success",
      disabled: false,
      site_name: "Success Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "success-user" },
      checkIn: runnableCheckIn(),
    }
    const failedAccount: any = {
      id: "failed",
      disabled: false,
      site_name: "Failed Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "failed-user" },
      checkIn: runnableCheckIn(),
    }
    const skippedAccount: any = {
      id: "skipped",
      disabled: false,
      site_name: "Skipped Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "skipped-user" },
      checkIn: runnableCheckIn(false),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValue([
      successAccount,
      failedAccount,
      skippedAccount,
    ])

    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async (account: any) =>
        account.id === "success"
          ? { status: "success" }
          : { status: "failed", rawMessage: "boom" },
      ),
    }
    resolveProviderForTest.mockReturnValue(provider)

    await runCheckinsForTest({
      runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
    })

    expect(
      mockedProductAnalytics.trackProductAnalyticsActionCompleted,
    ).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunAutoCheckinNow,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.BackgroundAutoCheckinScheduler,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Background,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      durationMs: expect.any(Number),
      diagnostics: {
        context: {
          sourceKind: "auto",
          mode: "telemetry_auto",
        },
        execution: {
          backgroundExecution: true,
          retryAttempted: false,
          retryCount: 0,
        },
        failure: {
          category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          reason: PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
          stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
        },
        outcome: {
          itemCount: 3,
          successCount: 1,
          failureCount: 1,
          skippedCount: 1,
        },
      },
    })

    vi.useRealTimers()
  })

  it("builds retry queue from failed accounts only and does not skip isCheckedInToday accounts", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        globalEnabled: true,
        windowStart: "08:00",
        windowEnd: "10:00",
        scheduleMode: "random",
        deterministicTime: "08:00",
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    const accountA: any = {
      id: "a",
      disabled: false,
      site_name: "SiteA",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user-a" },
      checkIn: runnableCheckIn(),
    }
    const accountB: any = {
      id: "b",
      disabled: false,
      site_name: "SiteB",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user-b" },
      checkIn: runnableCheckIn(),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValue([accountA, accountB])

    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async (account: any, _context?: unknown) => {
        if (account.id === "a") {
          return { status: "already_checked" }
        }
        return { status: "failed", rawMessage: "boom" }
      }),
    }
    resolveProviderForTest.mockReturnValue(provider)

    await runCheckinsForTest({
      runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
    })

    expect(provider.checkIn).toHaveBeenCalledTimes(2)
    expect(provider.checkIn.mock.calls.map((call) => call[0].id)).toEqual(
      expect.arrayContaining(["a", "b"]),
    )
    expect(provider.checkIn.mock.calls.map((call) => call[1])).toEqual([
      {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: SCHEDULED_EXECUTION,
      },
      {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: SCHEDULED_EXECUTION,
      },
    ])

    expect(schedulerTestState.storedStatus.lastDailyRunDay).toBe("2024-01-01")
    expect(schedulerTestState.storedStatus.perAccount.a.status).toBe(
      "already_checked",
    )
    expect(schedulerTestState.storedStatus.retryState.day).toBe("2024-01-01")
    expect(
      schedulerTestState.storedStatus.retryState.pendingAccountIds,
    ).toEqual(["b"])
    expect(
      schedulerTestState.storedStatus.retryState.attemptsByAccount,
    ).toEqual({ b: 1 })
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(true)

    vi.useRealTimers()
  })

  it("does not enqueue a failed account when its method cannot be retried safely", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        globalEnabled: true,
        windowStart: "08:00",
        windowEnd: "10:00",
        scheduleMode: "random",
        deterministicTime: "08:00",
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    const account: any = {
      id: "no-safe-readback",
      disabled: false,
      site_name: "Example Site",
      site_type: SITE_TYPES.ANYROUTER,
      account_info: { username: "example-user" },
      checkIn: runnableCheckIn(true, SITE_TYPES.ANYROUTER),
    }
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    resolveProviderForTest.mockReturnValue({
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({
        status: "failed",
        rawMessage: "Example failure",
        retryable: false,
      })),
    })

    await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })

    expect(
      schedulerTestState.storedStatus.perAccount[account.id],
    ).toMatchObject({
      status: "failed",
      retryable: false,
    })
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it("does not probe a removed account during discovery recovery", async () => {
    const account = buildSiteAccount({ checkIn: runnableCheckIn() })
    vi.mocked(accountQueries.getAccountById).mockResolvedValueOnce(null)
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: "skipped",
      reason: "method_unsupported",
    })
    const outcome = await accountCheckinRunWorkflow.runAccountCheckin(
      account,
      "name",
      TEMP_WINDOW_REQUEST_SOURCES.Background,
      SCHEDULED_EXECUTION,
      { allowAutomaticDiscovery: true },
    )
    expect(prepareAutomaticCheckIn).not.toHaveBeenCalled()
    expect(outcome.result.reasonCode).toBe("account_unavailable")
  })

  it.each(["waiting", "discovering"])(
    "does not continue a recovery replaced while %s",
    async (phase) => {
      const account = buildSiteAccount({ checkIn: runnableCheckIn() })
      const latest = { ...account, site_url: "https://replacement.invalid" }
      vi.mocked(accountQueries.getAccountById)
        .mockResolvedValueOnce(account)
        .mockResolvedValueOnce(phase === "waiting" ? latest : account)
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: "skipped",
        reason: "method_unsupported",
      })
      vi.mocked(prepareAutomaticCheckIn).mockResolvedValueOnce({
        account: latest,
        discovered: true,
      })
      const outcome = await accountCheckinRunWorkflow.runAccountCheckin(
        account,
        "name",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
        {
          allowAutomaticDiscovery: true,
          batchQueue: createAccountBatchQueue(),
        },
      )
      expect(prepareAutomaticCheckIn).toHaveBeenCalledTimes(
        phase === "waiting" ? 0 : 1,
      )
      expect(mockedMethods.executeSelectedCheckIn).toHaveBeenCalledOnce()
      expect(outcome.result.reasonCode).toBe("account_unavailable")
    },
  )

  it("bounds site-type probes after execution and skips replaced accounts", async () => {
    const accounts = Array.from({ length: 40 }, (_, i) =>
      buildSiteAccount({ id: String(i), checkIn: runnableCheckIn() }),
    )
    vi.mocked(accountQueries.getAccountById).mockImplementation(async (id) => {
      if (id === "38") throw new Error("storage unavailable")
      return id === "39" ? null : (accounts[Number(id)] ?? null)
    })
    onTestFinished(() => {
      vi.mocked(accountQueries.getAccountById).mockReset()
    })
    mockedMethods.executeSelectedCheckIn.mockResolvedValue({
      kind: "skipped",
      reason: "method_unsupported",
    })
    const hold = createDeferred<void>()
    let active = 0,
      peak = 0
    const record = siteTypeObservationMocks.recordSiteTypeObservationForResult
    record.mockImplementation(async () => {
      peak = Math.max(peak, ++active)
      await hold.promise
      active--
    })
    const run = accountCheckinRunWorkflow.runAccountCheckins({
      accounts,
      accountDisplayNameById: new Map(),
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: SCHEDULED_EXECUTION,
      loginProviderOwners: new Map(),
    })
    await vi.waitFor(() => expect(active).toBeGreaterThanOrEqual(32))
    hold.resolve()
    const results = await run
    expect(peak).toBe(32)
    expect(record).toHaveBeenCalledTimes(38)
    expect(results[38]?.result.reasonCode).toBe("method_unsupported")
  })

  it("bounds recovery discovery after an unsupported selection", async () => {
    const accounts = Array.from({ length: 40 }, (_, index) =>
      buildSiteAccount({ id: String(index), checkIn: runnableCheckIn() }),
    )
    onTestFinished(() => {
      vi.mocked(accountQueries.getAccountById).mockReset()
    })
    vi.mocked(accountQueries.getAccountById).mockImplementation(
      async (id) => accounts[Number(id)] ?? null,
    )
    mockedMethods.executeSelectedCheckIn.mockResolvedValue({
      kind: "skipped",
      reason: "method_unsupported",
    })
    const hold = createDeferred<void>()
    let active = 0
    let peak = 0
    vi.mocked(prepareAutomaticCheckIn).mockImplementation(
      async ({ account, isAutomaticExecutionEnabled }) => {
        await isAutomaticExecutionEnabled()
        peak = Math.max(peak, ++active)
        await hold.promise
        active--
        return { account, discovered: false }
      },
    )
    const run = accountCheckinRunWorkflow.runAccountCheckins({
      accounts,
      accountDisplayNameById: new Map(),
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: SCHEDULED_EXECUTION,
      loginProviderOwners: new Map(),
      allowAutomaticDiscovery: true,
    })
    await vi.waitFor(() => expect(active).toBeGreaterThanOrEqual(32))
    hold.resolve()
    await run
    expect(peak).toBe(32)
    expect(prepareAutomaticCheckIn).toHaveBeenCalledTimes(40)
  })

  it("bounds daily method discovery before checking eligible accounts", async () => {
    const accounts = Array.from({ length: 40 }, (_, index) =>
      buildSiteAccount({ id: String(index), checkIn: runnableCheckIn() }),
    )
    mockedAccountStorage.getAllAccounts.mockResolvedValue(accounts)
    mockedUserPreferences.getPreferences.mockResolvedValue({
      ...DEFAULT_PREFERENCES,
      autoCheckin: { ...DEFAULT_PREFERENCES.autoCheckin!, globalEnabled: true },
    })
    let active = 0
    let peak = 0
    vi.mocked(prepareAutomaticCheckIn).mockImplementation(
      async ({ account }) => {
        peak = Math.max(peak, ++active)
        await Promise.resolve()
        active--
        return { account, discovered: false }
      },
    )
    await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })
    expect(prepareAutomaticCheckIn).toHaveBeenCalledTimes(accounts.length)
    expect(peak).toBe(32)
  })

  it("dispatches every eligible account without a scheduler batch barrier", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      ...(DEFAULT_PREFERENCES as any),
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        notifyUiOnCompletion: false,
        retryStrategy: {
          enabled: false,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    const accounts = Array.from({ length: 5 }, (_, index) => ({
      id: `account-${index + 1}`,
      disabled: false,
      site_name: `Site ${index + 1}`,
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: `user-${index + 1}` },
      checkIn: runnableCheckIn(),
    }))
    mockedAccountStorage.getAllAccounts.mockResolvedValue(accounts)

    const deferredCheckins: Array<
      ReturnType<typeof createDeferred<{ status: "success" }>>
    > = []
    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(() => {
        const deferred = createDeferred<{ status: "success" }>()
        deferredCheckins.push(deferred)
        return deferred.promise
      }),
    }
    resolveProviderForTest.mockReturnValue(provider)

    const runPromise = runCheckinsForTest({
      runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
    })

    try {
      await vi.waitFor(() => {
        expect(provider.checkIn).toHaveBeenCalledTimes(5)
      })
      deferredCheckins.forEach((deferred) => {
        deferred.resolve({ status: "success" })
      })
      await runPromise

      expect(schedulerTestState.storedStatus.summary).toMatchObject({
        executed: 5,
        successCount: 5,
        failedCount: 0,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("isolates an unexpected account rejection without aborting the run", async () => {
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        notifyUiOnCompletion: false,
        retryStrategy: {
          enabled: false,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    const accounts = Array.from({ length: 4 }, (_, index) => ({
      id: `account-${index + 1}`,
      disabled: false,
      site_name: `Site ${index + 1}`,
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: `user-${index + 1}` },
      checkIn: runnableCheckIn(),
    }))
    mockedAccountStorage.getAllAccounts.mockResolvedValue(accounts)

    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({ status: "success" })),
    }
    resolveProviderForTest.mockReturnValue(provider)

    const runAccountCheckinSpy = vi
      .spyOn(accountCheckinRunWorkflow, "runAccountCheckin")
      .mockImplementation(async (...args: unknown[]) => {
        const account = args[0] as any
        const accountName = args[1] as string
        if (account.id === "account-2") {
          throw new Error("unexpected task failure")
        }
        return {
          result: {
            accountId: account.id,
            accountName,
            status: "success",
            timestamp: Date.now(),
          },
          successful: true,
        }
      })

    await runCheckinsForTest({
      runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
    })

    expect(runAccountCheckinSpy).toHaveBeenCalledTimes(4)
    expect(schedulerTestState.storedStatus.lastRunResult).toBe("partial")
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      executed: 4,
      successCount: 3,
      failedCount: 1,
    })
    expect(
      schedulerTestState.storedStatus.perAccount["account-2"],
    ).toMatchObject({
      status: "failed",
      rawMessage: "Error: unexpected task failure",
    })

    runAccountCheckinSpy.mockRestore()
  })

  it("does not create a retry queue when daily failures already reached the max-attempts boundary", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 1,
        },
      },
    })

    const account: any = {
      id: "daily-fail-1",
      disabled: false,
      site_name: "Boundary Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user" },
      checkIn: runnableCheckIn(),
    }

    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])

    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(async () => ({ status: "failed", rawMessage: "boom" })),
    }
    resolveProviderForTest.mockReturnValue(provider)

    await runCheckinsForTest({
      runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
    })

    expect(provider.checkIn).toHaveBeenCalledTimes(1)
    expect(schedulerTestState.storedStatus.lastDailyRunDay).toBe("2024-01-01")
    expect(schedulerTestState.storedStatus.lastRunResult).toBe("failed")
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      totalEligible: 1,
      executed: 1,
      successCount: 0,
      failedCount: 1,
      needsRetry: true,
    })
    // The work list is empty; the day's spent attempts are not forgotten.
    expect(
      schedulerTestState.storedStatus.retryState?.pendingAccountIds,
    ).toEqual([])
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it.each([
    { reason: "network_error", retryable: true },
    { reason: "account_unavailable", retryable: false },
    // A status read that failed for any reason but authentication or
    // permission is worth another pass, so it keeps its place in the queue.
    { reason: "status_unavailable", retryable: true },
  ])(
    "persists blocked $reason as a failure with explicit retry policy",
    async ({ reason, retryable }) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2024, 0, 1, 9, 30, 0))
      mockedUserPreferences.getPreferences.mockResolvedValue({
        autoCheckin: {
          ...DEFAULT_PREFERENCES.autoCheckin,
          globalEnabled: true,
          retryStrategy: {
            enabled: true,
            intervalMinutes: 30,
            maxAttemptsPerDay: 3,
          },
        },
      })
      const account = {
        id: "blocked-account",
        disabled: false,
        site_name: "Example Site",
        site_type: SITE_TYPES.VELOERA,
        account_info: { username: "example-user" },
        checkIn: runnableCheckIn(),
      }
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      resolveProviderForTest.mockReturnValue({
        getReadiness: vi.fn(() => ({ ready: true })),
        checkIn: vi.fn(),
      })
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: "blocked",
        reason,
        retryable,
      })
      await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })
      expectRecordedRetryDecision(
        schedulerTestState.storedStatus.perAccount[account.id],
      )
      expect(
        schedulerTestState.storedStatus.perAccount[account.id],
      ).toMatchObject({
        status: "failed",
        reasonCode: reason,
        retryable,
        messageKey: `autoCheckin:skipReasons.${reason}`,
      })
      expect(
        schedulerTestState.storedStatus.retryState?.pendingAccountIds ?? [],
      ).toEqual(retryable ? [account.id] : [])
      vi.useRealTimers()
    },
  )

  it.each([
    {
      name: "a retryable cause the provider refused to flag",
      // What the execution layer decides for `session_busy` today.
      execution: {
        status: "failed",
        reasonCode: "session_busy",
        retryable: true,
      },
      queued: true,
    },
    {
      name: "a dead end the provider tried to flag as retryable",
      execution: {
        status: "failed",
        reasonCode: "authentication_required",
        retryable: false,
      },
      queued: false,
    },
    {
      name: "an uncertain outcome",
      execution: {
        status: "uncertain",
        reconciliation: "unavailable",
        retryable: true,
      },
      queued: true,
    },
  ])("stores one retry decision for $name", async ({ execution, queued }) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 30, 0))
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin,
        globalEnabled: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })
    const account = {
      id: "decided-account",
      disabled: false,
      site_name: "Decided Site",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "decided-user" },
      checkIn: runnableCheckIn(),
    }
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    resolveProviderForTest.mockReturnValue({
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(),
    })
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: "executed",
      methodId: AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn,
      result: execution,
      retryable: execution.retryable,
    })

    await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })

    const stored = schedulerTestState.storedStatus.perAccount[account.id]
    expectRecordedRetryDecision(stored)
    expect(stored.retryable).toBe(execution.retryable)
    expect(
      schedulerTestState.storedStatus.retryState?.pendingAccountIds ?? [],
    ).toEqual(queued ? [account.id] : [])
    vi.useRealTimers()
  })

  it("does not count a runtime skip as a failure or enqueue a retry", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([
      {
        id: "runtime-skip",
        disabled: false,
        site_name: "Runtime Skip",
        site_type: SITE_TYPES.NEW_API,
        account_info: { username: "user" },
        checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
      },
    ])
    resolveProviderForTest.mockReturnValue({
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(),
    })
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: "skipped",
      reason: "account_data_missing",
    })

    await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })

    expect(schedulerTestState.storedStatus.summary).toEqual({
      totalEligible: 1,
      executed: 0,
      successCount: 0,
      failedCount: 0,
      skippedCount: 1,
      needsRetry: false,
    })
    expect(
      schedulerTestState.storedStatus.perAccount["runtime-skip"],
    ).toMatchObject({
      status: "skipped",
      reasonCode: "account_data_missing",
    })
    expect(mockedNotifyTaskResult).toHaveBeenCalledWith(
      expect.objectContaining({
        counts: expect.objectContaining({ total: 1, skipped: 1 }),
      }),
    )
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it("persists an uncertain mutation without adding it to ordinary retry", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([
      {
        id: "uncertain-result",
        disabled: false,
        site_name: "Uncertain Result",
        site_type: SITE_TYPES.NEW_API,
        account_info: { username: "user" },
        checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
      },
    ])
    resolveProviderForTest.mockReturnValue({
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(),
    })
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: "executed",
      methodId: "new-api:daily-checkin",
      result: { status: "uncertain", reconciliation: "unknown" },
      retryable: false,
    })

    await runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.DAILY })

    expect(
      schedulerTestState.storedStatus.perAccount["uncertain-result"],
    ).toMatchObject({
      status: "uncertain",
      methodId: "new-api:daily-checkin",
      reconciliation: "unknown",
    })
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      executed: 1,
      uncertainCount: 1,
      needsRetry: false,
    })
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)

    vi.useRealTimers()
  })

  it("keeps remote success confirmed when local method status persistence fails", async () => {
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: "executed",
      methodId: "new-api:daily-checkin",
      result: { status: "success" },
      retryable: false,
    })
    mockedAccountStorage.markAccountAsSiteCheckedIn.mockResolvedValueOnce(false)

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "remote-success",
          site_name: "Remote Success",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Remote Success",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        status: "success",
        methodId: "new-api:daily-checkin",
        accountStateDurability: "failed",
      },
    })
  })

  it("reports persistence failure when the daily status update cannot be written", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        notifyUiOnCompletion: false,
        retryStrategy: {
          enabled: false,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    mockedAutoCheckinStorage.updateStatus.mockResolvedValueOnce({
      ok: false,
      result: null,
    })

    const outcome = await runCheckinsForTest({
      runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
    })

    expect(outcome).toMatchObject({ persisted: false })

    vi.useRealTimers()
  })

  it("reports completed account results when writing batch history fails", async () => {
    const account = buildSiteAccount({
      id: "unsaved-batch",
      site_type: SITE_TYPES.VELOERA,
      checkIn: runnableCheckIn(),
    })
    mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
    const checkIn = vi.fn(async () => ({ status: "success" }))
    resolveProviderForTest.mockReturnValue({
      getReadiness: () => ({ ready: true }),
      checkIn,
    })
    mockedAutoCheckinStorage.updateStatus.mockResolvedValueOnce({
      ok: false,
      result: null,
    })

    const summary = {
      totalEligible: 1,
      executed: 1,
      successCount: 1,
      failedCount: 0,
      skippedCount: 0,
      needsRetry: false,
    }
    await expect(
      runCheckinsForTest({ runType: AUTO_CHECKIN_RUN_TYPE.MANUAL }),
    ).resolves.toEqual({ persisted: false, summary })

    expect(checkIn).toHaveBeenCalledOnce()
    expect(mockedBrowserApi.sendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.AutoCheckinRunCompleted,
        updatedAccountIds: [account.id],
        summary,
      }),
      { maxAttempts: 1 },
    )
  })

  it("marks the day as attempted when a daily run has no runnable accounts", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        notifyUiOnCompletion: true,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })

    const skippedAccount: any = {
      id: "paused-daily",
      disabled: false,
      site_name: "Paused Daily",
      site_type: SITE_TYPES.VELOERA,
      account_info: { username: "user" },
      checkIn: runnableCheckIn(false),
    }

    schedulerTestState.storedStatus = {
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["legacy"],
        attemptsByAccount: { legacy: 1 },
      },
      pendingRetry: true,
      nextRetryScheduledAt: "2024-01-01T09:30:00.000Z",
      retryAlarmTargetDay: "2024-01-01",
    } as any

    mockedAccountStorage.getAllAccounts.mockResolvedValue([skippedAccount])
    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn(),
    }
    resolveProviderForTest.mockReturnValue(provider)

    await runCheckinsForTest({
      runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
    })

    expect(provider.checkIn).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus.lastDailyRunDay).toBe("2024-01-01")
    expect(schedulerTestState.storedStatus.lastRunResult).toBe("skipped")
    expect(
      schedulerTestState.storedStatus.perAccount["paused-daily"],
    ).toMatchObject({
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
    })
    expect(schedulerTestState.storedStatus.summary).toMatchObject({
      totalEligible: 1,
      executed: 0,
      successCount: 0,
      failedCount: 0,
      skippedCount: 1,
      needsRetry: false,
    })
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBeUndefined()
    expect(schedulerTestState.storedStatus.retryAlarmTargetDay).toBeUndefined()
    expect(mockedBrowserApi.sendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.AutoCheckinRunCompleted,
        runKind: "daily",
        updatedAccountIds: [],
        summary: expect.objectContaining({
          skippedCount: 1,
          needsRetry: false,
        }),
      }),
      { maxAttempts: 1 },
    )

    vi.useRealTimers()
  })

  it("returns early without touching status when a daily run finds the global feature disabled", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 0, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: false,
        notifyUiOnCompletion: true,
      },
    })

    schedulerTestState.storedStatus = {
      lastRunAt: "2024-01-01T08:00:00.000Z",
      lastRunResult: "success",
    } as any

    await expect(
      runCheckinsForTest({
        runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
      }),
    ).resolves.toEqual({ persisted: true })

    expect(mockedAccountStorage.getAllAccounts).not.toHaveBeenCalled()
    expect(resolveProviderForTest).not.toHaveBeenCalled()
    expect(schedulerTestState.statusWriteCount).toBe(0)
    expect(mockedBrowserApi.sendRuntimeMessage).not.toHaveBeenCalled()
    expect(schedulerTestState.storedStatus).toEqual({
      lastRunAt: "2024-01-01T08:00:00.000Z",
      lastRunResult: "success",
    })

    vi.useRealTimers()
  })

  it("applies the global switch to scoped scheduled runs that use the manual runner", async () => {
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: false,
        notifyUiOnCompletion: true,
      },
    })

    await expect(
      runCheckinsForTest({
        runType: AUTO_CHECKIN_RUN_TYPE.MANUAL,
        targetAccountIds: ["chatflows-noon"],
        scheduledAutomaticExecution: true,
        notifyUiOnCompletion: false,
      }),
    ).resolves.toEqual({ persisted: true })

    expect(mockedAccountStorage.getAllAccounts).not.toHaveBeenCalled()
    expect(mockedMethods.executeSelectedCheckIn).not.toHaveBeenCalled()
    expect(schedulerTestState.statusWriteCount).toBe(0)
    expect(mockedBrowserApi.sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("marks the day as attempted and clears retry scheduling when a daily run fails before execution", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2024, 0, 1, 9, 15, 0))

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...(DEFAULT_PREFERENCES as any).autoCheckin,
        globalEnabled: true,
        notifyUiOnCompletion: false,
      },
    })

    schedulerTestState.storedStatus = {
      retryState: {
        day: "2024-01-01",
        pendingAccountIds: ["stale"],
        attemptsByAccount: { stale: 1 },
      },
      pendingRetry: true,
      nextRetryScheduledAt: "2024-01-01T09:30:00.000Z",
      retryAlarmTargetDay: "2024-01-01",
    } as any

    mockedAccountStorage.getAllAccounts.mockRejectedValueOnce(
      new Error("storage exploded"),
    )

    await expect(
      runCheckinsForTest({
        runType: AUTO_CHECKIN_RUN_TYPE.DAILY,
      }),
    ).resolves.toEqual({ persisted: true, executionFailed: true })

    expect(schedulerTestState.storedStatus.lastRunResult).toBe("failed")
    expect(schedulerTestState.storedStatus.lastDailyRunDay).toBe("2024-01-01")
    expect(schedulerTestState.storedStatus.retryState).toBeUndefined()
    expect(schedulerTestState.storedStatus.pendingRetry).toBe(false)
    expect(schedulerTestState.storedStatus.nextRetryScheduledAt).toBeUndefined()
    expect(schedulerTestState.storedStatus.retryAlarmTargetDay).toBeUndefined()
    expect(mockedBrowserApi.sendRuntimeMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.AutoCheckinRunCompleted,
      }),
      { maxAttempts: 1 },
    )

    vi.useRealTimers()
  })
})
