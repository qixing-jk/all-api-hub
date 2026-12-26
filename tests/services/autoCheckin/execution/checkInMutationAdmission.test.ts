import { describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import {
  CHECK_IN_ROUTE_OVERRIDE_SOURCES,
  withCheckInRouteOverride,
} from "~/services/checkin/autoCheckin/configuration/routeOverrides"
import { inspectCheckInMutationAdmission } from "~/services/checkin/autoCheckin/execution/checkInMutationAdmission"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { AUTO_CHECKIN_USER_CHECKIN_ENDPOINT } from "~/services/checkin/autoCheckin/providers/shared"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

describe("check-in mutation admission", () => {
  it.each([
    { path: AUTO_CHECKIN_USER_CHECKIN_ENDPOINT, eligible: true },
    { path: "/api/user/custom-checkin", eligible: false },
    {
      siteUrl: "https://ai.xmiaom.com",
      path: "/api/user/daily-reward",
      eligible: true,
    },
    {
      siteUrl: "https://ai.xmiaom.com",
      path: "/api/user/checkin",
      eligible: false,
    },
  ])(
    "compares the effective path when the saved route is $path on $siteUrl",
    async ({ path, eligible, siteUrl }) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      const registration = autoCheckinMethodRegistry.resolveById(methodId)
      if (!registration)
        throw new Error("Expected New API provider registration")
      const expectedAccount = buildSiteAccount({
        ...(siteUrl
          ? {
              site_url: siteUrl,
              cookieAuth: { sessionCookie: "session=fixture" },
            }
          : {}),
        site_type: SITE_TYPES.NEW_API,
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: true,
          automaticExecutionEnabled: true,
        }),
      })
      const account = {
        ...expectedAccount,
        checkIn: withCheckInRouteOverride(expectedAccount.checkIn, methodId, {
          path,
          source: CHECK_IN_ROUTE_OVERRIDE_SOURCES.Manual,
          observedAt: 100,
        }),
      }

      await expect(
        inspectCheckInMutationAdmission({
          expectedAccount,
          account,
          registration,
          globalAutomaticExecutionEnabled: true,
        }),
      ).resolves.toEqual(
        eligible
          ? { eligible, account }
          : { eligible, reason: "account_unavailable" },
      )
    },
  )

  it("requires a dashboard session even when the route is unchanged", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
    )
    if (!registration) throw new Error("Missing New API provider")
    const account = buildSiteAccount({
      site_url: "https://ai.xmiaom.com",
      site_type: SITE_TYPES.NEW_API,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    })
    await expect(
      inspectCheckInMutationAdmission({
        expectedAccount: account,
        account,
        registration,
        globalAutomaticExecutionEnabled: true,
      }),
    ).resolves.toEqual({ eligible: false, reason: "authentication_required" })
  })

  it("rejects a captured provider after another supported method is selected", async () => {
    const captured = "denxio:daily-checkin"
    const selected = "sub2api-pro:daily-checkin"
    const expectedAccount = buildSiteAccount({
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: "manual", methodId: captured },
        methodKnowledge: {
          methods: {
            [captured]: {
              detection: {
                outcome: "matched",
                evidence: { source: "compatibility_registration" },
              },
            },
            [selected]: {
              detection: {
                outcome: "matched",
                evidence: { source: "compatibility_registration" },
              },
            },
          },
        },
      },
    })
    const registration = autoCheckinMethodRegistry.resolveById(captured)
    if (!registration) throw new Error("Expected Denxio provider registration")
    const getReadiness = vi.fn(() => ({ ready: true as const }))
    const account: typeof expectedAccount = {
      ...expectedAccount,
      checkIn: {
        ...expectedAccount.checkIn,
        selection: { mode: "manual", methodId: selected },
      },
    }
    await expect(
      inspectCheckInMutationAdmission({
        expectedAccount,
        account,
        registration: {
          ...registration,
          provider: { ...registration.provider, getReadiness },
        },
        globalAutomaticExecutionEnabled: true,
      }),
    ).resolves.toEqual({ eligible: false, reason: "method_not_matched" })
    expect(getReadiness).not.toHaveBeenCalled()
  })
})
