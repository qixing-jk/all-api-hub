import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { hanhegufeiProvider } from "~/services/checkin/autoCheckin/providers/hanhegufei"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiTransport/request", async (original) => ({
  ...(await original<typeof import("~/services/apiTransport/request")>()),
  fetchApi: vi.fn().mockResolvedValue({ code: 0, message: "", data: {} }),
  fetchApiResponse: vi.fn(),
}))

// MemberCheckinView-CHGJeEF5.js treats the server day as the claim precondition.
const now = Date.parse("2026-12-21T17:00:00Z")
const day = "2026-12-22"
const available = {
  day,
  timezone: "Asia/Shanghai",
  next_refresh_at: "2026-12-23T00:00:00+08:00",
  eligible: true,
  reason: "available",
  history: [],
}
const claimed = {
  ...available,
  eligible: false,
  reason: "claimed",
  receipt: { day, amount: 0.37 },
}
const response = (data: unknown) => ({
  ok: true,
  status: 200,
  headers: {},
  body: { code: 0, message: "ok", data },
})
const methodId = AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn
const account = () =>
  buildSiteAccount({
    site_type: SITE_TYPES.SUB2API,
    site_url: "https://panel.hanhegufei.online",
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: {
              outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
              evidence: {
                source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
                observedAt: now,
              },
            },
          },
        },
      },
    },
  })
const context = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
}
const run = () =>
  executeSelectedCheckIn({
    account: account(),
    globalAutomaticExecutionEnabled: true,
    context,
  })
const transport = vi.mocked(fetchApiResponse)
const posts = () =>
  transport.mock.calls.filter(([, input]) => input.options?.method === "POST")
beforeEach(() => {
  transport.mockReset()
  vi.spyOn(Date, "now").mockReturnValue(now)
})
afterEach(() => vi.restoreAllMocks())

it("does not acquire credentials during discovery", async () => {
  const site = account()
  site.account_info.access_token = ""
  expect(hanhegufeiProvider.getReadiness(site).ready).toBe(false)
  const result = await hanhegufeiProvider.detect!({
    account: site,
    observedAt: now,
  })
  expect(result).toMatchObject({ outcome: "unknown" })
  expect(transport).not.toHaveBeenCalled()
})

it("reports the native 401 on a passive GET without starting recovery", async () => {
  transport.mockResolvedValue({
    ok: false,
    status: 401,
    headers: {},
    body: { code: "UNAUTHORIZED", message: "Authorization header is required" },
  })
  expect(
    await hanhegufeiProvider.detect!({ account: account(), observedAt: now }),
  ).toMatchObject({
    outcome: "unknown",
    reason: "authentication_required",
  })
  expect(transport).toHaveBeenCalledOnce()
  expect(posts()).toHaveLength(0)
})

it("selects the member protocol from the shared route by GET alone", async () => {
  transport.mockImplementation(async (_req, input) =>
    input.endpoint.startsWith("/api/v1/user/checkin?")
      ? response(available)
      : { ok: false, status: 404, headers: {}, body: "404 page not found" },
  )
  const site = account()
  const result = await discoverCheckInMethods({
    account: site,
    config: {
      automaticExecutionEnabled: false,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic },
      methodKnowledge: { methods: {} },
    },
  })
  expect(result.decision).toEqual({ outcome: "resolved", methodId })
  expect(result.config.automaticExecutionEnabled).toBe(false)
  expect(
    result.detections[AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn]?.outcome,
  ).toBe("unsupported")
  expect(posts()).toHaveLength(0)
})
it("posts the admitted Shanghai day once and records only the fresh receipt", async () => {
  transport
    .mockResolvedValueOnce(response(available))
    .mockResolvedValue(response({ ...claimed, granted: true }))
  expect(await run()).toMatchObject({
    result: {
      status: "success",
      awards: [{ asset: { code: "USD" }, amount: { value: "0.37" } }],
    },
  })
  expect(posts()).toHaveLength(1)
  expect(posts()[0]?.[1]).toMatchObject({
    endpoint: "/api/v1/user/checkin",
    options: {
      body: JSON.stringify({ day }),
      headers: { "X-User-UI-Request": "1" },
      redirect: "error",
    },
  })
})
it.each([
  ["claimed", "already_checked"],
  ["legacy_claimed", "already_checked"],
  ["migration_pending", "method_disabled"],
  ["account_on_hold", "method_disabled"],
  ["account_ineligible", "method_disabled"],
])("does not post for %s", async (reason, expectedReason) => {
  transport.mockResolvedValue(
    response({ ...available, eligible: false, reason }),
  )
  expect(await run()).toMatchObject({
    kind: "skipped",
    reason: expectedReason,
  })
  expect(posts()).toHaveLength(0)
})
it.each([
  { reason: "future" },
  { next_refresh_at: "malformed" },
  { eligible: false },
  { day: "2026-12-21" },
  { timezone: "invalid" },
  { checked_in: true },
  { next_refresh_at: "2026-12-20T00:00:00Z" },
])("does not admit inconclusive %j", async (fields) => {
  transport.mockResolvedValue(response({ ...available, ...fields }))
  expect(await run()).toMatchObject({
    kind: "blocked",
    reason: "status_unavailable",
  })
  expect(posts()).toHaveLength(0)
})
it("rejects status if both reads cross a site reset", async () => {
  const tomorrow = "2026-12-23"
  transport
    .mockImplementationOnce(async () => {
      vi.mocked(Date.now).mockReturnValue(now + 86400000)
      return response(available)
    })
    .mockImplementationOnce(async () => {
      vi.mocked(Date.now).mockReturnValue(now + 2 * 86400000)
      return response({
        ...available,
        day: tomorrow,
        next_refresh_at: "2026-12-24T00:00:00+08:00",
      })
    })
  expect(
    await hanhegufeiProvider.detect!({ account: account(), observedAt: now }),
  ).toMatchObject({
    outcome: "unknown",
    reason: "invalid_response",
  })
  expect(transport).toHaveBeenCalledTimes(2)
  expect(posts()).toHaveLength(0)
})

async function readAvailableStatus(site: ReturnType<typeof account>) {
  transport.mockResolvedValueOnce(response(available))
  const statusProof = await hanhegufeiProvider.getStatus!({
    account: site,
    observedAt: now,
  })
  if (statusProof?.outcome !== "known")
    throw new Error("Expected a dated status")
  return statusProof
}

it("blocks direct claims without proof or after the admitted day expires", async () => {
  const site = account()
  const unavailable = { status: "failed", reasonCode: "status_unavailable" }
  expect(await hanhegufeiProvider.checkIn(site, context)).toMatchObject(
    unavailable,
  )
  const statusProof = await readAvailableStatus(site)
  vi.mocked(Date.now).mockReturnValue(now + 86400000)
  expect(
    await hanhegufeiProvider.checkIn(site, { ...context, statusProof }),
  ).toMatchObject(unavailable)
  expect(posts()).toHaveLength(0)
})

it("cancels the queued claim before dispatch if the account is no longer eligible", async () => {
  const site = account()
  const statusProof = await readAvailableStatus(site)
  const dispatch = vi.fn()
  transport.mockImplementationOnce(async (_, input) => {
    await input.beforeDispatch?.()
    dispatch()
    return response({ ...claimed, granted: true })
  })
  expect(
    await hanhegufeiProvider.checkIn(site, {
      ...context,
      statusProof,
      beforeRecoveredMutation: async () => false,
    }),
  ).toMatchObject({ status: "failed", reasonCode: "account_unavailable" })
  expect(dispatch).not.toHaveBeenCalled()
})

it("keeps migration, review and eligibility explanations distinct", async () => {
  for (const [reason, key] of [
    ["migration_pending", "migration"],
    ["account_on_hold", "hold"],
    ["account_ineligible", "ineligible"],
  ]) {
    transport.mockResolvedValue(
      response({ ...available, eligible: false, reason }),
    )
    const result = await run()
    expect(result).toMatchObject({
      kind: "skipped",
      messageKey: "autoCheckin:methods.hanhegufei." + key,
    })
    expect(result).not.toHaveProperty("rawMessage")
  }
  expect(posts()).toHaveLength(0)
})

it("keeps an unconfirmed attempt separate from the next Shanghai day", async () => {
  const nextDay = "2026-12-23"
  transport
    .mockResolvedValueOnce(response(available))
    .mockImplementationOnce(async (request) => {
      request.observer?.onDispatch()
      vi.mocked(Date.now).mockReturnValue(now + 86400000)
      throw new TypeError("offline")
    })
    .mockResolvedValue(
      response({
        ...claimed,
        day: nextDay,
        next_refresh_at: "2026-12-24T00:00:00+08:00",
      }),
    )
  const result = await run()
  expect(result).toMatchObject({
    siteDay: day,
    resetTimeZone: available.timezone,
    result: { status: "uncertain" },
    confirmation: { status: { evidence: { periodKey: nextDay } } },
  })
  expect(posts()).toHaveLength(1)
  expect(transport.mock.calls.at(-1)?.[1].options?.method).toBe("GET")
})

it.each([null, undefined, -1, "invalid"])(
  "does not estimate a missing or invalid amount %j",
  async (amount) => {
    transport
      .mockResolvedValueOnce(response(available))
      .mockResolvedValue(
        response({ ...claimed, granted: true, receipt: { day, amount } }),
      )
    const result = await run()
    expect(result).toMatchObject({
      result: { status: "success", awards: undefined },
    })
  },
)

it("never reports a duplicate receipt as a new award", async () => {
  transport
    .mockResolvedValueOnce(response(available))
    .mockResolvedValue(response({ ...claimed, granted: false }))
  const result = await run()
  expect(result).toMatchObject({ result: { status: "already_checked" } })
  expect(result).not.toHaveProperty("result.awards")
})
it.each([
  [
    { ...claimed, granted: true, receipt: { day: "2026-12-21", amount: 18 } },
    "claimed",
  ],
  [{ ...claimed, granted: true, day: "2026-12-23" }, "claimed"],
  [{}, "legacy_claimed"],
] as const)(
  "reads back %j as %s without claiming credit for this run",
  async (data, reason) => {
    transport
      .mockResolvedValueOnce(response(available))
      .mockImplementationOnce(async (request) => {
        request.observer?.onDispatch()
        return response(data)
      })
      .mockResolvedValue(response({ ...claimed, reason }))
    const result = await run()
    expect(result).toMatchObject({
      result: { status: "already_checked", reconciliation: "checked" },
    })
    expect(result).not.toHaveProperty("result.awards")
    expect(posts()).toHaveLength(1)
    expect(transport.mock.calls.at(-1)?.[1].options?.method).toBe("GET")
  },
)
