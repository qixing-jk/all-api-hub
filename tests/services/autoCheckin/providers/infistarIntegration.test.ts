import { expect, it, onTestFinished, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import {
  resolveAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { ApiError } from "~/services/apiTransport/errors"
import { isCheckInMethodStatusCurrent } from "~/services/checkin/autoCheckin/domain"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { getCheckInFeedbackStatusRoutes } from "~/services/checkin/autoCheckin/providers/feedbackRoutes"
import { getAutoCheckinCandidateMethodIds } from "~/services/checkin/autoCheckin/providers/registry"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiService/newApiFamily/request", () => ({
  newApiFamilyRequests: { envelope: vi.fn() },
}))

const origin = "https://infistar.cc"
const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn

it("limits discovery and the read-only scan to the verified New API deployment", () => {
  expect(
    getAutoCheckinCandidateMethodIds(SITE_TYPES.NEW_API, origin),
  ).toContain(methodId)
  expect(
    getAutoCheckinCandidateMethodIds(SITE_TYPES.SUB2API, origin),
  ).not.toContain(methodId)
  expect(
    getCheckInFeedbackStatusRoutes(SITE_TYPES.NEW_API, origin),
  ).toContainEqual({ path: "/api/user/rewards" })
  for (const url of [
    "https://infistar.ai",
    "https://infistar.cc.example",
    "http://infistar.cc",
    "https://infistar.cc:8080",
  ]) {
    expect(
      getAutoCheckinCandidateMethodIds(SITE_TYPES.NEW_API, url),
    ).not.toContain(methodId)
    expect(
      getCheckInFeedbackStatusRoutes(SITE_TYPES.NEW_API, url).map(
        (r) => r.path,
      ),
    ).not.toContain("/api/user/rewards")
  }
})

it("respects an existing check-in page override after selecting Infistar", async () => {
  const { checkIn } = buildSiteAccount()
  checkIn.selection = { mode: "manual", methodId }
  checkIn.methodKnowledge.methods[methodId] = {
    detection: {
      outcome: "matched",
      evidence: { source: "probe", observedAt: Date.now() },
    },
  }
  const target = { baseUrl: origin, siteType: SITE_TYPES.NEW_API, checkIn }
  await expect(
    resolveAccountSiteRouteUrl(target, SITE_ROUTE_KINDS.CheckIn),
  ).resolves.toBe(origin + "/console/rewards#rw-checkin")
  checkIn.nativePagePath = "/my-page#custom"
  await expect(
    resolveAccountSiteRouteUrl(target, SITE_ROUTE_KINDS.CheckIn),
  ).resolves.toBe(origin + "/my-page#custom")
})

it("expires observed check-in at midnight Beijing time", () => {
  const observedAt = Date.parse("2026-12-25T15:59:59Z")
  const status = {
    outcome: "known",
    today: "checked",
    availability: "disabled",
    evidence: { source: "probe", observedAt },
  } as const
  expect(isCheckInMethodStatusCurrent(methodId, status, observedAt + 999)).toBe(
    true,
  )
  expect(
    isCheckInMethodStatusCurrent(methodId, status, observedAt + 1000),
  ).toBe(false)
})

it("claims an available reward through the Rewards Center endpoint with both switches on", async () => {
  const account = buildSiteAccount({
    site_type: SITE_TYPES.NEW_API,
    site_url: origin,
  })
  account.checkIn.automaticExecutionEnabled = true
  account.checkIn.selection = { mode: "manual", methodId }
  account.checkIn.methodKnowledge.methods[methodId] = {
    detection: {
      outcome: "matched",
      evidence: { source: "probe", observedAt: Date.now() },
    },
  }
  const requests = vi.mocked(newApiFamilyRequests.envelope)
  requests.mockResolvedValueOnce({
    success: true,
    message: "",
    data: {
      eligible: true,
      checked_today: false,
      reward_blocked: false,
      budget_used_up: false,
    },
  })
  requests.mockResolvedValueOnce({
    success: true,
    message: "签到成功",
    data: { amount: 0.1, streak: 1 },
  })
  const result = await executeSelectedCheckIn({
    account,
    globalAutomaticExecutionEnabled: true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })
  expect(result).toMatchObject({
    kind: "executed",
    result: {
      status: "success",
      rawMessage: "签到成功",
      awards: [{ amount: { value: "0.1" }, asset: { code: "CNY" } }],
    },
  })
  expect(requests).toHaveBeenCalledTimes(2)
  expect(requests).toHaveBeenNthCalledWith(
    1,
    expect.anything(),
    expect.objectContaining({
      endpoint: "/api/user/rewards",
      options: expect.objectContaining({ method: "GET" }),
    }),
  )
  expect(requests).toHaveBeenNthCalledWith(
    2,
    expect.anything(),
    expect.objectContaining({
      endpoint: "/api/user/rewards/checkin",
      options: expect.objectContaining({ method: "POST" }),
    }),
  )
})

it("reads the new day after a duplicate error arrives across Beijing midnight", async () => {
  const midnight = Date.parse("2026-12-31T16:00:00Z")
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  vi.setSystemTime(midnight - 1)
  const account = buildSiteAccount({
    site_type: SITE_TYPES.NEW_API,
    site_url: origin,
  })
  account.checkIn.automaticExecutionEnabled = true
  account.checkIn.selection = { mode: "manual", methodId }
  account.checkIn.methodKnowledge.methods[methodId] = {
    detection: {
      outcome: "matched",
      evidence: { source: "probe", observedAt: Date.now() },
    },
  }
  const requests = vi.mocked(newApiFamilyRequests.envelope)
  const available = {
    success: true,
    message: "",
    data: {
      eligible: true,
      checked_today: false,
      reward_blocked: false,
      budget_used_up: false,
    },
  }
  requests
    .mockResolvedValueOnce(available)
    .mockImplementationOnce(async () => {
      vi.setSystemTime(midnight)
      throw new ApiError("You have already checked in today.", 409)
    })
    .mockResolvedValueOnce(available)
  const execution = await executeSelectedCheckIn({
    account,
    globalAutomaticExecutionEnabled: true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })
  expect(
    requests.mock.calls.map(([, options]) => options.options?.method),
  ).toEqual(["GET", "POST", "GET"])
  expect(execution).toMatchObject({
    kind: "executed",
    confirmation: { kind: "observed", status: { today: "not_checked" } },
  })
})

it("skips when the Rewards Center requires a qualifying payment", async () => {
  const account = buildSiteAccount({
    site_type: SITE_TYPES.NEW_API,
    site_url: origin,
  })
  account.checkIn.automaticExecutionEnabled = true
  account.checkIn.selection = { mode: "automatic", methodId }
  account.checkIn.methodKnowledge.methods[methodId] = {
    detection: {
      outcome: "matched",
      evidence: { source: "probe", observedAt: Date.now() },
    },
  }
  const requests = vi.mocked(newApiFamilyRequests.envelope)
  requests.mockResolvedValue({
    success: true,
    message: "",
    data: { eligible: false },
  })
  const result = await executeSelectedCheckIn({
    account,
    globalAutomaticExecutionEnabled: true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })
  expect(result).toMatchObject({
    kind: "skipped",
    reason: "method_disabled",
    messageKey: "autoCheckin:methods.infistar.paymentRequired",
  })
  expect(
    requests.mock.calls.every(
      ([, options]) => options.options?.method === "GET",
    ),
  ).toBe(true)
})
