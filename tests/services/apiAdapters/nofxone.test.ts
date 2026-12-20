import { describe, expect, it } from "vitest"

import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import { getAccountBrowserIdentityCapability } from "~/services/accountSiteOnboarding/registry"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  NOFXONE_ENDPOINTS,
  parseNofxoneIdentity,
} from "~/services/apiService/nofxone"
import { AuthTypeEnum } from "~/types"

describe("NofxOne account integration", () => {
  it("registers the console as a cookie-backed account site", () => {
    expect(getAccountSiteDefinition(SITE_TYPES.NOFXONE)).toMatchObject({
      siteType: SITE_TYPES.NOFXONE,
      adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Nofxone,
      onboarding: {
        displayName: "NofxOne",
        detection: { hostnames: ["nofxone.com"] },
        routes: {
          loginPath: "/en/sign-in",
          usagePath: "/en/usage",
          adminCredentialsPath: "/en/api-keys",
          checkInPath: "/en/tasks",
          accessTokenPath: null,
          redeemPath: null,
          siteAnnouncementsPath: null,
        },
      },
    })

    const account = getSiteTypeCapabilities(SITE_TYPES.NOFXONE).account
    expect(account?.bootstrap).toBeDefined()
    expect(account?.completion).toBeDefined()
    expect(account?.data).toBeDefined()
    expect(account?.refresh).toBeDefined()
    expect(account?.keyResourceManagement).toBeDefined()
    expect(
      account?.keyResourceManagement?.operations?.({
        authType: AuthTypeEnum.Cookie,
      }),
    ).toEqual({ create: false, update: false, delete: false })
  })

  it("parses only authenticated Better Auth session identities", () => {
    expect(
      parseNofxoneIdentity({
        session: {
          id: "session-1",
          userId: "user-1",
          expiresAt: "2026-12-01T00:00:00.000Z",
        },
        user: {
          id: "user-1",
          name: "Nofx User",
          email: "user@example.com",
        },
      }),
    ).toEqual({ id: "user-1", username: "Nofx User" })

    expect(parseNofxoneIdentity(null)).toBeNull()
    expect(
      parseNofxoneIdentity({
        session: null,
        user: null,
      }),
    ).toBeNull()
    expect(
      parseNofxoneIdentity({
        session: { userId: "other-user" },
        user: { id: "user-1", email: "user@example.com" },
      }),
    ).toBeNull()
  })

  it("uses the Better Auth session endpoint for passive browser identity checks", async () => {
    const capability = getAccountBrowserIdentityCapability({
      siteType: SITE_TYPES.NOFXONE,
      origin: "https://nofxone.com",
      candidateUserIds: [],
    })
    expect(capability).toBeDefined()
    const observation = capability!.observe({
      siteType: SITE_TYPES.NOFXONE,
      origin: "https://nofxone.com",
      candidateUserIds: [],
    })
    expect(observation).toBeDefined()
    expect(observation!.verify).toBeDefined()

    const read = async ({ url }: { url: string }) => {
      expect(url).toBe(`https://nofxone.com${NOFXONE_ENDPOINTS.Identity}`)
      return {
        session: { id: "session-1", userId: "user-1" },
        user: { id: "user-1", name: "Nofx User", email: "user@example.com" },
      }
    }
    await expect(observation!.verify(read)).resolves.toBe("user-1")
  })
})
