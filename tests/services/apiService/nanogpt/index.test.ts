import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it } from "vitest"

import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { accountAllowanceEntryKey } from "~/services/accounts/allowances"
import { acceptBalanceRefresh } from "~/services/accounts/refresh/balanceAcceptance"
import {
  fetchAccountData,
  fetchNanoGptBalance,
  fetchNanoGptSubscription,
  fetchNanoGptUsage,
  fetchUserInfo,
} from "~/services/apiService/nanogpt"
import {
  parseNanoGptBalance,
  parseNanoGptSubscription,
  parseNanoGptUsageAggregate,
} from "~/services/apiService/nanogpt/parsing"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

const API_ORIGIN = "https://api.nano-gpt.com"
const CONSOLE_ORIGIN = "https://nano-gpt.com"
const DEPOSIT_ADDRESS = "nano_fixture_deposit_address"

const tokenRequest = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: CONSOLE_ORIGIN,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "sk-nano-fixture",
  },
}

const balanceBody = {
  usd_balance: "129.46956147",
  nano_balance: "26.71801147",
  nanoDepositAddress: DEPOSIT_ADDRESS,
}

it("retains exact wallet amounts and preserves malformed XNO as last known", async () => {
  server.use(
    http.get(`${API_ORIGIN}/api/v1/usage`, () =>
      HttpResponse.json({
        totals: { requests: 0, totalTokens: 0, costUsd: 0 },
      }),
    ),
    http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
      HttpResponse.json({ active: false }),
    ),
  )
  server.use(
    http.post(`${API_ORIGIN}/api/check-balance`, () =>
      HttpResponse.json({
        ...balanceBody,
        usd_balance: "2.000000000000000001",
        nano_balance: "1.000000000000000001",
      }),
    ),
  )
  const first = await fetchAccountData({
    ...tokenRequest,
    checkIn: buildCheckInConfig(),
  })
  expect(
    first.balance?.positions.find((p) => p.id === "nano_balance")?.amount,
  ).toMatchObject({ status: "known", value: "1.000000000000000001" })
  expect(
    first.balance?.positions.find((p) => p.id === "usd_balance")?.amount,
  ).toMatchObject({ status: "known", value: "2.000000000000000001" })
  server.use(
    http.post(`${API_ORIGIN}/api/check-balance`, () =>
      HttpResponse.json({
        ...balanceBody,
        usd_balance: "3",
        nano_balance: "pending",
      }),
    ),
  )
  const next = await fetchAccountData({
    ...tokenRequest,
    checkIn: buildCheckInConfig(),
  })
  const merged = acceptBalanceRefresh(
    first.balance,
    next.balanceRefreshParts!,
    next.balance!.subject,
    Date.now(),
  )
  expect(
    merged.positions.find((p) => p.id === "nano_balance")?.amount,
  ).toMatchObject({ status: "stale", value: "1.000000000000000001" })
  expect(
    merged.positions.find((p) => p.id === "usd_balance")?.amount,
  ).toMatchObject({ status: "known", value: "3" })
})

it.each([
  {
    totals: { totalTokens: 1, costUsd: 1 },
    expected: { totalTokens: 1, costUsd: "1" },
  },
  {
    totals: { requests: 1, costUsd: 1 },
    expected: { requests: 1, costUsd: "1" },
  },
  {
    totals: { requests: 1, totalTokens: 1 },
    expected: { requests: 1, totalTokens: 1 },
  },
  {
    totals: { requests: 0, totalTokens: 0, costUsd: 0 },
    expected: { requests: 0, totalTokens: 0, costUsd: "0" },
  },
  {
    totals: { requests: "invalid", totalTokens: 1, costUsd: "3.5" },
    expected: { totalTokens: 1, costUsd: "3.5" },
  },
  {
    totals: { requests: 1, totalTokens: null, costUsd: "3.5" },
    expected: { requests: 1, costUsd: "3.5" },
  },
  {
    totals: { requests: 1, totalTokens: 1, costUsd: "invalid" },
    expected: { requests: 1, totalTokens: 1 },
  },
  { totals: {}, expected: {} },
])("preserves independent usage totals $totals", ({ totals, expected }) => {
  expect(parseNanoGptUsageAggregate({ totals }, "/usage")).toEqual(expected)
})

it.each([null, {}, { totals: null }, { totals: [] }])(
  "rejects malformed usage envelopes %j",
  (body) => {
    expect(() => parseNanoGptUsageAggregate(body, "/usage")).toThrow()
  },
)

it.each([0, 1e20, -1, null])(
  "drops unusable subscription reset timestamp %s",
  (resetAt) => {
    expect(
      parseNanoGptSubscription(
        {
          active: true,
          dailyInputTokens: { used: "0", remaining: "1", resetAt },
        },
        "/subscription",
      ).dailyInputTokens,
    ).toEqual({ used: "0", remaining: "1" })
  },
)

it("uses the same allowance identity across management and inference reads", async () => {
  let managementAvailable = true
  server.use(
    http.post(`${API_ORIGIN}/api/check-balance`, () =>
      HttpResponse.json(balanceBody),
    ),
    http.get(`${API_ORIGIN}/api/v1/usage`, () =>
      HttpResponse.json({
        totals: { requests: 1, totalTokens: 1, costUsd: 1 },
      }),
    ),
    http.get(`${CONSOLE_ORIGIN}/api/management/v1/subscription/usage`, () =>
      managementAvailable
        ? HttpResponse.json({
            active: true,
            dailyInputTokens: { remaining: 6, resetAt: 1700000000000 },
          })
        : HttpResponse.json({ error: "denied" }, { status: 403 }),
    ),
    http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
      HttpResponse.json({
        active: true,
        state: "grace",
        dailyInputTokens: { remaining: 4, resetAt: 1700000000000 },
      }),
    ),
  )
  const request = {
    ...tokenRequest,
    auth: {
      ...tokenRequest.auth,
      accessToken:
        'nanogpt-credentials:{"apiKey":"sk-nano-fixture","managementToken":"sk-nano-mgmt-fixture"}',
    },
    checkIn: buildCheckInConfig(),
  }
  const initial = await fetchAccountData(request)
  managementAvailable = false
  const data = await fetchAccountData(request)
  expect(initial.subscription?.activation).toMatchObject({
    status: "known",
    source: { operation: "/api/management/v1/subscription/usage" },
    observedAt: expect.any(Number),
  })
  expect(data.subscription?.activation).toMatchObject({
    status: "known",
    source: { operation: "/api/subscription/v1/usage" },
    observedAt: expect.any(Number),
  })
  expect(initial.allowances?.entries[0]?.constraint.remaining).toMatchObject({
    value: "6",
  })
  expect(accountAllowanceEntryKey(data.allowances!.entries[0]!)).toBe(
    accountAllowanceEntryKey(initial.allowances!.entries[0]!),
  )
  expect(data.allowances?.entries[0]?.constraint).toMatchObject({
    remaining: { value: "4" },
    window: { period: "day", resetsAt: 1700000000000 },
  })
  expect(data.subscription).toMatchObject({
    status: "grace",
  })
})

beforeEach(() => server.resetHandlers())
it.each([".", " . "])(
  "keeps a digit-free Nano amount unavailable (%j)",
  (amount) => {
    const parsed = parseNanoGptBalance(
      { ...balanceBody, nano_balance: amount },
      "/balance",
    )
    expect(parsed.nanoBalance).toBeUndefined()
  },
)

it.each([
  [".5", "0.5"],
  ["1.", "1"],
] as const)(
  "preserves valid abbreviated Nano decimal %s",
  (amount, expected) => {
    expect(
      parseNanoGptBalance({ ...balanceBody, nano_balance: amount }, "/balance")
        .nanoBalance,
    ).toBe(expected)
  },
)

it.each(["0x10", "0b10", "0o10"])(
  "keeps non-decimal balance unavailable: %s",
  (amount) => {
    expect(
      parseNanoGptBalance({ ...balanceBody, usd_balance: amount }, "/balance")
        .usdBalance,
    ).toBeUndefined()
  },
)
it.each([null, {}, { active: "true" }])(
  "rejects malformed subscription activity %j",
  (body) => {
    expect(() => parseNanoGptSubscription(body, "/subscription")).toThrow()
  },
)
it("retains independently reported image allowance without requiring token windows", () => {
  expect(
    parseNanoGptSubscription(
      { active: false, dailyImages: { remaining: "2" } },
      "/subscription",
    ),
  ).toEqual({ active: false, dailyImages: { remaining: "2" } })
})
it("omits unreported optional Nano amounts", () => {
  expect(
    parseNanoGptBalance(
      { usd_balance: 2, nanoDepositAddress: DEPOSIT_ADDRESS },
      "/balance",
    ),
  ).toEqual({ usdBalance: "2", depositAddress: DEPOSIT_ADDRESS })
})

it("preserves management-only accounts without inventing a cash balance when only key-read is permitted", async () => {
  server.use(
    http.get(`${CONSOLE_ORIGIN}/api/management/v1/subscription/usage`, () =>
      HttpResponse.json({}, { status: 403 }),
    ),
    http.get(`${CONSOLE_ORIGIN}/api/management/v1/api-keys`, () =>
      HttpResponse.json({ data: [] }),
    ),
  )
  const result = await fetchAccountData({
    ...tokenRequest,
    auth: { ...tokenRequest.auth, accessToken: "sk-nano-mgmt-fixture" },
    checkIn: buildCheckInConfig(),
  })
  expect(result.balance?.positions[0]?.amount.status).toBe("unavailable")
  expect(result.subscription).toEqual({ status: "unavailable" })
})

it.each([{}, { weeklyInputTokens: { remaining: 3 } }])(
  "summarizes active grace subscription without fabricating a reset: %j",
  async (windows) => {
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, () =>
        HttpResponse.json({
          usd_balance: 2,
          nanoDepositAddress: DEPOSIT_ADDRESS,
        }),
      ),
      http.get(`${API_ORIGIN}/api/v1/usage`, () =>
        HttpResponse.json({
          totals: { requests: 1, totalTokens: 1, costUsd: 1 },
        }),
      ),
      http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
        HttpResponse.json({ active: true, state: "grace", ...windows }),
      ),
    )
    const result = await fetchAccountData({
      ...tokenRequest,
      checkIn: buildCheckInConfig(),
    })
    expect(result.subscription?.status).toBe("grace")
    expect(result.subscription).not.toHaveProperty("periodResetTime")
    expect(result.nativeBalance).toBeUndefined()
  },
)

it.each([
  [true, "active"],
  [true, "grace"],
  [false, "grace"],
  [false, "inactive"],
] as const)(
  "preserves subscription lifecycle %s %s without inventing quota",
  async (active, state) => {
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, () =>
        HttpResponse.json(balanceBody),
      ),
      http.get(`${API_ORIGIN}/api/v1/usage`, () =>
        HttpResponse.json({
          totals: { requests: 0, totalTokens: 0, costUsd: 0 },
        }),
      ),
      http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
        HttpResponse.json({
          active,
          state,
          dailyInputTokens: null,
          weeklyInputTokens: null,
        }),
      ),
    )
    const data = await fetchAccountData({
      ...tokenRequest,
      checkIn: buildCheckInConfig(),
    })
    expect(data.subscription).toMatchObject({ isActive: active, status: state })
    expect(data.subscription?.remainingTokens).toBeUndefined()
  },
)

it.each(["2.5", "0", undefined, "invalid"])(
  "keeps USD separate from optional XNO %s",
  async (nanoBalance) => {
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, () =>
        HttpResponse.json({
          ...balanceBody,
          usd_balance: "0",
          nano_balance: nanoBalance,
        }),
      ),
      http.get(`${API_ORIGIN}/api/v1/usage`, () =>
        HttpResponse.json({
          totals: { requests: 0, totalTokens: 0, costUsd: 0 },
        }),
      ),
      http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
        HttpResponse.json({ active: false }),
      ),
    )
    const data = await fetchAccountData({
      ...tokenRequest,
      checkIn: buildCheckInConfig(),
    })
    expect(data.balance?.positions[0]?.amount).toMatchObject({
      status: "known",
      value: "0",
    })
    if (nanoBalance === "2.5" || nanoBalance === "0") {
      expect(data.balance?.positions[1]).toMatchObject({
        asset: { kind: "crypto", id: "XNO" },
        amount: { status: "known", value: nanoBalance },
      })
    } else {
      expect(data.balance?.positions[1]?.amount.status).toBe("unavailable")
    }
  },
)

describe("NanoGPT response parsing", () => {
  it("reads documented string amounts and the deposit address", () => {
    expect(parseNanoGptBalance(balanceBody, "endpoint")).toEqual({
      usdBalance: "129.46956147",
      nanoBalance: "26.71801147",
      depositAddress: DEPOSIT_ADDRESS,
    })
  })

  it("retains identity with a missing amount instead of inventing zero", () => {
    expect(
      parseNanoGptBalance({ nanoDepositAddress: DEPOSIT_ADDRESS }, "endpoint"),
    ).toMatchObject({ usdBalance: undefined, depositAddress: DEPOSIT_ADDRESS })
    expect(() =>
      parseNanoGptBalance({ usd_balance: "n/a" }, "endpoint"),
    ).toThrow(/Invalid NanoGPT response/)
  })

  it("requires the deposit address that identity checks compare", () => {
    expect(() => parseNanoGptBalance({ usd_balance: "1" }, "endpoint")).toThrow(
      /Invalid NanoGPT response/,
    )
  })

  it("prefers net cost and falls back to the gross charge", () => {
    expect(
      parseNanoGptUsageAggregate(
        {
          totals: {
            requests: 3,
            totalTokens: 100,
            costUsd: "0.5",
            netCostUsd: 0.25,
          },
        },
        "endpoint",
      ),
    ).toEqual({ requests: 3, totalTokens: 100, costUsd: "0.25" })
    expect(
      parseNanoGptUsageAggregate(
        { totals: { requests: 3, totalTokens: 100, costUsd: "0.5" } },
        "endpoint",
      ),
    ).toEqual({ requests: 3, totalTokens: 100, costUsd: "0.5" })
  })

  it("keeps null subscription counters unknown rather than full", () => {
    expect(
      parseNanoGptSubscription(
        {
          active: true,
          state: "active",
          dailyInputTokens: { used: null, remaining: null, resetAt: null },
        },
        "endpoint",
      ),
    ).toEqual({ active: true, state: "active" })
  })

  it("drops negative allowance counters while keeping independently reported zero and reset time", () => {
    expect(
      parseNanoGptSubscription(
        {
          active: true,
          dailyInputTokens: { used: "-1", remaining: 0 },
          weeklyInputTokens: {
            used: "-3",
            remaining: "-5",
            resetAt: 1900000000000,
          },
        },
        "/subscription",
      ),
    ).toEqual({
      active: true,
      dailyInputTokens: { remaining: "0" },
      weeklyInputTokens: { resetAt: "2030-03-17T17:46:40.000Z" },
    })
  })

  it("keeps the weekly quota even when the daily one is unconfigured", () => {
    // Live contract (probe-20): the weekly window is always present and the
    // daily one may be null, so dropping weekly would report no allowance.
    expect(
      parseNanoGptSubscription(
        {
          active: true,
          limits: { weeklyInputTokens: 60_000_000, dailyInputTokens: null },
          dailyInputTokens: null,
          weeklyInputTokens: {
            used: "0",
            remaining: "60000000",
            percentUsed: 0,
            resetAt: 1_792_972_800_000,
          },
        },
        "endpoint",
      ),
    ).toEqual({
      active: true,
      weeklyInputTokens: {
        used: "0",
        remaining: "60000000",
        resetAt: "2026-10-26T00:00:00.000Z",
      },
    })
  })

  it("projects quota reset instants and drops unusable ones", () => {
    expect(
      parseNanoGptSubscription(
        {
          active: true,
          dailyInputTokens: {
            used: "100",
            remaining: "900",
            resetAt: 1_790_000_000_000,
          },
        },
        "endpoint",
      ).dailyInputTokens,
    ).toEqual({
      used: "100",
      remaining: "900",
      resetAt: "2026-09-21T14:13:20.000Z",
    })
    expect(
      parseNanoGptSubscription(
        {
          active: true,
          dailyInputTokens: { used: "100", remaining: "900", resetAt: 0 },
        },
        "endpoint",
      ).dailyInputTokens,
    ).toEqual({ used: "100", remaining: "900" })
  })
})

describe("NanoGPT account reads", () => {
  it("requires an inference key rather than the console session", async () => {
    await expect(
      fetchUserInfo({
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: CONSOLE_ORIGIN,
        auth: { authType: AuthTypeEnum.Cookie },
      }),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
  })

  it("sends the key to the direct API host and verifies the saved identity", async () => {
    let seenAuthorization: string | null = null
    let seenUrl = ""
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, ({ request }) => {
        seenAuthorization = request.headers.get("Authorization")
        seenUrl = request.url
        return HttpResponse.json(balanceBody)
      }),
    )

    await expect(
      fetchUserInfo({ ...tokenRequest, auth: { ...tokenRequest.auth } }),
    ).resolves.toMatchObject({ id: DEPOSIT_ADDRESS })
    expect(seenUrl).toBe(`${API_ORIGIN}/api/check-balance`)
    expect(seenAuthorization).toBe("Bearer sk-nano-fixture")

    await expect(
      fetchUserInfo({
        ...tokenRequest,
        auth: { ...tokenRequest.auth, userId: DEPOSIT_ADDRESS },
      }),
    ).resolves.toMatchObject({ id: DEPOSIT_ADDRESS })

    await expect(
      fetchUserInfo({
        ...tokenRequest,
        auth: { ...tokenRequest.auth, userId: "nano_other_account" },
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_IDENTITY_MISMATCH" })
  })

  it("surfaces the provider's error envelope for a rejected key", async () => {
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, () =>
        HttpResponse.json(
          {
            error: {
              code: "invalid_api_key",
              message: "Invalid API key",
              request_id: "req-1",
            },
          },
          { status: 401 },
        ),
      ),
    )

    await expect(fetchNanoGptBalance(tokenRequest)).rejects.toMatchObject({
      statusCode: 401,
      code: "HTTP_401",
      upstreamCode: "invalid_api_key",
      message: "Invalid API key",
    })
  })

  it("maps the key-scoped aggregate into a rolling-window summary", async () => {
    server.use(
      http.get(`${API_ORIGIN}/api/v1/usage`, () =>
        HttpResponse.json({
          object: "usage",
          totals: {
            requests: 1284,
            costUsd: 42.18,
            refundedUsd: 1.25,
            netCostUsd: 40.93,
            totalTokens: 1_691_356,
          },
        }),
      ),
    )

    await expect(fetchNanoGptUsage(tokenRequest)).resolves.toEqual({
      requests: 1284,
      totalTokens: 1_691_356,
      costUsd: "40.93",
    })
  })

  it("reads subscription quotas with the same key", async () => {
    server.use(
      http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
        HttpResponse.json({
          active: true,
          state: "active",
          dailyInputTokens: {
            used: 1000,
            remaining: 9000,
            resetAt: 1_790_000_000_000,
          },
        }),
      ),
    )

    await expect(fetchNanoGptSubscription(tokenRequest)).resolves.toMatchObject(
      {
        active: true,
        dailyInputTokens: { remaining: "9000" },
      },
    )
  })

  it("builds account data from balance, usage and an active subscription", async () => {
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, () =>
        HttpResponse.json(balanceBody),
      ),
      http.get(`${API_ORIGIN}/api/v1/usage`, () =>
        HttpResponse.json({
          object: "usage",
          totals: { requests: 4, totalTokens: 2048, netCostUsd: 0.5 },
        }),
      ),
      http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
        HttpResponse.json({
          active: true,
          dailyInputTokens: {
            used: 10,
            remaining: 90,
            resetAt: 1_790_000_000_000,
          },
        }),
      ),
    )

    const data = await fetchAccountData({
      ...tokenRequest,
      checkIn: buildCheckInConfig(),
    })

    expect(data.balance?.positions[0]?.amount).toMatchObject({
      value: "129.46956147",
    })
    expect(data.usage).toMatchObject({
      scope: ACCOUNT_USAGE_SCOPES.RollingWindow,
      totalRequests: 4,
      totalTokens: 2048,
      cost: {
        asset: { kind: "currency", code: "USD" },
        amount: { value: "0.5" },
      },
    })
    expect(data.subscription).toEqual({
      isActive: true,
      activation: expect.objectContaining({
        value: true,
        status: "known",
        observedAt: expect.any(Number),
      }),
      status: "active",
    })
    expect(data.allowances?.entries[0]?.constraint).toMatchObject({
      remaining: { value: "90" },
      window: { period: "day", resetsAt: 1790000000000 },
    })
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: { status: "unavailable", reason: "unsupported" },
      income: { status: "unavailable", reason: "unsupported" },
    })
  })

  it("keeps balance and usage when the subscription read fails", async () => {
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, () =>
        HttpResponse.json(balanceBody),
      ),
      http.get(`${API_ORIGIN}/api/v1/usage`, () =>
        HttpResponse.json({
          object: "usage",
          totals: { requests: 1, totalTokens: 10, costUsd: 0.01 },
        }),
      ),
      http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
        HttpResponse.json(
          { error: { message: "boom", type: "internal" } },
          { status: 500 },
        ),
      ),
    )

    const data = await fetchAccountData({
      ...tokenRequest,
      checkIn: buildCheckInConfig(),
    })

    expect(data.balance?.positions).toMatchObject([
      { amount: { value: "129.46956147" } },
      {
        asset: { kind: "crypto", id: "XNO" },
        amount: { value: "26.71801147" },
      },
    ])
    expect(data.subscription).toEqual({ status: "unavailable" })
  })

  it("reports a weekly-only active allowance instead of no allowance", async () => {
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, () =>
        HttpResponse.json(balanceBody),
      ),
      http.get(`${API_ORIGIN}/api/v1/usage`, () =>
        HttpResponse.json({
          object: "usage",
          totals: { requests: 1, totalTokens: 10, costUsd: 0 },
        }),
      ),
      http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
        HttpResponse.json({
          active: true,
          state: "active",
          dailyInputTokens: null,
          weeklyInputTokens: {
            used: 1000,
            remaining: 59_999_000,
            resetAt: 1_792_972_800_000,
          },
        }),
      ),
    )

    const data = await fetchAccountData({
      ...tokenRequest,
      checkIn: buildCheckInConfig(),
    })

    expect(data.allowances?.entries[0]?.constraint).toMatchObject({
      remaining: { value: "59999000" },
      window: { period: "week", resetsAt: 1792972800000 },
    })
    expect(data.subscription).toEqual({
      isActive: true,
      activation: expect.objectContaining({
        value: true,
        status: "known",
        observedAt: expect.any(Number),
      }),
      status: "active",
    })
  })

  it("does not turn an inactive subscription into a full allowance", async () => {
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, () =>
        HttpResponse.json(balanceBody),
      ),
      http.get(`${API_ORIGIN}/api/v1/usage`, () =>
        HttpResponse.json({
          object: "usage",
          totals: { requests: 1, totalTokens: 10, costUsd: 0 },
        }),
      ),
      http.get(`${API_ORIGIN}/api/subscription/v1/usage`, () =>
        HttpResponse.json({ active: false, state: "inactive" }),
      ),
    )

    const data = await fetchAccountData({
      ...tokenRequest,
      checkIn: buildCheckInConfig(),
    })

    expect(data.subscription).toMatchObject({
      isActive: false,
      status: "inactive",
      activation: {
        value: false,
        status: "known",
        observedAt: expect.any(Number),
      },
    })
  })
})

describe("NanoGPT transport", () => {
  it("never sends browser cookies with the saved key", async () => {
    let credentials: RequestCredentials | undefined
    let authorization: string | null = null
    server.use(
      http.post(`${API_ORIGIN}/api/check-balance`, ({ request }) => {
        credentials = request.credentials
        authorization = request.headers.get("Authorization")
        return HttpResponse.json(balanceBody)
      }),
    )

    await fetchNanoGptBalance(tokenRequest)

    // The key is the only credential; an ambient cookie session must never be
    // attached to an inference request.
    expect(credentials).toBe("omit")
    expect(authorization).toBe("Bearer sk-nano-fixture")
  })
})

it("treats an empty form identity as unspecified, not as a different account", async () => {
  server.use(
    http.post(`${API_ORIGIN}/api/check-balance`, () =>
      HttpResponse.json(balanceBody),
    ),
  )
  await expect(
    fetchNanoGptBalance({
      ...tokenRequest,
      auth: { ...tokenRequest.auth, userId: "" },
    }),
  ).resolves.toMatchObject({ depositAddress: DEPOSIT_ADDRESS })
})

it("refreshes management-only subscription without presenting unavailable cash as zero", async () => {
  server.use(
    http.get(`${CONSOLE_ORIGIN}/api/management/v1/subscription/usage`, () =>
      HttpResponse.json({
        active: true,
        dailyInputTokens: { used: 1, remaining: 500, resetAt: 1893456000000 },
        weeklyInputTokens: {
          used: null,
          remaining: null,
          resetAt: 1893456000000,
        },
      }),
    ),
  )
  const data = await fetchAccountData({
    ...tokenRequest,
    auth: { ...tokenRequest.auth, accessToken: "sk-nano-mgmt-fixture" },
    checkIn: buildCheckInConfig(),
  })
  expect(data).toMatchObject({
    balance: { positions: [{ amount: { status: "unavailable" } }] },
    subscription: { isActive: true, status: "active" },
  })
  expect(data.allowances?.entries[0]?.constraint.remaining).toMatchObject({
    value: "500",
  })
  expect(
    data.allowances?.entries.find(({ id }) => id === "weeklyInputTokens"),
  ).toMatchObject({
    constraint: {
      limitState: "unknown",
      used: { status: "unknown" },
      remaining: { status: "unknown" },
      window: { kind: "periodic", period: "week", resetsAt: 1893456000000 },
    },
  })
  expect(data.usage).toBeUndefined()
})
