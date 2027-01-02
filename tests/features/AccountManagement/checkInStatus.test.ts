import { afterEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_CHECK_IN_AUTOMATION_KINDS,
  CHECK_IN_CONFIGURATION_ACTIONS,
  getAccountCheckInAutomationState,
  getSiteCheckInDisplayState,
  isSelectedCheckInStatusCurrent,
  SITE_CHECK_IN_DISPLAY_KINDS,
} from "~/features/AccountManagement/checkInStatus"
import {
  ACCOUNT_CHECK_IN_FILTER_VALUES,
  getAccountCheckInFilterValue,
} from "~/features/AccountManagement/components/AccountList/filtering/checkInFilter"
import {
  getCheckInRestrictionShortReason,
  isExplicitCheckInRestrictionMessage,
} from "~/features/CheckIn/disabledMethodMessage"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import {
  getCheckInStatusForDisplay,
  mergeCheckInDiscoveryResults,
} from "~/services/checkin/autoCheckin/domain"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const account = () =>
  buildDisplaySiteData({
    siteType: SITE_TYPES.NEW_API,
    checkIn: createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: false,
      automaticExecutionEnabled: true,
    }),
  })
describe("unified check-in presentation", () => {
  afterEach(() => vi.useRealTimers())
  const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
  function rewardAccount(observedAt = Date.now()) {
    const site = account()
    site.baseUrl = "https://infistar.cc"
    const evidence = { source: "probe", observedAt } as const
    site.checkIn.selection = { mode: "manual", methodId }
    site.checkIn.methodKnowledge.methods[methodId] = {
      detection: { outcome: "matched", evidence },
      status: {
        outcome: "known",
        availability: "disabled",
        availabilityMessage: {
          messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
        },
        today: "not_checked",
        evidence,
      },
    }
    return site
  }
  function claimableAccount(observedAt = Date.now()) {
    const site = rewardAccount(observedAt)
    const status = site.checkIn.methodKnowledge.methods[methodId]!.status
    if (status?.outcome !== "known") throw new Error("Missing reward status")
    status.availability = "enabled"
    delete status.availabilityMessage
    return site
  }
  it("keeps a claimable reward in Not checked in and lets automation claim it", () => {
    const site = claimableAccount()
    expect(getAccountCheckInFilterValue(site)).toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.NotCheckedIn,
    )
    expect(getSiteCheckInDisplayState(site)).toMatchObject({
      kind: SITE_CHECK_IN_DISPLAY_KINDS.Current,
      checkedIn: false,
    })
    site.checkIn.automaticExecutionEnabled = true
    expect(getAccountCheckInAutomationState(site, true).kind).toBe(
      ACCOUNT_CHECK_IN_AUTOMATION_KINDS.Enabled,
    )
    expect(getAccountCheckInAutomationState(site, false).kind).toBe(
      ACCOUNT_CHECK_IN_AUTOMATION_KINDS.GloballyDisabled,
    )
    site.checkIn.automaticExecutionEnabled = false
    expect(getAccountCheckInAutomationState(site, true).kind).toBe(
      ACCOUNT_CHECK_IN_AUTOMATION_KINDS.Disabled,
    )
    site.disabled = true
    expect(getAccountCheckInAutomationState(site, false).kind).toBe(
      ACCOUNT_CHECK_IN_AUTOMATION_KINDS.AccountDisabled,
    )
  })
  it("does not reuse undated legacy eligibility after a failed recheck", () => {
    const { checkIn } = rewardAccount()
    const knowledge = checkIn.methodKnowledge.methods[methodId]!
    if (
      knowledge.status?.outcome !== "known" ||
      knowledge.detection.outcome !== "matched"
    )
      throw new Error("Missing reward observation")
    knowledge.status.evidence = { source: "legacy_migration" }
    knowledge.detection.lastUnknownAttempt = {
      reason: "timeout",
      attemptedAt: Date.now(),
    }
    expect(getCheckInStatusForDisplay(checkIn, methodId)).toMatchObject({
      outcome: "unknown",
      reason: "timeout",
      lastKnown: knowledge.status,
    })
    knowledge.detection = {
      outcome: "unsupported",
      evidence: { source: "probe", observedAt: Date.now() },
    }
    expect(getCheckInStatusForDisplay(checkIn, methodId)).toEqual(
      knowledge.status,
    )
  })

  it("keeps a saved read-only restriction as Not checked in until revalidated", () => {
    const site = rewardAccount()
    expect(getAccountCheckInFilterValue(site)).toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.NotCheckedIn,
    )
    expect(getSiteCheckInDisplayState(site)).toMatchObject({
      kind: SITE_CHECK_IN_DISPLAY_KINDS.Current,
      checkedIn: false,
    })
    expect(getAccountCheckInAutomationState(site, true)).toMatchObject({
      kind: ACCOUNT_CHECK_IN_AUTOMATION_KINDS.Blocked,
      reason: "method_disabled",
    })
  })
  it("classifies explicit Hanhegufei eligibility reasons as restricted and exposes their confirmation time", () => {
    const site = account()
    const observedAt = Date.now()
    const methodId = AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn
    site.siteType = SITE_TYPES.SUB2API
    site.checkIn = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.SUB2API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    site.checkIn.selection = { mode: "manual", methodId }
    site.checkIn.methodKnowledge.methods[methodId] = {
      detection: {
        outcome: "matched",
        evidence: { source: "probe", observedAt },
      },
      status: {
        outcome: "known",
        availability: "disabled",
        availabilityMessage: {
          messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible,
        },
        today: "not_checked",
        evidence: { source: "probe", observedAt },
      },
    }

    expect(getAccountCheckInFilterValue(site)).toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.RewardUnavailable,
    )
    expect(getSiteCheckInDisplayState(site)).toMatchObject({
      kind: SITE_CHECK_IN_DISPLAY_KINDS.RewardUnavailable,
      observedAt,
      message: {
        messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible,
      },
    })
  })
  it.each([
    [
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.MonthlyRechargeRequired,
      "account:filter.checkIn.reason.monthlyRechargeRequired",
    ],
    [
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
      "account:filter.checkIn.reason.rewardRestricted",
    ],
    [
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarExhausted,
      "account:filter.checkIn.reason.rewardPoolEmpty",
    ],
    [
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired,
      "account:filter.checkIn.reason.paymentRequired",
    ],
    [
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiHold,
      "account:filter.checkIn.reason.accountOnHold",
    ],
    [
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiMigration,
      "account:filter.checkIn.reason.migrationPending",
    ],
    [
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible,
      "account:filter.checkIn.reason.accountIneligible",
    ],
  ] as const)(
    "recognizes the explicit restriction reason %s and its compact label",
    (messageKey, labelKey) => {
      const message = { messageKey }
      const translate = ((key: string) => key) as Parameters<
        typeof getCheckInRestrictionShortReason
      >[0]
      expect(isExplicitCheckInRestrictionMessage(message)).toBe(true)
      expect(getCheckInRestrictionShortReason(translate, message)).toBe(
        labelKey,
      )
    },
  )
  it("leaves an unknown structured restriction without a compact label", () => {
    const translate = ((key: string) => key) as Parameters<
      typeof getCheckInRestrictionShortReason
    >[0]
    expect(
      getCheckInRestrictionShortReason(translate, {
        messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarChecked,
      }),
    ).toBeUndefined()
  })
  it("keeps an unknown disabled reason in the site-disabled bucket", () => {
    const site = account()
    const method = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    const observedAt = Date.now()
    site.checkIn = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    site.checkIn.methodKnowledge.methods[method]!.status = {
      outcome: "known",
      availability: "disabled",
      availabilityMessage: "The site returned an unfamiliar restriction.",
      evidence: { source: "probe", observedAt },
    }

    expect(getAccountCheckInFilterValue(site)).toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.SiteDisabled,
    )
  })
  it("does not turn closed automation or an account switch into a site restriction", () => {
    const automationOff = account()
    automationOff.checkIn.automaticExecutionEnabled = false
    expect(getAccountCheckInFilterValue(automationOff)).not.toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.RewardUnavailable,
    )

    const disabledAccount = account()
    disabledAccount.disabled = true
    expect(getAccountCheckInFilterValue(disabledAccount)).not.toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.RewardUnavailable,
    )
  })
  it.each(["blocked", "paymentRequired", "exhausted"] as const)(
    "separates %s from site disablement and expires the reason",
    (reason) => {
      const site = rewardAccount()
      const status = site.checkIn.methodKnowledge.methods[methodId]!.status
      if (status?.outcome !== "known") throw new Error("Missing reward status")
      status.availabilityMessage = {
        messageKey: `autoCheckin:methods.infistar.${reason}`,
      }
      if (reason === "paymentRequired") delete status.today
      expect(getAccountCheckInFilterValue(site)).toBe(
        ACCOUNT_CHECK_IN_FILTER_VALUES.RewardUnavailable,
      )
      status.evidence = { source: "probe", observedAt: 1 }
      expect(getAccountCheckInFilterValue(site)).toBe(
        ACCOUNT_CHECK_IN_FILTER_VALUES.Outdated,
      )
      expect(getSiteCheckInDisplayState(site)).not.toHaveProperty("message")
    },
  )
  it("keeps the match but stops offering a reward until newer readback succeeds", () => {
    const now = Date.now()
    const site = rewardAccount(now - 10)
    site.checkIn = mergeCheckInDiscoveryResults({
      config: site.checkIn,
      candidateMethodIds: [methodId],
      completedAt: now,
      detections: {
        [methodId]: {
          outcome: "unknown",
          reason: "invalid_response",
          attemptedAt: now - 5,
        },
      },
    })
    expect(site.checkIn.selection).toEqual({ mode: "manual", methodId })
    expect(isSelectedCheckInStatusCurrent(site)).toBe(false)
    expect(getAccountCheckInFilterValue(site)).toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.QueryFailed,
    )
    const status = site.checkIn.methodKnowledge.methods[methodId]!.status
    if (status?.outcome !== "known") throw new Error("Missing retained status")
    status.evidence = { source: "probe", observedAt: now }
    expect(getAccountCheckInFilterValue(site)).toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.NotCheckedIn,
    )
  })
  it("offers NofxOne's manual task page without claiming execution or readback", () => {
    const site = account()
    site.siteType = SITE_TYPES.NOFXONE
    site.checkIn.automaticExecutionEnabled = false
    expect(getSiteCheckInDisplayState(site)).toEqual({
      kind: SITE_CHECK_IN_DISPLAY_KINDS.ManualOnly,
    })
    expect(getAccountCheckInFilterValue(site)).toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.ManualOnly,
    )
    expect(getAccountCheckInAutomationState(site, false)).toEqual({
      kind: ACCOUNT_CHECK_IN_AUTOMATION_KINDS.ManualOnly,
    })
    expect(getAccountCheckInAutomationState(site, true)).toEqual({
      kind: ACCOUNT_CHECK_IN_AUTOMATION_KINDS.ManualOnly,
    })
  })
  it("keeps an external check-in todo visible when the built-in method is restricted", () => {
    const site = rewardAccount()
    const status = site.checkIn.methodKnowledge.methods[methodId]!.status
    if (status?.outcome !== "known") throw new Error("Missing reward status")
    status.availabilityMessage = {
      messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
    }
    site.checkIn.customCheckIn = {
      url: "https://example.invalid/check-in",
      isCheckedInToday: false,
    }

    expect(getSiteCheckInDisplayState(site)).toMatchObject({
      kind: SITE_CHECK_IN_DISPLAY_KINDS.RewardUnavailable,
    })
    expect(getAccountCheckInFilterValue(site)).toBe(
      ACCOUNT_CHECK_IN_FILTER_VALUES.NotCheckedIn,
    )
  })
  it("exposes missing configuration when automation was requested without a usable method", () => {
    expect(getSiteCheckInDisplayState(account())).toMatchObject({
      kind: SITE_CHECK_IN_DISPLAY_KINDS.Configuration,
      action: CHECK_IN_CONFIGURATION_ACTIONS.Configure,
    })
    const disabled = account()
    disabled.checkIn.automaticExecutionEnabled = false
    expect(getSiteCheckInDisplayState(disabled)).toBeNull()
  })
  it("uses a migrated day key when no observation timestamp was preserved", () => {
    const current = account()
    current.checkIn = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: false,
    })
    current.checkIn.methodKnowledge.methods[
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    ]!.status = {
      outcome: "known",
      today: "checked",
      evidence: {
        source: "legacy_migration",
        legacyDayKey: getDayKeyFromUnixSeconds(Math.floor(Date.now() / 1000)),
      },
    }
    expect(getSiteCheckInDisplayState(current)).toMatchObject({
      kind: "current",
      checkedIn: true,
    })
    current.checkIn.methodKnowledge.methods[
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    ]!.status = {
      outcome: "known",
      today: "checked",
      evidence: { source: "probe", observedAt: NaN },
    }
    expect(getSiteCheckInDisplayState(current)).toMatchObject({
      kind: "outdated",
    })
  })
  it("offers manual action after an unreadable method query fails", () => {
    const current = account()
    current.siteType = SITE_TYPES.ANYROUTER
    current.checkIn = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.ANYROUTER,
      supported: true,
      automaticExecutionEnabled: false,
    })
    current.checkIn.methodKnowledge.methods[
      AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn
    ]!.status = { outcome: "unknown", reason: "network", attemptedAt: 1 }
    expect(getSiteCheckInDisplayState(current)).toEqual({
      kind: SITE_CHECK_IN_DISPLAY_KINDS.Manual,
    })
  })
  it("reports effective automation state without treating a saved switch as active", () => {
    expect(getAccountCheckInAutomationState(account(), false)).toEqual({
      kind: ACCOUNT_CHECK_IN_AUTOMATION_KINDS.GloballyDisabled,
    })
    expect(
      getAccountCheckInAutomationState({ ...account(), disabled: true }, true),
    ).toEqual({ kind: ACCOUNT_CHECK_IN_AUTOMATION_KINDS.AccountDisabled })
    expect(getAccountCheckInAutomationState(account(), true)).toMatchObject({
      kind: ACCOUNT_CHECK_IN_AUTOMATION_KINDS.Blocked,
    })
  })

  it.each(["probe", "execution"] as const)(
    "expires ChatflowsAI %s status at noon rather than midnight",
    (source) => {
      vi.useFakeTimers()
      const current = account()
      current.siteType = SITE_TYPES.SUB2API
      const methodId = AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn
      current.checkIn = {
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
      }
      vi.setSystemTime(new Date("2026-11-24T04:01:00Z"))
      expect(isSelectedCheckInStatusCurrent(current)).toBe(false)
      expect(getSiteCheckInDisplayState(current)).toMatchObject({
        kind: "outdated",
      })
      current.checkIn.methodKnowledge.methods[methodId]!.status = {
        outcome: "known",
        availability: "enabled",
        today: "checked",
        evidence: {
          source,
          observedAt: Date.parse("2026-11-24T15:59:00Z"),
        },
      }
      vi.setSystemTime(new Date("2026-11-24T16:01:00Z"))
      expect(isSelectedCheckInStatusCurrent(current)).toBe(true)
      expect(getSiteCheckInDisplayState(current)).toMatchObject({
        kind: "current",
        checkedIn: true,
      })
    },
  )

  it("keeps the local-midnight rule for existing methods", () => {
    vi.useFakeTimers()
    const current = account()
    const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    current.checkIn = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: false,
    })
    current.checkIn.methodKnowledge.methods[methodId]!.status = {
      outcome: "known",
      today: "checked",
      evidence: {
        source: "probe",
        observedAt: new Date(2026, 10, 24, 11, 59).getTime(),
      },
    }
    vi.setSystemTime(new Date(2026, 10, 24, 12, 1))
    expect(getSiteCheckInDisplayState(current)).toMatchObject({
      kind: "current",
    })
    vi.setSystemTime(new Date(2026, 10, 25, 0, 1))
    expect(getSiteCheckInDisplayState(current)).toMatchObject({
      kind: "outdated",
    })
  })
})
