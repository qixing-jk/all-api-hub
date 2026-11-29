import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import { ACCOUNT_SITE_ADAPTER_FAMILIES, SITE_TYPES } from "~/constants/siteType"
import { resolveAccountCredentialIdentity } from "~/services/accounts/keys/accountCredentialIdentity"
import { getAccountKeyAuthenticationSecret } from "~/services/accounts/keys/accountKeyAuthenticationSecret"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import {
  ACCOUNT_USER_FEATURE_IDS,
  resolveAccountUserFeatureAvailability,
} from "~/services/apiAdapters/accountCapabilitySupport"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { encodeMidcodeCredentials } from "~/services/apiService/midcode/constants"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { MODEL_LIST_ACCOUNT_SOURCE_ROUTES } from "~/services/modelList/accountSources"
import { resolveModelListAccountSourceReadiness } from "~/services/modelList/accountSources/readiness"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const capabilities = () => getSiteTypeCapabilities(SITE_TYPES.MIDCODE)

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
