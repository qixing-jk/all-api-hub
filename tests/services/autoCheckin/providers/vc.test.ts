import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { VC_CHECK_IN_ENDPOINT } from "~/services/apiService/sub2api/checkin/vcCheckInProtocol"
import { ApiError } from "~/services/apiTransport/errors"
import { fetchApi, fetchApiResponse } from "~/services/apiTransport/request"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { vcProvider } from "~/services/checkin/autoCheckin/providers/vc"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiTransport/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/apiTransport/request")>()),
  fetchApi: vi.fn(),
  fetchApiResponse: vi.fn(),
}))

const now = Date.parse("2026-11-28T19:20:00Z")
const status = {
  enabled: true,
  checked_in: false,
  date: "2026-11-29",
  timezone: "Asia/Shanghai",
  resets_at: "2026-11-30T00:00:00+08:00",
  reward_min_cny: 0.1,
  reward_max_cny: 1,
  reward_min_usd: 0.1,
  reward_max_usd: 1,
  history: [],
}
const settings = {
  turnstile_enabled: false,
  tencent_captcha_enabled: false,
  aliyun_captcha_enabled: false,
}
const response = (data: unknown) => ({
  ok: true,
  status: 200,
  headers: {},
  body: { code: 0, message: "success", data },
})
const mockPublicSettings = (read: () => unknown = () => settings) =>
  vi.mocked(fetchApi).mockImplementation(async (_request, input) => {
    if (input.endpoint !== "/api/v1/settings/public")
      throw new ApiError("Not found", 404)
    return response(read()).body
  })
const account = () =>
  buildSiteAccount({
    site_type: SITE_TYPES.SUB2API,
    site_url: "https://vc-mirror.example",
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic },
      methodKnowledge: { methods: {} },
    },
  })

const selectedAccount = () => {
  const site = account()
  site.checkIn.selection = {
    mode: CHECK_IN_SELECTION_MODES.Manual,
    methodId: AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn,
  }
  site.checkIn.methodKnowledge.methods[AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn] =
    {
      detection: {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
        evidence: {
          source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
          observedAt: now,
        },
      },
    }
  return site
}
const execute = () =>
  executeSelectedCheckIn({
    account: selectedAccount(),
    globalAutomaticExecutionEnabled: true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })
const providerContext = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
  statusProof: {
    outcome: "known" as const,
    availability: "enabled" as const,
    today: "not_checked" as const,
    resetTimeZone: "Asia/Shanghai",
    evidence: { source: "probe" as const, observedAt: now },
  },
})
const posts = () =>
  vi
    .mocked(fetchApiResponse)
    .mock.calls.filter(([, input]) => input.options?.method === "POST")

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(Date, "now").mockReturnValue(now)
  mockPublicSettings()
  vi.mocked(fetchApiResponse).mockImplementation(async (_request, input) => {
    const path = input.endpoint.split("?")[0]
    if (path === VC_CHECK_IN_ENDPOINT) return response(status)
    return { ok: false, status: 404, headers: {}, body: "404 page not found" }
  })
})

it("claims once and preserves the credited USD gift separately from the normal wallet", async () => {
  const site = account()
  site.checkIn = (
    await discoverCheckInMethods({ account: site, config: site.checkIn })
  ).config
  vi.mocked(fetchApiResponse).mockClear()
  let checked = false
  vi.mocked(fetchApiResponse).mockImplementation(async (_request, input) => {
    if (input.options?.method === "POST") {
      checked = true
      return response({
        awarded: true,
        record: { id: 4812, date: "2026-11-29", amount: 0.37 },
      })
    }
    return response({ ...status, checked_in: checked })
  })
  const result = await executeSelectedCheckIn({
    account: site,
    globalAutomaticExecutionEnabled: true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })
  expect(result).toMatchObject({ result: { status: "success" } })
  expect("result" in result && result.result.awards).toMatchObject([
    {
      asset: { kind: "currency", code: "USD" },
      kind: "gift-credit",
      restrictions: [
        "eligible-groups-only",
        "non-withdrawable",
        "non-transferable",
      ],
      amount: { status: "known", value: "0.37" },
      scope: { walletId: "vc:gift", groups: { kind: "unknown" } },
      target: "wallet",
      fulfillment: "credited",
    },
  ])
  expect(posts()).toHaveLength(1)
  expect(posts()[0]?.[1]).toMatchObject({
    endpoint: "/api/v1/user/checkin",
    options: { body: "{}", redirect: "error" },
  })
})
afterEach(() => vi.restoreAllMocks())

it.each([
  undefined,
  { availability: "disabled" },
  { today: "checked" },
] as const)(
  "refuses a direct provider claim without usable status proof: %j",
  async (override) => {
    const context = providerContext()
    expect(
      await vcProvider.checkIn(selectedAccount(), {
        ...context,
        statusProof: override
          ? { ...context.statusProof, ...override }
          : undefined,
      }),
    ).toMatchObject({ status: "failed", reasonCode: "status_unavailable" })
    expect(fetchApiResponse).not.toHaveBeenCalled()
  },
)

it("allows a direct provider claim after account revalidation succeeds", async () => {
  vi.mocked(fetchApiResponse).mockImplementation(async (_request, input) =>
    response(
      input.options?.method === "POST"
        ? { awarded: true, record: { date: status.date, amount: 0.9 } }
        : status,
    ),
  )
  const revalidate = vi.fn().mockResolvedValue(true)
  expect(
    await vcProvider.checkIn(selectedAccount(), {
      ...providerContext(),
      beforeRecoveredMutation: revalidate,
    }),
  ).toMatchObject({ status: "success", awards: [{ amount: { value: "0.9" } }] })
  expect(revalidate).toHaveBeenCalledOnce()
  expect(posts()).toHaveLength(1)
})

it("blocks a claim when account revalidation revokes admission", async () => {
  expect(
    await vcProvider.checkIn(selectedAccount(), {
      ...providerContext(),
      beforeRecoveredMutation: async () => false,
    }),
  ).toMatchObject({ status: "failed", reasonCode: "account_unavailable" })
  expect(posts()).toHaveLength(0)
})

it.each([
  { checked_in: true, expected: "already_checked" },
  { enabled: false, expected: "failed" },
])(
  "rechecks changed eligibility before submitting: %j",
  async ({ expected, ...change }) => {
    vi.mocked(fetchApiResponse).mockResolvedValue(
      response({ ...status, ...change }),
    )
    const result = await vcProvider.checkIn(
      selectedAccount(),
      providerContext(),
    )
    expect(result).toMatchObject({ status: expected })
    if (expected === "failed") expect(result.reasonCode).toBe("method_disabled")
    expect(posts()).toHaveLength(0)
    expect(fetchApi).not.toHaveBeenCalled()
  },
)

it("rejects a recognized sibling during passive discovery without claiming", async () => {
  vi.mocked(fetchApiResponse).mockResolvedValue(
    response({ enabled: true, claimed_today: false }),
  )
  const site = account()
  const discovered = await discoverCheckInMethods({
    account: site,
    config: site.checkIn,
  })
  expect(
    discovered.detections[AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn],
  ).toMatchObject({ outcome: "unsupported" })
  expect(posts()).toHaveLength(0)
})

it("selects VC by its native response on another origin without any mutation", async () => {
  const site = account()
  const result = await discoverCheckInMethods({
    account: site,
    config: site.checkIn,
  })
  expect(result.decision).toEqual({
    outcome: "resolved",
    methodId: "vc:daily-checkin",
  })
  expect(
    result.detections[AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn]?.outcome,
  ).toBe("unsupported")
  expect(
    result.detections[AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn]?.outcome,
  ).toBe("unsupported")
  expect(
    vi
      .mocked(fetchApiResponse)
      .mock.calls.every(([, input]) => input.options?.method === "GET"),
  ).toBe(true)
})

it.each([
  "turnstile_enabled",
  "tencent_captcha_enabled",
  "aliyun_captcha_enabled",
])(
  "keeps %s verification in the native page without submitting",
  async (flag) => {
    mockPublicSettings(() => ({ ...settings, [flag]: true }))
    expect(await execute()).toMatchObject({
      result: { reasonCode: "manual_verification_required" },
    })
    expect(posts()).toHaveLength(0)
  },
)

it.each([
  { name: "already checked", data: { ...status, checked_in: true } },
  { name: "disabled", data: { ...status, enabled: false } },
  { name: "string boolean", data: { ...status, checked_in: "false" } },
  { name: "stale date", data: { ...status, date: "2026-11-28" } },
  { name: "invalid timezone", data: { ...status, timezone: "unknown" } },
  { name: "mixed sibling", data: { ...status, claimed_today: false } },
])("never submits with $name status", async ({ data }) => {
  vi.mocked(fetchApiResponse).mockResolvedValue(response(data))
  const result = await execute()
  expect(result).not.toMatchObject({ result: { status: "success" } })
  expect(posts()).toHaveLength(0)
})

it.each([
  { name: "missing flags", statusCode: undefined },
  ...[401, 404, 405].map((statusCode) => ({
    name: `HTTP ${statusCode}`,
    statusCode,
  })),
])(
  "keeps VC matched and blocks the claim with $name in public settings",
  async ({ statusCode }) => {
    mockPublicSettings(() => {
      if (statusCode) throw new ApiError("Unavailable", statusCode)
      return {}
    })
    vi.mocked(fetchApiResponse).mockImplementation(async (_request, input) => {
      if (input.endpoint.startsWith(`${VC_CHECK_IN_ENDPOINT}?`))
        return response(status)
      return { ok: false, status: 404, headers: {}, body: "404 page not found" }
    })
    const site = account()
    expect(
      (await discoverCheckInMethods({ account: site, config: site.checkIn }))
        .decision,
    ).toEqual({
      outcome: "resolved",
      methodId: "vc:daily-checkin",
    })
    expect(await execute()).toMatchObject({
      result: { reasonCode: "status_unavailable" },
    })
    expect(posts()).toHaveLength(0)
  },
)

it.each([true, false])(
  "reconciles a lost claim reply with GET only (checked=%s)",
  async (checked) => {
    let dispatched = false
    vi.mocked(fetchApiResponse).mockImplementation(async (request, input) => {
      if (input.options?.method === "POST") {
        dispatched = true
        request.observer?.onDispatch()
        throw new TypeError("Failed to fetch")
      }
      return response({ ...status, checked_in: dispatched && checked })
    })
    const result = await execute()
    expect(result).toMatchObject({
      retryable: false,
      result: {
        status: checked ? "success" : "failed",
        reconciliation: checked ? "checked" : "not_checked",
      },
    })
    expect("result" in result && result.result.awards).toBeUndefined()
    expect(posts()).toHaveLength(1)
  },
)

it("keeps an uncertain claim on the previous server day unconfirmed", async () => {
  let dispatched = false
  vi.mocked(fetchApiResponse).mockImplementation(async (request, input) => {
    if (input.options?.method === "POST") {
      dispatched = true
      request.observer?.onDispatch()
      vi.mocked(Date.now).mockReturnValue(Date.parse("2026-11-29T16:00:01Z"))
      throw new TypeError("Failed to fetch")
    }
    return response(
      dispatched
        ? {
            ...status,
            checked_in: true,
            date: "2026-11-30",
            resets_at: "2026-12-01T00:00:00+08:00",
          }
        : status,
    )
  })
  expect(await execute()).toMatchObject({ result: { status: "uncertain" } })
  expect(posts()).toHaveLength(1)
})

it("preserves an applied gift with an unreported amount as unknown", async () => {
  vi.mocked(fetchApiResponse).mockImplementation(async (_request, input) => {
    if (input.options?.method === "POST")
      return response({ awarded: true, record: { date: status.date } })
    return response(status)
  })
  expect(await execute()).toMatchObject({
    result: { status: "success", awards: [{ amount: { status: "unknown" } }] },
  })
})

it.each([{ amount: -1 }, { amount: null }, { id: 0 }])(
  "reconciles a same-day receipt with invalid supplied fields %j",
  async (invalidFields) => {
    let dispatched = false
    vi.mocked(fetchApiResponse).mockImplementation(async (request, input) => {
      if (input.options?.method === "POST") {
        dispatched = true
        request.observer?.onDispatch()
        return response({
          awarded: true,
          record: { date: status.date, amount: 0.9, id: 1, ...invalidFields },
        })
      }
      return response({ ...status, checked_in: dispatched })
    })
    const result = await execute()
    expect(result).toMatchObject({
      retryable: false,
      result: { status: "success", reconciliation: "checked" },
    })
    expect("result" in result && result.result.awards).toBeUndefined()
    expect(posts()).toHaveLength(1)
  },
)

it("checks captcha configuration at mutation admission", async () => {
  mockPublicSettings(() => ({ turnstile_enabled: true }))
  expect(await execute()).toMatchObject({
    result: { reasonCode: "manual_verification_required" },
  })
  expect(posts()).toHaveLength(0)
})

it("returns the site's observed day when admission finds an already checked account", async () => {
  vi.mocked(Date.now).mockReturnValue(Date.parse("2026-11-29T16:01:00Z"))
  vi.mocked(fetchApiResponse).mockResolvedValue(
    response({
      ...status,
      checked_in: true,
      timezone: "Etc/UTC",
      resets_at: "2026-11-30T00:00:00Z",
    }),
  )
  expect(await execute()).toMatchObject({
    kind: "skipped",
    reason: "already_checked",
    methodId: "vc:daily-checkin",
    siteDay: "2026-11-29",
  })
  expect(posts()).toHaveLength(0)
})

it("attributes a rejected admission to the current site day after revalidation crosses reset", async () => {
  vi.mocked(Date.now).mockReturnValue(Date.parse("2026-11-29T15:59:59Z"))
  const site = selectedAccount()
  const result = await executeSelectedCheckIn({
    account: site,
    globalAutomaticExecutionEnabled: true,
    context: providerContext(),
    revalidateAccount: async () => {
      vi.mocked(Date.now).mockReturnValue(Date.parse("2026-11-29T16:00:01Z"))
      return { ...site, disabled: true }
    },
  })
  expect(result).toMatchObject({
    kind: "skipped",
    reason: "account_disabled",
    methodId: "vc:daily-checkin",
    siteDay: "2026-11-30",
  })
  expect(posts()).toHaveLength(0)
})

it("does not claim after midnight while the public settings request was pending", async () => {
  mockPublicSettings(() => {
    vi.mocked(Date.now).mockReturnValue(Date.parse("2026-11-29T16:00:01Z"))
    return settings
  })
  expect(await execute()).not.toMatchObject({ result: { status: "success" } })
  expect(posts()).toHaveLength(0)
})

it.each([
  "2026-11-29T00:00:00+08:00",
  "2026-11-29T12:00:00+08:00",
  "2026-12-01T00:00:00+08:00",
])(
  "does not dispatch with an inconsistent native reset %s",
  async (resets_at) => {
    vi.mocked(fetchApiResponse).mockResolvedValue(
      response({ ...status, resets_at }),
    )
    expect(await execute()).not.toMatchObject({ result: { status: "success" } })
    expect(posts()).toHaveLength(0)
  },
)

it("confirms a malformed receipt by status without inventing its gift amount or replaying", async () => {
  let dispatched = false
  vi.mocked(fetchApiResponse).mockImplementation(async (request, input) => {
    if (input.options?.method === "POST") {
      dispatched = true
      request.observer?.onDispatch()
      return response({
        awarded: true,
        record: { date: "2026-11-28", amount: 99 },
      })
    }
    return response({ ...status, checked_in: dispatched })
  })
  const result = await execute()
  expect(result).toMatchObject({
    retryable: false,
    result: { status: "success", reconciliation: "checked" },
  })
  expect("result" in result && result.result.awards).toBeUndefined()
  expect(posts()).toHaveLength(1)
})

it.each([false, undefined])(
  "requires an explicitly awarded receipt before recording a new gift (awarded=%s)",
  async (awarded) => {
    let dispatched = false
    vi.mocked(fetchApiResponse).mockImplementation(async (request, input) => {
      if (input.options?.method === "POST") {
        dispatched = true
        request.observer?.onDispatch()
        return response({ awarded, record: { date: status.date, amount: 0.9 } })
      }
      return response({ ...status, checked_in: dispatched })
    })
    const result = await execute()
    expect(result).toMatchObject({
      result: { status: "success", reconciliation: "checked" },
    })
    expect("result" in result && result.result.awards).toBeUndefined()
    expect(posts()).toHaveLength(1)
  },
)
