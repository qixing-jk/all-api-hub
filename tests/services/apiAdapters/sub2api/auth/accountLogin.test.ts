import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_PASSWORD_IDENTITIES } from "~/constants/accountLogin"
import { BROWSER_LOGIN_SESSION_KEYS } from "~/constants/browserLogin"
import {
  BROWSER_OAUTH_CONTENT_FAILURE_REASONS,
  BROWSER_OAUTH_REQUEST_FAILURE_REASONS,
} from "~/constants/browserOAuth"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import {
  discoverAccountLoginMethods,
  loginAccount,
} from "~/services/accountLogin"
import * as siteDefinitions from "~/services/accountSiteDefinitions"
import { getAccountLoginCapability } from "~/services/apiAdapters/registry"
import { sub2ApiAccountLogin } from "~/services/apiAdapters/sub2api/auth/accountLogin"
import { createSub2ApiOAuthFlow } from "~/services/apiAdapters/sub2api/auth/browserOAuth"
import { buildSub2ApiOAuthStartUrl } from "~/services/apiService/sub2api/oauth/protocol"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types/auth"

const dependencies = vi.hoisted(() => ({
  request: vi.fn(),
  createBrowser: vi.fn(),
  authenticate: vi.fn(),
  readSession: vi.fn(),
}))
vi.mock("~/services/accountBrowserSession", async (original) => ({
  ...(await original<typeof import("~/services/accountBrowserSession")>()),
  readAccountBrowserSessionFromTab: dependencies.readSession,
}))
vi.mock("~/services/apiTransport/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/apiTransport/request")>()),
  fetchApi: dependencies.request,
}))
vi.mock("~/services/browserOAuth/browserOAuth", () => ({
  createBrowserOAuthContext: dependencies.createBrowser,
}))

const origin = "https://sub2api.example"
const account = {
  site_url: origin + "/keys",
  site_type: SITE_TYPES.SUB2API,
  account_info: { id: "17", username: "display-name" },
}

describe("Sub2API adapter-owned OAuth login", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    dependencies.request.mockResolvedValue({
      code: 0,
      message: "success",
      data: {
        linuxdo_oauth_enabled: true,
        google_oauth_enabled: true,
        oidc_oauth_enabled: true,
        oidc_oauth_provider_name: "Company SSO",
      },
    })
    dependencies.createBrowser.mockReturnValue({
      authenticate: dependencies.authenticate,
    })
    dependencies.authenticate.mockResolvedValue({
      status: "authenticated",
      identity: "17",
      evidence: {},
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it("uses the deployment, username and check-in intent in an OAuth reminder", async () => {
    await loginAccount({
      account: { ...account, site_name: "  Gateway  " },
      methodId: "google",
      requestId: "check-in",
      checkIn: true,
    })
    expect(
      dependencies.createBrowser.mock.calls[0]?.[0].authorizationGuard,
    ).toMatchObject({
      provider: "Google",
      reminder: { site: "Gateway", account: "display-name", checkIn: true },
    })
  })

  it("exports the full renewable credential from the verified login context", async () => {
    const credential = {
      accessToken: "new-access",
      sub2apiAuth: {
        refreshToken: "new-refresh",
        tokenExpiresAt: 2000000000000,
      },
    }
    dependencies.authenticate.mockResolvedValue({
      status: "authenticated",
      identity: "17",
      credential,
    })
    await expect(
      loginAccount({
        account,
        methodId: "google",
        requestId: "recover",
        captureCredential: true,
      }),
    ).resolves.toMatchObject({ credential })
    expect(dependencies.authenticate).toHaveBeenCalledWith(
      expect.objectContaining({ captureCredential: true }),
    )
    expect(dependencies.createBrowser).toHaveBeenCalledWith(
      expect.objectContaining({ captureCredential: expect.any(Function) }),
    )
  })

  it.each(["renewable", "access-only", "absent"])(
    "captures %s credentials from the verified OAuth tab",
    async (kind) => {
      const sub2apiAuth = {
        refreshToken: "refresh",
        tokenExpiresAt: 2000000000000,
      }
      dependencies.readSession.mockResolvedValue(
        kind === "absent"
          ? null
          : {
              accessToken: "captured",
              ...(kind === "renewable" ? { sub2apiAuth } : {}),
            },
      )
      await loginAccount({
        account,
        methodId: "google",
        requestId: "capture",
        captureCredential: true,
      })
      const flow = dependencies.createBrowser.mock.calls[0]![0]
      expect(await flow.captureCredential(42, origin)).toEqual(
        kind === "absent"
          ? null
          : {
              accessToken: "captured",
              ...(kind === "renewable" ? { sub2apiAuth } : {}),
            },
      )
      expect(dependencies.readSession).toHaveBeenCalledWith({
        tabId: 42,
        baseUrl: origin,
        expectedOrigin: origin,
        siteType: SITE_TYPES.SUB2API,
        source: "current_tab",
      })
    },
  )

  it("does not offer OAuth on a split-origin deployment whose content flow needs same-origin API routes", async () => {
    const target = { ...account, site_url: "https://ai-router.dev/dashboard" }
    expect(sub2ApiAccountLogin.supports(target)).toBe(false)
    expect(await sub2ApiAccountLogin.discover(target)).toEqual([])
    expect(
      await sub2ApiAccountLogin.login({
        account: target,
        methodId: "google",
        requestId: "split-origin",
      }),
    ).toEqual({ status: "unsupported" })
    expect(dependencies.request).not.toHaveBeenCalled()
    expect(dependencies.createBrowser).not.toHaveBeenCalled()
  })

  it("preserves a non-authenticated browser result", async () => {
    dependencies.authenticate.mockResolvedValue({
      status: "interaction_required",
    })
    expect(
      await sub2ApiAccountLogin.login({
        account,
        methodId: "google",
        requestId: "needs-interaction",
      }),
    ).toEqual({ status: "interaction_required" })
  })

  it("rejects an unparsable Sub2API account URL", () => {
    expect(
      sub2ApiAccountLogin.supports({ ...account, site_url: "not a URL" }),
    ).toBe(false)
  })

  it("registers the real native capability without New API protocol metadata", () => {
    expect(getAccountLoginCapability(account)).toBe(sub2ApiAccountLogin)
    expect(
      siteDefinitions.getAccountSiteDefinition(SITE_TYPES.SUB2API)
        ?.accountLogin,
    ).toEqual({
      passwordIdentity: ACCOUNT_PASSWORD_IDENTITIES.Email,
      supportsCredentialRecovery: true,
      methods: [
        "github",
        "google",
        "linuxdo",
        "oidc",
        "dingtalk",
        "wechat",
        "password",
      ],
    })
  })

  it("discovers public native settings through the business entrypoint without starting login", async () => {
    expect(await discoverAccountLoginMethods(account)).toEqual([
      { id: "google", label: "Google" },
      { id: "linuxdo", label: "Linux DO" },
      { id: "oidc", label: "Company SSO" },
      { id: "password", label: "Password" },
    ])
    expect(dependencies.request).toHaveBeenCalledExactlyOnceWith(
      {
        baseUrl: origin,
        auth: { authType: AuthTypeEnum.None },
        directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
      },
      expect.objectContaining({
        endpoint: "/api/v1/settings/public",
        options: { method: "GET", cache: "no-store" },
      }),
    )
    expect(dependencies.createBrowser).not.toHaveBeenCalled()
  })

  it.each(["google", "linuxdo", "wechat"])(
    "dispatches %s with Sub2API actions and the saved ID",
    async (methodId) => {
      const before = structuredClone(account)
      expect(
        await loginAccount({ account, methodId, requestId: "native-login" }),
      ).toEqual({
        status: "authenticated",
        identity: "17",
      })
      expect(dependencies.createBrowser).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          id: "sub2api-" + methodId,
          concurrencyKey: BROWSER_LOGIN_SESSION_KEYS.Sub2Api,
          loginPath: "/login",
          prepareAction: RuntimeActionIds.ContentPrepareSub2ApiOAuth,
          prepareDetails: { loginProvider: methodId },
          completeAction: RuntimeActionIds.ContentCompleteSub2ApiOAuth,
        }),
      )
      expect(dependencies.authenticate).toHaveBeenCalledExactlyOnceWith({
        origin,
        expectedIdentity: "17",
        requestId: "native-login",
      })
      expect(account).toEqual(before)
      expect(dependencies.request).not.toHaveBeenCalled()
    },
  )

  it("binds configured Genius Programmer OAuth recovery to the saved UUID", async () => {
    const userId = "c3e487b6-1ae9-4359-be15-2afdbef70e18"
    dependencies.authenticate.mockResolvedValue({
      status: "authenticated",
      identity: userId,
    })
    await expect(
      loginAccount({
        account: {
          ...account,
          site_url: "https://codexcli.club",
          account_info: { id: userId, username: "display-name" },
        },
        methodId: "oidc",
        requestId: "genius-oauth",
      }),
    ).resolves.toEqual({ status: "authenticated", identity: userId })
    expect(dependencies.authenticate).toHaveBeenCalledExactlyOnceWith({
      origin: "https://codexcli.club",
      expectedIdentity: userId,
      requestId: "genius-oauth",
    })
  })

  it("binds OAuth recovery to a supported UUID on other Sub2API origins", async () => {
    const userId = "c3e487b6-1ae9-4359-be15-2afdbef70e18"
    dependencies.authenticate.mockResolvedValue({
      status: "authenticated",
      identity: userId,
    })
    await expect(
      loginAccount({
        account: {
          ...account,
          account_info: { id: userId },
        },
        methodId: "oidc",
        requestId: "unregistered-uuid",
      }),
    ).resolves.toEqual({ status: "authenticated", identity: userId })
    expect(dependencies.authenticate).toHaveBeenCalledExactlyOnceWith({
      origin,
      expectedIdentity: userId,
      requestId: "unregistered-uuid",
    })
  })

  it("honors the site definition's adopted methods and login route", async () => {
    const definition = siteDefinitions.getAccountSiteDefinition(
      SITE_TYPES.SUB2API,
    )!
    definition.accountLogin = { methods: ["google"] }
    definition.onboarding!.routes.loginPath = "/sign-in"
    vi.spyOn(siteDefinitions, "getAccountSiteDefinition").mockReturnValue(
      definition,
    )
    expect(await sub2ApiAccountLogin.discover(account)).toEqual([
      { id: "google", label: "Google" },
    ])
    expect(
      await sub2ApiAccountLogin.login({
        account,
        methodId: "github",
        requestId: "one",
      }),
    ).toEqual({
      status: "unsupported",
    })
    await sub2ApiAccountLogin.login({
      account,
      methodId: "google",
      requestId: "two",
    })
    expect(dependencies.createBrowser).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        loginPath: "/sign-in",
        prepareDetails: { loginProvider: "google" },
      }),
    )
  })

  it.each(["", " ", "display-name", "0", "-1", "1.5"])(
    "requires a valid saved Sub2API ID: %j",
    async (id) => {
      expect(
        await loginAccount({
          account: { ...account, account_info: { id, username: "17" } },
          methodId: "linuxdo",
          requestId: "login",
        }),
      ).toEqual({ status: "failed" })
      expect(dependencies.createBrowser).not.toHaveBeenCalled()
    },
  )

  it.each([
    "not a URL",
    "ftp://sub2api.example",
    "https://user:secret@sub2api.example",
  ])(
    "rejects unsupported URL %s without browser or API requests",
    async (site_url) => {
      const target = { ...account, site_url }
      expect(await discoverAccountLoginMethods(target)).toEqual([])
      expect(
        await loginAccount({
          account: target,
          methodId: "google",
          requestId: "login",
        }),
      ).toEqual({ status: "unsupported" })
      expect(dependencies.request).not.toHaveBeenCalled()
      expect(dependencies.createBrowser).not.toHaveBeenCalled()
    },
  )

  it("keeps other adapters and unimplemented methods outside its capability", async () => {
    expect(
      sub2ApiAccountLogin.supports({
        ...account,
        site_type: SITE_TYPES.NEW_API,
      }),
    ).toBe(false)
    for (const methodId of [
      "unimplemented",
      "discord",
      "custom-oidc",
      "../bind",
    ]) {
      expect(
        await loginAccount({ account, methodId, requestId: "login" }),
      ).toEqual({ status: "unsupported" })
    }
    expect(dependencies.createBrowser).not.toHaveBeenCalled()
  })

  it("fails discovery on a malformed native envelope without protocol fallback", async () => {
    dependencies.request.mockResolvedValue({
      success: true,
      data: { linuxdo_oauth: true },
    })
    await expect(discoverAccountLoginMethods(account)).rejects.toThrow()
    expect(dependencies.request).toHaveBeenCalledTimes(1)
    expect(dependencies.createBrowser).not.toHaveBeenCalled()
  })

  it("accepts only its bound backend start and final redirect", () => {
    const flow = createSub2ApiOAuthFlow({
      origin,
      provider: "google",
      requestId: "login",
      loginPath: "/login",
    })
    const startUrl = new URL(
      buildSub2ApiOAuthStartUrl(origin, "google", "login"),
    )
    expect(flow.isAuthorizationUrl(startUrl)).toBe(true)
    for (const replacement of [
      origin + "/api/v1/auth/oauth/google/bind/start",
      buildSub2ApiOAuthStartUrl("https://other.example", "google", "login"),
      buildSub2ApiOAuthStartUrl(origin, "github", "login"),
      buildSub2ApiOAuthStartUrl(origin, "google", "another"),
      startUrl.href + "&intent=bind_current_user",
    ])
      expect(flow.isAuthorizationUrl(new URL(replacement))).toBe(false)

    expect(
      flow.isCompletionUrl(
        new URL("/dashboard?all_api_hub_login=login", origin),
        origin,
      ),
    ).toBe(true)
    for (const path of [
      "/dashboard",
      "/dashboard?all_api_hub_login=another",
      "/auth/oauth/callback",
    ]) {
      expect(flow.isCompletionUrl(new URL(path, origin), origin)).toBe(false)
    }
    expect(
      flow.isCompletionUrl(
        new URL("/dashboard?all_api_hub_login=login", "https://other.example"),
        origin,
      ),
    ).toBe(false)
  })

  it("maps Sub2API preparation and completion outcomes without accepting malformed identity", () => {
    const flow = createSub2ApiOAuthFlow({
      origin,
      provider: "google",
      requestId: "login",
      loginPath: "/login",
    })
    expect(
      flow.parsePreparation({
        success: true,
        authorizationUrl: "https://idp.example/start",
      }),
    ).toEqual({ authorizationUrl: "https://idp.example/start" })
    expect(flow.parsePreparation({ success: true })).toBeNull()
    expect(
      flow.parsePreparation({
        reason: BROWSER_OAUTH_CONTENT_FAILURE_REASONS.InteractionRequired,
      }),
    ).toMatchObject({ status: "interaction_required" })
    expect(
      flow.parsePreparation({
        reason: BROWSER_OAUTH_CONTENT_FAILURE_REASONS.Unsupported,
      }),
    ).toEqual({
      status: "unsupported",
    })
    expect(
      flow.parsePreparation({
        reason: BROWSER_OAUTH_REQUEST_FAILURE_REASONS.Uncertain,
      }),
    ).toMatchObject({
      status: "uncertain",
    })
    expect(flow.parsePreparation({ success: false })).toBeNull()
    expect(
      flow.parseCompletion({
        reason: BROWSER_OAUTH_CONTENT_FAILURE_REASONS.IdentityMismatch,
      }),
    ).toEqual({
      status: "identity_mismatch",
    })
    expect(
      flow.parseCompletion({
        reason: BROWSER_OAUTH_CONTENT_FAILURE_REASONS.InteractionRequired,
      }),
    ).toEqual({
      status: "interaction_required",
    })
    expect(
      flow.parseCompletion({ success: true, identity: "display-name" }),
    ).toEqual({ status: "invalid" })
    expect(flow.parseCompletion({ success: true, identity: "17" })).toEqual({
      status: "verified",
      identity: "17",
      evidence: undefined,
    })
  })
})

it("exposes OAuth and password configuration for the account editor", () => {
  const methods = sub2ApiAccountLogin.methods
  expect(methods.find((method) => method.id === "password")).toMatchObject({
    configuration: { kind: "password" },
  })
  expect(
    methods.filter((method) => method.id !== "password").length,
  ).toBeGreaterThan(0)
  for (const method of methods.filter((method) => method.id !== "password")) {
    expect(method.configuration).toEqual({ kind: "none" })
  }
})
