import { describe, expect, it } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import {
  aggregateAccountListFilters,
  type AccountListFilterState,
} from "~/features/AccountManagement/components/AccountList/filtering/accountListFilters"
import {
  ACCOUNT_CHECK_IN_FILTER_OPTION_ORDER,
  ACCOUNT_CHECK_IN_FILTER_VALUES,
  getAccountCheckInFilterValue,
} from "~/features/AccountManagement/components/AccountList/filtering/checkInFilter"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { mergeCompatibilityCheckInStatus } from "~/services/checkin/autoCheckin/state"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { infistarCheckIn } from "~~/tests/test-utils/infistar"

const initialFilters: AccountListFilterState = {
  disabledFilter: null,
  siteTypeFilter: null,
  refreshStatusFilter: null,
  checkInFilter: null,
  selectedTagIds: [],
}

function disabledStatusAccount(id: string) {
  const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
  const observedAt = Date.now()
  const checkIn = createCompatibilityCheckInConfig({
    siteType: SITE_TYPES.NEW_API,
    supported: true,
    automaticExecutionEnabled: true,
  })
  checkIn.methodKnowledge.methods[methodId]!.status = {
    outcome: "known",
    availability: "disabled",
    evidence: { source: "probe", observedAt },
  }
  return buildDisplaySiteData({ id, siteType: SITE_TYPES.NEW_API, checkIn })
}

function hanhegufeiRestrictedAccount() {
  const methodId = AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn
  const observedAt = Date.now()
  const checkIn = createCompatibilityCheckInConfig({
    siteType: SITE_TYPES.SUB2API,
    supported: true,
    automaticExecutionEnabled: true,
  })
  checkIn.selection = { mode: "manual", methodId }
  checkIn.methodKnowledge.methods[methodId] = {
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
  return buildDisplaySiteData({
    id: "eligibility-restricted",
    siteType: SITE_TYPES.SUB2API,
    baseUrl: "https://panel.hanhegufei.online",
    checkIn,
  })
}

describe("account-list check-in restriction filters", () => {
  it("offers each check-in filter once", () => {
    expect(new Set(ACCOUNT_CHECK_IN_FILTER_OPTION_ORDER).size).toBe(
      ACCOUNT_CHECK_IN_FILTER_OPTION_ORDER.length,
    )
  })

  it("keeps a pending external check-in visible for manual-only sites", () => {
    const checkIn = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NOFXONE,
      supported: false,
      automaticExecutionEnabled: false,
    })
    checkIn.customCheckIn = {
      url: "https://example.invalid/checkin",
      isCheckedInToday: false,
    }
    expect(
      getAccountCheckInFilterValue(
        buildDisplaySiteData({ siteType: SITE_TYPES.NOFXONE, checkIn }),
      ),
    ).toBe(ACCOUNT_CHECK_IN_FILTER_VALUES.NotCheckedIn)
  })
  it("keeps filtered rows and facet counts consistent for the five-row sample", () => {
    const notChecked = buildDisplaySiteData({
      id: "not-checked",
      siteType: SITE_TYPES.NEW_API,
      checkIn: mergeCompatibilityCheckInStatus({
        config: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: true,
          automaticExecutionEnabled: true,
        }),
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        isCheckedInToday: false,
        observedAt: Date.now(),
      }),
    })
    const infistarRestricted = buildDisplaySiteData({
      id: "reward-restricted",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://infistar.cc",
      checkIn: infistarCheckIn(
        CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired,
      ),
    })
    const manualOnly = buildDisplaySiteData({
      id: "manual-only",
      siteType: SITE_TYPES.NOFXONE,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NOFXONE,
        supported: false,
        automaticExecutionEnabled: false,
      }),
    })
    const accounts = [
      notChecked,
      infistarRestricted,
      hanhegufeiRestrictedAccount(),
      manualOnly,
      disabledStatusAccount("site-disabled"),
    ]
    const results = accounts.map((account) => ({ account }))
    const aggregation = aggregateAccountListFilters(results, initialFilters)
    const expectedCounts = [
      [ACCOUNT_CHECK_IN_FILTER_VALUES.NotCheckedIn, 1],
      [ACCOUNT_CHECK_IN_FILTER_VALUES.RewardUnavailable, 2],
      [ACCOUNT_CHECK_IN_FILTER_VALUES.ManualOnly, 1],
      [ACCOUNT_CHECK_IN_FILTER_VALUES.SiteDisabled, 1],
    ] as const

    for (const [filterValue, expectedCount] of expectedCounts) {
      expect(aggregation.checkInCounts.get(filterValue)).toBe(expectedCount)
      const filtered = aggregateAccountListFilters(results, {
        ...initialFilters,
        checkInFilter: filterValue,
      })
      expect(filtered.displayedResults).toHaveLength(expectedCount)
      expect(
        filtered.displayedResults.every(
          ({ account }) =>
            getAccountCheckInFilterValue(account) === filterValue,
        ),
      ).toBe(true)
    }
    expect(aggregation.displayedResults).toHaveLength(5)
  })
})
