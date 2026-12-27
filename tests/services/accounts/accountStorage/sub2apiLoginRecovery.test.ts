import { beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_LOGIN_METHODS } from "~/constants/accountLogin"
import { BROWSER_LOGIN_STATUS } from "~/constants/browserLogin"
import { SITE_TYPES } from "~/constants/siteType"
import { TEMP_CONTEXT_MODES } from "~/constants/tempContextMode"
import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { validateAndUpdateAccount } from "~/services/accounts/editing/accountUpdate"
import { refreshStoredAccount } from "~/services/accounts/refresh/refreshStoredAccount"
import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import { fetchSub2ApiKeys } from "~/services/apiService/sub2api/keys"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { maybeCaptureDailyBalanceSnapshot } from "~/services/history/dailyBalanceHistory/capture"
import { createAccountModelPricingRequest } from "~/services/modelCatalog/accountRequest"
import { loadAccountCatalogRuntimeKeys } from "~/services/modelCatalog/loader"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { normalizeTempWindowFallbackPreferences } from "~/services/preferences/tempWindowFallbackPreferences"
import {
  PROTECTION_BYPASS_CAPABILITY_KINDS,
  PROTECTION_BYPASS_DECISION_RESULTS,
  PROTECTION_BYPASS_EXECUTION_KINDS,
  type ProtectionBypassExecuteRequest,
} from "~/services/protectionBypass/contracts"
import { evaluateProtectionBypassPolicy } from "~/services/protectionBypass/policy"
import { normalizeProtectionBypassPreferences } from "~/services/protectionBypass/preferencePolicy"
import { AuthTypeEnum, SiteHealthStatus, type SiteAccount } from "~/types"
import { registerBackgroundProtectionBypassExecutor } from "~/utils/browser/tempWindowFetch"
import { createCheckInConfig } from "~~/tests/services/apiAdapters/checkInFixtures"
import { modelListExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const deps = vi.hoisted(() => ({
  storage: new Map<string, unknown>(),
  login: vi.fn(),
  browser: vi.fn(),
  identity: vi.fn(),
}))
vi.mock("@plasmohq/storage", () => ({
  Storage: class {
    async get(key: string) {
      return structuredClone(deps.storage.get(key))
    }
    async set(key: string, value: unknown) {
      deps.storage.set(key, structuredClone(value))
    }
    async remove(key: string) {
      deps.storage.delete(key)
    }
  },
}))
vi.mock("~/services/accountLogin", () => ({ loginAccount: deps.login }))
vi.mock("~/services/apiService/sub2api/auth/browserAuth", async (original) => ({
  ...(await original<
    typeof import("~/services/apiService/sub2api/auth/browserAuth")
  >()),
  recoverSub2ApiBrowserAuth: deps.browser,
}))
vi.mock("~/services/apiService/sub2api/auth/authIdentity", () => ({
  fetchSub2ApiAuthIdentity: deps.identity,
}))
vi.mock("~/services/preferences/userPreferences", () => ({
  userPreferences: { getPreferences: async () => DEFAULT_PREFERENCES },
}))
vi.mock("~/services/history/usageHistory/scheduler", () => ({
  usageHistoryScheduler: {
    runAfterRefreshSync: vi.fn().mockResolvedValue(null),
  },
}))
vi.mock("~/services/history/dailyBalanceHistory/capture", () => ({
  maybeCaptureDailyBalanceSnapshot: vi.fn(),
}))

describe("stored Sub2API account login recovery", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    deps.storage.clear()
    await accountConfigStore.mutate((config) => {
      config.accounts = [
        {
          id: "saved",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://sub2api.example",
          site_name: "Sub2API",
          authType: AuthTypeEnum.AccessToken,
          account_info: {
            id: "17",
            access_token: "expired",
            username: "member",
          },
          checkIn: createCheckInConfig(SITE_TYPES.SUB2API, {
            automaticExecutionEnabled: false,
          }),
          login: {
            methodId: ACCOUNT_LOGIN_METHODS.Password,
            credentials: {
              username: "member@example.com",
              password: "fixture",
            },
            automaticRecovery: true,
          },
        } as SiteAccount,
      ]
      return { changed: true, result: undefined }
    })
    deps.browser.mockResolvedValue({
      accessToken: "rejected-browser-token",
      userId: "17",
      source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
    })
    deps.login.mockResolvedValue({
      status: BROWSER_LOGIN_STATUS.Authenticated,
      identity: "17",
      credential: {
        accessToken: "login-access",
        sub2apiAuth: {
          refreshToken: "login-refresh",
          tokenExpiresAt: 2000000000000,
        },
      },
    })
    deps.identity.mockImplementation(async (request: ApiServiceRequest) => {
      if (request.auth.accessToken !== "login-access") {
        throw new ApiError(
          "expired",
          401,
          "/api/v1/auth/me",
          API_ERROR_CODES.HTTP_401,
        )
      }
      return {
        identity: {
          userId: "17",
          username: "member",
          balanceUsd: 2.5,
        },
      }
    })
  })

  it("does not record a daily balance for a different Sub2API user", async () => {
    deps.identity.mockResolvedValueOnce({
      identity: { userId: "18", username: "other", balanceUsd: 99 },
    })
    expect(
      await refreshStoredAccount("saved", true, {
        includeTodayCashflow: false,
      }),
    ).toBeNull()
    expect(maybeCaptureDailyBalanceSnapshot).not.toHaveBeenCalled()
    expect(deps.login).not.toHaveBeenCalled()
  })

  const display = {
    id: "saved",
    siteType: SITE_TYPES.SUB2API,
    baseUrl: "https://sub2api.example",
    userId: "17",
    token: "stale-display-token",
    authType: AuthTypeEnum.AccessToken,
  }

  it.each([
    { phase: "before", browserReads: 0 },
    { phase: "during", browserReads: 1 },
  ])(
    "leaves the previous account untouched when catalog enrichment is cancelled $phase browser recovery",
    async ({ browserReads }) => {
      const controller = new AbortController()
      const request = createAccountModelPricingRequest(
        display,
        controller.signal,
      )
      const endpoint = "/api/v1/keys"
      const runner = vi.fn().mockImplementationOnce(async () => {
        if (!browserReads) controller.abort()
        throw new ApiError("expired", 401, endpoint, API_ERROR_CODES.HTTP_401)
      })
      deps.browser.mockImplementation(async () => {
        controller.abort()
        return {
          accessToken: "obsolete-browser-access",
          userId: "17",
          source: ACCOUNT_BROWSER_SESSION_SOURCES.TEMP_WINDOW,
        }
      })
      const result = executeAuthenticatedSub2ApiRequest(
        request,
        endpoint,
        runner,
      )
      await expect.soft(result).rejects.toMatchObject({ name: "AbortError" })
      expect.soft(deps.browser).toHaveBeenCalledTimes(browserReads)
      expect.soft(runner).toHaveBeenCalledOnce()
      expect(deps.login).not.toHaveBeenCalled()
      expect(
        (await accountQueries.getAccountById(display.id))?.account_info
          .access_token,
      ).toBe("expired")
    },
  )

  it("recovers a Model List key read from the browser and reuses its saved session for enrichment without logging in", async () => {
    await accountConfigStore.mutateAccount(display.id, (account) => ({
      changed: true,
      nextAccount: {
        ...account,
        login: { ...account.login!, automaticRecovery: false },
      },
      result: undefined,
    }))
    deps.browser.mockResolvedValue({
      accessToken: "browser-access",
      userId: "17",
      source: ACCOUNT_BROWSER_SESSION_SOURCES.TEMP_WINDOW,
    })
    const inventory = {
      code: 0,
      message: "ok",
      data: { items: [], total: 0, pages: 1 },
    }
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json(
          { code: "TOKEN_EXPIRED", message: "expired" },
          { status: 401 },
        ),
      )
      .mockResolvedValueOnce(Response.json(inventory))
    const execute = vi
      .fn()
      .mockImplementation(
        async ({ execution, task }: ProtectionBypassExecuteRequest) => {
          const decision = evaluateProtectionBypassPolicy({
            execution:
              execution.kind === PROTECTION_BYPASS_EXECUTION_KINDS.Automatic
                ? execution
                : undefined,
            task,
            policy: normalizeProtectionBypassPreferences(
              normalizeTempWindowFallbackPreferences(
                DEFAULT_PREFERENCES.tempWindowFallback,
              ),
            ),
            capability: {
              kind: PROTECTION_BYPASS_CAPABILITY_KINDS.Available,
              adapter: TEMP_CONTEXT_MODES.Tab,
            },
          })
          return decision.kind === PROTECTION_BYPASS_DECISION_RESULTS.Allowed
            ? { success: true, status: 200, data: inventory }
            : {
                success: false,
                error: decision.reason,
                code: API_ERROR_CODES.TEMP_WINDOW_POLICY_CONTEXT_INVALID,
              }
        },
      )
    const unregister = registerBackgroundProtectionBypassExecutor({ execute })
    try {
      await expect(
        loadAccountCatalogRuntimeKeys(buildDisplaySiteData(display)),
      ).resolves.toEqual([])
      expect(deps.browser).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          expectedUserId: "17",
          protectionBypassExecution: modelListExecution,
        }),
      )
      expect(
        (await accountQueries.getAccountById(display.id))?.account_info
          .access_token,
      ).toBe("browser-access")
      await fetchSub2ApiKeys(createAccountModelPricingRequest(display))
      expect(
        fetch.mock.calls.map(([, options]) =>
          new Headers(options?.headers).get("Authorization"),
        ),
      ).toEqual(["Bearer expired", "Bearer browser-access"])
      expect(execute).toHaveBeenCalledOnce()
      expect(execute.mock.calls[0]?.[0]).toMatchObject({
        execution: { kind: "automatic", feature: "model_list" },
        task: {
          kind: "explicit_page_fetch",
          params: {
            fetchOptions: {
              method: "GET",
              headers: { Authorization: "Bearer browser-access" },
            },
          },
        },
      })
      expect(deps.login).not.toHaveBeenCalled()
    } finally {
      unregister()
      fetch.mockRestore()
    }
  })

  it("logs in after the recovered browser token is rejected, then retains the new pair through refresh persistence", async () => {
    const loaded = (await accountQueries.getAccountById("saved"))!
    const result = await refreshStoredAccount("saved", true, {
      includeTodayCashflow: false,
    })

    expect(deps.login).toHaveBeenCalledTimes(1)
    expect(result?.account?.health.status).toBe(SiteHealthStatus.Healthy)
    expect(await accountQueries.getAccountById("saved")).toMatchObject({
      account_info: {
        access_token: "login-access",
        balance: {
          positions: [
            expect.objectContaining({
              asset: { kind: "currency", code: "USD" },
              amount: expect.objectContaining({
                status: "known",
                value: "2.5",
              }),
            }),
          ],
        },
      },
      sub2apiAuth: {
        refreshToken: "login-refresh",
        tokenExpiresAt: 2000000000000,
      },
    })

    const saved = await validateAndUpdateAccount({
      accountId: loaded.id,
      url: loaded.site_url,
      siteName: "Sub2API",
      username: "member",
      userId: "17",
      accessToken: "expired",
      exchangeRate: "7",
      notes: "unrelated edit",
      tagIds: [],
      checkInConfig: loaded.checkIn,
      siteType: SITE_TYPES.SUB2API,
      authType: AuthTypeEnum.AccessToken,
      cookieAuthSessionCookie: "",
      options: {
        deferDataRefresh: true,
        loadedSub2ApiAuth: {
          siteUrl: loaded.site_url,
          userId: "17",
          accessToken: "expired",
        },
      },
    })
    expect(saved.success).toBe(true)
    expect(await accountQueries.getAccountById("saved")).toMatchObject({
      notes: "unrelated edit",
      account_info: { access_token: "login-access" },
      sub2apiAuth: {
        refreshToken: "login-refresh",
        tokenExpiresAt: 2000000000000,
      },
    })
  })
})
