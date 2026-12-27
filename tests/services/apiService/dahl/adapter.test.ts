import { beforeEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_BOOTSTRAP_ROUTE_KINDS as routes } from "~/services/apiAdapters/contracts/accountBootstrap"
import { dahlCapabilities } from "~/services/apiAdapters/dahl"
import { fetchUserInfo, refreshAccount } from "~/services/apiService/dahl"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"

import {
  createAccountCompletionHelpersMock,
  createCheckInConfig,
} from "../../apiAdapters/checkInFixtures"

vi.mock("~/services/apiService/dahl", async (original) => ({
  ...(await original<typeof import("~/services/apiService/dahl")>()),
  fetchUserInfo: vi.fn(),
  fetchAccountData: vi.fn(),
  refreshAccount: vi.fn(),
}))
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://inference.dahl.global",
  auth: { authType: AuthTypeEnum.Cookie, userId: "uuid-example" },
}
beforeEach(() => {
  vi.mocked(fetchUserInfo).mockReset()
  vi.mocked(refreshAccount).mockReset()
})

it("completes Cookie onboarding using verified identity and captures recoverable identity facts", async () => {
  vi.mocked(fetchUserInfo).mockResolvedValue({
    id: "uuid-example",
    username: "Work",
    access_token: null,
  })
  const { helpers, captureRecoveryData } = createAccountCompletionHelpersMock(
    SITE_TYPES.DAHL,
    { automaticExecutionEnabled: false },
  )
  const result = await dahlCapabilities.account!.completion!.complete(
    {
      url: request.baseUrl,
      requestedAuthType: AuthTypeEnum.Cookie,
      detected: { userId: "", user: {}, siteType: SITE_TYPES.DAHL },
      context: {},
    },
    helpers,
  )
  expect(fetchUserInfo).toHaveBeenCalledWith(
    expect.objectContaining({
      baseUrl: request.baseUrl,
      auth: { authType: AuthTypeEnum.Cookie, userId: "" },
    }),
  )
  expect(captureRecoveryData).toHaveBeenCalledWith({
    userId: "uuid-example",
    username: "Work",
    authType: AuthTypeEnum.Cookie,
  })
  expect(result).toMatchObject({
    userId: "uuid-example",
    username: "Work",
    authType: AuthTypeEnum.Cookie,
    accessToken: "",
    siteName: "Dahl",
  })
})

it("does not advertise access tokens or check-in and resolves the account console route", async () => {
  const bootstrap = dahlCapabilities.account!.bootstrap!
  await expect(bootstrap.getOrCreateAccessToken(request)).rejects.toMatchObject(
    { code: "FEATURE_UNSUPPORTED" },
  )
  expect(await bootstrap.fetchCheckInSupport(request, {})).toBe(false)
  expect(
    await bootstrap.resolveRoutePath(
      { baseUrl: request.baseUrl, siteType: SITE_TYPES.DAHL },
      routes.Usage,
    ),
  ).toBe("/account#profile")
})

it("forwards the shared refresh result when the saved Cookie session expires", async () => {
  vi.mocked(refreshAccount).mockResolvedValue({
    success: false,
    healthStatus: { status: SiteHealthStatus.Warning, message: "Expired" },
  })
  const input = {
    ...request,
    checkIn: createCheckInConfig(SITE_TYPES.DAHL),
  }
  const result = await dahlCapabilities.account!.refresh!.refreshAccount(input)
  expect(refreshAccount).toHaveBeenCalledWith(input)
  expect(result).toMatchObject({
    success: false,
    healthStatus: { status: SiteHealthStatus.Warning },
  })
})
