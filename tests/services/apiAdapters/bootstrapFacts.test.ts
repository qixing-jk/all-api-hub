import { beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_SITE_TYPES, SITE_TYPES } from "~/constants/siteType"
import { getSiteName } from "~/services/accounts/identity/siteName"
import { aihubmixAccountBootstrap } from "~/services/apiAdapters/aihubmix/account/accountBootstrap"
import { createNewApiAccountBootstrap } from "~/services/apiAdapters/newApi/account/accountBootstrap"
import { createNewApiAccountCompletion } from "~/services/apiAdapters/newApi/account/accountCompletion"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { sub2ApiAccountBootstrap } from "~/services/apiAdapters/sub2api/account/accountBootstrap"
import { voApiV2AccountBootstrap } from "~/services/apiAdapters/voapiV2/accountBootstrap"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"

import { createAccountCompletionHelpersMock } from "./checkInFixtures"

const { requestData, requestEnvelope, fetchApi } = vi.hoisted(() => ({
  requestData: vi.fn(),
  requestEnvelope: vi.fn(),
  fetchApi: vi.fn(),
}))

vi.mock("~/services/apiTransport/request", async (importOriginal) => ({
  ...(await importOriginal()),
  fetchApi,
}))

vi.mock("~/services/apiService/newApiFamily/request", () => ({
  newApiFamilyRequests: { data: requestData, envelope: requestEnvelope },
}))

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://bootstrap.example.com",
  auth: { authType: AuthTypeEnum.None },
}

describe("provider-neutral bootstrap facts", () => {
  beforeEach(() => vi.resetAllMocks())

  it.each([SITE_TYPES.APIYI, SITE_TYPES.LAOZHANG])(
    "reads existing %s credentials without issuing or rotating one",
    async (siteType) => {
      requestData.mockResolvedValue({
        id: 42,
        username: "owner",
        access_token: null,
      })
      const bootstrap = createNewApiAccountBootstrap(siteType)
      await expect(
        bootstrap.getOrCreateAccessToken({
          ...request,
          auth: { authType: AuthTypeEnum.Cookie, userId: "42" },
        }),
      ).resolves.toMatchObject({ username: "owner", access_token: "" })
      expect(requestData).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
        credentialRecovery: "read",
        endpoint: "/api/user/self",
      })
      expect(requestEnvelope).not.toHaveBeenCalled()
    },
  )

  it.each([
    SITE_TYPES.NEW_API,
    SITE_TYPES.VELOERA,
    SITE_TYPES.ANYROUTER,
    SITE_TYPES.WONG_GONGYI,
  ])(
    "reuses explicit support facts for %s without another probe",
    async (siteType) => {
      const bootstrap = createNewApiAccountBootstrap(siteType)
      for (const checkInSupported of [true, false]) {
        await expect(
          bootstrap.fetchCheckInSupport(request, { checkInSupported }),
        ).resolves.toBe(checkInSupported)
      }
      expect(requestData).not.toHaveBeenCalled()
      expect(requestEnvelope).not.toHaveBeenCalled()
    },
  )

  it.each(
    ACCOUNT_SITE_TYPES.filter(
      (siteType) => getSiteTypeCapabilities(siteType).account?.bootstrap,
    ),
  )(
    "exposes only product facts from the registered %s bootstrap adapter",
    async (siteType) => {
      requestData.mockResolvedValue({
        system_name: "Portal",
        price: 7,
        checkin_enabled: false,
        check_in_enabled: true,
        theme: "default",
        private_field: "ignored",
      })
      fetchApi.mockResolvedValue({
        code: 0,
        message: "ok",
        data: { site_name: "Portal", private_field: "ignored" },
      })
      const bootstrapRequest =
        siteType === SITE_TYPES.XIAOEN
          ? {
              directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
              baseUrl: "https://free.supxh.xin",
              auth: {
                authType: AuthTypeEnum.Cookie,
                cookie: "auth_token=bootstrap-fixture",
                userId: "xiaoen-fixture-user",
              },
            }
          : siteType === SITE_TYPES.PMPLAN
            ? {
                ...request,
                auth: {
                  authType: AuthTypeEnum.Cookie,
                  cookie: "pmplan_session=bootstrap-fixture",
                  userId: "42",
                },
              }
            : request
      if (siteType === SITE_TYPES.QULINK) {
        requestData.mockResolvedValue({
          name: "Qulink",
          announcement: "Private notice",
        })
      }
      if (siteType === SITE_TYPES.XIAOEN) {
        fetchApi.mockResolvedValue({
          success: true,
          data: {
            id: "xiaoen-fixture-user",
            username: "owner",
            private_field: "ignored",
          },
        })
      }
      if (siteType === SITE_TYPES.PMAPI) {
        // PM-API's own envelope (`{data, message, success}`) on its status route.
        fetchApi.mockResolvedValue({
          success: true,
          message: "",
          data: {
            name: "Portal",
            checkin_enabled: false,
            private_field: "ignored",
          },
        })
      }
      if (siteType === SITE_TYPES.PMPLAN) {
        fetchApi.mockResolvedValue({
          user: { id: 42, username: "owner", private_field: "ignored" },
          checkin: {
            checked_in_today: false,
            can_checkin: true,
            today: "2026-11-28",
            streak: 0,
          },
        })
      }
      const bootstrap = getSiteTypeCapabilities(siteType).account!.bootstrap!
      const facts = await bootstrap.loadBootstrapFacts(bootstrapRequest)
      if (siteType === SITE_TYPES.QULINK) {
        expect(facts).toEqual({ displayName: "Qulink" })
        expect(
          await getSiteTypeCapabilities(siteType).site!.notice!.fetch(
            bootstrapRequest,
          ),
        ).toBe("Private notice")
      }
      if (siteType === SITE_TYPES.XIAOEN) {
        expect(facts).toEqual({
          displayName: "肖恩 AI",
          checkInSupported: true,
        })
        expect(fetchApi).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            baseUrl: bootstrapRequest.baseUrl,
            cookieSession: expect.objectContaining({
              cookieHeader: "auth_token=bootstrap-fixture",
            }),
          }),
          expect.objectContaining({ endpoint: "/api/auth/me" }),
          false,
        )
      }
      if (siteType === SITE_TYPES.PMPLAN) {
        expect(facts).toEqual({
          displayName: "PM-Plan",
          checkInSupported: true,
        })
        expect(fetchApi).toHaveBeenCalledWith(
          expect.objectContaining({
            baseUrl: bootstrapRequest.baseUrl,
            cookieSession: expect.objectContaining({
              cookieHeader: "pmplan_session=bootstrap-fixture",
            }),
          }),
          expect.objectContaining({ endpoint: "/api/me" }),
          false,
        )
      }
      expect(Object.keys(facts).length).toBeGreaterThan(0)
      for (const key of Object.keys(facts)) {
        expect([
          "displayName",
          "defaultExchangeRate",
          "frontendTheme",
          "checkInSupported",
        ]).toContain(key)
      }
    },
  )

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.VELOERA])(
    "shares one bootstrap snapshot for %s account completion",
    async (siteType) => {
      requestData.mockImplementation(async (_request, options) => {
        if (options.endpoint === "/api/user/self")
          return { id: 1, username: "alice", access_token: "token" }
        if (options.endpoint === "/api/status")
          return {
            system_name: "Portal",
            stripe_unit_price: "6.8",
            checkin_enabled: true,
            check_in_enabled: true,
          }
        throw new Error(`Unexpected endpoint: ${options.endpoint}`)
      })
      const { helpers } = createAccountCompletionHelpersMock(siteType, {
        automaticExecutionEnabled: true,
      })
      helpers.fetchSiteName.mockImplementation((facts) =>
        getSiteName(request.baseUrl, siteType, facts),
      )
      const result = await createNewApiAccountCompletion(siteType).complete(
        {
          url: request.baseUrl,
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: { userId: "1", siteType },
          context: {},
        },
        helpers,
      )
      expect(result).toMatchObject({
        siteName: "Portal",
        username: "alice",
        exchangeRate: 6.8,
      })
      expect(helpers.createInitialCheckInConfig).toHaveBeenCalledWith({
        supported: true,
      })
      expect(
        requestData.mock.calls.filter(
          ([, options]) => options.endpoint === "/api/status",
        ),
      ).toHaveLength(1)
    },
  )

  it.each([SITE_TYPES.ANYROUTER, SITE_TYPES.WONG_GONGYI])(
    "preserves independent support detection for %s without probing it during metadata loading",
    async (siteType) => {
      requestData.mockResolvedValue({ system_name: "Portal" })
      requestEnvelope.mockResolvedValue({
        success: true,
        data: { enabled: true, checked_in: false },
      })
      const bootstrap = createNewApiAccountBootstrap(siteType)
      const facts = await bootstrap.loadBootstrapFacts(request)
      expect(requestEnvelope).not.toHaveBeenCalled()
      await expect(bootstrap.fetchCheckInSupport(request, facts)).resolves.toBe(
        true,
      )
      expect(requestData).toHaveBeenCalledTimes(1)
      expect(requestEnvelope).toHaveBeenCalledTimes(
        siteType === SITE_TYPES.WONG_GONGYI ? 1 : 0,
      )
    },
  )

  it.each([
    [{ enabled: true, checked_in: false }, true],
    [{ enabled: true, checked_in: true }, true],
    [{ enabled: false, checked_in: false }, false],
    [undefined, false],
  ])(
    "preserves WONG support independently of today's check-in %j",
    async (data, supported) => {
      requestEnvelope.mockResolvedValue({ success: true, data })
      const bootstrap = createNewApiAccountBootstrap(SITE_TYPES.WONG_GONGYI)
      await expect(bootstrap.fetchCheckInSupport(request, {})).resolves.toBe(
        supported,
      )
      expect(requestData).not.toHaveBeenCalled()
      expect(requestEnvelope).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          auth: { authType: AuthTypeEnum.AccessToken },
        }),
        expect.objectContaining({
          endpoint: "/api/user/checkin",
          options: { method: "GET", cache: "no-store" },
        }),
      )
    },
  )

  it.each([
    [{ price: 2.5, stripe_unit_price: 3, PaymentUSDRate: 4 }, 2.5],
    [{ price: 0, stripe_unit_price: 3, PaymentUSDRate: 4 }, 3],
    [{ stripe_unit_price: -1, PaymentUSDRate: 4 }, 4],
    [{ price: "invalid", stripe_unit_price: 3 }, 3],
    [{ price: Infinity, PaymentUSDRate: 4 }, Infinity],
    [{ price: "2.5", PaymentUSDRate: 4 }, 2.5],
    [{ price: "0", stripe_unit_price: "3.5", PaymentUSDRate: 4 }, 3.5],
    [{ price: "-2", stripe_unit_price: "invalid", PaymentUSDRate: "4.5" }, 4.5],
    [{ price: "  ", stripe_unit_price: " 6.8 " }, 6.8],
    [{ price: true, stripe_unit_price: 3 }, 3],
    [{ price: [2.5], PaymentUSDRate: 4 }, 4],
  ])(
    "returns numeric exchange rates while preserving field precedence for %j",
    async (status, rate) => {
      requestData.mockResolvedValue(status)
      await expect(
        createNewApiAccountBootstrap(SITE_TYPES.NEW_API).loadBootstrapFacts(
          request,
        ),
      ).resolves.toEqual({ defaultExchangeRate: rate })
    },
  )

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.VELOERA])(
    "does not repeat an empty optional status lookup for %s",
    async (siteType) => {
      requestData.mockRejectedValue(new Error("offline"))
      const bootstrap = createNewApiAccountBootstrap(siteType)
      const facts = await bootstrap.loadBootstrapFacts(request)
      expect(facts).toEqual({})
      await expect(
        bootstrap.fetchCheckInSupport(request, facts),
      ).resolves.toBeUndefined()
      expect(requestData).toHaveBeenCalledTimes(1)
    },
  )

  it("ignores malformed optional metadata without blocking bootstrap", async () => {
    requestData.mockResolvedValue({
      system_name: {},
      theme: 12,
      checkin_enabled: "false",
      price: NaN,
    })
    await expect(
      createNewApiAccountBootstrap(SITE_TYPES.NEW_API).loadBootstrapFacts(
        request,
      ),
    ).resolves.toEqual({})
  })

  it.each([undefined, null, "", "   ", 42, {}])(
    "keeps missing or malformed Sub2API names optional (%j)",
    async (site_name) => {
      fetchApi.mockResolvedValue({
        code: 0,
        message: "ok",
        data: { site_name },
      })
      await expect(
        sub2ApiAccountBootstrap.loadBootstrapFacts(request),
      ).resolves.toEqual({ checkInSupported: false })
    },
  )

  it("keeps Sub2API bootstrap available when public settings fail", async () => {
    fetchApi.mockRejectedValue(new Error("offline"))
    await expect(
      sub2ApiAccountBootstrap.loadBootstrapFacts(request),
    ).resolves.toEqual({ checkInSupported: false })
  })

  it("maps Sub2API public settings directly to product facts", async () => {
    fetchApi.mockResolvedValue({
      code: 0,
      message: "ok",
      data: { site_name: "  Sub2 Portal  " },
    })
    await expect(
      sub2ApiAccountBootstrap.loadBootstrapFacts(request),
    ).resolves.toEqual({
      displayName: "Sub2 Portal",
      checkInSupported: false,
    })
    expect(fetchApi).toHaveBeenCalledWith(
      request,
      expect.objectContaining({ endpoint: "/api/v1/settings/public" }),
    )
  })

  it.each([
    ["AIHubMix", aihubmixAccountBootstrap, false],
    ["VoAPI", voApiV2AccountBootstrap, true],
  ] as const)(
    "keeps static bootstrap defaults for %s",
    async (displayName, bootstrap, checkInSupported) => {
      await expect(bootstrap.loadBootstrapFacts(request)).resolves.toEqual({
        displayName,
        checkInSupported,
        defaultExchangeRate: 7.2,
      })
      expect(fetchApi).not.toHaveBeenCalled()
      expect(requestData).not.toHaveBeenCalled()
    },
  )

  it("normalizes Veloera metadata and reuses the snapshot for check-in support", async () => {
    requestData.mockResolvedValue({
      system_name: "Example Portal",
      price: 7.2,
      theme: "default",
      check_in_enabled: true,
      upstream_only: "not a product fact",
    })
    const bootstrap = createNewApiAccountBootstrap(SITE_TYPES.VELOERA)
    const facts = await bootstrap.loadBootstrapFacts(request)
    expect(facts).toEqual({
      displayName: "Example Portal",
      defaultExchangeRate: 7.2,
      frontendTheme: "default",
      checkInSupported: true,
    })
    await expect(bootstrap.fetchCheckInSupport(request, facts)).resolves.toBe(
      true,
    )
    expect(requestData).toHaveBeenCalledTimes(1)
  })
})
