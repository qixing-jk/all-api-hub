import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS,
  ACCOUNT_LOGIN_PROVIDERS,
} from "~/constants/accountLogin"
import { BROWSER_LOGIN_STATUS } from "~/constants/browserLogin"
import { SITE_TYPES } from "~/constants/siteType"
import { createProviderJsonRequests } from "~/services/apiService/common/providerRequest"
import { createAccessToken } from "~/services/apiService/newApiFamily/default/accountBootstrap"
import { defaultModelPricingImplementation } from "~/services/apiService/newApiFamily/default/modelPricing"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  API_DIRECT_REQUEST_REASONS,
  API_OPERATION_SEMANTICS,
  type ApiTransportRequest,
  type FetchApiOptions,
} from "~/services/apiTransport/type"
import { createAccountModelPricingRequest } from "~/services/modelCatalog/accountRequest"
import { AuthTypeEnum } from "~/types"
import { modelListExecution } from "~~/tests/services/protectionBypass/fixtures"

const deps = vi.hoisted(() => ({
  data: vi.fn(),
  api: vi.fn(),
  read: vi.fn(),
  mutate: vi.fn(),
  login: vi.fn(),
}))
vi.mock("~/services/apiTransport/request", () => ({
  fetchApiData: deps.data,
  fetchApi: deps.api,
}))
vi.mock("~/services/accounts/accountStorage/accountConfigStore", () => ({
  accountConfigStore: { read: deps.read, mutateAccount: deps.mutate },
}))
vi.mock("~/services/accountLogin", () => ({ loginAccount: deps.login }))

describe("AnyRouter account request recovery", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    deps.login.mockResolvedValue({
      status: BROWSER_LOGIN_STATUS.Authenticated,
      identity: "17",
      credential: { cookie: "session=new" },
    })
  })

  it.each([true, false, undefined])(
    "recovers pricing once only when the saved account opts in (automaticRecovery=%s)",
    async (automaticRecovery) => {
      const account = {
        id: "saved",
        siteType: SITE_TYPES.ANYROUTER,
        baseUrl: "https://anyrouter.top",
        authType: AuthTypeEnum.Cookie,
        userId: "17",
        token: "",
        cookieAuthSessionCookie: "session=old",
      }
      const stored = {
        id: account.id,
        site_type: account.siteType,
        site_url: account.baseUrl,
        authType: account.authType,
        account_info: { id: account.userId },
        cookieAuth: { sessionCookie: account.cookieAuthSessionCookie },
        login: {
          methodId: ACCOUNT_LOGIN_PROVIDERS.Github,
          ...(automaticRecovery !== undefined ? { automaticRecovery } : {}),
        },
      }
      deps.read.mockResolvedValue({ accounts: [stored] })
      deps.mutate.mockImplementation(
        async (_id, mutation) => mutation(stored).result,
      )
      deps.data.mockResolvedValue({ id: 17, username: "member" })
      const error = new ApiError(
        "expired",
        401,
        "/api/pricing",
        API_ERROR_CODES.HTTP_401,
      )
      const pricing = { success: true, data: [] }
      deps.api.mockRejectedValueOnce(error).mockResolvedValueOnce(pricing)
      const result = defaultModelPricingImplementation.fetchModelPricing(
        createAccountModelPricingRequest(account),
      )
      if (!automaticRecovery) {
        await expect(result).rejects.toBe(error)
        expect(deps.login).not.toHaveBeenCalled()
        expect(deps.mutate).not.toHaveBeenCalled()
        expect(deps.api).toHaveBeenCalledOnce()
        return
      }
      await expect(result).resolves.toEqual(pricing)
      expect(deps.login).toHaveBeenCalledOnce()
      expect(deps.mutate).toHaveBeenCalledOnce()
      expect(deps.api).toHaveBeenCalledTimes(2)
      expect(deps.api.mock.calls[1]?.[0]).toMatchObject({
        auth: { cookie: "session=new" },
        protectionBypassExecution: modelListExecution,
      })
    },
  )

  it.each(["data", "envelope", "payload"] as const)(
    "%s does not admit a declared GET mutation to credential recovery even with the read hint",
    async (mode) => {
      const error = new ApiError(
        "rejected",
        401,
        "/api/user/token",
        API_ERROR_CODES.HTTP_401,
      )
      const transport = mode === "data" ? deps.data : deps.api
      transport.mockRejectedValue(error)
      deps.read.mockResolvedValue({ accounts: [] })
      const requests = createProviderJsonRequests(() => null)
      await expect(
        requests[mode](
          {
            directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
            baseUrl: "https://anyrouter.top",
            accountId: "saved",
            siteType: SITE_TYPES.ANYROUTER,
            allowAccountCredentialRecovery: true,
            auth: {
              authType: AuthTypeEnum.Cookie,
              userId: "17",
              cookie: "session=old",
            },
          },
          {
            endpoint: "/api/user/token",
            credentialRecovery: ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS.Read,
            operationSemantics: API_OPERATION_SEMANTICS.Mutation,
            options: { method: "GET" },
          },
        ),
      ).rejects.toBe(error)
      expect(transport).toHaveBeenCalledOnce()
      expect(deps.read).not.toHaveBeenCalled()
      expect(deps.login).not.toHaveBeenCalled()
      expect(deps.mutate).not.toHaveBeenCalled()
    },
  )

  it("does not recover or replay credential issuance just because it uses GET", async () => {
    const error = new ApiError(
      "rejected",
      401,
      "/api/user/token",
      API_ERROR_CODES.HTTP_401,
    )
    deps.data.mockRejectedValue(error)
    await expect(
      createAccessToken({
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: "https://anyrouter.top",
        accountId: "saved",
        siteType: SITE_TYPES.ANYROUTER,
        allowAccountCredentialRecovery: true,
        auth: {
          authType: AuthTypeEnum.Cookie,
          userId: "17",
          cookie: "session=old",
        },
      }),
    ).rejects.toBe(error)
    expect(deps.data).toHaveBeenCalledTimes(1)
    expect(deps.read).not.toHaveBeenCalled()
    expect(deps.login).not.toHaveBeenCalled()
    expect(deps.mutate).not.toHaveBeenCalled()
  })

  it.each([
    { name: "passive discovery", siteType: SITE_TYPES.ANYROUTER },
    {
      name: "a mutating request",
      siteType: SITE_TYPES.ANYROUTER,
      allowAccountCredentialRecovery: true,
      method: "POST",
    },
    {
      name: "another provider",
      siteType: SITE_TYPES.NEW_API,
      allowAccountCredentialRecovery: true,
    },
  ])("keeps $name outside automatic recovery", async (scenario) => {
    const error = new ApiError(
      "login required",
      401,
      "/api/user/self",
      API_ERROR_CODES.HTTP_401,
    )
    deps.data.mockRejectedValue(error)
    await expect(
      newApiFamilyRequests.data(
        {
          directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
          baseUrl: "https://anyrouter.top",
          accountId: "saved",
          siteType: scenario.siteType,
          allowAccountCredentialRecovery:
            "allowAccountCredentialRecovery" in scenario
              ? scenario.allowAccountCredentialRecovery
              : undefined,
          auth: {
            authType: AuthTypeEnum.Cookie,
            userId: "17",
            cookie: "session=old",
          },
        },
        {
          endpoint: "/api/user/self",
          credentialRecovery: ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS.Read,
          options: { method: "method" in scenario ? scenario.method : "GET" },
        },
      ),
    ).rejects.toBe(error)
    expect(deps.data).toHaveBeenCalledTimes(1)
    expect(deps.read).not.toHaveBeenCalled()
    expect(deps.login).not.toHaveBeenCalled()
    expect(deps.mutate).not.toHaveBeenCalled()
  })

  it.each(
    [
      { name: "New API", requests: newApiFamilyRequests },
      {
        name: "an independent JSON protocol",
        requests: createProviderJsonRequests(() => null),
      },
    ].flatMap((provider) =>
      (["data", "envelope", "payload"] as const).map((mode) => ({
        ...provider,
        mode,
      })),
    ),
  )(
    "$name $mode uses the recovered credential for an admitted account read",
    async ({ requests, mode }) => {
      let account = {
        id: "saved",
        site_type: SITE_TYPES.ANYROUTER,
        site_url: "https://anyrouter.top",
        account_info: { id: "17" },
        authType: AuthTypeEnum.Cookie,
        cookieAuth: { sessionCookie: "session=old" },
        login: {
          methodId: ACCOUNT_LOGIN_PROVIDERS.Github,
          automaticRecovery: true,
        },
      }
      deps.read.mockImplementation(async () => ({ accounts: [account] }))
      deps.mutate.mockImplementation(async (_id, mutation) => {
        const out = mutation(account)
        account = out.nextAccount
        return out.result
      })
      const output =
        mode === "envelope" ? { success: true, data: [{ id: 8 }] } : [{ id: 8 }]
      const transport = mode === "data" ? deps.data : deps.api
      let reads = 0
      const respond = async (
        request: ApiTransportRequest,
        options: FetchApiOptions,
      ) => {
        if (options.endpoint === "/api/user/self") {
          expect(request.auth.cookie).toBe("session=new")
          expect(request.auth.accessToken).toBeUndefined()
          expect(request.allowAccountCredentialRecovery).toBeUndefined()
          expect(account.cookieAuth.sessionCookie).toBe("session=old")
          return { id: 17, username: "member" }
        }
        if (++reads === 1)
          throw new ApiError(
            "login required",
            401,
            "/api/token",
            API_ERROR_CODES.HTTP_401,
          )
        expect(request.auth.cookie).toBe("session=new")
        return output
      }
      deps.data.mockImplementation(respond)
      deps.api.mockImplementation(respond)
      expect(
        await requests[mode](
          {
            directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
            baseUrl: account.site_url,
            accountId: account.id,
            siteType: SITE_TYPES.ANYROUTER,
            auth: {
              authType: AuthTypeEnum.Cookie,
              userId: "17",
              cookie: "session=old",
            },
            allowAccountCredentialRecovery: true,
          },
          {
            endpoint: "/api/token/?p=0",
            credentialRecovery: ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS.Read,
          },
        ),
      ).toEqual(output)
      expect(
        transport.mock.calls.filter(
          ([, options]) => options.endpoint !== "/api/user/self",
        ),
      ).toHaveLength(2)
      expect(
        deps.data.mock.calls.some(
          ([, options]) => options.endpoint === "/api/user/self",
        ),
      ).toBe(true)
      expect(deps.login).toHaveBeenCalledTimes(1)
    },
  )
})
