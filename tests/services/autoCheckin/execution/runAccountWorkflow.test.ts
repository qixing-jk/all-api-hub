// Install shared mocks before loading scheduler dependencies.
import "~~/tests/services/autoCheckin/schedulerTestHarness"

import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_EXECUTION_RESULT_KINDS,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
} from "~/constants/checkIn"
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
import {
  CHECK_IN_CONFIRMATION_KINDS,
  type CheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import { accountCheckinRunWorkflow } from "~/services/checkin/autoCheckin/execution/runAccountWorkflow"
import { selectCurrentRunResults } from "~/services/checkin/autoCheckin/execution/runResults"
import { autoCheckinAlarmSchedule } from "~/services/checkin/autoCheckin/scheduling/alarmSchedule"
import { mergeRetryRunOutcomes } from "~/services/checkin/autoCheckin/scheduling/retryQueue"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import {
  expectRecordedRetryDecision,
  mockedAccountStorage,
  mockedMethods,
  OPTIONS_MANUAL_EXECUTION,
  resolveProviderForTest,
  runnableCheckIn,
  SCHEDULED_EXECUTION,
} from "~~/tests/services/autoCheckin/schedulerTestHarness"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

describe("execution/runAccountWorkflow", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each(["success", "already_checked", "failed", "uncertain"] as const)(
    "retains confirmed native awards when selected execution returns %s",
    async (status) => {
      const awards: ConfirmedAward[] = [
        {
          id: "first-campaign",
          asset: { kind: ASSET_KINDS.Currency, code: "CNY" },
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value: "0",
            observedAt: 1234,
            source: {
              adapter: "campaigns",
              operation: "claim",
              contractVersion: "1",
              kind: EVIDENCE_KINDS.Reported,
              inputs: ["reward"],
            },
          },
          scope: {
            subject: {
              kind: FINANCIAL_SUBJECT_KINDS.Account,
              accountId: "awarded-account",
            },
            authority: "https://example.test",
            models: { kind: SCOPE_SELECTION_KINDS.Unknown },
            keys: { kind: SCOPE_SELECTION_KINDS.Unknown },
            groups: {
              kind: SCOPE_SELECTION_KINDS.Restricted,
              ids: ["premium"],
            },
            projects: { kind: SCOPE_SELECTION_KINDS.Unknown },
          },
          validity: { kind: BALANCE_VALIDITY_KINDS.Expires, at: 5678 },
          target: AWARD_TARGETS.Entitlement,
          fulfillment: AWARD_FULFILLMENT.PendingRedemption,
          event: { namespace: "checkin", id: "event-1" },
        },
      ]
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: "executed",
        methodId: "new-api:daily-checkin",
        completedAt: 2345,
        executionReceiptId: "completed-receipt",
        reused: true,
        retryable: false,
        result: { status, awards },
      })
      const outcome = await accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "awarded-account",
          site_name: "Awarded Account",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Awarded Account",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      )
      expect(outcome).toMatchObject({
        reused: true,
        result: {
          status,
          awards,
          timestamp: 2345,
          executionReceiptId: "completed-receipt",
        },
      })
      expect(mockedMethods.executeSelectedCheckIn).toHaveBeenCalledTimes(1)
      if (status === "failed" || status === "uncertain") {
        expect(
          mockedAccountStorage.markAccountAsSiteCheckedIn,
        ).not.toHaveBeenCalled()
        expect(outcome.result).toMatchObject({ retryable: false })
      }
    },
  )
  it.each([false, true])(
    "orders and persists a same-day dated grant by observation (reused=%s)",
    async (reused) => {
      const observedAt = new Date(2026, 0, 2, 12).getTime()
      const completedAt = observedAt - 2_000
      const account = buildSiteAccount({
        checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
      })
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        result: {
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          reward: { quota: 50_000 },
        },
        retryable: false,
        completedAt,
        confirmation: {
          kind: CHECK_IN_CONFIRMATION_KINDS.Response,
          accountId: account.id,
          siteUrl: account.site_url,
          userId: String(account.account_info.id),
          observedAt,
          completedAt,
        },
        ...(reused ? { reused: true } : {}),
      })
      const outcome = await accountCheckinRunWorkflow.runAccountCheckin(
        account,
        account.site_name,
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      )
      expect(outcome.result.timestamp).toBe(observedAt)
      expect(
        mockedAccountStorage.markAccountAsSiteCheckedIn,
      ).toHaveBeenCalledWith(account.id, observedAt, {
        account,
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      })
      const selected = selectCurrentRunResults(
        {
          [account.id]: {
            accountId: account.id,
            accountName: account.site_name,
            status: CHECKIN_RESULT_STATUS.UNCERTAIN,
            timestamp: observedAt - 1_000,
            reconciliation: CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE,
            retryable: true,
          },
        },
        { [account.id]: outcome.result },
      )
      expect(selected[account.id]).toMatchObject({
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        reward: { quota: 50_000 },
        timestamp: observedAt,
      })
      const retry = mergeRetryRunOutcomes({
        today: formatLocalDayKey(),
        maxAttempts: 3,
        current: {
          day: formatLocalDayKey(),
          pendingAccountIds: [account.id],
          attemptsByAccount: { [account.id]: 1 },
        },
        attemptedAccountIds: [account.id],
        results: selected,
      })
      expect(retry?.pendingAccountIds ?? []).toEqual([])
    },
  )
  it("keeps the native grant day when the receipt arrives after the reset", async () => {
    const completedAt = Date.parse("2026-11-29T15:59:59Z")
    const observedAt = Date.parse("2026-11-29T16:00:01Z")
    const account = buildSiteAccount({ site_type: SITE_TYPES.SUB2API })
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
      methodId: AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn,
      result: { status: CHECKIN_RESULT_STATUS.SUCCESS },
      retryable: false,
      completedAt,
      confirmation: {
        kind: CHECK_IN_CONFIRMATION_KINDS.Response,
        accountId: account.id,
        siteUrl: account.site_url,
        userId: String(account.account_info.id),
        observedAt,
        completedAt,
        resetTimeZone: "Asia/Shanghai",
      },
    })
    const outcome = await accountCheckinRunWorkflow.runAccountCheckin(
      account,
      account.site_name,
      TEMP_WINDOW_REQUEST_SOURCES.Background,
      SCHEDULED_EXECUTION,
    )
    expect(outcome.result).toMatchObject({
      timestamp: observedAt,
      siteDay: "2026-11-29",
    })
  })

  it("keeps a Chatflows grant in the status-proved period across Beijing noon", async () => {
    vi.useFakeTimers()
    try {
      const completedAt = Date.parse("2026-11-24T03:59:59.000Z")
      const observedAt = Date.parse("2026-11-24T04:00:01.000Z")
      vi.setSystemTime(observedAt)
      const methodId = AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn
      const account = buildSiteAccount({
        site_url: "https://ai.chatflowsai.com",
        site_type: SITE_TYPES.SUB2API,
        checkIn: buildCheckInConfig({
          automaticExecutionEnabled: true,
          selection: { mode: "manual", methodId },
        }),
      })
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
        methodId,
        result: { status: CHECKIN_RESULT_STATUS.SUCCESS },
        retryable: false,
        completedAt,
        confirmation: {
          kind: CHECK_IN_CONFIRMATION_KINDS.Response,
          accountId: account.id,
          siteUrl: account.site_url,
          userId: String(account.account_info.id),
          observedAt,
          completedAt,
        },
      })

      const outcome = await accountCheckinRunWorkflow.runAccountCheckin(
        account,
        account.site_name,
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      )

      expect(outcome.result).toMatchObject({
        timestamp: observedAt,
      })
      expect(
        mockedAccountStorage.markAccountAsSiteCheckedIn,
      ).toHaveBeenCalledWith(account.id, completedAt, { account, methodId })
    } finally {
      vi.useRealTimers()
    }
  })
  it.each([
    { previousAt: "2026-11-29T16:00:00Z", retain: true },
    { previousAt: "2026-11-28T23:59:00Z", retain: false },
  ])(
    "compares upgraded awards with the observed reset calendar (retained=$retain)",
    async ({ previousAt, retain }) => {
      const observedAt = Date.parse("2026-11-29T16:01:00Z")
      const account = buildSiteAccount({ site_type: SITE_TYPES.SUB2API })
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
        methodId: AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn,
        result: { status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED },
        retryable: false,
        confirmation: {
          kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
          accountId: account.id,
          siteUrl: account.site_url,
          userId: String(account.account_info.id),
          observedAt,
          status: {
            outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
            availability: "enabled",
            today: "checked",
            resetTimeZone: "Etc/UTC",
            evidence: { source: "probe", observedAt },
          },
        },
      })
      const { result } = await accountCheckinRunWorkflow.runAccountCheckin(
        account,
        account.site_name,
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      )
      const selected = selectCurrentRunResults(
        {
          [account.id]: {
            accountId: account.id,
            accountName: account.site_name,
            methodId: AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn,
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            timestamp: Date.parse(previousAt),
            reward: { quota: 50_000 },
          },
        },
        { [account.id]: result },
      )[account.id]
      expect(selected?.awards?.[0]?.amount).toEqual(
        retain
          ? expect.objectContaining({ status: "known", value: "50000" })
          : undefined,
      )
      expect(selected).toMatchObject({
        siteDay: "2026-11-29",
        resetTimeZone: "Etc/UTC",
      })
    },
  )
  it.each([
    {
      name: "undated response",
      evidence: { kind: CHECK_IN_CONFIRMATION_KINDS.Response },
      expectedDay: "2026-11-30",
    },
    {
      name: "observed status with its own calendar",
      evidence: {
        kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
        status: {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          resetTimeZone: "Etc/UTC",
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
            observedAt: Date.parse("2026-11-29T16:00:00Z"),
          },
        },
      },
      expectedDay: "2026-11-29",
    },
    {
      name: "legacy observation without a timestamp",
      evidence: {
        kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
        status: {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          resetTimeZone: "Etc/UTC",
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.LegacyMigration,
          },
        },
      },
      expectedDay: "2026-11-29",
    },
    {
      name: "unavailable confirmation using the method calendar",
      evidence: { kind: CHECK_IN_CONFIRMATION_KINDS.Unavailable },
      expectedDay: "2026-11-30",
    },
  ] as const)(
    "preserves day attribution for $name",
    async ({ evidence, expectedDay }) => {
      const observedAt = Date.parse("2026-11-29T16:00:01Z")
      const account = buildSiteAccount({ site_type: SITE_TYPES.SUB2API })
      const confirmation: CheckInConfirmation = {
        accountId: account.id,
        siteUrl: account.site_url,
        userId: String(account.account_info.id),
        observedAt,
        ...evidence,
      }
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
        methodId: AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn,
        result: { status: CHECKIN_RESULT_STATUS.FAILED },
        retryable: false,
        completedAt: observedAt - 2000,
        confirmation,
      })
      const { result } = await accountCheckinRunWorkflow.runAccountCheckin(
        account,
        account.site_name,
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      )
      expect(result).toMatchObject({
        timestamp: observedAt,
        siteDay: expectedDay,
      })
    },
  )
  it("reuses only valid daily alarms for the current schedule plan", () => {
    const triggerTime = new Date("2026-01-23T08:30:00")

    expect(
      (autoCheckinAlarmSchedule as any).isExistingDailyAlarmReusable(
        {
          scheduleMode: "random",
        },
        new Date("invalid"),
        null,
      ),
    ).toBe(false)

    expect(
      (autoCheckinAlarmSchedule as any).isExistingDailyAlarmReusable(
        {
          scheduleMode: "random",
        },
        new Date("2026-01-23T08:15:00"),
        {
          triggerTime,
          enforceTodayTarget: false,
        },
      ),
    ).toBe(true)

    expect(
      (autoCheckinAlarmSchedule as any).isExistingDailyAlarmReusable(
        {
          scheduleMode: "deterministic",
        },
        new Date("2026-01-22T08:15:00"),
        {
          triggerTime,
          enforceTodayTarget: true,
        },
      ),
    ).toBe(false)
  })

  it("keeps method_disabled on an actual skipped result", async () => {
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: "skipped",
      reason: "method_disabled",
    })

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "method-disabled-result",
          site_name: "Method Disabled",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Method Disabled",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        status: "skipped",
        reasonCode: "method_disabled",
        messageKey: "autoCheckin:skipReasons.method_disabled",
      },
    })
  })

  it.each([
    {
      name: "network loss",
      error: new TypeError("Failed to fetch"),
      expected: {
        status: "failed",
        reasonCode: "network_error",
        methodId: "new-api:daily-checkin",
        retryable: true,
      },
    },
    {
      name: "a bare HTTP 403",
      error: Object.assign(new Error("Request failed: 403"), {
        statusCode: 403,
      }),
      expected: {
        status: "uncertain",
        reasonCode: "upstream_error",
        methodId: "new-api:daily-checkin",
        retryable: true,
      },
    },
    {
      name: "an expired credential",
      error: Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      expected: {
        status: "failed",
        reasonCode: "authentication_required",
        methodId: "new-api:daily-checkin",
        retryable: false,
      },
    },
  ])(
    "keeps a crashed execution from $name on the shared retry policy",
    async ({ error, expected }) => {
      mockedMethods.executeSelectedCheckIn.mockRejectedValueOnce(error)

      await expect(
        accountCheckinRunWorkflow.runAccountCheckin(
          {
            id: "crashed-execution",
            site_name: "Crashed Execution",
            site_type: SITE_TYPES.NEW_API,
            disabled: false,
            account_info: {},
            checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
          } as any,
          "Crashed Execution",
          TEMP_WINDOW_REQUEST_SOURCES.Background,
          SCHEDULED_EXECUTION,
        ),
      ).resolves.toMatchObject({ result: expected })
    },
  )

  it("revalidates the selected method through the account check-in owner", async () => {
    const account = {
      id: "revalidate-owner",
      site_name: "Revalidate Owner",
      site_type: SITE_TYPES.NEW_API,
      disabled: false,
      account_info: {},
      checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
    } as any
    const refreshedConfig = runnableCheckIn(true, SITE_TYPES.NEW_API)
    const preparedAccount = { ...account, checkIn: refreshedConfig }
    mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValueOnce(
      preparedAccount,
    )
    mockedMethods.executeSelectedCheckIn.mockImplementationOnce(
      async ({ revalidateAccount }: any) => {
        await expect(revalidateAccount(refreshedConfig)).resolves.toBe(
          preparedAccount,
        )
        return { kind: "skipped", reason: "account_unavailable" }
      },
    )

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        account,
        account.site_name,
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        OPTIONS_MANUAL_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: { status: "skipped", reasonCode: "account_unavailable" },
    })
    expect(
      mockedAccountStorage.prepareAccountForSelectedCheckIn,
    ).toHaveBeenCalledWith(account.id, refreshedConfig, account)
  })

  it.each([
    {
      domainReason: "status_unavailable",
      resultReason: "status_unavailable",
    },
    {
      domainReason: "authentication_required",
      resultReason: "authentication_required",
    },
    {
      domainReason: "credentials_missing",
      resultReason: "credentials_missing",
    },
    {
      domainReason: "network_error",
      resultReason: "network_error",
    },
    {
      domainReason: "source_unavailable",
      resultReason: "source_unavailable",
    },
    {
      domainReason: "permission_denied",
      resultReason: "permission_denied",
    },
    {
      domainReason: "timeout",
      resultReason: "timeout",
    },
    {
      domainReason: "account_unavailable",
      resultReason: "account_unavailable",
    },
    {
      domainReason: "no_selected_method",
      resultReason: "no_selected_method",
    },
    {
      domainReason: "no_available_method",
      resultReason: "no_available_method",
    },
    {
      domainReason: "method_unavailable",
      resultReason: "method_unavailable",
    },
    {
      domainReason: "method_not_matched",
      resultReason: "method_not_matched",
    },
    {
      domainReason: "method_unsupported",
      resultReason: "method_unsupported",
    },
  ])(
    "maps $domainReason to the user-facing $resultReason result",
    async ({ domainReason, resultReason }) => {
      mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
        kind: "skipped",
        reason: domainReason,
      })

      await expect(
        accountCheckinRunWorkflow.runAccountCheckin(
          {
            id: domainReason,
            site_name: domainReason,
            site_type: SITE_TYPES.NEW_API,
            disabled: false,
            account_info: {},
            checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
          } as any,
          domainReason,
          TEMP_WINDOW_REQUEST_SOURCES.Background,
          SCHEDULED_EXECUTION,
        ),
      ).resolves.toMatchObject({
        result: {
          status: "skipped",
          reasonCode: resultReason,
          messageKey: `autoCheckin:skipReasons.${resultReason}`,
        },
      })
    },
  )

  it("handles provider-missing, failed, and thrown account check-in outcomes", async () => {
    resolveProviderForTest.mockReset()
    resolveProviderForTest.mockReturnValueOnce(null)

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "missing-provider",
          site_name: "Missing Provider",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Missing Provider",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        accountId: "missing-provider",
        status: "skipped",
        reasonCode: "no_provider",
      },
    })

    const failedProvider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn().mockResolvedValue({
        status: "failed",
        rawMessage: "provider failed",
      }),
    }
    resolveProviderForTest.mockReturnValueOnce(failedProvider as any)

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "provider-failed",
          site_name: "Provider Failed",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Provider Failed",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        accountId: "provider-failed",
        status: "failed",
        rawMessage: "provider failed",
      },
    })

    const throwingProvider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn().mockRejectedValue(new Error("provider exploded")),
    }
    resolveProviderForTest.mockReturnValueOnce(throwingProvider as any)

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "provider-threw",
          site_name: "Provider Threw",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Provider Threw",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        accountId: "provider-threw",
        status: "failed",
        rawMessage: expect.any(String),
      },
    })
    expect(throwingProvider.checkIn).toHaveBeenCalledTimes(1)
  })

  it("preserves a provider-classified network failure for user-facing results", async () => {
    mockedMethods.executeSelectedCheckIn.mockResolvedValueOnce({
      kind: "executed",
      methodId: "new-api:daily-checkin",
      result: {
        status: "failed",
        messageKey: "autoCheckin:skipReasons.network_error",
        reasonCode: "network_error",
      },
    })

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "network-failure",
          site_name: "Network Failure",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Network Failure",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        status: "failed",
        reasonCode: "network_error",
        messageKey: "autoCheckin:skipReasons.network_error",
      },
    })
  })

  it("classifies an uncaught transport failure as network-related", async () => {
    mockedMethods.executeSelectedCheckIn.mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    )

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "uncaught-network-failure",
          site_name: "Uncaught Network Failure",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Uncaught Network Failure",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        status: "failed",
        reasonCode: "network_error",
        messageKey: "autoCheckin:skipReasons.network_error",
        rawMessage: undefined,
      },
    })
  })

  it("preserves an uncaught already-checked classification", async () => {
    mockedMethods.executeSelectedCheckIn.mockRejectedValueOnce(
      new Error("Already checked in today"),
    )

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "uncaught-already-checked",
          site_name: "Uncaught Already Checked",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Uncaught Already Checked",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        status: "already_checked",
        rawMessage: "Already checked in today",
      },
    })
  })

  it("retains one normalized source across account dispatch", async () => {
    const accounts = [
      {
        id: "source-a",
        site_name: "Source A",
        site_type: SITE_TYPES.NEW_API,
        disabled: false,
        account_info: {},
        checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
      },
      {
        id: "source-b",
        site_name: "Source B",
        site_type: SITE_TYPES.NEW_API,
        disabled: false,
        account_info: {},
        checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
      },
    ] as any[]
    const provider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn().mockResolvedValue({ status: "success" }),
    }
    resolveProviderForTest.mockReturnValue(provider as any)

    await accountCheckinRunWorkflow.runAccountCheckins({
      accounts,
      accountDisplayNameById: new Map([
        ["source-a", "Source A"],
        ["source-b", "Source B"],
      ]),
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      protectionBypassExecution: SCHEDULED_EXECUTION,
      loginProviderOwners: new Map(),
    })

    expect(provider.checkIn).toHaveBeenCalledTimes(2)
    for (const call of provider.checkIn.mock.calls) {
      expect(call[1]).toEqual({
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: SCHEDULED_EXECUTION,
      })
    }
  })

  it("uses the shared retry policy when batch account dispatch throws", async () => {
    const account = {
      id: "batch-network-failure",
      site_name: "Batch Network Failure",
      site_type: SITE_TYPES.NEW_API,
      site_url: "https://example.invalid",
      disabled: false,
      account_info: {},
      checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
    } as any
    const runAccountCheckin = vi.spyOn(
      accountCheckinRunWorkflow,
      "runAccountCheckin",
    )
    runAccountCheckin.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    try {
      const [outcome] = await accountCheckinRunWorkflow.runAccountCheckins({
        accounts: [account],
        accountDisplayNameById: new Map([[account.id, account.site_name]]),
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: SCHEDULED_EXECUTION,
        loginProviderOwners: new Map(),
      })
      expect(outcome!.result).toMatchObject({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR,
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        retryable: true,
      })
      expectRecordedRetryDecision(outcome!.result)
    } finally {
      runAccountCheckin.mockRestore()
    }
  })

  it("marks accounts checked in for successful and already-checked outcomes", async () => {
    const successProvider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn().mockResolvedValueOnce({
        status: "success",
        rawMessage: "ok",
      }),
    }
    resolveProviderForTest.mockReturnValueOnce(successProvider as any)

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "success-account",
          site_name: "Success Account",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Success Account",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        accountId: "success-account",
        status: "success",
      },
    })

    const alreadyCheckedProvider = {
      getReadiness: vi.fn(() => ({ ready: true })),
      checkIn: vi.fn().mockResolvedValueOnce({
        status: "already_checked",
        rawMessage: "already done",
      }),
    }
    resolveProviderForTest.mockReturnValueOnce(alreadyCheckedProvider as any)

    await expect(
      accountCheckinRunWorkflow.runAccountCheckin(
        {
          id: "already-checked-account",
          site_name: "Already Checked",
          site_type: SITE_TYPES.NEW_API,
          disabled: false,
          account_info: {},
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        } as any,
        "Already Checked",
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        SCHEDULED_EXECUTION,
      ),
    ).resolves.toMatchObject({
      result: {
        accountId: "already-checked-account",
        status: "already_checked",
      },
    })

    expect(
      mockedAccountStorage.markAccountAsSiteCheckedIn,
    ).toHaveBeenNthCalledWith(
      1,
      "success-account",
      expect.any(Number),
      expect.objectContaining({
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      }),
    )
    expect(
      mockedAccountStorage.markAccountAsSiteCheckedIn,
    ).toHaveBeenNthCalledWith(
      2,
      "already-checked-account",
      expect.any(Number),
      expect.objectContaining({
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      }),
    )
  })
})
