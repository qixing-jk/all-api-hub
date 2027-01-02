import { describe, expect, it, onTestFinished, vi } from "vitest"

import * as accountSiteProfileApi from "~/services/accounts/accountSiteProfile"
import {
  getAccountSiteProductProfile,
  isAccountAuthTypeAllowed,
} from "~/services/accounts/accountSiteProfile"
import { resolveAccountSiteAddresses } from "~/services/accounts/accountSiteProfile/addresses"
import { resolveAccountSiteDefaultAuthType } from "~/services/accounts/accountSiteProfile/auth"
import { shouldDecorateAccountApiRequestWithAuthSession } from "~/services/accounts/accountSiteProfile/authSession"
import { resolveAccountSiteContentSessionHintForOrigin } from "~/services/accounts/accountSiteProfile/contentSessionHint"
import {
  ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING,
  ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES,
  ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS,
  ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES,
  ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS,
  ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES,
} from "~/services/accounts/accountSiteProfile/contracts"
import { resolveAccountSiteUserIdentity } from "~/services/accounts/accountSiteProfile/identity"
import {
  getAccountSiteModelListProfile,
  isAccountVisiblePlazaModelList,
} from "~/services/accounts/accountSiteProfile/modelList"
import { normalizeAccountSiteSupplementalAuth } from "~/services/accounts/accountSiteProfile/supplementalAuth"
import {
  findAccountSiteProfileForHostname,
  isAccountSiteProfileUrl,
  normalizeAccountSiteProfileUrlForDuplicateCheck,
  normalizeAccountSiteProfileUrlForManagedChannel,
  normalizeAccountSiteProfileUrlForOriginKey,
  normalizeAccountSiteProfileUrlForStorage,
  resolveAccountSiteHomeUrl,
  resolveAccountSitePricingUrl,
} from "~/services/accounts/accountSiteProfile/urls"
import {
  AIHUBMIX_API_ORIGIN,
  AIHUBMIX_WEB_ORIGIN,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions"
import { getAccountCookieCredential } from "~/services/accountSiteDefinitions/cookieSessions"
import { MODELFLARE_HOSTNAME } from "~/services/accountSiteDefinitions/identifiers"
import { AuthTypeEnum } from "~/types"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import * as browserUtils from "~/utils/browser"

describe("accountSiteProfile", () => {
  it("uses the CubeAI dashboard only for opening the site", () => {
    const url = "https://c.icooku.com"
    const siteType = SITE_TYPES.NEW_API

    expect(resolveAccountSiteHomeUrl(url)).toBe(
      "https://c.icooku.com/dashboard",
    )
    expect(normalizeAccountSiteProfileUrlForStorage({ siteType, url })).toBe(
      url,
    )
    expect(
      resolveAccountSiteAddresses({ siteType, siteUrl: url }),
    ).toMatchObject({
      browserBaseUrl: url,
      managementApiBaseUrl: url,
      inferenceApi: { openAiCompatible: { root: url, mount: `${url}/v1` } },
    })
    expect(resolveAccountSiteDefaultAuthType({ siteType, url })).toBe(
      AuthTypeEnum.AccessToken,
    )
  })

  it("keeps each GPT-GOD console alias as the saved browser origin", () => {
    const chatUrl = "https://gptgod.chat/profile/profile?from=extension"
    expect(isAccountSiteProfileUrl(SITE_TYPES.GPTGOD, chatUrl)).toBe(true)
    expect(
      resolveAccountSiteDefaultAuthType({
        siteType: SITE_TYPES.GPTGOD,
        url: "https://gptgod.chat",
      }),
    ).toBe(AuthTypeEnum.Cookie)
    expect(
      normalizeAccountSiteProfileUrlForStorage({
        siteType: SITE_TYPES.GPTGOD,
        url: chatUrl,
      }),
    ).toBe("https://gptgod.chat")
    expect(
      normalizeAccountSiteProfileUrlForDuplicateCheck({
        siteType: SITE_TYPES.GPTGOD,
        url: "https://gptgod.chat",
      }),
    ).toBe("https://gptgod.online")
    expect(
      getAccountCookieCredential(SITE_TYPES.GPTGOD, "https://gptgod.chat"),
    ).toMatchObject({
      origin: "https://gptgod.chat",
      loginCookieName: "EGG_SESS",
      companion: "EGG_SESS.sig",
    })
  })

  it("keeps Daya console traffic separate from exported inference addresses", () => {
    const input = {
      siteType: SITE_TYPES.DAYA,
      siteUrl: "https://api.dayaai.com",
    }
    expect(resolveAccountSiteAddresses(input)).toEqual({
      browserBaseUrl: "https://api.dayaai.com",
      managementApiBaseUrl: "https://api.dayaai.com",
      inferenceApi: {
        openAiCompatible: {
          root: "https://daya.to",
          mount: "https://daya.to/v1",
        },
      },
    })
    expect(
      normalizeAccountSiteProfileUrlForManagedChannel({
        siteType: input.siteType,
        url: input.siteUrl,
      }),
    ).toBe("https://daya.to/v1")
  })
  it("keeps each PM-API deployment on its own origin for console and inference", () => {
    const input = {
      siteType: SITE_TYPES.PMAPI,
      siteUrl: "https://pmcat.top",
    }
    expect(resolveAccountSiteAddresses(input)).toEqual({
      browserBaseUrl: "https://pmcat.top",
      managementApiBaseUrl: "https://pmcat.top",
      inferenceApi: {
        openAiCompatible: {
          root: "https://pmcat.top",
          mount: "https://pmcat.top/v1",
        },
      },
    })
    expect(
      normalizeAccountSiteProfileUrlForStorage({
        siteType: input.siteType,
        url: "https://pap.pmcat.top/#/console",
      }),
    ).toBe("https://pap.pmcat.top/#/console")
  })
  it("opens provider-owned pricing pages without leaking base URL credentials or queries", () => {
    expect(
      resolveAccountSitePricingUrl({
        siteType: SITE_TYPES.NEW_API,
        baseUrl:
          "https://user:secret@example.com/gateway/?token=secret#settings",
        modelName: "vendor/model + pro",
      }),
    ).toBe("https://example.com/gateway/pricing?search=vendor%2Fmodel+%2B+pro")
    expect(
      resolveAccountSitePricingUrl({
        siteType: SITE_TYPES.ONE_HUB,
        baseUrl: "https://example.com/",
      }),
    ).toBe("https://example.com/panel/model_price")
    expect(
      resolveAccountSitePricingUrl({
        siteType: SITE_TYPES.DONE_HUB,
        baseUrl: "https://example.com",
      }),
    ).toBe("https://example.com/panel/model_price")
    expect(
      resolveAccountSitePricingUrl({
        siteType: SITE_TYPES.SUB2API,
        baseUrl: "https://example.com",
      }),
    ).toBe("https://example.com/model-plaza")
    expect(
      resolveAccountSitePricingUrl({
        siteType: SITE_TYPES.APIYI,
        baseUrl: "https://api.apiyi.com",
      }),
    ).toBe("https://api.apiyi.com/account/pricing")
    expect(
      resolveAccountSitePricingUrl({
        siteType: SITE_TYPES.UNKNOWN,
        baseUrl: "https://example.com",
      }),
    ).toBeUndefined()
    expect(
      resolveAccountSitePricingUrl({
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "javascript:alert(1)",
      }),
    ).toBeUndefined()
  })
  it("only infers URL policy for registrations that explicitly opt in", () => {
    expect(
      findAccountSiteProfileForHostname("WWW.AIHUBMIX.COM")?.siteType,
    ).toBe(SITE_TYPES.AIHUBMIX)
    expect(findAccountSiteProfileForHostname("openrouter.ai")).toBeNull()
    expect(
      findAccountSiteProfileForHostname("aihubmix.com.example.invalid"),
    ).toBeNull()
    expect(findAccountSiteProfileForHostname("https://[invalid-url")).toBeNull()
    expect(findAccountSiteProfileForHostname("ftp://aihubmix.com")).toBeNull()
  })
  it("derives auth support from the allowed authentication types", () => {
    expect(
      isAccountAuthTypeAllowed(SITE_TYPES.AIHUBMIX, AuthTypeEnum.AccessToken),
    ).toBe(true)
    expect(
      isAccountAuthTypeAllowed(SITE_TYPES.AIHUBMIX, AuthTypeEnum.Cookie),
    ).toBe(false)
    expect(
      isAccountAuthTypeAllowed(SITE_TYPES.SHAREDCHAT, AuthTypeEnum.Cookie),
    ).toBe(true)
    expect(
      isAccountAuthTypeAllowed(SITE_TYPES.SHAREDCHAT, AuthTypeEnum.AccessToken),
    ).toBe(false)
  })

  it("returns independent deferred and legacy metric policies", () => {
    const profile = getAccountSiteProductProfile(SITE_TYPES.NEW_API)

    expect(profile.metrics.deferredTodayStatsAvailability).toEqual(
      profile.metrics.legacyTodayStatsAvailability,
    )
    expect(profile.metrics.deferredTodayStatsAvailability).not.toBe(
      profile.metrics.legacyTodayStatsAvailability,
    )
    expect(profile.metrics.deferredTodayStatsAvailability.consumption).not.toBe(
      profile.metrics.legacyTodayStatsAvailability.consumption,
    )
  })
  it("resolves a default compatible profile for New API", () => {
    const profile = getAccountSiteProductProfile(SITE_TYPES.NEW_API)

    expect(profile.siteType).toBe(SITE_TYPES.NEW_API)
    expect(profile.identity.usernameRequired).toBe(true)
    expect(profile.identity.storedUserIdentityFields).toEqual(["id"])
    expect(profile.auth.allowedAuthTypes).toEqual([
      AuthTypeEnum.AccessToken,
      AuthTypeEnum.Cookie,
    ])
    expect(profile.auth).not.toHaveProperty("supportsCookieAuth")
    expect(profile.auth.defaultAuthType).toBe(AuthTypeEnum.AccessToken)
    expect(profile.auth.defaultAuthHostnames).toEqual([])
    expect(profile.authSession).toEqual({
      kind: ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.None,
    })
    expect(profile).not.toHaveProperty("supplementalAuth")
    expect(profile.createdToken.secretHandling).toBe(
      ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.ResponseKey,
    )
    expect(profile.tokenForm.networkLimitPolicy).toBe(
      ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES.IpList,
    )
    expect(profile.modelList.statusScope).toBe(
      ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
    )
    expect(profile.modelList.groupSemantics).toBe(
      ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
    )
  })

  it("keeps ModelFlare cookie defaults in its own account profile", () => {
    const profile = getAccountSiteProductProfile(SITE_TYPES.MODELFLARE)

    expect(profile.siteType).toBe(SITE_TYPES.MODELFLARE)
    expect(profile.auth.defaultAuthType).toBe(AuthTypeEnum.Cookie)
    expect(profile.auth.defaultAuthHostnames).toEqual([MODELFLARE_HOSTNAME])
  })

  it("defaults Qulink to its verified browser Cookie session while preserving token auth", () => {
    expect(
      resolveAccountSiteDefaultAuthType({
        siteType: SITE_TYPES.QULINK,
        url: "https://qulink.cyou",
      }),
    ).toBe(AuthTypeEnum.Cookie)
    expect(
      resolveAccountSiteDefaultAuthType({ url: "https://qulink.cyou" }),
    ).toBe(AuthTypeEnum.Cookie)
    expect(
      isAccountAuthTypeAllowed(SITE_TYPES.QULINK, AuthTypeEnum.AccessToken),
    ).toBe(true)
    expect(
      getAccountSiteProductProfile(SITE_TYPES.QULINK).auth
        .usesBrowserCookieSession,
    ).toBe(true)
    expect(
      getAccountSiteProductProfile(SITE_TYPES.NEW_API).auth
        .usesBrowserCookieSession,
    ).toBeFalsy()
  })

  it("keeps OpenRouter identity as ordinary optional account metadata", () => {
    expect(
      getAccountSiteProductProfile(SITE_TYPES.OPENROUTER).identity,
    ).toEqual({
      usernameRequired: false,
      userIdRequired: false,
      storedUserIdentityFields: [],
    })
  })

  it("resolves Sub2API saved-account product rules", () => {
    const profile = getAccountSiteProductProfile(SITE_TYPES.SUB2API)

    expect(profile.identity.usernameRequired).toBe(false)
    expect(profile.auth.allowedAuthTypes).toEqual([AuthTypeEnum.AccessToken])
    expect(profile.auth.defaultAuthType).toBe(AuthTypeEnum.AccessToken)
    expect(
      getAccountSiteProductProfile(
        SITE_TYPES.SUB2API,
        "https://luna-ai.shop/points",
      ).auth,
    ).toMatchObject({
      allowedAuthTypes: [AuthTypeEnum.AccessToken, AuthTypeEnum.Cookie],
      defaultAuthType: AuthTypeEnum.Cookie,
      usesBrowserCookieSession: true,
      supportsStoredCookie: false,
    })
    expect(
      getAccountSiteProductProfile(
        SITE_TYPES.SUB2API,
        "https://luna-ai.shop:9443",
      ).auth,
    ).toEqual(profile.auth)
    expect(profile.authSession).toEqual({
      kind: ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.Sub2ApiRefreshToken,
    })
    expect(profile).not.toHaveProperty("supplementalAuth")
    expect(profile.modelList.statusScope).toBe(
      ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
    )
    expect(profile.modelList.groupSemantics).toBe(
      ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
    )
  })

  it("resolves VoAPI v2 saved-account product rules", () => {
    const profile = getAccountSiteProductProfile(SITE_TYPES.VO_API_V2)

    expect(profile.identity.usernameRequired).toBe(false)
    expect(profile.identity.storedUserIdentityFields).toEqual([
      "id",
      "username",
    ])
    expect(profile.auth.allowedAuthTypes).toEqual([AuthTypeEnum.AccessToken])
    expect(profile.auth.defaultAuthType).toBe(AuthTypeEnum.AccessToken)
    expect(profile.modelList.groupSemantics).toBe(
      ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
    )
  })

  it("resolves site-specific overrides from account-site definitions", async () => {
    const { getAccountSiteProductProfileOverride } =
      await import("~/services/accountSiteDefinitions")

    expect(
      getAccountSiteProductProfileOverride(SITE_TYPES.SUB2API),
    ).toMatchObject({
      authSession: {
        kind: ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.Sub2ApiRefreshToken,
      },
    })
    expect(getAccountSiteProductProfile(SITE_TYPES.SUB2API)).toMatchObject({
      authSession: {
        kind: ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.Sub2ApiRefreshToken,
      },
      modelList: {},
    })
  })

  it("resolves Model List presentation policy", () => {
    expect(getAccountSiteModelListProfile(SITE_TYPES.SUB2API)).toMatchObject({
      statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
    })
    expect(isAccountVisiblePlazaModelList(SITE_TYPES.SUB2API)).toBe(true)
    expect(isAccountVisiblePlazaModelList(SITE_TYPES.SHAREDCHAT)).toBe(false)
  })

  it("resolves AIHubMix identity, URL, key, token-form, and model-list rules", () => {
    const profile = getAccountSiteProductProfile(SITE_TYPES.AIHUBMIX)

    expect(profile.identity.storedUserIdentityFields).toEqual(["username"])
    expect(profile.urls.recognizedHostnames).toEqual([
      "aihubmix.com",
      "www.aihubmix.com",
      "console.aihubmix.com",
    ])
    expect(profile.urls.storageOrigin).toBe(AIHUBMIX_WEB_ORIGIN)
    expect(profile.urls.duplicateOrigin).toBe(AIHUBMIX_WEB_ORIGIN)
    expect(profile.urls.managedChannelOrigin).toBe(AIHUBMIX_API_ORIGIN)
    expect(profile.createdToken.secretHandling).toBe(
      ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.OneTimeSecretDialog,
    )
    expect(profile.tokenForm.networkLimitPolicy).toBe(
      ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES.SubnetLimit,
    )
    expect(profile.auth.allowedAuthTypes).toEqual([AuthTypeEnum.AccessToken])
    expect(profile.modelList.displayCapabilitiesSource).toBe(
      ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
    )
    expect(profile.modelList.groupSemantics).toBe(
      ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
    )
    expect(profile.metrics.legacyTodayStatsAvailability).toEqual({
      consumption: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
      },
      requests: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
      },
      tokens: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
      income: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
    })
  })

  it("marks SharedChat model-list groups as not applicable", () => {
    expect(
      getAccountSiteModelListProfile(SITE_TYPES.SHAREDCHAT).groupSemantics,
    ).toBe(ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE)
  })

  it("defines token creation and form policies in the product profile", () => {
    expect(
      getAccountSiteProductProfile(SITE_TYPES.AIHUBMIX).createdToken
        .secretHandling,
    ).toBe(ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.OneTimeSecretDialog)
    expect(
      getAccountSiteProductProfile(SITE_TYPES.NEW_API).createdToken
        .secretHandling,
    ).toBe(ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.ResponseKey)
    expect(
      getAccountSiteProductProfile(SITE_TYPES.AIHUBMIX).tokenForm
        .networkLimitPolicy,
    ).toBe(ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES.SubnetLimit)
  })

  it.each([SITE_TYPES.KIMI, SITE_TYPES.KIMI_GLOBAL])(
    "declares %s organization sessions in its product profile",
    (siteType) => {
      expect(getAccountSiteProductProfile(siteType).authSession.kind).toBe(
        "kimi_refresh_token",
      )
      expect(shouldDecorateAccountApiRequestWithAuthSession(siteType)).toBe(
        false,
      )
    },
  )

  it("normalizes supplemental auth only when the product profile permits it", () => {
    expect(
      normalizeAccountSiteSupplementalAuth({
        siteType: SITE_TYPES.SUB2API,
        sub2apiAuth: {
          refreshToken: " refresh-token ",
          tokenExpiresAt: 123,
        },
      }),
    ).toEqual({
      sub2apiAuth: {
        refreshToken: "refresh-token",
        tokenExpiresAt: 123,
      },
    })

    expect(
      normalizeAccountSiteSupplementalAuth({
        siteType: SITE_TYPES.NEW_API,
        sub2apiAuth: {
          refreshToken: " refresh-token ",
          tokenExpiresAt: 123,
        },
      }),
    ).toEqual({})

    expect(
      normalizeAccountSiteSupplementalAuth({
        siteType: SITE_TYPES.SUB2API,
        sub2apiAuth: {
          refreshToken: "   ",
          tokenExpiresAt: Number.NaN,
        },
      }),
    ).toEqual({})
  })

  it.each([undefined, "", "   ", 123])(
    "omits an invalid AI/ML API supplemental secret: %s",
    (apiKey) => {
      expect(
        normalizeAccountSiteSupplementalAuth({
          siteType: SITE_TYPES.AIMLAPI,
          aimlApiAuth: { apiKey },
        } as never),
      ).toEqual({})
    },
  )

  it("trims the secondary AI/ML API key and excludes credentials for other sites", () => {
    expect(
      normalizeAccountSiteSupplementalAuth({
        siteType: SITE_TYPES.AIMLAPI,
        aimlApiAuth: { apiKey: " regular " },
        sub2apiAuth: { refreshToken: "unrelated" },
      }),
    ).toEqual({ aimlApiAuth: { apiKey: "regular" } })
    expect(
      normalizeAccountSiteSupplementalAuth({
        siteType: SITE_TYPES.NEW_API,
        aimlApiAuth: { apiKey: "regular" },
      }),
    ).toEqual({})
  })

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "omits invalid persisted session expiry %s while retaining its refresh token",
    (tokenExpiresAt) => {
      expect(
        normalizeAccountSiteSupplementalAuth({
          siteType: SITE_TYPES.SUB2API,
          sub2apiAuth: { refreshToken: " refresh-token ", tokenExpiresAt },
        }),
      ).toEqual({ sub2apiAuth: { refreshToken: "refresh-token" } })
    },
  )

  it("allows account API request auth-session decoration only when profile permits it", () => {
    expect(
      shouldDecorateAccountApiRequestWithAuthSession(SITE_TYPES.SUB2API),
    ).toBe(true)
    expect(
      shouldDecorateAccountApiRequestWithAuthSession(SITE_TYPES.NEW_API),
    ).toBe(false)
  })

  it("resolves user identity from profile field order", () => {
    expect(
      resolveAccountSiteUserIdentity({
        siteType: SITE_TYPES.NEW_API,
        user: { id: 42, username: "compatible-user" },
      }),
    ).toBe("42")
    expect(
      resolveAccountSiteUserIdentity({
        siteType: SITE_TYPES.AIHUBMIX,
        user: { id: 42, username: "aihubmix-user" },
      }),
    ).toBe("aihubmix-user")
    expect(
      resolveAccountSiteUserIdentity({
        siteType: SITE_TYPES.AIHUBMIX,
        user: { id: 42 },
      }),
    ).toBeNull()
  })

  it("keeps AnyRouter cookie auth default as profile data", () => {
    const profile = getAccountSiteProductProfile(SITE_TYPES.ANYROUTER)

    expect(profile.auth.defaultAuthType).toBe(AuthTypeEnum.Cookie)
    expect(profile.auth.defaultAuthHostnames).toEqual(["anyrouter.top"])
  })

  it("uses the upgraded AnyRouter deployment and profile hostnames to resolve default auth", () => {
    expect(
      resolveAccountSiteDefaultAuthType({
        url: "https://anyrouter.top/console",
      }),
    ).toBe(AuthTypeEnum.AccessToken)
    expect(
      resolveAccountSiteDefaultAuthType({
        url: "https://new.sharedchat.cc/list/#/vibe-code",
      }),
    ).toBe(AuthTypeEnum.Cookie)
    expect(
      resolveAccountSiteDefaultAuthType({
        url: "https://example.invalid",
      }),
    ).toBe(AuthTypeEnum.AccessToken)
  })

  it("defaults to a browser cookie for Luna before the site type is known", () => {
    expect(
      resolveAccountSiteDefaultAuthType({ url: "https://luna-ai.shop/points" }),
    ).toBe(AuthTypeEnum.Cookie)
  })

  it.each(["firefox", "safari"])(
    "defaults Luna onboarding to an access token on %s",
    (browser) => {
      const firefox = vi
        .spyOn(browserUtils, "isFirefox")
        .mockReturnValue(browser === "firefox")
      vi.stubEnv("BROWSER", browser)
      onTestFinished(() => {
        firefox.mockRestore()
        vi.unstubAllEnvs()
      })
      const url = "https://luna-ai.shop/points"
      expect(resolveAccountSiteDefaultAuthType({ url })).toBe(
        AuthTypeEnum.AccessToken,
      )
      expect(
        getAccountSiteProductProfile(SITE_TYPES.SUB2API, url).auth
          .defaultAuthType,
      ).toBe(AuthTypeEnum.AccessToken)
    },
  )

  it.each([
    ["https://sub2api.example.invalid", AuthTypeEnum.AccessToken],
    ["https://luna-ai.shop.example.invalid", AuthTypeEnum.AccessToken],
    ["https://luna-ai.shop/points", AuthTypeEnum.Cookie],
    [undefined, AuthTypeEnum.AccessToken],
  ])("resolves Sub2API auth for %s to %s", (url, expectedAuthType) => {
    expect(
      resolveAccountSiteDefaultAuthType({ siteType: SITE_TYPES.SUB2API, url }),
    ).toBe(expectedAuthType)
  })

  it("normalizes AIHubMix URLs through profile URL rules", () => {
    expect(
      isAccountSiteProfileUrl(SITE_TYPES.AIHUBMIX, "ftp://aihubmix.com"),
    ).toBe(false)
    expect(
      normalizeAccountSiteProfileUrlForStorage({
        siteType: SITE_TYPES.AIHUBMIX,
        url: "https://aihubmix.com/statistics",
      }),
    ).toBe(AIHUBMIX_WEB_ORIGIN)
    expect(
      normalizeAccountSiteProfileUrlForManagedChannel({
        siteType: SITE_TYPES.AIHUBMIX,
        url: "https://console.aihubmix.com",
      }),
    ).toBe(AIHUBMIX_API_ORIGIN)
    expect(
      normalizeAccountSiteProfileUrlForOriginKey({
        url: "https://www.aihubmix.com/statistics",
      }),
    ).toBe(AIHUBMIX_WEB_ORIGIN.toLowerCase())
    expect(
      normalizeAccountSiteProfileUrlForDuplicateCheck({
        siteType: SITE_TYPES.AIHUBMIX,
        url: "",
      }),
    ).toBe(AIHUBMIX_WEB_ORIGIN.toLowerCase())
    expect(
      isAccountSiteProfileUrl(SITE_TYPES.AIHUBMIX, "console.aihubmix.com"),
    ).toBe(true)
    expect(
      normalizeAccountSiteProfileUrlForStorage({
        siteType: "future-site",
        url: " https://future.example.invalid/path ",
      }),
    ).toBe("https://future.example.invalid/path")
  })

  it("preserves compatible URL trimming and origin behavior", () => {
    expect(
      normalizeAccountSiteProfileUrlForStorage({
        siteType: SITE_TYPES.NEW_API,
        url: " https://example.invalid/path ",
      }),
    ).toBe("https://example.invalid/path")
    expect(
      normalizeAccountSiteProfileUrlForManagedChannel({
        siteType: SITE_TYPES.NEW_API,
        url: " https://example.invalid/path ",
      }),
    ).toBe("https://example.invalid/path")
    expect(
      normalizeAccountSiteProfileUrlForOriginKey({
        siteType: SITE_TYPES.NEW_API,
        url: "https://example.invalid/path?tab=1",
      }),
    ).toBe("https://example.invalid")
  })

  it("resolves default auth type from profile host aliases", () => {
    expect(resolveAccountSiteDefaultAuthType()).toBe(AuthTypeEnum.AccessToken)
    expect(
      resolveAccountSiteDefaultAuthType({
        siteType: SITE_TYPES.ANYROUTER,
        url: "https://anyrouter.top/console",
      }),
    ).toBe(AuthTypeEnum.AccessToken)
    expect(
      resolveAccountSiteDefaultAuthType({
        siteType: SITE_TYPES.NEW_API,
        url: "https://example.invalid",
      }),
    ).toBe(AuthTypeEnum.AccessToken)
  })

  it("selects content-session site-type hints from profile host aliases before account order", () => {
    expect(
      resolveAccountSiteContentSessionHintForOrigin({
        origin: "https://console.aihubmix.com",
        candidateAccounts: [
          { site_type: SITE_TYPES.NEW_API },
          { site_type: SITE_TYPES.AIHUBMIX },
        ],
      }),
    ).toBe(SITE_TYPES.AIHUBMIX)
    expect(
      resolveAccountSiteContentSessionHintForOrigin({
        origin: "https://example.invalid",
        candidateAccounts: [
          { site_type: SITE_TYPES.UNKNOWN },
          { site_type: SITE_TYPES.NEW_API },
        ],
      }),
    ).toBe(SITE_TYPES.NEW_API)
  })

  it("defaults a typed Xiaoen prefill to Cookie without inferring it for unknown hosts", () => {
    const url = "https://another.example:8443"
    expect(resolveAccountSiteDefaultAuthType({ url })).toBe(
      AuthTypeEnum.AccessToken,
    )
    expect(
      resolveAccountSiteDefaultAuthType({ url, siteType: SITE_TYPES.XIAOEN }),
    ).toBe(AuthTypeEnum.Cookie)
  })

  it.each([
    ["free.supxh.xin", true],
    ["go.toter.me", true],
    ["go.toter.me.example", false],
    ["speed27.toter.me", false],
  ] as const)(
    "recognizes Xiaoen by exact hostname at %s",
    (hostname, expected) => {
      expect(isAccountSiteProfileUrl(SITE_TYPES.XIAOEN, hostname)).toBe(
        expected,
      )
      expect(
        resolveAccountSiteDefaultAuthType({ url: "https://" + hostname }),
      ).toBe(expected ? AuthTypeEnum.Cookie : AuthTypeEnum.AccessToken)
      expect(
        findAccountSiteProfileForHostname(hostname)?.siteType ===
          SITE_TYPES.XIAOEN,
      ).toBe(expected)
    },
  )

  it("returns defensive copies so callers cannot mutate source profiles", () => {
    const first = getAccountSiteProductProfile(SITE_TYPES.AIHUBMIX)
    const mutableHostnames = first.urls.recognizedHostnames as string[]
    mutableHostnames.push("mutated.example.invalid")

    const mutableAuthTypes = first.auth.allowedAuthTypes as AuthTypeEnum[]
    mutableAuthTypes.push(AuthTypeEnum.Cookie)
    first.metrics.legacyTodayStatsAvailability.consumption.reason =
      ACCOUNT_TODAY_METRIC_REASONS.NotCollected

    const second = getAccountSiteProductProfile(SITE_TYPES.AIHUBMIX)
    expect(second.urls.recognizedHostnames).toEqual([
      "aihubmix.com",
      "www.aihubmix.com",
      "console.aihubmix.com",
    ])
    expect(second.auth.allowedAuthTypes).toEqual([AuthTypeEnum.AccessToken])
    expect(second.metrics.legacyTodayStatsAvailability.consumption.reason).toBe(
      ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
    )
  })

  it("keeps mutable profile table internals out of the public barrel", () => {
    expect(accountSiteProfileApi).not.toHaveProperty(
      "DEFAULT_ACCOUNT_SITE_PRODUCT_PROFILE",
    )
    expect(accountSiteProfileApi).not.toHaveProperty(
      "ACCOUNT_SITE_PRODUCT_PROFILE_OVERRIDES",
    )
    expect(accountSiteProfileApi).not.toHaveProperty(
      "cloneAccountSiteProductProfile",
    )
    expect(accountSiteProfileApi).not.toHaveProperty(
      "mergeAccountSiteProductProfile",
    )
    expect(accountSiteProfileApi).toHaveProperty("getAccountSiteProductProfile")
    expect(accountSiteProfileApi).toHaveProperty(
      "ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS",
    )
    expect(accountSiteProfileApi).not.toHaveProperty(
      "ACCOUNT_SITE_IDENTITY_PRESENTATIONS",
    )
    expect(accountSiteProfileApi).not.toHaveProperty(
      "ACCOUNT_SITE_IDENTITY_INPUTS",
    )
  })
})
