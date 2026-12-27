import { describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { refreshAutoCheckinAccountSnapshots } from "~/services/checkin/autoCheckin/accountSnapshot"
import { AuthTypeEnum } from "~/types"
import type { AutoCheckinAccountSnapshot } from "~/types/autoCheckin"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import {
  buildCheckInConfig,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"

describe("current check-in readiness", () => {
  const account = buildSiteAccount({
    site_type: SITE_TYPES.NEW_API,
    checkIn: buildCheckInConfig({
      automaticExecutionEnabled: true,
      selection: {
        mode: "manual",
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      },
      methodKnowledge: {
        methods: {
          [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 1 },
            },
          },
        },
      },
    }),
  })
  const old: AutoCheckinAccountSnapshot = {
    accountId: account.id,
    accountName: "Old name",
    siteType: SITE_TYPES.NEW_API,
    detectionEnabled: false,
    autoCheckinEnabled: true,
    providerAvailable: false,
    skipReason: "no_selected_method",
    lastResult: {
      accountId: account.id,
      accountName: "Old name",
      status: "skipped",
      timestamp: 1,
      reasonCode: "no_selected_method",
    },
  }
  it("refreshes readiness after selecting a method without rewriting execution history", () => {
    const [updated] = refreshAutoCheckinAccountSnapshots([old], [account])
    expect(updated?.detectionEnabled).toBe(true)
    expect(updated?.providerAvailable).toBe(true)
    expect(updated?.skipReason).toBeUndefined()
    expect(updated?.lastResult).toEqual(old.lastResult)
    expect(old.detectionEnabled).toBe(false)
  })
  it.each([
    { accessToken: "test-token", providerAvailable: true },
    { accessToken: "", providerAvailable: false },
  ])(
    "keeps checked-today eligibility separate from credential readiness ($providerAvailable)",
    ({ accessToken, providerAvailable }) => {
      const checked = structuredClone(account)
      checked.authType = AuthTypeEnum.AccessToken
      checked.account_info.access_token = accessToken
      checked.checkIn.selection = {
        mode: "automatic",
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      }
      checked.checkIn.methodKnowledge.methods[
        AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      ]!.status = {
        outcome: "known",
        availability: "enabled",
        today: "checked",
        evidence: { source: "probe", observedAt: Date.now() },
      }

      const [snapshot] = refreshAutoCheckinAccountSnapshots([old], [checked])

      expect(snapshot).toMatchObject({
        detectionEnabled: true,
        providerAvailable,
        isCheckedInToday: true,
        skipReason: "already_checked_today",
        lastResult: old.lastResult,
      })
    },
  )
  it("shows the latest disabled intent while keeping deleted-account history", () => {
    const [updated] = refreshAutoCheckinAccountSnapshots(
      [old],
      [
        {
          ...account,
          checkIn: { ...account.checkIn, automaticExecutionEnabled: false },
        },
      ],
    )
    expect(updated?.autoCheckinEnabled).toBe(false)
    expect(updated?.skipReason).toBe("auto_checkin_disabled")
    expect(refreshAutoCheckinAccountSnapshots([old], [])).toEqual([old])
  })

  it("does not present a historical reward as current when the account is unavailable", () => {
    const snapshot = {
      ...old,
      skipReason: "method_disabled",
      disabledMethodId: AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn,
      skipMessage: { messageKey: "autoCheckin:methods.infistar.manual" },
      isCheckedInToday: false,
    } as const
    const [current] = refreshAutoCheckinAccountSnapshots([snapshot], [])
    expect(current?.skipMessage).toBeUndefined()
    expect(current?.isCheckedInToday).toBeUndefined()
    expect(current?.lastResult).toEqual(old.lastResult)
    expect(snapshot.skipMessage).toBeDefined()
  })

  it.each(["probe", "execution"] as const)(
    "lets the batch reconsider ChatflowsAI after its cached %s period ends",
    (source) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn
      const checked = structuredClone(account)
      checked.site_type = SITE_TYPES.SUB2API
      checked.authType = AuthTypeEnum.AccessToken
      checked.account_info.id = "42"
      checked.account_info.access_token = "example-token"
      checked.checkIn = buildCheckInConfig({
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
                  source,
                  observedAt: Date.parse("2026-11-24T03:59:00Z"),
                },
              },
            },
          },
        },
      })
      const clock = vi
        .spyOn(Date, "now")
        .mockReturnValue(Date.parse("2026-11-24T03:59:30Z"))
      try {
        expect(
          refreshAutoCheckinAccountSnapshots([old], [checked])[0],
        ).toMatchObject({
          providerAvailable: true,
          skipReason: "already_checked_today",
          isCheckedInToday: true,
        })
        clock.mockReturnValue(Date.parse("2026-11-24T04:01:00Z"))
        const refreshed = refreshAutoCheckinAccountSnapshots(
          [old],
          [checked],
        )[0]
        expect(refreshed?.providerAvailable).toBe(true)
        expect(refreshed?.skipReason).toBeUndefined()
        expect(refreshed?.isCheckedInToday).toBeUndefined()
      } finally {
        clock.mockRestore()
      }
    },
  )
  it.each(["checked", "exhausted", "blocked", "paymentRequired"] as const)(
    "shows only current %s reward evidence and preserves the run",
    (reason) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
      const site = structuredClone(account)
      site.site_url = "https://infistar.cc"
      const observedAt = Date.parse("2026-12-31T15:59:59Z")
      const evidence = { source: "probe", observedAt } as const
      const message = {
        messageKey: `autoCheckin:methods.infistar.${reason}`,
      } as const
      site.checkIn.selection = { mode: "manual", methodId }
      site.checkIn.methodKnowledge.methods[methodId] = {
        detection: { outcome: "matched", evidence },
        status: {
          outcome: "known",
          availability: "disabled",
          availabilityMessage: message,
          evidence,
          today:
            reason === "paymentRequired"
              ? undefined
              : reason === "checked"
                ? "checked"
                : "not_checked",
        },
      }
      const method = site.checkIn.methodKnowledge.methods[methodId]!
      const history = {
        ...old,
        lastResult: {
          ...old.lastResult!,
          methodId,
          messageKey: message.messageKey,
          reasonCode: "method_disabled" as const,
        },
      }
      const current = (global = true) =>
        refreshAutoCheckinAccountSnapshots([history], [site], {}, global)[0]!
      const expectUnconfirmed = (
        skipReason: string | null = "method_disabled",
      ) => {
        const snapshot = current()
        // A newer failed read hides the previous reward evidence from
        // readiness; the next run re-reads it before claiming.
        expect(snapshot.skipReason).toBe(skipReason ?? undefined)
        expect(snapshot.skipMessage).toBeUndefined()
        expect(snapshot.isCheckedInToday).toBeUndefined()
        expect(snapshot.lastResult).toEqual(history.lastResult)
      }
      const clock = vi.spyOn(Date, "now").mockReturnValue(observedAt + 999)
      try {
        expect(current().skipReason).toBe("method_disabled")
        expect(current().skipMessage).toEqual(message)
        method.detection = {
          outcome: "matched",
          evidence,
          lastUnknownAttempt: { attemptedAt: observedAt, reason: "timeout" },
        }
        expectUnconfirmed()
        expect(current(false).isCheckedInToday).toBeUndefined()
        if (method.status?.outcome !== "known")
          throw new Error("Missing reward")
        method.status.evidence = { source: "probe", observedAt: observedAt + 1 }
        expect(current().skipReason).toBe("method_disabled")
        expect(current().skipMessage).toEqual(message)
        clock.mockReturnValue(observedAt + 1000)
        expectUnconfirmed()
        expect(current(false).skipReason).toBe("auto_checkin_disabled")
        method.status = {
          outcome: "unknown",
          reason: "timeout",
          attemptedAt: observedAt + 1000,
          lastKnown: method.status,
        }
        expectUnconfirmed(null)
        site.checkIn.automaticExecutionEnabled = false
        expect(current().skipReason).toBe("auto_checkin_disabled")
      } finally {
        clock.mockRestore()
      }
    },
  )

  it("shows a claimable reward as ready and expires its evidence with the site day", () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
    const site = structuredClone(account)
    site.site_url = "https://infistar.cc"
    const observedAt = Date.parse("2026-12-31T15:59:59Z")
    const evidence = { source: "probe", observedAt } as const
    site.checkIn.selection = { mode: "automatic", methodId }
    site.checkIn.methodKnowledge.methods[methodId] = {
      detection: { outcome: "matched", evidence },
      status: {
        outcome: "known",
        availability: "enabled",
        availabilityMessage: {
          messageKey: "autoCheckin:methods.infistar.manual",
        },
        evidence,
        today: "not_checked",
      },
    }
    const current = () => {
      const [snapshot] = refreshAutoCheckinAccountSnapshots(
        [{ ...old }],
        [site],
        {},
        true,
      )
      return snapshot!
    }
    const clock = vi.spyOn(Date, "now").mockReturnValue(observedAt + 999)
    try {
      const fresh = current()
      expect(fresh.skipReason).toBeUndefined()
      expect(fresh.skipMessage).toBeUndefined()
      expect(fresh.isCheckedInToday).toBe(false)
      site.checkIn.methodKnowledge.methods[methodId]!.detection = {
        outcome: "matched",
        evidence,
        lastUnknownAttempt: { attemptedAt: observedAt + 1, reason: "timeout" },
      }
      const failed = current()
      expect(failed.skipReason).toBeUndefined()
      expect(failed.isCheckedInToday).toBeUndefined()
      clock.mockReturnValue(observedAt + 1000)
      const expired = current()
      expect(expired.skipReason).toBeUndefined()
      expect(expired.isCheckedInToday).toBeUndefined()
    } finally {
      clock.mockRestore()
    }
  })

  it("keeps readiness blocked when global automatic execution is disabled", () => {
    const [updated] = refreshAutoCheckinAccountSnapshots(
      [old],
      [account],
      {},
      false,
    )
    expect(updated?.detectionEnabled).toBe(true)
    expect(updated?.skipReason).toBe("auto_checkin_disabled")
  })

  it.each([
    CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
    CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.LegacyMigration,
  ])("projects known check-in status from %s evidence", (source) => {
    const checked = structuredClone(account)
    checked.checkIn.methodKnowledge.methods[
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    ]!.status = {
      outcome: "known",
      today: "checked",
      evidence:
        source === "probe"
          ? { source, observedAt: Date.now() }
          : { source, legacyDayKey: formatLocalDayKey() },
    }
    const [snapshot] = refreshAutoCheckinAccountSnapshots([old], [checked])
    expect(snapshot?.isCheckedInToday).toBe(true)
    expect(snapshot?.lastCheckInDate).toBe(
      source === CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.LegacyMigration
        ? formatLocalDayKey()
        : undefined,
    )
    expect(snapshot?.lastResult).toEqual(old.lastResult)
  })

  it.each([
    { source: "probe", observedAt: 1000 },
    { source: "execution", observedAt: 1000 },
    { source: "legacy_migration", legacyObservedAt: 1000 },
    { source: "legacy_migration", legacyDayKey: "1970-01-01" },
  ] as const)(
    "keeps stale $source evidence out of today's snapshot",
    (evidence) => {
      const stale = structuredClone(account)
      stale.checkIn.methodKnowledge.methods[
        AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      ]!.status = {
        outcome: "known",
        today: "checked",
        evidence,
      }
      const [snapshot] = refreshAutoCheckinAccountSnapshots([old], [stale])
      expect(snapshot?.isCheckedInToday).toBeUndefined()
      expect(snapshot?.lastResult).toEqual(old.lastResult)
    },
  )
})
