import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { normalizeCheckInConfigV7 } from "~/services/checkin/autoCheckin/configuration/configCodec"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createAutoCheckinMutationLifecycle } from "~~/tests/test-utils/autoCheckin"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiTransport/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/apiTransport/request")>()),
  fetchApiResponse: vi.fn(),
}))

const lockedMessage =
  "签到未解锁。累计邀请 5 位好友，或累计兑换额度满 5 元即可开启签到"
const statusData = (overrides: Record<string, unknown> = {}) => ({
  checked_in_today: false,
  unlocked: false,
  invite_count: 0,
  invite_required: 5,
  redeemed_amount: 0,
  redeem_required: 5,
  reward_amount: 0.4,
  reward_type: "balance",
  timezone: "Asia/Shanghai",
  today: "2026-11-29",
  month_signed_dates: [],
  locked_message: lockedMessage,
  ...overrides,
})
const response = (data: unknown) => ({
  ok: true,
  status: 200,
  headers: {},
  body: { code: 0, message: "success", data },
})
const account = () =>
  buildSiteAccount({
    site_type: SITE_TYPES.SUB2API,
    site_url: "https://huihui.example",
    authType: AuthTypeEnum.AccessToken,
    account_info: {
      ...buildSiteAccount().account_info,
      id: "42",
      username: "test",
      access_token: "example-token",
    },
  })
const provider = () => {
  const registration = autoCheckinMethodRegistry
    .getCandidates(SITE_TYPES.SUB2API, "https://huihui.example")
    .find(({ id }) => id === "huihui:daily-checkin")
  expect(
    registration,
    "Huihui discovery must work on matching Sub2API deployments",
  ).toBeDefined()
  return registration!.provider
}
const executionContext = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
})

describe("Huihui check-in", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-29T04:00:00Z"))
    vi.mocked(fetchApiResponse).mockReset()
    vi.mocked(fetchApiResponse).mockResolvedValue(response(statusData()))
  })
  afterEach(() => vi.useRealTimers())

  it.each([
    AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
  ])("recognizes Huihui as a foreign contract for %s", async (methodId) => {
    await expect(
      autoCheckinMethodRegistry.resolveById(methodId)!.provider.detect?.({
        account: account(),
        observedAt: Date.now(),
      }),
    ).resolves.toMatchObject({ outcome: "unsupported" })
  })

  it("recognizes a locked account without submitting or treating it as an absent method", async () => {
    await expect(
      provider().detect?.({ account: account(), observedAt: Date.now() }),
    ).resolves.toMatchObject({
      detection: { outcome: "matched" },
      status: {
        outcome: "known",
        availability: "disabled",
        today: "not_checked",
        resetTimeZone: "Asia/Shanghai",
      },
    })
    expect(fetchApiResponse).toHaveBeenCalledOnce()
    expect(fetchApiResponse).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        endpoint: expect.stringMatching(
          /^\/api\/v1\/user\/checkin\/status\?timezone=/,
        ),
        options: { method: "GET", cache: "no-store" },
      }),
    )
  })

  it.each([1, 2])(
    "retains unlock instructions for %s overlapping execution callers without POST",
    async (callers) => {
      const detected = await provider().detect!({
        account: account(),
        observedAt: Date.now(),
      })
      expect(detected).toHaveProperty(
        "status.availabilityMessage",
        lockedMessage,
      )
      if (!("detection" in detected))
        throw new Error("Expected status evidence")
      const selected = account()
      selected.checkIn = normalizeCheckInConfigV7({
        automaticExecutionEnabled: true,
        selection: {
          mode: "automatic",
          methodId: AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn,
        },
        methodKnowledge: {
          methods: { [AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn]: detected },
        },
      })
      expect(
        selected.checkIn.methodKnowledge.methods[
          AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn
        ]?.status,
      ).toHaveProperty("availabilityMessage", lockedMessage)
      const results = await Promise.all(
        Array.from({ length: callers }, () =>
          executeSelectedCheckIn({
            account: selected,
            globalAutomaticExecutionEnabled: true,
            context: {
              tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
              protectionBypassExecution: userCommandExecution(
                PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
              ),
            },
          }),
        ),
      )
      for (const result of results)
        expect(result).toMatchObject({
          kind: "skipped",
          reason: "method_disabled",
          rawMessage: lockedMessage,
        })
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.every(([, input]) => input.options?.method === "GET"),
      ).toBe(true)
    },
  )

  it("submits one empty POST and retains only the granted native credit amount", async () => {
    vi.mocked(fetchApiResponse).mockResolvedValueOnce(
      response(statusData({ unlocked: true })),
    )
    const status = await provider().getStatus!({
      account: account(),
      observedAt: Date.now(),
    })
    if (status?.outcome !== "known")
      throw new Error("Expected authoritative status")
    vi.mocked(fetchApiResponse).mockResolvedValueOnce(
      response({ reward_amount: 0.73 }),
    )
    await expect(
      provider().checkIn(account(), {
        ...executionContext(),
        statusProof: status,
      }),
    ).resolves.toMatchObject({
      status: "success",
      awards: [
        {
          amount: { status: "known", value: "0.73" },
          asset: {
            kind: "quota",
            id: "huihui:balance-credit",
            displayLabel: "元额度",
          },
        },
      ],
    })
    expect(fetchApiResponse).toHaveBeenLastCalledWith(expect.anything(), {
      endpoint: "/api/v1/user/checkin",
      options: { method: "POST", cache: "no-store", redirect: "error" },
    })
  })

  it("rejects a recognized sibling while preserving malformed Huihui responses as unknown", async () => {
    vi.mocked(fetchApiResponse).mockResolvedValueOnce(
      response({
        enabled: true,
        checked_in_today: false,
        total_count: 0,
        total_amount: 0,
      }),
    )
    await expect(
      provider().detect?.({ account: account(), observedAt: Date.now() }),
    ).resolves.toMatchObject({ outcome: "unsupported" })
    vi.mocked(fetchApiResponse).mockResolvedValueOnce(
      response(statusData({ unlocked: "false" })),
    )
    await expect(
      provider().detect?.({ account: account(), observedAt: Date.now() }),
    ).resolves.toMatchObject({ outcome: "unknown", reason: "invalid_response" })
  })

  it("automatically selects Huihui from a complete family discovery without any mutation", async () => {
    vi.mocked(fetchApiResponse).mockImplementation(async (_request, init) => {
      if (init.endpoint.startsWith("/api/v1/user/checkin/status"))
        return response(statusData())
      return { ok: false, status: 404, headers: {}, body: "404 page not found" }
    })
    const site = account()
    const result = await discoverCheckInMethods({
      account: site,
      config: site.checkIn,
    })
    expect(result.decision).toEqual({
      outcome: "resolved",
      methodId: AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn,
    })
    expect(result.config.selection.methodId).toBe(
      AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn,
    )
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.every(([, init]) => init.options?.method !== "POST"),
    ).toBe(true)
  })

  it.each([
    { timezone: "Not/AZone" },
    { today: "2026-11-28" },
    { today: "2026-99-99" },
    { unlocked: null },
    { enabled: true },
    { invite_required: -1 },
  ])("keeps invalid or stale status unknown: %j", async (changes) => {
    vi.mocked(fetchApiResponse).mockResolvedValue(response(statusData(changes)))
    await expect(
      provider().detect?.({ account: account(), observedAt: Date.now() }),
    ).resolves.toMatchObject({ outcome: "unknown", reason: "invalid_response" })
  })

  it.each([401, 403, 500, 404])(
    "classifies HTTP %s without authentication or mutation side effects",
    async (status) => {
      vi.mocked(fetchApiResponse).mockResolvedValue({
        ok: false,
        status,
        headers: {},
        body: { code: "UNAUTHORIZED", message: "Unavailable" },
      })
      await expect(
        provider().detect?.({ account: account(), observedAt: Date.now() }),
      ).resolves.toMatchObject({
        outcome: status === 404 ? "unsupported" : "unknown",
      })
      expect(fetchApiResponse).toHaveBeenCalledOnce()
    },
  )

  it.each([undefined, null, -2, "oops"])(
    "does not fabricate a missing or invalid reward: %s",
    async (rewardAmount) => {
      vi.mocked(fetchApiResponse).mockResolvedValueOnce(
        response(statusData({ unlocked: true })),
      )
      const status = await provider().getStatus!({
        account: account(),
        observedAt: Date.now(),
      })
      if (status?.outcome !== "known")
        throw new Error("Expected authoritative status")
      vi.mocked(fetchApiResponse).mockResolvedValueOnce(
        response({ reward_amount: rewardAmount }),
      )
      const result = await provider().checkIn(account(), {
        ...executionContext(),
        statusProof: status,
      })
      expect(result.awards).toBeUndefined()
    },
  )

  it("preserves dispatch uncertainty and never replays a lost mutation response", async () => {
    vi.mocked(fetchApiResponse).mockResolvedValueOnce(
      response(statusData({ unlocked: true })),
    )
    const status = await provider().getStatus!({
      account: account(),
      observedAt: Date.now(),
    })
    if (status?.outcome !== "known")
      throw new Error("Expected authoritative status")
    vi.mocked(fetchApiResponse).mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    )
    const mutationLifecycle = createAutoCheckinMutationLifecycle()
    mutationLifecycle.dispatched = true
    await expect(
      provider().checkIn(account(), {
        ...executionContext(),
        statusProof: status,
        mutationLifecycle,
      }),
    ).resolves.toMatchObject({ status: "uncertain" })
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.filter(([, init]) => init.options?.method === "POST"),
    ).toHaveLength(1)
  })
})
