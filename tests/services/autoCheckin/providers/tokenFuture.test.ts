import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { LOXO_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { getDeploymentCheckInPagePath } from "~/services/accountSiteDefinitions/registry"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { tokenFutureProvider } from "~/services/checkin/autoCheckin/providers/tokenFuture"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AUTO_CHECKIN_SKIP_REASON } from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiTransport/request", async (original) => ({
  ...(await original<typeof import("~/services/apiTransport/request")>()),
  fetchApiResponse: vi.fn(),
}))
const methodId = AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn
const account = () =>
  buildSiteAccount({
    site_type: SITE_TYPES.SUB2API,
    site_url: "https://tokenfuture.si",
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: "manual", methodId },
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 1 },
            },
          },
        },
      },
    },
  })
const context = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
})
const response = (data: unknown) => ({
  ok: true,
  status: 200,
  headers: {},
  body: { code: 0, message: "success", data },
})
const status = (checked = false) => ({
  enabled: true,
  checked_in: checked,
  server_date: "2026-11-29",
  timezone: "Asia/Shanghai",
})
const execute = () =>
  executeSelectedCheckIn({
    account: account(),
    globalAutomaticExecutionEnabled: true,
    context: context(),
  })

describe("TokenFuture selected check-in", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-29T04:00:00Z"))
  })
  afterEach(() => vi.useRealTimers())

  it("opens the verified welfare page without changing other Sub2API deployments", () => {
    expect(
      getDeploymentCheckInPagePath(
        SITE_TYPES.SUB2API,
        "https://tokenfuture.si/dashboard",
      ),
    ).toBe("/custom/public-benefits")
    expect(getDeploymentCheckInPagePath(SITE_TYPES.SUB2API, LOXO_ORIGIN)).toBe(
      "/check-in",
    )
    expect(
      getDeploymentCheckInPagePath(SITE_TYPES.SUB2API, "https://other.example"),
    ).toBeUndefined()
  })

  it("discovers only through GET and completes one selected claim", async () => {
    vi.mocked(fetchApiResponse).mockResolvedValue(response(status()))
    await expect(
      tokenFutureProvider.detect!({
        account: account(),
        observedAt: Date.now(),
      }),
    ).resolves.toMatchObject({ detection: { outcome: "matched" } })
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.map(([, options]) => options.options?.method),
    ).toEqual(["GET"])
    vi.mocked(fetchApiResponse).mockClear()
    vi.mocked(fetchApiResponse).mockImplementation(async (request, options) => {
      if (options.options?.method === "POST") {
        await options.beforeDispatch?.()
        request.observer?.onDispatch()
        return response({
          already_checked_in: false,
          record: { date: "2026-11-29", amount: "1.00000000" },
        })
      }
      return response(status())
    })
    await expect(execute()).resolves.toMatchObject({
      kind: "executed",
      result: {
        status: "success",
        awards: [
          {
            asset: { kind: "currency", code: "USD" },
            amount: {
              status: "known",
              value: "1",
              source: {
                kind: "reported",
                operation: "/api/v1/user/checkin",
                inputs: ["record.amount"],
              },
            },
            target: "wallet",
            fulfillment: "credited",
          },
        ],
      },
    })
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.map(([, options]) => options.options?.method),
    ).toEqual(["GET", "POST"])
  })

  it.each(["checked", "disabled", "malformed"])(
    "blocks mutation for %s eligibility",
    async (state) => {
      vi.mocked(fetchApiResponse).mockResolvedValue(
        response(
          state === "checked"
            ? status(true)
            : state === "disabled"
              ? { ...status(), enabled: false }
              : {},
        ),
      )
      const result = await execute()
      expect(result.kind).toBe(state == "malformed" ? "blocked" : "skipped")
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.every(([, options]) => options.options?.method === "GET"),
      ).toBe(true)
    },
  )

  it("rejects a direct provider claim without an authoritative status proof", async () => {
    await expect(
      tokenFutureProvider.checkIn(account(), context()),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    })
    expect(fetchApiResponse).not.toHaveBeenCalled()
  })

  async function preparePreviousDayProof() {
    const site = account()
    const fetchResponse = vi.mocked(fetchApiResponse)
    fetchResponse.mockResolvedValueOnce(response(status()))
    const statusProof = await tokenFutureProvider.getStatus!({
      account: site,
      observedAt: Date.now(),
    })
    if (statusProof?.outcome !== CHECK_IN_METHOD_STATUS_OUTCOMES.Known)
      throw new Error("Expected an authoritative status proof")
    fetchResponse.mockClear()
    vi.setSystemTime(new Date("2026-11-29T16:00:01Z"))
    return { site, fetchResponse, statusProof }
  }

  it.each([true, false])(
    "uses fresh eligibility after reset when the site is already checked=%s",
    async (checked) => {
      const { site, fetchResponse, statusProof } =
        await preparePreviousDayProof()
      fetchResponse.mockResolvedValueOnce(
        response({
          ...status(checked),
          enabled: checked,
          server_date: "2026-11-30",
        }),
      )

      await expect(
        tokenFutureProvider.checkIn(site, { ...context(), statusProof }),
      ).resolves.toMatchObject({
        status: checked ? "already_checked" : "failed",
        ...(!checked && {
          reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
        }),
        confirmation: { kind: "observed", observedAt: Date.now() },
      })
      expect(
        fetchResponse.mock.calls.map(([, opts]) => opts.options?.method),
      ).toEqual(["GET"])
    },
  )

  it("claims once on fresh next-day eligibility without a scheduler lifecycle", async () => {
    const { site, fetchResponse, statusProof } = await preparePreviousDayProof()
    const day = "2026-11-30"
    fetchResponse
      .mockResolvedValueOnce(response({ ...status(), server_date: day }))
      .mockImplementationOnce(async (_, options) => {
        await options.beforeDispatch?.()
        return response({
          already_checked_in: false,
          record: { date: day, amount: "1.00" },
        })
      })
    await expect(
      tokenFutureProvider.checkIn(site, { ...context(), statusProof }),
    ).resolves.toMatchObject({
      status: "success",
      confirmation: { kind: "response", completedAt: Date.now() },
    })
    expect(
      fetchResponse.mock.calls.map(([, opts]) => opts.options?.method),
    ).toEqual(["GET", "POST"])
  })

  it("keeps duplicate receipts free of newly granted rewards", async () => {
    vi.mocked(fetchApiResponse).mockImplementation(async (request, options) => {
      if (options.options?.method === "POST") {
        request.observer?.onDispatch()
        return response({
          already_checked_in: true,
          record: { date: "2026-11-29", amount: "1.00000000" },
        })
      }
      return response(status())
    })
    const result = await execute()
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "already_checked" },
    })
    if (result.kind === "executed") expect(result.result.awards).toBeUndefined()
  })

  it.each([true, false])(
    "reconciles lost responses with checked=%s without replaying the POST",
    async (checked) => {
      let posted = false
      vi.mocked(fetchApiResponse).mockImplementation(
        async (request, options) => {
          if (options.options?.method === "POST") {
            posted = true
            request.observer?.onDispatch()
            throw new TypeError("Lost response")
          }
          return response(status(posted && checked))
        },
      )
      const result = await execute()
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: checked ? "success" : "failed" },
      })
      if (result.kind === "executed")
        expect(result.result.awards).toBeUndefined()
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.filter(
            ([, options]) => options.options?.method === "POST",
          ),
      ).toHaveLength(1)
    },
  )

  it("does not use the next day's checked state to confirm a lost claim", async () => {
    let posted = false
    vi.mocked(fetchApiResponse).mockImplementation(async (request, options) => {
      if (options.options?.method === "POST") {
        posted = true
        request.observer?.onDispatch()
        vi.setSystemTime(new Date("2026-11-29T16:00:01Z"))
        throw new TypeError("Lost response across midnight")
      }
      return response(
        posted ? { ...status(true), server_date: "2026-11-30" } : status(),
      )
    })
    await expect(execute()).resolves.toMatchObject({
      kind: "executed",
      result: { status: "uncertain" },
    })
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.filter(([, options]) => options.options?.method === "POST"),
    ).toHaveLength(1)
  })
})
