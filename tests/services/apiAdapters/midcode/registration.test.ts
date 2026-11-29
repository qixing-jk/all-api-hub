import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { resolveAccountCredentialIdentity } from "~/services/accounts/keys/accountCredentialIdentity"
import { getAccountKeyAuthenticationSecret } from "~/services/accounts/keys/accountKeyAuthenticationSecret"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import { getAccountBrowserIdentityCapability } from "~/services/accountSiteOnboarding/registry"
import {
  ACCOUNT_USER_FEATURE_IDS,
  resolveAccountUserFeatureAvailability,
} from "~/services/apiAdapters/accountCapabilitySupport"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { encodeMidcodeCredentials } from "~/services/apiService/midcode/constants"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { MODEL_LIST_ACCOUNT_SOURCE_ROUTES } from "~/services/modelList/accountSources"
import { resolveModelListAccountSourceReadiness } from "~/services/modelList/accountSources/readiness"
import {
  ACCOUNT_AUTH_HEALTH_STATUS_CODES,
  AuthTypeEnum,
  SiteHealthStatus,
} from "~/types"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

const capabilities = () => getSiteTypeCapabilities(SITE_TYPES.MIDCODE)
const baseUrl = "https://midcode.cc"
const request = {
  baseUrl,
  directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    userId: "404",
    accessToken: "a".repeat(64),
  },
}

describe("MidCode capability registration", () => {
  it("stays an account-only site on its own adapter family", () => {
    expect(getAccountSiteDefinition(SITE_TYPES.MIDCODE)).toMatchObject({
      adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Midcode,
      scopes: ["account"],
    })
    expect(capabilities().managedSites).toBeUndefined()
  })

  it("exposes the account catalog as the model-list source", () => {
    const readiness = resolveModelListAccountSourceReadiness({
      siteType: SITE_TYPES.MIDCODE,
    })
    expect(readiness.route).toBe(
      MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog,
    )
    expect(
      readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog &&
        readiness.providerModelCatalog.personalized,
    ).toBeTruthy()
  })

  it("verifies browser identity using only its current console session", async () => {
    const context = {
      origin: baseUrl,
      siteType: SITE_TYPES.MIDCODE,
      candidateUserIds: ["404"],
    }
    const capability = getAccountBrowserIdentityCapability(context)!
    const getItem = vi
      .fn()
      .mockReturnValueOnce(null)
      .mockReturnValue(" fixture-console-session ")
    vi.stubGlobal("localStorage", { getItem })
    vi.stubGlobal("location", { origin: baseUrl })
    try {
      expect(capability.observe(context)).toBeNull()
      const observed = capability.observe(context)!
      const read = vi
        .fn()
        .mockResolvedValueOnce({ id: 404, username: "fixture" })
        .mockRejectedValueOnce(new Error("unavailable"))
      expect(observed.cacheResult).toBe(false)
      await expect(observed.verify(read)).resolves.toBe("404")
      expect(read).toHaveBeenCalledExactlyOnceWith({
        url: `${baseUrl}/api/user/profile`,
        headers: { Authorization: "Bearer fixture-console-session" },
      })
      await expect(observed.verify(read)).resolves.toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("loads verified account info and publishes public notices through the registered capabilities", async () => {
    server.use(
      http.get(`${baseUrl}/api/user/profile`, () =>
        HttpResponse.json({ id: 404, username: " fixture " }),
      ),
      http.get(`${baseUrl}/api/user/invite`, () =>
        HttpResponse.json({ invite_code: "friend+1" }),
      ),
      http.get(`${baseUrl}/api/public/settings`, ({ request }) => {
        expect(request.headers.has("authorization")).toBe(false)
        return HttpResponse.json({
          settings: { notice_content: " Maintenance " },
        })
      }),
    )
    const { bootstrap, inviteLink } = capabilities().account!
    await expect(bootstrap!.fetchUserInfo(request)).resolves.toEqual({
      id: "404",
      username: "fixture",
      access_token: null,
    })
    const facts = await bootstrap!.loadBootstrapFacts(request)
    await expect(bootstrap!.fetchCheckInSupport(request, facts)).resolves.toBe(
      false,
    )
    await expect(
      bootstrap!.resolveRoutePath(
        { baseUrl, siteType: SITE_TYPES.MIDCODE },
        "accessToken",
      ),
    ).resolves.toBe("/keys")
    await expect(
      bootstrap!.getOrCreateAccessToken(request),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
    await expect(inviteLink!.fetchInviteLink({ request })).resolves.toBe(
      `${baseUrl}/register?ref=friend%2B1`,
    )
    await expect(
      capabilities().site!.announcements!.fetch(request),
    ).resolves.toEqual([
      { id: "notice", title: "notice", content: "Maintenance" },
    ])
  })

  it("asks for authentication when an existing MidCode account's refresh credential expires", async () => {
    server.use(
      http.get(`${baseUrl}/api/user/profile`, () =>
        HttpResponse.json({ error: "unauthorized" }, { status: 401 }),
      ),
      http.get(`${baseUrl}/api/user/balance`, () =>
        HttpResponse.json({ balance_credits: 0 }),
      ),
    )
    await expect(
      capabilities().account!.refresh!.refreshAccount({
        ...request,
        checkIn: buildCheckInConfig(),
      }),
    ).resolves.toMatchObject({
      success: false,
      healthStatus: {
        status: SiteHealthStatus.Warning,
        code: ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED,
      },
    })
  })

  it("advertises automatic redemption only because the capability can redeem", () => {
    expect(capabilities().account?.redemption?.redeem).toEqual(
      expect.any(Function),
    )
    expect(
      resolveAccountUserFeatureAvailability(
        SITE_TYPES.MIDCODE,
        ACCOUNT_USER_FEATURE_IDS.AutomaticRedemption,
        capabilities(),
      ),
    ).toMatchObject({ status: "supported" })
  })

  it("returns a confirmed CNY wallet award without rounding or replaying redemption", async () => {
    let posts = 0
    server.use(
      http.get("https://midcode.cc/api/user/profile", () =>
        HttpResponse.json({ id: 404, username: "fixture" }),
      ),
      http.post("https://midcode.cc/api/user/cards/redeem", () => {
        posts += 1
        return HttpResponse.json({ credits: 7_200_001 })
      }),
    )
    const result = await capabilities().account!.redemption!.redeem({
      request: {
        baseUrl: "https://midcode.cc",
        accountId: "midcode-account",
        auth: {
          authType: AuthTypeEnum.AccessToken,
          accessToken: "a".repeat(64),
        },
        directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
      },
      code: "fixture-card",
    })
    expect(result.awards).toMatchObject([
      {
        asset: { kind: "currency", code: "CNY" },
        amount: { status: "known", value: "7.200001" },
        fulfillment: "credited",
        target: "wallet",
      },
    ])
    expect(posts).toBe(1)
  })

  it("keeps the native key inventory and invite link registered", () => {
    expect(capabilities().account?.keyResourceManagement).toBeTruthy()
    expect(capabilities().account?.inviteLink).toBeTruthy()
    expect(capabilities().site?.announcements).toBeTruthy()
  })

  it("compares linked inference keys against the API half of a paired credential", () => {
    const apiKey = "a".repeat(64)
    expect(
      resolveAccountCredentialIdentity({
        accountCredential: getAccountKeyAuthenticationSecret(
          encodeMidcodeCredentials({
            apiKey,
            consoleToken: "fixture-jwt",
          }),
          SITE_TYPES.MIDCODE,
        ),
        linkedSecret: apiKey,
      }),
    ).toEqual({ status: "confirmed", source: "linked-secret" })
    expect(
      resolveAccountCredentialIdentity({
        accountCredential: getAccountKeyAuthenticationSecret(
          "midcode-console:fixture-jwt",
          SITE_TYPES.MIDCODE,
        ),
        linkedSecret: apiKey,
      }),
    ).toEqual({ status: "unknown", source: "none" })
  })
})
