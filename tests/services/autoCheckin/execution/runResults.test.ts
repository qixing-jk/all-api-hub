// Install shared mocks before loading scheduler dependencies.
import "~~/tests/services/autoCheckin/schedulerTestHarness"

import { beforeEach, describe, expect, it, vi } from "vitest"

import { CHECK_IN_AVAILABILITY_MESSAGE_KEYS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { STELLAISLE_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import { withVerifiedCheckinGrants } from "~/services/checkin/autoCheckin/execution/accountExecution"
import {
  allowSnapshotStatusRecheck,
  buildAccountSnapshot,
  buildSkippedSnapshotResult,
  recalculateSummaryFromResults,
  selectCurrentRunResults,
  updateSnapshotWithResult,
} from "~/services/checkin/autoCheckin/execution/runResults"
import { AuthTypeEnum } from "~/types"
import {
  CHECKIN_RESULT_STATUS,
  type AutoCheckinAccountSnapshot,
} from "~/types/autoCheckin"
import * as dayKey from "~/utils/core/dayKey"
import {
  mockedAccountStorage,
  mockedMethods,
  noSelectedCheckIn,
  resolveProviderForTest,
  runnableCheckIn,
} from "~~/tests/services/autoCheckin/schedulerTestHarness"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

describe("execution/runResults", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  it.each([
    ["no method", noSelectedCheckIn(), "already_checked_today"],
    ["no execution probe", runnableCheckIn(), "already_checked_today"],
    ["no disabled status recheck", runnableCheckIn(), "method_disabled"],
  ] as const)("keeps the cached skip with %s", (_, checkIn, skipReason) => {
    const account = buildSiteAccount({ site_type: SITE_TYPES.VELOERA, checkIn })
    const snapshot: AutoCheckinAccountSnapshot = {
      accountId: account.id,
      accountName: account.site_name,
      siteType: account.site_type,
      detectionEnabled: true,
      autoCheckinEnabled: true,
      providerAvailable: Boolean(checkIn.selection.methodId),
      skipReason,
    }
    allowSnapshotStatusRecheck(account, snapshot)
    expect(snapshot.skipReason).toBe(skipReason)
  })

  it.each([
    [STELLAISLE_ORIGIN, true, true],
    [STELLAISLE_ORIGIN, false, false],
    ["https://other.example.org", true, false],
  ] as const)(
    "rechecks a cached New API restriction on %s with credential readiness %s only when eligible",
    (siteUrl, ready, shouldRecheck) => {
      const account = buildSiteAccount({
        site_type: SITE_TYPES.NEW_API,
        site_url: siteUrl,
        authType: AuthTypeEnum.AccessToken,
        checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
      })
      if (!ready) account.account_info.access_token = ""
      const snapshot: AutoCheckinAccountSnapshot = {
        accountId: account.id,
        accountName: account.site_name,
        siteType: account.site_type,
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        skipReason: "method_disabled",
        skipMessage: {
          messageKey:
            CHECK_IN_AVAILABILITY_MESSAGE_KEYS.MonthlyRechargeRequired,
        },
      }
      const original = { ...snapshot }
      allowSnapshotStatusRecheck(account, snapshot)
      if (shouldRecheck) {
        expect(snapshot.skipReason).toBeUndefined()
        expect(snapshot.skipMessage).toBeUndefined()
      } else {
        expect(snapshot).toEqual(original)
      }
    },
  )

  it.each([
    ["method_disabled", "autoCheckin:methods.wuxiankeneng.completed"],
    ["auto_checkin_disabled", "autoCheckin:skipReasons.auto_checkin_disabled"],
  ] as const)(
    "explains the effective %s skip even with a saved campaign end",
    (skipReason, messageKey) => {
      const result = buildSkippedSnapshotResult(
        {
          accountId: "a",
          accountName: "A",
          siteType: SITE_TYPES.SUB2API,
          detectionEnabled: true,
          autoCheckinEnabled: true,
          providerAvailable: true,
          campaignEnd: "completed",
          skipReason,
        },
        1,
      )
      expect(result).toMatchObject({
        status: "skipped",
        reasonCode: skipReason,
        messageKey,
      })
    },
  )

  it("retains a generic disabled-site reason for a non-reward method", () => {
    const result = buildSkippedSnapshotResult(
      {
        accountId: "a",
        accountName: "A",
        siteType: SITE_TYPES.NEW_API,
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        skipReason: "method_disabled",
        disabledMethodId: "new-api:daily-checkin",
      },
      1,
    )
    expect(result.messageKey).toBe("autoCheckin:skipReasons.method_disabled")
  })

  it("reports an unconfirmed Infistar reward when the saved reason expired", () => {
    const result = buildSkippedSnapshotResult(
      {
        accountId: "a",
        accountName: "A",
        siteType: SITE_TYPES.NEW_API,
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        skipReason: "method_disabled",
        disabledMethodId: "infistar:daily-checkin",
      },
      1,
    )
    expect(result.messageKey).toBe(
      "autoCheckin:snapshot.manualRewardUnconfirmed",
    )
  })

  it("skips the account read when publishing results with no grants", async () => {
    const account = buildSiteAccount()
    const result = {
      accountId: account.id,
      accountName: "Original",
      status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      timestamp: 100,
    }
    const published = await withVerifiedCheckinGrants(
      [account],
      [{ result }],
      async (verified) => verified,
    )
    expect(published).toEqual({
      outcomes: [{ result }],
      changedSubjects: new Set(),
    })
    expect(mockedAccountStorage.getAllAccounts).not.toHaveBeenCalled()
  })

  it("keeps a fresher result after an identity edit and leaves unrelated rows alone", async () => {
    const original = buildSiteAccount({ id: "a" })
    const current = structuredClone(original)
    current.account_info.id = "replacement"
    const grant = {
      accountId: original.id,
      accountName: "Original",
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      timestamp: 100,
      executionReceiptId: "old",
    } as const
    const other = {
      accountId: "b",
      accountName: "B",
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      timestamp: 100,
    } as const
    mockedAccountStorage.getAllAccounts.mockResolvedValueOnce([current])
    const { outcomes, changedSubjects } = await withVerifiedCheckinGrants(
      [original],
      [
        {
          result: grant,
          matchesGrantSubject: (account) => account === original,
        },
        { result: other },
      ],
      async (verified) => verified,
    )
    const newer = { ...grant, timestamp: 101, executionReceiptId: "new" }
    expect(
      selectCurrentRunResults(
        { a: newer },
        Object.fromEntries(
          outcomes.map(({ result }) => [result.accountId, result]),
        ),
        changedSubjects,
      ),
    ).toEqual({ a: newer, b: other })
    expect(mockedAccountStorage.getAllAccounts).toHaveBeenCalledOnce()
  })
  it("keeps confirmed awards from a partial attempt when the next same-day result has no grant details", () => {
    const timestamp = Date.UTC(2026, 10, 11, 5)
    const award = accountAward(buildSiteAccount({ id: "a" }), {
      id: "daily",
      operation: "/checkin",
      field: "award",
      value: "2",
      asset: { kind: ASSET_KINDS.Currency, code: "USD" },
      fulfillment: AWARD_FULFILLMENT.Credited,
      target: AWARD_TARGETS.Wallet,
      observedAt: timestamp,
    })
    const previous = {
      accountId: "a",
      accountName: "A",
      status: "failed",
      timestamp,
      awards: [award],
    } as const
    const incoming = {
      accountId: "a",
      accountName: "A",
      status: "success",
      timestamp: timestamp + 1,
    } as const
    const results = selectCurrentRunResults(
      { a: { ...previous, awards: [award] } },
      { a: incoming },
    )
    expect(results.a).toMatchObject({ status: "success", awards: [award] })
    expect(results.a?.awards?.[0]?.amount).toMatchObject({
      observedAt: timestamp,
      value: "2",
    })
  })
  it.each([
    {
      previous: "2026-11-29T07:59:00Z",
      incoming: "2026-11-29T08:01:00Z",
      retain: true,
    },
    {
      previous: "2026-11-29T15:59:00Z",
      incoming: "2026-11-29T16:01:00Z",
      retain: false,
    },
    {
      previous: "2026-11-29T16:00:01Z",
      incoming: "2026-11-29T16:01:00Z",
      siteDay: "2026-11-29",
      retain: false,
    },
  ])(
    "retains VC awards only within the site day ($previous → $incoming, retained=$retain)",
    ({ previous, incoming, siteDay, retain }) => {
      const localDay = vi
        .spyOn(dayKey, "formatLocalDayKey")
        .mockImplementation((date = new Date()) =>
          dayKey.getDayKeyFromUnixSeconds(
            date.getTime() / 1000,
            "America/Los_Angeles",
          ),
        )
      try {
        const timestamp = Date.parse(previous)
        const award = accountAward(buildSiteAccount({ id: "a" }), {
          id: "daily-gift",
          operation: "/checkin",
          field: "award",
          value: "0.9",
          asset: { kind: ASSET_KINDS.Currency, code: "USD" },
          observedAt: timestamp,
        })
        const account = {
          accountId: "a",
          accountName: "A",
          methodId: "vc:daily-checkin",
        }
        const result = selectCurrentRunResults(
          {
            a: {
              ...account,
              status: "success",
              timestamp,
              siteDay,
              awards: [award],
            },
          },
          {
            a: {
              ...account,
              status: "already_checked",
              timestamp: Date.parse(incoming),
            },
          },
        ).a
        expect(result?.awards).toEqual(retain ? [award] : undefined)
      } finally {
        localDay.mockRestore()
      }
    },
  )
  it("drops a VC grant at the site reset even after a skipped row absorbs it", () => {
    const localDay = vi
      .spyOn(dayKey, "formatLocalDayKey")
      .mockReturnValue("2026-11-29")
    try {
      const timestamp = Date.parse("2026-11-29T15:45:00Z")
      const award = accountAward(buildSiteAccount({ id: "a" }), {
        id: "gift",
        operation: "/checkin",
        field: "amount",
        value: "0.9",
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        observedAt: timestamp,
      })
      const skipped = {
        accountId: "a",
        accountName: "A",
        status: "skipped",
      } as const
      const first = selectCurrentRunResults(
        {
          a: {
            ...skipped,
            status: "success",
            methodId: "vc:daily-checkin",
            siteDay: "2026-11-29",
            timestamp,
            awards: [award],
          },
        },
        { a: { ...skipped, timestamp: Date.parse("2026-11-29T15:55:00Z") } },
      )
      expect(first.a?.awards).toEqual([award])
      const second = selectCurrentRunResults(first, {
        a: { ...skipped, timestamp: Date.parse("2026-11-29T16:05:00Z") },
      })
      expect(second.a?.awards).toBeUndefined()
    } finally {
      localDay.mockRestore()
    }
  })

  it("deduplicates a reliably identified award while retaining a different equal-amount grant", () => {
    const timestamp = Date.UTC(2026, 10, 11, 5)
    const account = buildSiteAccount({ id: "a" })
    const first = accountAward(account, {
      id: "daily",
      operation: "/checkin",
      field: "award",
      value: "2",
      asset: { kind: ASSET_KINDS.Currency, code: "USD" },
      event: { namespace: "site-grant", id: "entry-1" },
      observedAt: timestamp,
    })
    const second = {
      ...first,
      event: { namespace: "site-grant", id: "entry-2" },
    }
    const previous = {
      accountId: "a",
      accountName: "A",
      status: "success",
      timestamp,
      awards: [first],
    } as const
    const incoming = {
      accountId: "a",
      accountName: "A",
      status: "success",
      timestamp: timestamp + 1,
      awards: [first, second],
    } as const
    const result = selectCurrentRunResults(
      { a: { ...previous, awards: [first] } },
      { a: { ...incoming, awards: [first, second] } },
    ).a
    expect(result?.awards).toEqual([first, second])
  })
  it("updates snapshots only when the matching account result exists", () => {
    const originalSnapshots = [
      { accountId: "a", lastResult: undefined, label: "A" },
      { accountId: "b", lastResult: undefined, label: "B" },
    ] as any
    const result = {
      accountId: "b",
      status: "success",
    } as any

    expect(updateSnapshotWithResult(undefined, result)).toBeUndefined()

    expect(updateSnapshotWithResult([], result)).toEqual([])

    expect(
      updateSnapshotWithResult(originalSnapshots, {
        accountId: "missing",
        status: "failed",
      } as any),
    ).toBe(originalSnapshots)

    expect(updateSnapshotWithResult(originalSnapshots, result)).toEqual([
      originalSnapshots[0],
      {
        ...originalSnapshots[1],
        lastResult: result,
      },
    ])
  })

  it("derives snapshot skip reasons from account state and provider availability", () => {
    resolveProviderForTest.mockReturnValue({
      getReadiness: vi.fn(() => ({ ready: true })),
    })

    expect(
      (buildAccountSnapshot as any)(
        {
          id: "base",
          disabled: false,
          site_type: "new-api",
          site_name: "Base",
          account_info: { username: "user" },
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        },
        "Base",
      ),
    ).toMatchObject({
      accountId: "base",
      skipReason: undefined,
      providerAvailable: true,
    })

    resolveProviderForTest.mockReturnValueOnce(null)

    expect(
      (buildAccountSnapshot as any)(
        {
          id: "no-provider",
          disabled: false,
          site_type: "new-api",
          site_name: "No Provider",
          account_info: { username: "user" },
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        },
        "No Provider",
      ),
    ).toMatchObject({
      accountId: "no-provider",
      skipReason: "no_provider",
      providerAvailable: false,
    })

    expect(
      (buildAccountSnapshot as any)(
        {
          id: "manual",
          disabled: false,
          site_type: "new-api",
          site_name: "Manual",
          account_info: { username: "user" },
          checkIn: noSelectedCheckIn(),
        },
        "Manual",
      ),
    ).toMatchObject({
      accountId: "manual",
      skipReason: "no_selected_method",
    })

    expect(
      (buildAccountSnapshot as any)(
        {
          id: "unsupported-site-type",
          disabled: false,
          site_type: SITE_TYPES.AIHUBMIX,
          site_name: "Unsupported Site Type",
          account_info: { username: "user" },
          checkIn: noSelectedCheckIn(),
        },
        "Unsupported Site Type",
      ),
    ).toMatchObject({
      accountId: "unsupported-site-type",
      skipReason: "no_provider",
    })

    resolveProviderForTest.mockReturnValueOnce({
      getReadiness: vi.fn(() => ({
        ready: false,
        reason: "account_data_missing",
      })),
    })

    expect(
      (buildAccountSnapshot as any)(
        {
          id: "provider-not-ready",
          disabled: false,
          site_type: "new-api",
          site_name: "Provider Not Ready",
          account_info: { username: "user" },
          checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
        },
        "Provider Not Ready",
      ),
    ).toMatchObject({
      accountId: "provider-not-ready",
      skipReason: "account_data_missing",
      providerAvailable: false,
    })

    expect(
      (buildAccountSnapshot as any)(
        {
          id: "auto-disabled",
          disabled: false,
          site_type: "new-api",
          site_name: "Auto Disabled",
          account_info: { username: "user" },
          checkIn: runnableCheckIn(false, SITE_TYPES.NEW_API),
        },
        "Auto Disabled",
      ),
    ).toMatchObject({
      accountId: "auto-disabled",
      skipReason: "auto_checkin_disabled",
    })
  })

  it.each([
    {
      domainReason: "already_checked",
      snapshotReason: "already_checked_today",
    },
    {
      domainReason: "method_disabled",
      snapshotReason: "method_disabled",
    },
  ])(
    "preserves $domainReason instead of reporting provider readiness",
    ({ domainReason, snapshotReason }) => {
      mockedMethods.inspectSelectedCheckInCompatibility.mockReturnValueOnce({
        state: {
          selectionState: {
            mode: "automatic",
            status: "selected",
            methodId: "new-api:daily-checkin",
          },
          executionEligibility: {
            eligible: false,
            skipReason: domainReason,
          },
        },
        providerAvailable: false,
      })

      expect(
        (buildAccountSnapshot as any)(
          {
            id: domainReason,
            disabled: false,
            site_type: "new-api",
            site_name: domainReason,
            account_info: { username: "user" },
            checkIn: runnableCheckIn(true, SITE_TYPES.NEW_API),
          },
          domainReason,
        ),
      ).toMatchObject({
        skipReason: snapshotReason,
        providerAvailable: false,
      })
    },
  )

  it("recalculates summaries while preserving the previous eligible total when provided", () => {
    expect(
      (recalculateSummaryFromResults as any)(
        {
          a: { status: "success" },
          b: { status: "already_checked" },
          c: { status: "failed" },
          d: { status: "skipped" },
        },
        {
          totalEligible: 7,
        },
      ),
    ).toEqual({
      totalEligible: 7,
      executed: 3,
      successCount: 2,
      alreadyCheckedCount: 1,
      failedCount: 1,
      skippedCount: 1,
      needsRetry: true,
    })
  })
})
