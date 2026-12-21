import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getDeploymentCheckInPagePath } from "~/services/accountSiteDefinitions/registry"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiTransport/request", async (original) => ({
  ...(await original<typeof import("~/services/apiTransport/request")>()),
  fetchApiResponse: vi.fn(),
}))

const methodId = "ybo:daily-checkin"
const hiyo = "hiyo:daily-checkin"
const origin = "https://ybo50.cloud"
const makeAccount = () =>
  buildSiteAccount({
    site_url: origin,
    site_type: SITE_TYPES.SUB2API,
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
const execute = () =>
  executeSelectedCheckIn({
    account: makeAccount(),
    globalAutomaticExecutionEnabled: true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })
const response = (data: unknown) => ({
  ok: true,
  status: 200,
  headers: {},
  body: { code: 0, message: "success", data },
})
const date = "2026-12-22"
const status = {
  enabled: true,
  eligible: true,
  claimed_today: false,
  server_date: date,
}
const record = { biz_date: date, reward_cents: 137 }
const checked = {
  ...status,
  eligible: false,
  claimed_today: true,
  today: record,
}
const hiyoStatus = {
  enabled: true,
  daily_claimed: false,
  daily_available: true,
  tokens_met: true,
  can_claim: true,
}
const transport = vi.mocked(fetchApiResponse)
const methods = () =>
  transport.mock.calls.map(([, opts]) => opts.options?.method)
function discover(account = makeAccount(), signal?: AbortSignal) {
  return discoverCheckInMethods({
    account,
    config: {
      ...account.checkIn,
      selection: { mode: "automatic" },
      methodKnowledge: { methods: {} },
    },
    methodIds: [methodId, hiyo],
    signal,
    perAdapterTimeoutMs: 20,
  })
}

describe("YBO on Sub2API", () => {
  beforeEach(() => {
    transport.mockReset()
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-21T16:30:00Z"))
  })
  afterEach(() => vi.useRealTimers())

  it("uses the native page on YBO only", () => {
    expect(getDeploymentCheckInPagePath(SITE_TYPES.SUB2API, origin)).toBe(
      "/checkin",
    )
    expect(
      getDeploymentCheckInPagePath(
        SITE_TYPES.SUB2API,
        "https://another.example",
      ),
    ).toBeUndefined()
  })

  it.each([
    [status, methodId, hiyo],
    [hiyoStatus, hiyo, methodId],
  ] as const)(
    "recognizes %j and rules out its sibling",
    async (data, selected, other) => {
      transport.mockResolvedValue(response(data))
      const account = makeAccount()
      account.site_url = "https://another.example"
      const result = await discover(account)
      expect(result.config.selection).toEqual({
        mode: "automatic",
        methodId: selected,
      })
      expect(result.detections[other]?.outcome).toBe("unsupported")
      expect(methods()).toEqual(["GET"])
    },
  )

  it.each([
    { ...status, eligible: undefined },
    { ...status, ...hiyoStatus },
    { ...status, server_date: "2026-12-21" },
  ])("keeps incomplete or conflicting status unknown %j", async (data) => {
    transport.mockResolvedValue(response(data))
    const result = await discover()
    expect(result.detections[methodId]?.outcome).toBe("unknown")
    expect(result.config.selection.methodId).toBeUndefined()
  })

  it("recognizes code-zero YBO status without a message and keeps subsequent rounds fresh", async () => {
    transport
      .mockResolvedValueOnce({
        ...response(status),
        body: { code: 0, data: status },
      })
      .mockResolvedValue(response(checked))
    const account = makeAccount()
    const first = await discover(account)
    expect(first.config.selection.methodId).toBe(methodId)
    expect(first.statuses?.[methodId]).toMatchObject({ today: "not_checked" })
    const next = await discover(account)
    expect(next.statuses?.[methodId]).toMatchObject({ today: "checked" })
    expect(methods()).toEqual(["GET", "GET"])
  })

  it("never recovers missing credentials during discovery", async () => {
    const account = makeAccount()
    account.account_info.access_token = ""
    expect((await discover(account)).detections[methodId]?.outcome).toBe(
      "unknown",
    )
    expect(transport).not.toHaveBeenCalled()
  })

  it.each(["abort", "timeout"])(
    "bounds %s even when the request ignores cancellation",
    async (mode) => {
      transport.mockImplementation(() => new Promise(() => {}))
      const controller = new AbortController()
      const pending = discover(makeAccount(), controller.signal)
      await Promise.resolve()
      if (mode === "abort") controller.abort()
      const result = await pending
      expect(result.detections[methodId]?.outcome).toBe("unknown")
      expect(result.config.selection.methodId).toBeUndefined()
    },
  )

  it.each([
    checked,
    { ...status, enabled: false },
    { ...status, eligible: false },
    hiyoStatus,
    { ...checked, today: { ...record, biz_date: "2026-12-21" } },
  ])("never claims without eligible YBO status %j", async (data) => {
    transport.mockResolvedValue(response(data))
    await execute()
    expect(methods()).toEqual(["GET"])
  })

  it.each([false, true])(
    "handles a dated receipt with replayed=%s",
    async (replayed) => {
      transport.mockImplementation(async (request, options) => {
        if (options.options?.method === "GET") return response(status)
        await options.beforeDispatch?.()
        request.observer?.onDispatch()
        expect(options.endpoint).toBe("/api/v1/checkin")
        expect(options.options?.body).toBe("{}")
        return response({ record, replayed, server_date: date })
      })
      const result = await execute()
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: replayed ? "already_checked" : "success" },
      })
      if (result.kind === "executed") {
        if (replayed) expect(result.result.awards).toBeUndefined()
        else
          expect(result.result.awards).toMatchObject([
            {
              asset: { code: "USD" },
              amount: {
                value: "1.37",
                source: { inputs: ["record.reward_cents"] },
              },
              target: "wallet",
            },
          ])
      }
      expect(methods()).toEqual(["GET", "POST"])
    },
  )

  it("does not confirm a lost claim from a flag without the matching daily record", async () => {
    transport.mockImplementation(async (request, options) => {
      if (options.options?.method === "POST") {
        await options.beforeDispatch?.()
        request.observer?.onDispatch()
        throw new TypeError("Response lost")
      }
      return response(
        methods().length === 1 ? status : { ...checked, today: null },
      )
    })
    expect(await execute()).toMatchObject({
      kind: "executed",
      result: { status: "uncertain" },
    })
    expect(methods()).toEqual(["GET", "POST", "GET"])
  })

  it.each(["lost", "bad amount", "wrong day", "missing replay flag", "reset"])(
    "reconciles %s via GET without another grant",
    async (mode) => {
      let posted = false
      transport.mockImplementation(async (request, options) => {
        if (options.options?.method === "GET")
          return response(
            !posted
              ? status
              : mode === "reset"
                ? {
                    ...checked,
                    server_date: "2026-12-23",
                    today: { ...record, biz_date: "2026-12-23" },
                  }
                : checked,
          )
        await options.beforeDispatch?.()
        request.observer?.onDispatch()
        posted = true
        if (mode === "reset") vi.setSystemTime(new Date("2026-12-22T16:00:01Z"))
        if (mode === "lost" || mode === "reset")
          throw new TypeError("Response lost")
        return response({
          server_date: date,
          replayed: mode === "missing replay flag" ? undefined : false,
          record: {
            ...record,
            reward_cents: mode === "bad amount" ? 1.5 : 137,
            biz_date: mode === "wrong day" ? "2026-12-21" : date,
          },
        })
      })
      const result = await execute()
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: mode === "reset" ? "uncertain" : "success" },
      })
      if (result.kind === "executed")
        expect(result.result.awards).toBeUndefined()
      expect(methods()).toEqual(["GET", "POST", "GET"])
    },
  )
})
