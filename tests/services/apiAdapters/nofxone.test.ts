import { http, HttpResponse } from "msw"
import { describe, expect, it, onTestFinished, vi } from "vitest"

import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import { getAccountBrowserIdentityCapability } from "~/services/accountSiteOnboarding/registry"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  NOFXONE_ENDPOINTS,
  parseNofxoneIdentity,
} from "~/services/apiService/nofxone"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

import { createAccountCompletionHelpersMock } from "./checkInFixtures"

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

  it("completes a verified Cookie login without issuing a token or enabling automatic check-in", async () => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    onTestFinished(() => {
      vi.restoreAllMocks()
    })
    const url = "https://nofxone.com"
    const siteType = SITE_TYPES.NOFXONE
    const userId = "user-1"
    const email = "user@example.com"
    server.use(
      http.get(url + NOFXONE_ENDPOINTS.Identity, () =>
        HttpResponse.json({
          session: { userId },
          user: { id: userId, name: "  ", email },
        }),
      ),
    )
    const { helpers, captureRecoveryData, createInitialCheckInConfig } =
      createAccountCompletionHelpersMock(siteType, {
        automaticExecutionEnabled: false,
      })
    const account = getSiteTypeCapabilities(siteType).account!
    const result = await account.completion!.complete(
      {
        url,
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: { siteType, userId },
        context: {},
      },
      helpers,
    )
    const identity = { userId, username: email, authType: AuthTypeEnum.Cookie }
    expect(result).toMatchObject({
      ...identity,
      siteName: "NofxOne",
      accessToken: "",
    })
    expect(captureRecoveryData).toHaveBeenCalledWith(identity)
    expect(createInitialCheckInConfig).toHaveBeenCalledWith({
      supported: false,
    })
    const request = {
      baseUrl: url,
      auth: { authType: AuthTypeEnum.Cookie, userId },
      directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
    }
    const bootstrap = account.bootstrap!
    await expect(
      bootstrap.getOrCreateAccessToken(request),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
    const facts = await bootstrap.loadBootstrapFacts(request)
    expect(facts).toEqual({ displayName: "NofxOne", checkInSupported: false })
    await expect(bootstrap.fetchCheckInSupport(request, facts)).resolves.toBe(
      false,
    )
    await expect(
      bootstrap.resolveRoutePath({ baseUrl: url, siteType }, "checkIn"),
    ).resolves.toBe("/en/tasks")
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
    for (const user of [
      { id: "", name: "User" },
      { id: "user-1", email: "  " },
    ]) {
      expect(
        parseNofxoneIdentity({ session: { userId: user.id }, user }),
      ).toBeNull()
    }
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
    await expect(observation!.verify(async () => null)).resolves.toBeNull()
  })
})
