import type { TFunction } from "i18next"
import { describe, expect, it } from "vitest"

import {
  filterAutoCheckinSnapshots,
  getAutoCheckinSnapshotReadinessCategory,
  getAutoCheckinSnapshotStatus,
  getAutoCheckinSnapshotStatusReason,
  SNAPSHOT_READINESS_FILTER,
  SNAPSHOT_STATUS_FILTER,
} from "~/features/AutoCheckin/readiness/snapshotFilters"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinAccountSnapshot,
} from "~/types/autoCheckin"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const snapshot = (
  overrides: Partial<AutoCheckinAccountSnapshot> = {},
): AutoCheckinAccountSnapshot => ({
  accountId: "account",
  accountName: "Account",
  siteType: "new-api",
  detectionEnabled: true,
  autoCheckinEnabled: true,
  providerAvailable: true,
  ...overrides,
})

describe("auto-checkin snapshot readiness categories", () => {
  it("shows the daily login remedy until a current skip supersedes it", () => {
    const latest = snapshot({
      lastResult: {
        accountId: "account",
        accountName: "Account",
        status: "failed",
        reasonCode: "authentication_required",
        messageKey: "autoCheckin:providerFallback.dailyLoginRequired",
        timestamp: 1,
      },
    })
    const t = ((key: string) => key) as TFunction
    expect(getAutoCheckinSnapshotStatusReason(latest, t)).toBe(
      "autoCheckin:providerFallback.dailyLoginRequired",
    )
    expect(
      getAutoCheckinSnapshotStatusReason(
        {
          ...latest,
          skipReason: "auto_checkin_disabled",
        },
        t,
      ),
    ).toBe("autoCheckin:skipReasons.auto_checkin_disabled")
  })

  it.each(["missed", "completed"] as const)(
    "searches for the displayed %s explanation only while it applies",
    (campaignEnd) => {
      const ended = snapshot({ skipReason: "method_disabled", campaignEnd })
      const unavailable = snapshot({
        skipReason: "account_unavailable",
        campaignEnd,
      })
      const t = ((key: string) =>
        key === `autoCheckin:methods.wuxiankeneng.${campaignEnd}`
          ? "Campaign ended"
          : key) as TFunction
      expect(
        filterAutoCheckinSnapshots(
          [ended, unavailable],
          SNAPSHOT_READINESS_FILTER.ALL,
          SNAPSHOT_STATUS_FILTER.ALL,
          "campaign ended",
          t,
        ),
      ).toEqual([ended])
    },
  )

  it("shows a campaign end only while it explains the current skip", () => {
    const ended = snapshot({
      skipReason: "method_disabled",
      campaignEnd: "missed",
    })
    const t = ((key: string) => key) as TFunction
    expect(getAutoCheckinSnapshotStatusReason(ended, t)).toBe(
      "autoCheckin:methods.wuxiankeneng.missed",
    )
    expect(
      getAutoCheckinSnapshotStatusReason(
        { ...ended, skipReason: "account_unavailable" },
        t,
      ),
    ).toBe("autoCheckin:skipReasons.account_unavailable")
  })

  it.each([
    [undefined, SNAPSHOT_READINESS_FILTER.READY],
    ["no_selected_method", SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED],
    ["credentials_missing", SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED],
    ["auto_checkin_disabled", SNAPSHOT_READINESS_FILTER.DISABLED],
    ["account_disabled", SNAPSHOT_READINESS_FILTER.DISABLED],
    [
      AUTO_CHECKIN_SKIP_REASON.DAILY_BALANCE_FULL,
      SNAPSHOT_READINESS_FILTER.TEMPORARILY_UNAVAILABLE,
    ],
    ["method_disabled", SNAPSHOT_READINESS_FILTER.DISABLED],
    ["no_provider", SNAPSHOT_READINESS_FILTER.UNSUPPORTED],
    // A missing account record or credentials, and a platform failure with its
    // own user-facing remedy, are setup work rather than a transient wait.
    ["account_unavailable", SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED],
    ["execution_context_invalid", SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED],
    ["login_provider_required", SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED],
    ["manual_verification_required", SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED],
    ["network_error", SNAPSHOT_READINESS_FILTER.TEMPORARILY_UNAVAILABLE],
    ["source_unavailable", SNAPSHOT_READINESS_FILTER.TEMPORARILY_UNAVAILABLE],
    ["account_data_missing", SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED],
    ["authentication_required", SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED],
    ["already_checked_today", SNAPSHOT_READINESS_FILTER.READY],
  ] as const)("maps %s to %s", (skipReason, expected) => {
    expect(
      getAutoCheckinSnapshotReadinessCategory(
        snapshot(skipReason ? { skipReason } : {}),
      ),
    ).toBe(expected)
  })

  it("includes a rechecked account in Ready while preserving its last full-balance skip", () => {
    const rechecked = snapshot({
      lastResult: {
        accountId: "account",
        accountName: "Account",
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.DAILY_BALANCE_FULL,
        timestamp: 1,
      },
    })
    expect(
      filterAutoCheckinSnapshots(
        [rechecked],
        SNAPSHOT_READINESS_FILTER.READY,
        SNAPSHOT_STATUS_FILTER.SKIPPED,
        "",
        ((key: string) => key) as TFunction,
      ),
    ).toEqual([rechecked])
  })

  it("uses the latest classified result when readiness had no initial skip reason", () => {
    expect(
      getAutoCheckinSnapshotReadinessCategory(
        snapshot({
          lastResult: {
            accountId: "account",
            accountName: "Account",
            status: "failed",
            reasonCode: "network_error",
            timestamp: 1,
          },
        }),
      ),
    ).toBe(SNAPSHOT_READINESS_FILTER.TEMPORARILY_UNAVAILABLE)
  })

  it("prefers the current skip reason over an older result reason", () => {
    expect(
      getAutoCheckinSnapshotReadinessCategory(
        snapshot({
          skipReason: "auto_checkin_disabled",
          lastResult: {
            accountId: "account",
            accountName: "Account",
            status: "failed",
            reasonCode: "network_error",
            timestamp: 1,
          },
        }),
      ),
    ).toBe(SNAPSHOT_READINESS_FILTER.DISABLED)
  })

  it("falls back to the execution toggle when no reason was recorded", () => {
    expect(
      getAutoCheckinSnapshotReadinessCategory(
        snapshot({ autoCheckinEnabled: false }),
      ),
    ).toBe(SNAPSHOT_READINESS_FILTER.DISABLED)
  })

  it("maps a skipped execution result to the skipped status filter", () => {
    expect(
      getAutoCheckinSnapshotStatus(
        snapshot({
          lastResult: {
            accountId: "account",
            accountName: "Account",
            status: "skipped",
            timestamp: 1,
          },
        }),
      ),
    ).toBe(SNAPSHOT_STATUS_FILTER.SKIPPED)
  })

  it("applies readiness and status filters before sorting matching rows", () => {
    const matchingRows = [
      snapshot({
        accountId: "zulu",
        accountName: "Zulu",
        skipReason: "network_error",
      }),
      snapshot({
        accountId: "alpha",
        accountName: "Alpha",
        skipReason: "timeout",
      }),
    ]
    const nonMatchingRow = snapshot({
      accountId: "ready",
      accountName: "Ready",
    })

    expect(
      filterAutoCheckinSnapshots(
        [atIndex(matchingRows, 0), nonMatchingRow, atIndex(matchingRows, 1)],
        SNAPSHOT_READINESS_FILTER.TEMPORARILY_UNAVAILABLE,
        SNAPSHOT_STATUS_FILTER.SKIPPED,
        "",
        ((key: string) => key) as TFunction,
      ).map(({ accountId }) => accountId),
    ).toEqual(["alpha", "zulu"])
  })
})
