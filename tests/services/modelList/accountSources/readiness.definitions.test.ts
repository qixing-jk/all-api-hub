import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES,
  ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES,
} from "~/services/accounts/accountSiteProfile/contracts"
import { canListAccountRuntimeKeys } from "~/services/accounts/keys/keyProductCapabilities"
import { getAccountSiteTypeValues } from "~/services/accountSiteDefinitions"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  getModelListAccountSourceAvailability,
  MODEL_LIST_ACCOUNT_SOURCE_ROUTES,
  resolveModelListAccountSourceReadiness,
} from "~/services/modelList/accountSources/readiness"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

describe("Model List readiness capability routing", () => {
  it("derives every route from the registered capability object", () => {
    for (const siteType of getAccountSiteTypeValues()) {
      const capabilities = getSiteTypeCapabilities(siteType).account
      const readiness = resolveModelListAccountSourceReadiness({ siteType })

      if (capabilities?.modelPricing) {
        expect(readiness.route, `${siteType} direct pricing route`).toBe(
          MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing,
        )
      } else if (capabilities?.providerModelCatalog) {
        expect(readiness.route, `${siteType} provider catalog route`).toBe(
          MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog,
        )
      } else if (capabilities?.modelCatalog) {
        expect(readiness.route, `${siteType} runtime catalog route`).toBe(
          MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog,
        )
      } else {
        expect(readiness.route, `${siteType} unsupported route`).toBe(
          MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported,
        )
      }
    }
  })

  it.each([
    [SITE_TYPES.VO_API_V2, false],
    [SITE_TYPES.SUB2API, false],
    [SITE_TYPES.REQUESTY, false],
    [SITE_TYPES.GPTGOD, false],
    [SITE_TYPES.CUBENCE, false],
    [SITE_TYPES.DAYA, false],
    [SITE_TYPES.FOXCODE, false],
    [SITE_TYPES.GRSAI, false],
    [SITE_TYPES.KRILL, false],
    [SITE_TYPES.RELAYFOR, false],
    [SITE_TYPES.RIGHT_CODE, false],
    [SITE_TYPES.WEIWAN, false],
    [SITE_TYPES.NEW_API, true],
    [SITE_TYPES.NANOGPT, true],
    [SITE_TYPES.OPENROUTER, true],
    [SITE_TYPES.SHAREDCHAT, true],
  ] as const)(
    "distinguishes aggregate test candidates from quote-only catalogs for %s",
    (siteType, expected) => {
      expect(
        getModelListAccountSourceAvailability(
          buildDisplaySiteData({ siteType }),
        ).canOfferAggregateVerification,
      ).toBe(expected)
    },
  )

  it("can load public OpenRouter quotes without recommending a batch test", () => {
    const account = buildDisplaySiteData({
      siteType: SITE_TYPES.OPENROUTER,
      token: " ",
    })
    expect(getModelListAccountSourceAvailability(account)).toEqual({
      canLoadCatalog: true,
      canLoadFallbackKeys: false,
      canOfferAggregateVerification: false,
    })
  })

  it("does not offer VoAPI key recovery for a catalog with no route", () => {
    const account = buildDisplaySiteData({ siteType: SITE_TYPES.VO_API_V2 })
    expect(canListAccountRuntimeKeys(account)).toBe(true)
    expect(getModelListAccountSourceAvailability(account)).toEqual({
      canLoadCatalog: false,
      canLoadFallbackKeys: false,
      canOfferAggregateVerification: false,
    })
  })

  it("keeps representative account-site readiness semantics", () => {
    expect(
      resolveModelListAccountSourceReadiness({ siteType: SITE_TYPES.NEW_API }),
    ).toMatchObject({
      route: MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing,
      statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
      displayCapabilitiesSource:
        ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
    })
    expect(
      resolveModelListAccountSourceReadiness({ siteType: SITE_TYPES.SUB2API }),
    ).toMatchObject({
      route: MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing,
      statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
      displayCapabilitiesSource:
        ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
    })
    expect(
      resolveModelListAccountSourceReadiness({
        siteType: SITE_TYPES.VO_API_V2,
      }),
    ).toMatchObject({
      route: MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported,
      statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
      displayCapabilitiesSource:
        ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
    })
    expect(
      resolveModelListAccountSourceReadiness({ siteType: SITE_TYPES.AIHUBMIX }),
    ).toMatchObject({
      route: MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing,
      statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
      displayCapabilitiesSource:
        ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
    })
  })
})
