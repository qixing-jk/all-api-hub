import { describe, expect, it, vi } from "vitest"

import { ACCOUNT_SITE_TYPE_VALUES, SITE_TYPES } from "~/constants/siteType"
import {
  buildSub2ApiAuthFromAccountDialogDraft,
  getAccountDialogSitePolicy,
  normalizeAccountDialogDraftForSitePolicy,
  shouldAutoImportCookieAuthForAccountDialogSite,
  shouldDeferAccountSaveSuccessForAccountDialogSite,
} from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import {
  createEmptyAccountDialogDraft,
  type AccountDialogDraft,
} from "~/features/AccountManagement/components/AccountDialog/models"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import { normalizeAccountSiteProfileUrlForStorage } from "~/services/accounts/accountSiteProfile/urls"
import { getAccountFormIssues } from "~/services/accounts/editing/accountFormValidation"
import { AuthTypeEnum } from "~/types"
import { ACCOUNT_KEY_AUTO_PROVISION_MODES } from "~/types/accountKeyAutoProvisioning"

function createDraft(
  overrides: Partial<AccountDialogDraft> = {},
): AccountDialogDraft {
  return {
    ...createEmptyAccountDialogDraft(),
    siteName: "Example",
    username: "user@example.invalid",
    accessToken: "access-token",
    userId: "user-id",
    siteType: SITE_TYPES.UNKNOWN,
    authType: AuthTypeEnum.Cookie,
    cookieAuthSessionCookie: "session=example",
    checkIn: {
      ...createEmptyAccountDialogDraft().checkIn,
      automaticExecutionEnabled: true,
    },
    sub2apiUseRefreshToken: true,
    sub2apiRefreshToken: " refresh-token ",
    sub2apiTokenExpiresAt: 123456,
    ...overrides,
  }
}

describe("Account Dialog site policy", () => {
  const foreignUrl = "https://other.example"
  const pinnedCookieSites = ACCOUNT_SITE_TYPE_VALUES.filter((siteType) => {
    const { auth } = getAccountSiteProductProfile(siteType)
    return (
      auth.allowedAuthTypes.includes(AuthTypeEnum.Cookie) &&
      auth.supportsStoredCookie !== false &&
      normalizeAccountSiteProfileUrlForStorage({
        siteType,
        url: foreignUrl,
      }) !== foreignUrl
    )
  })

  it.each(pinnedCookieSites)(
    "only imports and saves Cookies from the persisted origin for %s",
    (siteType) => {
      const origin = normalizeAccountSiteProfileUrlForStorage({
        siteType,
        url: foreignUrl,
      })
      const draft = createDraft({ siteType, exchangeRate: "7" })
      const sameOrigin = origin + ":443/profile"
      expect(
        getAccountDialogSitePolicy(siteType, sameOrigin).allowCookieAutoImport,
      ).toBe(true)
      expect(getAccountFormIssues({ ...draft, url: sameOrigin })).toEqual([])
      for (const url of [
        foreignUrl,
        origin + ":8443",
        origin.replace("https:", "http:"),
      ]) {
        expect(
          getAccountDialogSitePolicy(siteType, url).allowCookieAutoImport,
        ).toBe(false)
        expect(getAccountFormIssues({ ...draft, url })).toContainEqual({
          field: "cookie",
          kind: "invalid",
        })
      }
    },
  )

  it("keeps Krill's redirect host usable without transferring a Cookie to its console", () => {
    const siteType = SITE_TYPES.KRILL
    const url = "https://www.krill-ai.net"
    const draft = createDraft({ siteType, exchangeRate: "7" })
    expect(
      getAccountDialogSitePolicy(siteType, url).allowCookieAutoImport,
    ).toBe(false)
    expect(getAccountFormIssues({ ...draft, url })).toContainEqual({
      field: "cookie",
      kind: "invalid",
    })
    expect(
      getAccountFormIssues({ ...draft, url, cookieAuthSessionCookie: "" }),
    ).toEqual([])
  })

  it("keeps Cookie import and validation on a self-hosted New API URL", () => {
    const siteType = SITE_TYPES.NEW_API
    const url = "https://gateway.example:8443/console"
    expect(
      getAccountDialogSitePolicy(siteType, url).allowCookieAutoImport,
    ).toBe(true)
    expect(
      getAccountFormIssues({
        ...createDraft({ siteType, exchangeRate: "7" }),
        url,
      }),
    ).toEqual([])
  })

  it("never imports a foreign Cookie for the fixed WorkBuddy console", () => {
    const siteType = SITE_TYPES.WORKBUDDY
    const policy = getAccountDialogSitePolicy(siteType, "https://other.example")
    expect(policy).toMatchObject({
      canonicalSiteUrl: "https://www.workbuddy.cn",
      lockSiteUrl: true,
      allowCookieAutoImport: false,
    })
    expect(
      normalizeAccountDialogDraftForSitePolicy({
        policy,
        draft: createDraft({
          siteType,
          cookieAuthSessionCookie: "session=foreign",
        }),
      }).cookieAuthSessionCookie,
    ).toBe("")
  })
  it("does not ask a personal WorkBuddy account for a currency conversion on manual entry or recovery", () => {
    const siteType = SITE_TYPES.WORKBUDDY
    const policy = getAccountDialogSitePolicy(
      siteType,
      "https://www.workbuddy.cn",
    )
    const draft = createDraft({
      siteType,
      exchangeRate: "",
      authType: AuthTypeEnum.AccessToken,
    })
    const normalized = normalizeAccountDialogDraftForSitePolicy({
      policy,
      draft,
    })
    expect(normalized.authType).toBe(AuthTypeEnum.Cookie)
    expect(Number(normalized.exchangeRate)).toBeGreaterThan(0)
    expect(
      normalizeAccountDialogDraftForSitePolicy({
        policy,
        draft: { ...normalized, exchangeRate: "8" },
      }).exchangeRate,
    ).toBe("8")
  })
  it.each([SITE_TYPES.UNKNOWN, SITE_TYPES.SUB2API])(
    "keeps Luna Cookie sessions browser-owned for %s",
    (siteType) => {
      const url = "https://luna-ai.shop/points"
      const policy = getAccountDialogSitePolicy(
        siteType,
        url,
        undefined,
        AuthTypeEnum.Cookie,
      )
      expect(policy).toMatchObject({
        usesBrowserCookieSession: true,
        allowCookieAuthSession: true,
        allowCookieAutoImport: false,
        allowSub2ApiRefreshTokenState: false,
      })
      const draft = createDraft({ siteType })
      expect(
        buildSub2ApiAuthFromAccountDialogDraft({ policy, draft }),
      ).toBeUndefined()
      expect(
        normalizeAccountDialogDraftForSitePolicy({ policy, draft }),
      ).toMatchObject({
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "",
        sub2apiUseRefreshToken: false,
        sub2apiRefreshToken: "",
        sub2apiTokenExpiresAt: null,
      })
    },
  )

  it("keeps independent sessions for Luna Access Token and ordinary Cookie import for lookalikes", () => {
    expect(
      getAccountDialogSitePolicy(
        SITE_TYPES.SUB2API,
        "https://luna-ai.shop",
        undefined,
        AuthTypeEnum.AccessToken,
      ),
    ).toMatchObject({
      allowCookieAutoImport: false,
      allowSub2ApiRefreshTokenState: true,
      openSub2ApiTokenDialogPostSave: true,
    })
    expect(
      getAccountDialogSitePolicy(
        SITE_TYPES.UNKNOWN,
        "https://luna-ai.shop.example.invalid",
      ).allowCookieAutoImport,
    ).toBe(true)
  })

  it("keeps Refable on the ambient session without importing a rotating Cookie", () => {
    const policy = getAccountDialogSitePolicy(SITE_TYPES.REFABLE)
    expect(policy).toMatchObject({
      usesBrowserCookieSession: true,
      allowCookieAuthSession: false,
      allowCookieAutoImport: false,
      supportsCookieValidation: false,
    })
    const normalized = normalizeAccountDialogDraftForSitePolicy({
      policy,
      draft: createDraft({ siteType: SITE_TYPES.REFABLE }),
    })
    expect(normalized.authType).toBe(AuthTypeEnum.Cookie)
    expect(normalized.cookieAuthSessionCookie).toBe("")
  })
  it.each([
    [SITE_TYPES.OPENROUTER, "OpenRouter"],
    [SITE_TYPES.SUB2API, "Sub2API"],
    [SITE_TYPES.AIHUBMIX, "AIHubMix"],
  ])("provides the user-facing label for %s", (siteType, siteTypeLabel) => {
    expect(getAccountDialogSitePolicy(siteType).siteTypeLabel).toBe(
      siteTypeLabel,
    )
  })

  it("locks OpenRouter to the canonical management-key account policy", () => {
    const policy = getAccountDialogSitePolicy(SITE_TYPES.OPENROUTER)

    expect(policy).toMatchObject({
      canonicalSiteUrl: "https://openrouter.ai",
      defaultSiteName: "OpenRouter",
      lockSiteUrl: true,
      forceAccessTokenAuth: true,
      requireUsername: false,
      requireUserId: false,
      allowCookieAuthSession: false,
    })
    expect(policy).not.toHaveProperty("credentialKind")
  })

  it.each([
    SITE_TYPES.SUB2API,
    SITE_TYPES.AIHUBMIX,
    SITE_TYPES.VO_API_V2,
    SITE_TYPES.OPENROUTER,
  ])("locks %s when access token is its only allowed auth type", (siteType) => {
    expect(getAccountDialogSitePolicy(siteType).forceAccessTokenAuth).toBe(true)
  })

  it("does not mistake cookie-only authentication for access-token locking", () => {
    expect(
      getAccountDialogSitePolicy(SITE_TYPES.SHAREDCHAT).forceAccessTokenAuth,
    ).toBe(false)
  })

  it.each([SITE_TYPES.SUB2API, SITE_TYPES.SHAREDCHAT, SITE_TYPES.VO_API_V2])(
    "does not require a username for %s",
    (siteType) => {
      expect(getAccountDialogSitePolicy(siteType).requireUsername).toBe(false)
    },
  )

  it("keeps usernames required for sites whose profile requires them", () => {
    expect(getAccountDialogSitePolicy(SITE_TYPES.NEW_API).requireUsername).toBe(
      true,
    )
  })

  it("returns independent policy objects for callers", () => {
    const firstSub2ApiPolicy = getAccountDialogSitePolicy(SITE_TYPES.SUB2API)
    firstSub2ApiPolicy.allowCookieAutoImport = true

    expect(
      getAccountDialogSitePolicy(SITE_TYPES.SUB2API).allowCookieAutoImport,
    ).toBe(false)

    const firstDefaultPolicy = getAccountDialogSitePolicy(SITE_TYPES.UNKNOWN)
    firstDefaultPolicy.forceAccessTokenAuth = true

    expect(
      getAccountDialogSitePolicy(SITE_TYPES.UNKNOWN).forceAccessTokenAuth,
    ).toBe(false)
  })

  it("keeps compatible site behavior as the default policy", () => {
    const policy = getAccountDialogSitePolicy(SITE_TYPES.UNKNOWN)
    const draft = createDraft()

    const normalized = normalizeAccountDialogDraftForSitePolicy({
      draft,
      policy,
    })

    expect(normalized.authType).toBe(AuthTypeEnum.Cookie)
    expect(normalized.cookieAuthSessionCookie).toBe("session=example")
    expect(normalized.checkIn.automaticExecutionEnabled).toBe(true)
    expect(normalized.sub2apiUseRefreshToken).toBe(false)
    expect(normalized.sub2apiRefreshToken).toBe("")
    expect(normalized.sub2apiTokenExpiresAt).toBeNull()
    expect(policy.requireUsername).toBe(true)
    expect(policy.requireUserId).toBe(true)
    expect(
      shouldAutoImportCookieAuthForAccountDialogSite({
        policy,
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "",
        url: "https://example.invalid",
      }),
    ).toBe(true)
  })

  it("does not fabricate method knowledge when normalizing a supported site", () => {
    const policy = getAccountDialogSitePolicy(SITE_TYPES.NEW_API)
    const draft = createDraft({
      siteType: SITE_TYPES.NEW_API,
      checkIn: {
        ...createEmptyAccountDialogDraft().checkIn,
        automaticExecutionEnabled: false,
      },
    })

    const normalized = normalizeAccountDialogDraftForSitePolicy({
      draft,
      policy,
    })

    expect(normalized.checkIn.automaticExecutionEnabled).toBe(false)
    expect(normalized.checkIn.methodKnowledge).toEqual(
      draft.checkIn.methodKnowledge,
    )
    expect(normalized.checkIn.selection).toEqual(draft.checkIn.selection)
  })

  it("derives shared auth and supplemental-auth facts from product profiles", async () => {
    vi.resetModules()
    const mockedGetAccountSiteProductProfile = vi.fn()
    vi.doMock("~/services/accounts/accountSiteProfile", async () => {
      const actual = await vi.importActual<
        typeof import("~/services/accounts/accountSiteProfile")
      >("~/services/accounts/accountSiteProfile")
      mockedGetAccountSiteProductProfile.mockImplementation((siteType) => {
        const profile = actual.getAccountSiteProductProfile(siteType)

        return siteType === SITE_TYPES.AIHUBMIX
          ? {
              ...profile,
              auth: {
                ...profile.auth,
                allowedAuthTypes: [AuthTypeEnum.AccessToken],
              },
              authSession: {
                ...profile.authSession,
                kind: actual.ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.None,
              },
            }
          : profile
      })

      return {
        ...actual,
        getAccountSiteProductProfile: mockedGetAccountSiteProductProfile,
      }
    })

    const { getAccountDialogSitePolicy: getIsolatedSitePolicy } =
      await import("~/features/AccountManagement/components/AccountDialog/form/sitePolicy")

    const sub2apiPolicy = getIsolatedSitePolicy(SITE_TYPES.SUB2API)
    expect(mockedGetAccountSiteProductProfile).toHaveBeenCalledWith(
      SITE_TYPES.SUB2API,
    )
    expect(sub2apiPolicy.allowCookieAuthSession).toBe(false)
    expect(sub2apiPolicy.allowSub2ApiRefreshTokenState).toBe(true)

    const aihubmixPolicy = getIsolatedSitePolicy(SITE_TYPES.AIHUBMIX)
    expect(mockedGetAccountSiteProductProfile).toHaveBeenCalledWith(
      SITE_TYPES.AIHUBMIX,
    )
    expect(aihubmixPolicy.allowCookieAuthSession).toBe(false)
    expect(aihubmixPolicy.allowSub2ApiRefreshTokenState).toBe(false)
    expect(aihubmixPolicy.deferSuccessForOneTimeKeyPostSaveFlow).toBe(true)
    expect(aihubmixPolicy.requireUsername).toBe(true)
    expect(aihubmixPolicy.requireUserId).toBe(true)

    vi.doUnmock("~/services/accounts/accountSiteProfile")
    vi.resetModules()
  })

  it("preserves draft identity when site policy normalization is a no-op", () => {
    const policy = getAccountDialogSitePolicy(SITE_TYPES.SUB2API)
    const draft = createDraft({
      siteType: SITE_TYPES.SUB2API,
      authType: AuthTypeEnum.AccessToken,
      cookieAuthSessionCookie: "",
      checkIn: {
        ...createEmptyAccountDialogDraft().checkIn,
        automaticExecutionEnabled: false,
      },
    })

    expect(
      normalizeAccountDialogDraftForSitePolicy({
        draft,
        policy,
      }),
    ).toBe(draft)
  })

  it("normalizes Sub2API auth without rewriting automatic check-in intent", () => {
    const policy = getAccountDialogSitePolicy(SITE_TYPES.SUB2API)
    const normalized = normalizeAccountDialogDraftForSitePolicy({
      draft: createDraft({ siteType: SITE_TYPES.SUB2API }),
      policy,
    })

    expect(normalized.authType).toBe(AuthTypeEnum.AccessToken)
    expect(normalized.cookieAuthSessionCookie).toBe("")
    expect(normalized.checkIn.automaticExecutionEnabled).toBe(true)
    expect(normalized.sub2apiUseRefreshToken).toBe(true)
    expect(normalized.sub2apiRefreshToken).toBe(" refresh-token ")
    expect(normalized.sub2apiTokenExpiresAt).toBe(123456)
    expect(
      shouldAutoImportCookieAuthForAccountDialogSite({
        policy,
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "",
        url: "https://example.invalid",
      }),
    ).toBe(false)
  })

  it("normalizes AIHubMix browser sessions without rewriting automatic check-in intent", () => {
    const policy = getAccountDialogSitePolicy(SITE_TYPES.AIHUBMIX)
    const normalized = normalizeAccountDialogDraftForSitePolicy({
      draft: createDraft({ siteType: SITE_TYPES.AIHUBMIX }),
      policy,
    })

    expect(normalized.authType).toBe(AuthTypeEnum.AccessToken)
    expect(normalized.cookieAuthSessionCookie).toBe("")
    expect(normalized.checkIn.automaticExecutionEnabled).toBe(true)
    expect(normalized.sub2apiUseRefreshToken).toBe(false)
    expect(normalized.sub2apiRefreshToken).toBe("")
    expect(normalized.sub2apiTokenExpiresAt).toBeNull()
    expect(
      shouldAutoImportCookieAuthForAccountDialogSite({
        policy,
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "",
        url: "https://example.invalid",
      }),
    ).toBe(false)
  })

  it("keeps cookie auto-import behind all required guards", () => {
    const policy = getAccountDialogSitePolicy(SITE_TYPES.UNKNOWN)

    expect(
      shouldAutoImportCookieAuthForAccountDialogSite({
        policy,
        authType: AuthTypeEnum.AccessToken,
        cookieAuthSessionCookie: "",
        url: "https://example.invalid",
      }),
    ).toBe(false)
    expect(
      shouldAutoImportCookieAuthForAccountDialogSite({
        policy,
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "session=example",
        url: "https://example.invalid",
      }),
    ).toBe(false)
    expect(
      shouldAutoImportCookieAuthForAccountDialogSite({
        policy,
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "",
        url: " ",
      }),
    ).toBe(false)
  })

  it("builds Sub2API refresh-token payloads only when the policy and draft enable them", () => {
    const sub2apiPolicy = getAccountDialogSitePolicy(SITE_TYPES.SUB2API)
    const defaultPolicy = getAccountDialogSitePolicy(SITE_TYPES.UNKNOWN)

    expect(
      buildSub2ApiAuthFromAccountDialogDraft({
        draft: createDraft({ siteType: SITE_TYPES.SUB2API }),
        policy: sub2apiPolicy,
      }),
    ).toEqual({
      refreshToken: "refresh-token",
      tokenExpiresAt: 123456,
    })

    expect(
      buildSub2ApiAuthFromAccountDialogDraft({
        draft: createDraft({ siteType: SITE_TYPES.SUB2API }),
        policy: defaultPolicy,
      }),
    ).toBeUndefined()

    expect(
      buildSub2ApiAuthFromAccountDialogDraft({
        draft: createDraft({
          siteType: SITE_TYPES.SUB2API,
          sub2apiUseRefreshToken: false,
        }),
        policy: sub2apiPolicy,
      }),
    ).toBeUndefined()
  })

  it("defers save completion so full coverage can use foreground interaction", () => {
    expect(
      shouldDeferAccountSaveSuccessForAccountDialogSite({
        policy: getAccountDialogSitePolicy(SITE_TYPES.AIHUBMIX),
        isAddMode: true,
        autoProvisionKeyOnAccountAdd: true,
        autoProvisionKeyOnAccountAddMode:
          ACCOUNT_KEY_AUTO_PROVISION_MODES.AllGroups,
        skipAutoProvisionKeyOnAccountAdd: false,
      }),
    ).toBe(true)
  })

  it("keeps deferred save decisions policy-driven", () => {
    expect(
      shouldDeferAccountSaveSuccessForAccountDialogSite({
        policy: getAccountDialogSitePolicy(SITE_TYPES.AIHUBMIX),
        isAddMode: true,
        autoProvisionKeyOnAccountAdd: true,
        autoProvisionKeyOnAccountAddMode:
          ACCOUNT_KEY_AUTO_PROVISION_MODES.Default,
        skipAutoProvisionKeyOnAccountAdd: false,
      }),
    ).toBe(true)

    expect(
      shouldDeferAccountSaveSuccessForAccountDialogSite({
        policy: getAccountDialogSitePolicy(SITE_TYPES.UNKNOWN),
        isAddMode: true,
        autoProvisionKeyOnAccountAdd: true,
        autoProvisionKeyOnAccountAddMode:
          ACCOUNT_KEY_AUTO_PROVISION_MODES.Default,
        skipAutoProvisionKeyOnAccountAdd: false,
      }),
    ).toBe(true)

    expect(
      shouldDeferAccountSaveSuccessForAccountDialogSite({
        policy: getAccountDialogSitePolicy(SITE_TYPES.AIHUBMIX),
        isAddMode: true,
        autoProvisionKeyOnAccountAdd: true,
        autoProvisionKeyOnAccountAddMode:
          ACCOUNT_KEY_AUTO_PROVISION_MODES.Default,
        skipAutoProvisionKeyOnAccountAdd: true,
      }),
    ).toBe(false)
  })

  it.each([
    ["free.supxh.xin", "https://free.supxh.xin"],
    [" GO.TOTER.ME/dashboard ", "https://go.toter.me"],
    ["http://free.supxh.xin", "http://free.supxh.xin"],
    ["https://go.toter.me:8443/dashboard", "https://go.toter.me:8443"],
    ["https://another.example/dashboard", "https://another.example"],
  ])("uses the selected Xiaoen deployment at %s", (url, expectedOrigin) => {
    const siteType = SITE_TYPES.XIAOEN
    const draft = createDraft({ siteType, exchangeRate: "7" })
    expect(
      getAccountDialogSitePolicy(siteType, url).allowCookieAutoImport,
    ).toBe(true)
    expect(getAccountFormIssues({ ...draft, url })).toEqual([])
    expect(
      getAccountFormIssues({ ...draft, url, cookieAuthSessionCookie: "" }),
    ).toEqual([])
    expect(normalizeAccountSiteProfileUrlForStorage({ siteType, url })).toBe(
      expectedOrigin,
    )
  })
})
