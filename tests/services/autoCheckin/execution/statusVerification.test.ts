import { CURRENCIES } from "~/constants/money"

// Install shared mocks before loading scheduler dependencies.
import "~~/tests/services/autoCheckin/schedulerTestHarness"

import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_STATUS_REFRESH_OUTCOMES,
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
import { NON_REPEAT_SAFE_CHECKIN_METHOD_IDS } from "~/services/checkin/autoCheckin/providers/registry"
import { autoCheckinScheduler } from "~/services/checkin/autoCheckin/scheduling/schedulerCore"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import {
  expectRecordedRetryDecision,
  mockedAccountStorage,
  mockedAutoCheckinStorage,
  mockedInspection,
  mockedMethods,
  mockedRefreshSelectedStatus,
  mockedUserPreferences,
  runnableCheckIn,
  schedulerTestState,
} from "~~/tests/services/autoCheckin/schedulerTestHarness"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

describe("execution/statusVerification", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 6, 12, 0, 0))
  })
  const verificationAccount = {
    id: "verify-account",
    site_type: SITE_TYPES.NEW_API,
    checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
  } as any

  it.each([
    [AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn, undefined, "checked"],
    [AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn, undefined, "checked", "legacy"],
    [AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn, "2026-11-29", "checked"],
    [AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn, "2026-11-30", "checked"],
    [AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn, "2026-11-30", "not_checked"],
    [AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn, "2026-11-29", "checked"],
    [AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn, "2026-11-30", "checked"],
    [
      AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn,
      "2026-11-30",
      "not_checked",
    ],
  ] as const)(
    "keeps the grant day when verifying %s (server day %s, %s) [case %#]",
    async (methodId, periodKey, today, source?: "legacy") => {
      const hanhegufei =
        methodId === AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn
      const resetTimeZone = hanhegufei
        ? "Asia/Shanghai"
        : periodKey
          ? undefined
          : "Etc/UTC"
      // A single instant is already November 30 in Shanghai but still November 29 in UTC.
      vi.setSystemTime(new Date("2026-11-29T16:01:00Z"))
      const changedDay = periodKey === "2026-11-30"
      if (hanhegufei && !changedDay)
        vi.setSystemTime(new Date("2026-11-29T15:59:00Z"))
      const status = changedDay && !hanhegufei ? "uncertain" : "success"
      const timestamp = hanhegufei
        ? Date.parse("2026-11-29T15:58:00Z")
        : Date.now() - 1000
      const account = buildSiteAccount({
        site_type: SITE_TYPES.SUB2API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "manual", methodId },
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
      schedulerTestState.storedStatus = {
        perAccount: {
          [account.id]: {
            accountId: account.id,
            accountName: account.site_name,
            methodId,
            status,
            ...(periodKey ? { siteDay: "2026-11-29" } : {}),
            timestamp,
            reward: { quota: 250_000 },
          },
        },
      }
      mockedAccountStorage.getAccountById.mockResolvedValue(account)
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
        account,
      )
      mockedRefreshSelectedStatus.mockImplementation(
        async ({ onOutcome, config }: any) => {
          onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
          return config
        },
      )
      mockedInspection.getSelectedCheckInStatus.mockReturnValue({
        outcome: "known",
        availability: "enabled",
        today,
        resetTimeZone,
        evidence:
          source === "legacy"
            ? { source: "legacy_migration", legacyDayKey: "2026-11-29" }
            : {
                source: "probe",
                observedAt: Date.now(),
                ...(periodKey && !hanhegufei ? { periodKey } : {}),
              },
      })
      await expect(
        autoCheckinScheduler.verifyAccountStatus(account.id),
      ).resolves.toMatchObject({ outcome: "verified", verifiedStatus: today })
      expect(mockedMethods.executeSelectedCheckIn).not.toHaveBeenCalled()
      if (changedDay) {
        expect(
          schedulerTestState.storedStatus.perAccount[account.id],
        ).toMatchObject({
          status,
          siteDay: "2026-11-29",
          timestamp,
        })
        return
      }
      expect(
        schedulerTestState.storedStatus.perAccount[account.id],
      ).toMatchObject({
        siteDay: "2026-11-29",
        ...(resetTimeZone ? { resetTimeZone } : {}),
        status: "success",
        timestamp: Date.now(),
        awards: [{ amount: { status: "known", value: "250000" } }],
      })
    },
  )

  it.each([
    {
      status: "failed",
      checked: true,
      sameDay: true,
      sameMethod: true,
      keep: true,
    },
    {
      status: "uncertain",
      checked: false,
      sameDay: true,
      sameMethod: true,
      keep: true,
    },
    {
      status: "failed",
      checked: false,
      sameDay: true,
      sameMethod: true,
      keep: true,
    },
    {
      status: "uncertain",
      checked: true,
      sameDay: true,
      sameMethod: true,
      keep: true,
    },
    {
      status: "failed",
      checked: true,
      sameDay: false,
      sameMethod: true,
      keep: false,
    },
    {
      status: "failed",
      checked: true,
      sameDay: true,
      sameMethod: false,
      keep: false,
    },
  ])(
    "keeps confirmed partial awards across read-only verification within their run identity: %j",
    async ({ status, checked, sameDay, sameMethod, keep }) => {
      const account = {
        ...verificationAccount,
        checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
      }
      const timestamp = sameDay
        ? Date.now() - 1000
        : Date.now() - 48 * 60 * 60 * 1000
      const awards: ConfirmedAward[] = [
        {
          id: "partial-grant",
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value: "2",
            observedAt: timestamp,
            source: {
              adapter: "campaigns",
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
            authority: "https://example.test",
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
      const previous = {
        accountId: account.id,
        accountName: "Verify Account",
        status,
        timestamp,
        awards,
        executionReceiptId: "partial-receipt",
        awardExecutionReceiptIds: ["partial-receipt"],
        methodId: sameMethod
          ? AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
          : AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn,
      }
      let storedStatus: any = {
        perAccount: { [account.id]: previous },
        accountsSnapshot: [{ accountId: account.id, lastResult: previous }],
      }
      mockedAutoCheckinStorage.getStatus.mockImplementation(
        async () => storedStatus,
      )
      mockedAutoCheckinStorage.updateStatus.mockImplementation(
        async (updater: any) => {
          const applied = updater(storedStatus)
          if (applied.patch)
            storedStatus = { ...storedStatus, ...applied.patch }
          return { ok: true, result: applied.result ?? null }
        },
      )
      mockedAccountStorage.getAccountById.mockResolvedValue(account)
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
        account,
      )
      mockedRefreshSelectedStatus.mockImplementation(
        async ({ onOutcome, config }: any) => {
          onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
          return config
        },
      )
      mockedInspection.getSelectedCheckInStatus.mockReturnValue({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        today: checked
          ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
          : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: { source: "probe", observedAt: Date.now() },
      })
      await expect(
        autoCheckinScheduler.verifyAccountStatus(account.id),
      ).resolves.toMatchObject({
        outcome: "verified",
        verifiedStatus: checked ? "checked" : "not_checked",
      })
      const updated = await autoCheckinStorage.getStatus()
      expect(updated?.perAccount?.[account.id]?.awards).toEqual(
        keep ? awards : undefined,
      )
      expect(updated?.accountsSnapshot?.[0]?.lastResult?.awards).toEqual(
        keep ? awards : undefined,
      )
      expect(
        updated?.perAccount?.[account.id]?.awardExecutionReceiptIds,
      ).toEqual(keep ? ["partial-receipt"] : undefined)
      expect(mockedMethods.executeSelectedCheckIn).not.toHaveBeenCalled()
    },
  )
  it.each([
    { today: "checked", sameMethod: false },
    { today: "not_checked", sameMethod: false },
    { today: "not_checked", sameMethod: true },
  ] as const)(
    "keeps a pending website check-in on $today (same method $sameMethod)",
    async ({ today, sameMethod }) => {
      const account = verificationAccount
      const previous = {
        accountId: account.id,
        accountName: "Website",
        methodId: sameMethod
          ? AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
          : AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn,
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_CHECKIN_REQUIRED,
        messageKey: "autoCheckin:skipReasons.manual_checkin_required",
        timestamp: Date.now() - 1000,
      }
      const history = {
        perAccount: { [account.id]: previous },
        accountsSnapshot: [{ accountId: account.id, lastResult: previous }],
      }
      schedulerTestState.storedStatus = history
      mockedAccountStorage.getAccountById.mockResolvedValue(account)
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
        account,
      )
      mockedRefreshSelectedStatus.mockImplementation(
        async ({ onOutcome, config }: any) => {
          onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
          return config
        },
      )
      mockedInspection.getSelectedCheckInStatus.mockReturnValue({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        today,
        evidence: { source: "probe", observedAt: Date.now() },
      })
      const outcome = await autoCheckinScheduler.verifyAccountStatus(account.id)
      if (sameMethod) {
        expect(outcome).toMatchObject({
          outcome: "verified",
          verifiedStatus: "not_checked",
        })
        const saved = await autoCheckinStorage.getStatus()
        expect(saved?.perAccount?.[account.id]).toMatchObject({
          status: previous.status,
          reasonCode: previous.reasonCode,
          methodId: previous.methodId,
        })
        expect(saved?.retryState?.pendingAccountIds ?? []).not.toContain(
          account.id,
        )
      } else {
        expect(schedulerTestState.storedStatus).toEqual(history)
        expect(outcome).toMatchObject({ outcome: "not_saved" })
      }
      expect(mockedMethods.executeSelectedCheckIn).not.toHaveBeenCalled()
    },
  )

  it("verifies status before persisting the selected method", async () => {
    mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
    mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
      verificationAccount,
    )
    mockedRefreshSelectedStatus.mockImplementation(
      async ({ onOutcome, config }: any) => {
        onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
        return config
      },
    )

    await expect(
      autoCheckinScheduler.verifyAccountStatus(verificationAccount.id),
    ).resolves.toMatchObject({ outcome: "verified" })

    expect(
      mockedAccountStorage.prepareAccountForSelectedCheckIn,
    ).toHaveBeenCalledWith(
      verificationAccount.id,
      verificationAccount.checkIn,
      verificationAccount,
    )
    expect(mockedMethods.executeSelectedCheckIn).not.toHaveBeenCalled()
  })

  it.each(["selection", "observation", "run result"] as const)(
    "keeps the scheduler state when a newer %s supersedes verification",
    async (changed) => {
      const observedAt = Date.now() - 100
      const persisted = {
        ...verificationAccount,
        checkIn: structuredClone(verificationAccount.checkIn),
      }
      if (changed === "selection") persisted.checkIn.selection.methodId = null
      const observed = {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
        evidence: { source: "probe", observedAt },
      }
      mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
      mockedAccountStorage.getAllAccounts.mockResolvedValue([persisted])
      mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
        persisted,
      )
      mockedRefreshSelectedStatus.mockImplementation(
        async ({ config, onOutcome }: any) => {
          onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
          return config
        },
      )
      mockedInspection.getSelectedCheckInStatus.mockImplementation(
        ({ config }: any) =>
          config === persisted.checkIn && changed === "observation"
            ? {
                ...observed,
                today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
                evidence: { source: "probe", observedAt: observedAt + 1 },
              }
            : observed,
      )
      const stored = {
        perAccount: {
          [verificationAccount.id]: {
            accountId: verificationAccount.id,
            accountName: "Verify Account",
            status: CHECKIN_RESULT_STATUS.UNCERTAIN,
            timestamp:
              changed === "run result" ? observedAt + 1 : observedAt - 1,
          },
        },
        retryState: {
          day: formatLocalDayKey(),
          pendingAccountIds: [verificationAccount.id],
          attemptsByAccount: { [verificationAccount.id]: 1 },
        },
      }
      schedulerTestState.storedStatus = stored as any
      await expect(
        autoCheckinScheduler.verifyAccountStatus(verificationAccount.id),
      ).resolves.toMatchObject({ outcome: "not_saved" })
      expect(schedulerTestState.storedStatus).toEqual(stored)
    },
  )

  it("updates autoCheckinStorage when verified status is confirmed checked", async () => {
    let storedStatus: any = {
      perAccount: {
        [verificationAccount.id]: {
          accountId: verificationAccount.id,
          accountName: "Verify Account",
          status: CHECKIN_RESULT_STATUS.UNCERTAIN,
          timestamp: 1,
        },
      },
      retryState: {
        day: formatLocalDayKey(),
        pendingAccountIds: [verificationAccount.id],
        attemptsByAccount: { [verificationAccount.id]: 1 },
      },
    }
    mockedAutoCheckinStorage.getStatus.mockImplementation(
      async () => storedStatus,
    )
    mockedAutoCheckinStorage.updateStatus.mockImplementation(
      async (updater: any) => {
        const applied = updater(storedStatus)
        if (applied.patch) {
          storedStatus = { ...storedStatus, ...applied.patch }
        }
        return { ok: true, result: applied.result ?? null }
      },
    )

    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin,
        retryStrategy: {
          enabled: true,
          intervalMinutes: 30,
          maxAttemptsPerDay: 3,
        },
      },
    })
    mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
    mockedAccountStorage.getAllAccounts.mockResolvedValue([verificationAccount])
    mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
      verificationAccount,
    )
    mockedRefreshSelectedStatus.mockImplementation(
      async ({ onOutcome, config }: any) => {
        onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
        return config
      },
    )
    mockedInspection.getSelectedCheckInStatus.mockReturnValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
      evidence: { source: "probe", observedAt: Date.now() },
    })

    const outcome = await autoCheckinScheduler.verifyAccountStatus(
      verificationAccount.id,
    )
    expect(outcome).toMatchObject({
      outcome: "verified",
      verifiedStatus: "checked",
    })

    const updated = await autoCheckinStorage.getStatus()
    expect(updated?.perAccount?.[verificationAccount.id]?.status).toBe(
      CHECKIN_RESULT_STATUS.SUCCESS,
    )
    expect(updated?.retryState?.pendingAccountIds).not.toContain(
      verificationAccount.id,
    )
    expect(updated?.pendingRetry).toBe(false)
  })

  it.each([
    {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY,
      checked: true,
      expected: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
    },
    {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY,
      checked: true,
      methodOmitted: true,
      expected: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
    },
    {
      status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      checked: true,
      expected: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
    },
    {
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      checked: true,
      expected: CHECKIN_RESULT_STATUS.SUCCESS,
    },
    {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
      checked: false,
      expected: CHECKIN_RESULT_STATUS.SKIPPED,
    },
    { status: undefined, checked: false, expected: undefined },
  ])(
    "classifies a read-only verification of an existing result: %j",
    async ({ status, reasonCode, checked, methodOmitted, expected }) => {
      const account = verificationAccount
      const observedAt = Date.now()
      const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      const result = status && {
        accountId: account.id,
        accountName: "Verify Account",
        ...(methodOmitted ? {} : { methodId }),
        status,
        reasonCode,
        timestamp: observedAt - 1000,
      }
      schedulerTestState.storedStatus = {
        perAccount: result ? { [account.id]: result } : {},
      }
      mockedAccountStorage.getAccountById.mockResolvedValue(account)
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
        account,
      )
      mockedRefreshSelectedStatus.mockImplementation(
        async ({ onOutcome, config }: any) => {
          onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
          return config
        },
      )
      const today = checked
        ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
        : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
      mockedInspection.getSelectedCheckInStatus.mockReturnValue({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        today,
        evidence: { source: "probe", observedAt },
      })

      await expect(
        autoCheckinScheduler.verifyAccountStatus(account.id),
      ).resolves.toMatchObject({ outcome: "verified", verifiedStatus: today })
      expect(mockedMethods.executeSelectedCheckIn).not.toHaveBeenCalled()
      const stored = schedulerTestState.storedStatus
      expect(stored.perAccount[account.id]?.status).toBe(expected)
      if (checked) {
        expect(stored.summary).toMatchObject({
          successCount: 1,
          failedCount: 0,
          skippedCount: 0,
        })
        expect(stored.summary.alreadyCheckedCount ?? 0).toBe(
          expected === CHECKIN_RESULT_STATUS.ALREADY_CHECKED ? 1 : 0,
        )
      } else {
        expect(stored.perAccount[account.id]).toEqual(result)
        expect(stored.summary).toBeUndefined()
        expect(stored.retryState).toBeUndefined()
      }
    },
  )

  it.each([
    {
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      sameDay: true,
      checked: true,
    },
    {
      status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      sameDay: true,
      checked: true,
    },
    {
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      sameDay: false,
      checked: true,
    },
    {
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      sameDay: true,
      checked: true,
    },
    {
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      sameDay: true,
      checked: false,
    },
  ])(
    "retains the original legacy award observation across same-day verification: %j",
    async ({ status, sameDay, checked }) => {
      const now = Date.now()
      let storedStatus: any = {
        perAccount: {
          [verificationAccount.id]: {
            accountId: verificationAccount.id,
            accountName: "Verify Account",
            status,
            reward: { quota: 250_000 },
            timestamp: sameDay ? now - 1000 : now - 48 * 60 * 60 * 1000,
          },
        },
      }
      mockedAutoCheckinStorage.getStatus.mockImplementation(
        async () => storedStatus,
      )
      mockedAutoCheckinStorage.updateStatus.mockImplementation(
        async (updater: any) => {
          const applied = updater(storedStatus)
          if (applied.patch)
            storedStatus = { ...storedStatus, ...applied.patch }
          return { ok: true, result: applied.result ?? null }
        },
      )
      mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
      mockedAccountStorage.getAllAccounts.mockResolvedValue([
        verificationAccount,
      ])
      mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
        verificationAccount,
      )
      mockedUserPreferences.getPreferences.mockResolvedValue({
        autoCheckin: DEFAULT_PREFERENCES.autoCheckin,
      })
      mockedRefreshSelectedStatus.mockImplementation(
        async ({ onOutcome, config }: any) => {
          onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
          return config
        },
      )
      mockedInspection.getSelectedCheckInStatus.mockReturnValue({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        today: checked
          ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
          : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: { source: "probe", observedAt: now },
      })
      const outcome = await autoCheckinScheduler.verifyAccountStatus(
        verificationAccount.id,
      )
      expect(outcome).toMatchObject({
        outcome: "verified",
        verifiedStatus: checked ? "checked" : "not_checked",
      })
      const updated = await autoCheckinStorage.getStatus()
      const result = updated?.perAccount?.[verificationAccount.id]
      expect(result?.reward).toBeUndefined()
      if (sameDay)
        expect(result?.awards).toMatchObject([
          {
            asset: { kind: "quota", id: "legacy:checkin:quota" },
            amount: {
              value: "250000",
              observedAt: now - 1000,
              source: { kind: "legacy" },
            },
          },
        ])
      else expect(result?.awards).toBeUndefined()
    },
  )

  it("queues a verified not-checked result that was not already pending", async ({
    onTestFinished,
  }) => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 6, 12, 0, 0))
    onTestFinished(() => {
      vi.useRealTimers()
    })
    let storedStatus: any = {
      perAccount: {
        [verificationAccount.id]: {
          accountId: verificationAccount.id,
          accountName: "Verify Account",
          status: CHECKIN_RESULT_STATUS.UNCERTAIN,
          timestamp: 1,
        },
      },
    }
    mockedAutoCheckinStorage.getStatus.mockImplementation(
      async () => storedStatus,
    )
    mockedAutoCheckinStorage.updateStatus.mockImplementation(
      async (updater: any) => {
        const applied = updater(storedStatus)
        if (applied.patch) {
          storedStatus = { ...storedStatus, ...applied.patch }
        }
        return { ok: true, result: applied.result ?? null }
      },
    )

    mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
    mockedAccountStorage.getAllAccounts.mockResolvedValue([verificationAccount])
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
    mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
      verificationAccount,
    )
    mockedRefreshSelectedStatus.mockImplementation(
      async ({ onOutcome, config }: any) => {
        onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
        return config
      },
    )
    mockedInspection.getSelectedCheckInStatus.mockReturnValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: { source: "probe", observedAt: Date.now() },
    })

    const outcome = await autoCheckinScheduler.verifyAccountStatus(
      verificationAccount.id,
    )
    expect(outcome).toMatchObject({
      outcome: "verified",
      verifiedStatus: "not_checked",
    })

    const updated = await autoCheckinStorage.getStatus()
    const result = updated?.perAccount?.[verificationAccount.id]
    expect(result?.status).toBe(CHECKIN_RESULT_STATUS.FAILED)
    expect(result?.retryable).toBe(true)
    expectRecordedRetryDecision(result!)
    expect(updated?.retryState).toEqual({
      day: formatLocalDayKey(),
      pendingAccountIds: [verificationAccount.id],
      attemptsByAccount: { [verificationAccount.id]: 1 },
    })
    expect(updated?.pendingRetry).toBe(true)
  })

  it("marks verified not-checked results as non-retryable when the method is not repeat-safe", async () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    const repeatUnsafeAccount = {
      ...verificationAccount,
      checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
    }
    let storedStatus: any = {
      perAccount: {
        [verificationAccount.id]: {
          accountId: verificationAccount.id,
          accountName: "Verify Account",
          status: CHECKIN_RESULT_STATUS.UNCERTAIN,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
          messageKey: "autoCheckin:skipReasons.upstream_error",
          methodId,
          timestamp: 1,
        },
      },
    }
    mockedAutoCheckinStorage.getStatus.mockImplementation(
      async () => storedStatus,
    )
    mockedAutoCheckinStorage.updateStatus.mockImplementation(
      async (updater: any) => {
        const applied = updater(storedStatus)
        if (applied.patch) {
          storedStatus = { ...storedStatus, ...applied.patch }
        }
        return { ok: true, result: applied.result ?? null }
      },
    )

    mockedAccountStorage.getAccountById.mockResolvedValue(repeatUnsafeAccount)
    mockedAccountStorage.getAllAccounts.mockResolvedValue([repeatUnsafeAccount])
    mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
      repeatUnsafeAccount,
    )
    mockedRefreshSelectedStatus.mockImplementation(
      async ({ onOutcome, config }: any) => {
        onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
        return config
      },
    )
    mockedInspection.getSelectedCheckInStatus.mockReturnValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: { source: "probe", observedAt: Date.now() },
    })

    const mutableSet = NON_REPEAT_SAFE_CHECKIN_METHOD_IDS as Set<string>
    mutableSet.add(methodId)

    try {
      const outcome = await autoCheckinScheduler.verifyAccountStatus(
        verificationAccount.id,
      )
      expect(outcome).toMatchObject({
        outcome: "verified",
        verifiedStatus: "not_checked",
      })

      const updated = await autoCheckinStorage.getStatus()
      const result = updated?.perAccount?.[verificationAccount.id]
      expect(result?.status).toBe(CHECKIN_RESULT_STATUS.FAILED)
      expect(result?.retryable).toBe(false)
      expectRecordedRetryDecision(result!)
    } finally {
      mutableSet.delete(methodId)
    }
  })

  it("rejects status verification when the account no longer exists", async () => {
    mockedAccountStorage.getAccountById.mockResolvedValue(null)

    await expect(
      autoCheckinScheduler.verifyAccountStatus("missing-account"),
    ).resolves.toMatchObject({ outcome: "account_not_found" })
    expect(mockedRefreshSelectedStatus).not.toHaveBeenCalled()
  })

  it("does not report success when the status read is unavailable", async () => {
    mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
    mockedRefreshSelectedStatus.mockImplementation(
      async ({ onOutcome, config }: any) => {
        onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Unavailable)
        return config
      },
    )

    await expect(
      autoCheckinScheduler.verifyAccountStatus(verificationAccount.id),
    ).resolves.toMatchObject({ outcome: "unavailable" })
    expect(
      mockedAccountStorage.prepareAccountForSelectedCheckIn,
    ).not.toHaveBeenCalled()
  })

  it("persists a failed query before returning unavailable without changing execution results", async () => {
    const failedConfig = structuredClone(verificationAccount.checkIn)
    failedConfig.methodKnowledge.methods[
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    ] = {
      detection: {
        outcome: "matched",
        evidence: { source: "compatibility_registration" },
      },
      status: {
        outcome: "unknown",
        reason: "network",
        attemptedAt: Date.now(),
      },
    }
    mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
    mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue({
      ...verificationAccount,
      checkIn: failedConfig,
    })
    mockedRefreshSelectedStatus.mockImplementation(
      async ({ onOutcome }: any) => {
        onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Unavailable)
        return failedConfig
      },
    )
    await expect(
      autoCheckinScheduler.verifyAccountStatus(verificationAccount.id),
    ).resolves.toMatchObject({ outcome: "unavailable" })
    expect(
      mockedAccountStorage.prepareAccountForSelectedCheckIn,
    ).toHaveBeenCalledWith(
      verificationAccount.id,
      failedConfig,
      verificationAccount,
    )
    expect(mockedAutoCheckinStorage.updateStatus).not.toHaveBeenCalled()
  })

  it("reports unsupported when status readback is unsupported by the provider", async () => {
    mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
    mockedRefreshSelectedStatus.mockImplementation(
      async ({ onOutcome, config }: any) => {
        onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Unsupported)
        return config
      },
    )

    await expect(
      autoCheckinScheduler.verifyAccountStatus(verificationAccount.id),
    ).resolves.toMatchObject({
      outcome: "unsupported",
      error: "autoCheckin:messages.error.statusVerificationUnsupported",
    })
    expect(
      mockedAccountStorage.prepareAccountForSelectedCheckIn,
    ).not.toHaveBeenCalled()
  })

  it.each([
    CHECK_IN_STATUS_REFRESH_OUTCOMES.Read,
    CHECK_IN_STATUS_REFRESH_OUTCOMES.Unavailable,
  ])(
    "reports not_saved when persisting a %s query fails",
    async (refreshOutcome) => {
      mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
      mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
        null,
      )
      mockedRefreshSelectedStatus.mockImplementation(
        async ({ onOutcome, config }: any) => {
          onOutcome(refreshOutcome)
          return structuredClone(config)
        },
      )

      await expect(
        autoCheckinScheduler.verifyAccountStatus(verificationAccount.id),
      ).resolves.toMatchObject({ outcome: "not_saved" })
    },
  )

  it("does not report success when scheduler-status persistence fails", async () => {
    mockedAccountStorage.getAccountById.mockResolvedValue(verificationAccount)
    mockedAccountStorage.getAllAccounts.mockResolvedValue([verificationAccount])
    mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
      verificationAccount,
    )
    mockedRefreshSelectedStatus.mockImplementation(
      async ({ onOutcome, config }: any) => {
        onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
        return config
      },
    )
    mockedInspection.getSelectedCheckInStatus.mockReturnValue({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
      evidence: { source: "probe", observedAt: Date.now() },
    })
    mockedUserPreferences.getPreferences.mockResolvedValue({
      autoCheckin: DEFAULT_PREFERENCES.autoCheckin,
    })
    mockedAutoCheckinStorage.updateStatus.mockResolvedValueOnce({
      ok: false,
      result: null,
    })

    await expect(
      autoCheckinScheduler.verifyAccountStatus(verificationAccount.id),
    ).resolves.toMatchObject({ outcome: "not_saved" })
  })

  it.each([
    "unknown",
    "expired",
    "expired while waiting for the status lock",
  ] as const)(
    "does not update stored status when verified status is %s",
    async (state) => {
      const account = {
        ...verificationAccount,
        site_type: SITE_TYPES.SUB2API,
        checkIn: {
          ...verificationAccount.checkIn,
          selection: {
            mode: "manual",
            methodId: AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn,
          },
          methodKnowledge: {
            methods: {
              [AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: Date.now() },
                },
              },
            },
          },
        },
      }
      vi.setSystemTime(new Date("2026-11-26T15:59:59.900Z"))
      let storedStatus: any = {
        retryState: {
          day: formatLocalDayKey(),
          pendingAccountIds: [account.id],
        },
        perAccount: {
          [verificationAccount.id]: {
            accountId: verificationAccount.id,
            accountName: "Verify Account",
            status: CHECKIN_RESULT_STATUS.UNCERTAIN,
            timestamp: 1,
          },
        },
      }
      mockedAutoCheckinStorage.getStatus.mockImplementation(
        async () => storedStatus,
      )
      mockedAutoCheckinStorage.updateStatus.mockImplementation(
        async (updater: any) => {
          if (state === "expired while waiting for the status lock")
            vi.setSystemTime(new Date("2026-11-26T16:00:00.100Z"))
          const applied = updater(storedStatus)
          if (applied.patch) {
            storedStatus = { ...storedStatus, ...applied.patch }
          }
          return { ok: true, result: applied.result ?? null }
        },
      )

      mockedAccountStorage.getAccountById.mockResolvedValue(account)
      mockedAccountStorage.getAllAccounts.mockResolvedValue([account])
      mockedAccountStorage.prepareAccountForSelectedCheckIn.mockResolvedValue(
        account,
      )
      mockedRefreshSelectedStatus.mockImplementation(
        async ({ onOutcome, config }: any) => {
          onOutcome(CHECK_IN_STATUS_REFRESH_OUTCOMES.Read)
          return config
        },
      )
      mockedInspection.getSelectedCheckInStatus.mockReturnValue(
        state === "unknown"
          ? {
              outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
              attemptedAt: Date.now(),
            }
          : {
              outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
              today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
              evidence: {
                source: "probe",
                observedAt:
                  state === "expired" ? Date.now() - 86_400_000 : Date.now(),
              },
            },
      )

      const outcome = await autoCheckinScheduler.verifyAccountStatus(
        verificationAccount.id,
      )
      expect(outcome).toMatchObject({
        outcome: "verified",
        verifiedStatus: "unknown",
      })
      expect(storedStatus.retryState.pendingAccountIds).toEqual([account.id])
      expect(storedStatus.perAccount[verificationAccount.id].status).toBe(
        CHECKIN_RESULT_STATUS.UNCERTAIN,
      )
    },
  )
})
