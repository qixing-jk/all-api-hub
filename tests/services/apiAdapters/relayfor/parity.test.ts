import i18n from "i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import account from "~/locales/en/account.json"
import messages from "~/locales/en/messages.json"
import redemptionAssist from "~/locales/en/redemptionAssist.json"
import { relayForCapabilities } from "~/services/apiAdapters/relayfor"
import { fetchPreparedJsonResponse } from "~/services/apiTransport/requestExecution"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  createEmptyUsageHistoryAccountStore,
  fingerprintLogItem,
  ingestConsumeLogItems,
} from "~/services/history/usageHistory/core"
import { AuthTypeEnum } from "~/types"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

vi.mock("~/services/apiTransport/requestExecution", () => ({
  fetchPreparedJsonResponse: vi.fn(),
}))

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://relayfor.xyz",
  accountId: "relayfor-parity",
  auth: { authType: AuthTypeEnum.AccessToken, accessToken: "fixture" },
  checkIn: buildCheckInConfig(),
}
const respond = (body: unknown) =>
  vi.mocked(fetchPreparedJsonResponse).mockResolvedValueOnce({
    ok: true,
    status: 200,
    headers: {},
    body,
  })

describe("RelayFor native account workflows", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    i18n.addResourceBundle("en", "account", account, true, true)
    i18n.addResourceBundle("en", "messages", messages, true, true)
    i18n.addResourceBundle(
      "en",
      "redemptionAssist",
      redemptionAssist,
      true,
      true,
    )
  })

  it("omits empty announcements", async () => {
    respond({ content: "" })
    await expect(
      relayForCapabilities.site!.announcements!.fetch(request),
    ).resolves.toEqual([])
  })

  it.each([
    null,
    { items: [], total_pages: -1 },
    { items: [null], total_pages: 1 },
    {
      items: [{ id: 1, model: "gpt-4o", quota: 1, created_at: "invalid" }],
      total_pages: 1,
    },
  ])(
    "rejects invalid usage pages before committing history: %j",
    async (body) => {
      respond(body)
      await expect(
        relayForCapabilities.account!.usageHistory!.fetchPage(request, {
          page: 1,
          pageSize: 10,
          startTimestamp: 1,
          endTimestamp: 2,
        }),
      ).rejects.toThrow(/Invalid RelayFor usage/)
    },
  )

  it("retains sparse usage with unknown duration and page-derived totals", async () => {
    respond({
      items: [
        {
          id: 1,
          model: "gpt-4o",
          quota: 1,
          created_at: 1792458000,
          duration_ms: -1,
        },
      ],
      total_pages: 2,
    })
    const page = await relayForCapabilities.account!.usageHistory!.fetchPage(
      request,
      { page: 1, pageSize: 10, startTimestamp: 1, endTimestamp: 2 },
    )
    expect(page.total).toBe(20)
    expect(page.items[0]).toMatchObject({
      use_time: -1,
      quota: 1,
      prompt_tokens: 0,
    })
  })

  it("skips a paid v3 RelayFor boundary but accepts a distinct same-second zero", async () => {
    const row = {
      id: 1,
      model: "gpt-4o",
      quota: 500000,
      created_at: 1792458000,
      prompt_tokens: -1,
      completion_tokens: 20,
    }
    respond({
      items: [row, { ...row, id: 2, prompt_tokens: 0 }],
      total_pages: 1,
    })
    const { items } =
      await relayForCapabilities.account!.usageHistory!.fetchPage(request, {
        page: 1,
        pageSize: 10,
        startTimestamp: row.created_at,
        endTimestamp: row.created_at,
      })
    const accountStore = createEmptyUsageHistoryAccountStore()
    const startCursor = {
      lastSeenCreatedAt: row.created_at,
      fingerprintsAtLastSeenCreatedAt: [
        fingerprintLogItem({ ...items[0]!, prompt_tokens: -1 }),
      ],
    }
    const result = ingestConsumeLogItems({
      accountStore,
      startCursor,
      cursorCandidate: structuredClone(startCursor),
      items,
      timeZone: "UTC",
    })
    expect(result.ingestedCount).toBe(1)
    expect(Object.values(accountStore.daily)).toMatchObject([
      {
        requests: 1,
        totalTokens: 20,
        consumption: [{ amount: { value: "1" } }],
      },
    ])
    expect(
      Object.values(accountStore.daily)[0]?.tokensIncomplete,
    ).toBeUndefined()
  })

  it.each([
    { redeem_type: "prepaid", added_quota: 500000, expires_at: "2099-01-01" },
    { redeem_type: "quota", added_quota: 500000, quota_group: "premium" },
    {
      redeem_type: "subscription",
      subscription: { plan_name: "Pro", unlimited_quota: true },
      subscription_extension_days: 7,
    },
    {
      benefits: [
        {
          type: "quota",
          quota: 500000,
          extension_days: 7,
          fallback_used: true,
        },
      ],
    },
  ])(
    "preserves nonstandard redemption benefits without replay: %j",
    async (body) => {
      respond(body)
      const result = await relayForCapabilities.account!.redemption!.redeem({
        request,
        code: "fixture",
      })
      expect(result).toMatchObject({
        message: expect.any(String),
        awards: expect.any(Array),
      })
      const text = JSON.stringify(result)
      if (body.redeem_type === "prepaid") expect(text).toContain("2099")
      if (body.quota_group) expect(text).toContain("premium")
      if (body.subscription) {
        expect(text).toContain("Pro")
        expect(text).toMatch(/unlimited/i)
        expect(text).toContain("7")
      }
      if (body.benefits) {
        expect(text).toContain("7")
        expect(text).toMatch(/fallback/i)
      }
      expect(fetchPreparedJsonResponse).toHaveBeenCalledOnce()
    },
  )

  it("keeps confirmed RelayFor benefits when detail types and amounts are incomplete", async () => {
    respond({
      benefits: [null, { quota: "bad" }, { type: "quota", quota: "-1" }],
      subscriptions: [{ plan_name: "Extra plan" }],
    })
    const result = await relayForCapabilities.account!.redemption!.redeem({
      request,
      code: "fixture",
    })
    expect(result.awards).toMatchObject([
      {
        asset: { kind: "unknown" },
        amount: { status: "unknown" },
        target: "unknown",
      },
      {
        asset: { kind: "unknown" },
        amount: { status: "unknown" },
        target: "unknown",
      },
      {
        asset: { kind: "currency", code: "USD" },
        amount: { status: "unavailable" },
        target: "wallet",
      },
      {
        asset: { kind: "unknown" },
        amount: { status: "unknown" },
        target: "entitlement",
      },
    ])
    expect(result.message).toContain("Extra plan")
    expect(result.message).not.toContain("-1")
    expect(fetchPreparedJsonResponse).toHaveBeenCalledOnce()
  })

  it("keeps permanent, timed, subscription and group allowances distinct", async () => {
    respond({
      user: { id: 1, username: "fixture", quota: 500000 },
      timed_quota: 1000000,
      group_quotas: [{ quota_group: "premium", quota: 2000000 }],
      total_quota: 250000,
      today: { requests: 0, input_tokens: 0, output_tokens: 0, quota: 0 },
      active_subscriptions: [
        {
          plan_name: "Monthly",
          status: 1,
          starts_at: "2020-01-01",
          expires_at: "2099-01-01",
          quota_remaining: 1500000,
          quota_group: "premium-only",
          model_rules: { "gpt-4o": {} },
          next_reset_at: "2098-12-01",
        },
        {
          plan_name: "Unlimited",
          status: 1,
          starts_at: "2020-01-01",
          expires_at: "2099-01-01",
          unlimited_quota: true,
        },
        {
          plan_name: "Expired",
          status: 2,
          starts_at: "2020-01-01",
          expires_at: "2020-02-01",
          quota_remaining: 5000000,
        },
      ],
    })
    const data = await relayForCapabilities.account!.data!.fetchData(request)
    expect(data).not.toHaveProperty("quota")
    expect(data).not.toHaveProperty("nativeBalance")
    expect(data.balance?.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "permanent",
          amount: expect.objectContaining({ value: "1" }),
        }),
        expect.objectContaining({
          id: "timed",
          amount: expect.objectContaining({ value: "2" }),
        }),
        expect.objectContaining({
          id: "group:premium",
          amount: expect.objectContaining({ value: "4" }),
          scope: expect.objectContaining({
            groups: { kind: "restricted", ids: ["premium"] },
          }),
        }),
      ]),
    )
    expect(data.allowances?.entries).toMatchObject([
      {
        label: "Monthly",
        constraint: {
          remaining: { value: "3" },
          scope: {
            groups: { kind: "restricted", ids: ["premium-only"] },
            models: { kind: "restricted", ids: ["gpt-4o"] },
          },
        },
        reportedTiming: { resetsAt: "2098-12-01" },
      },
      { label: "Unlimited", constraint: { limitState: "unlimited" } },
      { label: "Expired", constraint: { enabled: { value: false } } },
    ])
  })

  it("retains verified overview values and never marks missing metrics complete", async () => {
    respond({ user: { id: 1, username: "fixture", quota: 500000 } })
    await expect(
      relayForCapabilities.account!.data!.fetchData(request),
    ).resolves.toMatchObject({
      balance: {
        positions: expect.arrayContaining([
          expect.objectContaining({
            id: "permanent",
            amount: expect.objectContaining({ value: "1" }),
          }),
        ]),
      },
    })
    respond({
      user: { id: 1, username: "fixture", quota: 500000 },
      today: { requests: 0 },
    })
    const data = await relayForCapabilities.account!.data!.fetchData(request)
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: { status: "unavailable" },
      tokens: { status: "unavailable" },
      requests: { status: "complete" },
    })
  })

  it("exposes the official announcement through the shared site capability", async () => {
    respond({ content: "Scheduled maintenance" })
    expect(
      await relayForCapabilities.site!.announcements!.fetch(request),
    ).toEqual([{ content: "Scheduled maintenance" }])
  })

  it("publishes key allowance, restrictions and budget recovery as display facts", async () => {
    respond([
      {
        id: 7,
        name: "Restricted",
        key: "sk-****",
        status: 1,
        remain_quota: -1,
        used_quota: 250000,
        unlimited_quota: false,
        model_limits: ["gpt-4o"],
        ip_limits: "10.0.0.0/8",
        expired_at: "2099-01-01T00:00:00Z",
        limits: { requests_per_minute: 20, concurrent_requests: 2 },
        budget_usage: [
          {
            window: "day",
            limit: 1000000,
            used: 500000,
            remaining: 400000,
            reserved: 100000,
            next_reset_at: "2098-12-01T16:00:00Z",
          },
        ],
      },
    ])
    const session =
      await relayForCapabilities.account!.keyResourceManagement!.open({
        account: {
          id: request.accountId,
          name: "RelayFor",
          siteType: SITE_TYPES.RELAYFOR,
        },
        request,
      })
    const page = await (await session.openCollection("default")).list()
    expect(page.items[0]?.displayFacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "budget-constraint",
          budget: expect.objectContaining({ limitState: "inherited" }),
        }),
        expect.objectContaining({
          kind: "budget-constraint",
          budget: expect.objectContaining({
            used: expect.objectContaining({ status: "known", value: "0.5" }),
          }),
        }),
        expect.objectContaining({
          kind: "restriction",
          role: "models",
          value: ["gpt-4o"],
        }),
        expect.objectContaining({
          kind: "budget-constraint",
          budget: expect.objectContaining({
            limit: expect.objectContaining({ status: "known", value: "2" }),
            used: expect.objectContaining({ status: "known", value: "1" }),
            remaining: expect.objectContaining({
              status: "known",
              value: "0.8",
            }),
            reserved: expect.objectContaining({
              status: "known",
              value: "0.2",
            }),
            window: expect.objectContaining({
              kind: "periodic",
              period: "day",
            }),
          }),
        }),
        expect.objectContaining({
          kind: "rate-limit",
          rpm: 20,
          concurrency: 2,
        }),
      ]),
    )
    expect(page.items[0]?.detailAvailability).toBe("complete")
  })

  it("retains model access, consent, server group choice and separate endpoint charges", async () => {
    respond({
      items: [
        {
          model: "gpt-4o",
          accessible: false,
          access_reason: "Subscription required",
          effective_prices: { input: 2, output: 8 },
          data_training_consent_required: true,
          prompt_audit_enabled: true,
          prompt_audit_consent_required: true,
          prompt_audit_price: 0.03,
          effective_compaction_price: 0.05,
          remote_compaction_enabled: true,
          selected_group: "premium",
          model_groups: [
            { name: "premium", available: true, effective_multiplier: 2 },
            { name: "standard", available: false, effective_multiplier: 1 },
          ],
        },
      ],
    })
    const catalog =
      await relayForCapabilities.account!.modelPricing!.fetchPricing(request)
    expect(catalog.data[0]).toMatchObject({
      availability: { available: false, reason: "Subscription required" },
      providerGroup: {
        selected: "premium",
        options: [
          { value: "premium", available: true, multiplier: 2 },
          { value: "standard", available: false, multiplier: 1 },
        ],
      },
      presentation: {
        summaryFacts: expect.arrayContaining([
          expect.objectContaining({
            type: "boolean",
            value: true,
            label: expect.objectContaining({
              translationKey: "displayFacts.trainingConsent",
            }),
          }),
          expect.objectContaining({ type: "currency-price", amount: 0.03 }),
          expect.objectContaining({ type: "currency-price", amount: 0.05 }),
        ]),
      },
    })
  })

  it("does not advertise a disabled remote compaction endpoint as free", async () => {
    respond({
      items: [
        {
          model: "gpt-4o",
          effective_compaction_price: 0,
          remote_compaction_enabled: false,
        },
      ],
    })
    const catalog =
      await relayForCapabilities.account!.modelPricing!.fetchPricing(request)
    expect(catalog.data[0]?.presentation?.summaryFacts).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: expect.objectContaining({
            translationKey: "displayFacts.compactionCharge",
          }),
        }),
      ]),
    )
  })

  it("switches the provider routing group and reads accepted prices back", async () => {
    respond({})
    respond({
      items: [
        {
          model: "gpt-4o",
          selected_group: "standard",
          effective_prices: { input: 1, output: 4 },
        },
      ],
    })
    await relayForCapabilities.account!.modelPricing!.updateGroup!(
      request,
      "gpt-4o",
      "standard",
    )
    expect(fetchPreparedJsonResponse).toHaveBeenCalledTimes(1)
    const result =
      await relayForCapabilities.account!.modelPricing!.fetchPricing(request)
    expect(
      JSON.parse(
        String(
          vi.mocked(fetchPreparedJsonResponse).mock.calls[0]?.[1].options.body,
        ),
      ),
    ).toEqual({ model: "gpt-4o", group: "standard" })
    expect(result.data[0]?.token_price_usd_per_million?.input).toBe(1)
  })

  it("uses hash routes for the official task and exposes redemption", async () => {
    const bootstrap = relayForCapabilities.account!.bootstrap!
    const target = { baseUrl: request.baseUrl, siteType: SITE_TYPES.RELAYFOR }
    expect(await bootstrap.resolveRoutePath!(target, "adminCredentials")).toBe(
      "/console/#tokens",
    )
    expect(await bootstrap.resolveRoutePath!(target, "usage")).toBe(
      "/console/#usage",
    )
    expect(await bootstrap.resolveRoutePath!(target, "redeem")).toBe(
      "/console/#redeem",
    )
    respond({ added_quota: 1000000, redeem_type: "quota" })
    expect(
      await relayForCapabilities.account!.redemption!.redeem({
        request,
        code: "fixture-code",
      }),
    ).toMatchObject({
      awards: [
        {
          asset: { kind: "currency", code: "USD" },
          amount: { status: "known", value: "2" },
        },
      ],
    })
  })

  it("normalizes paginated usage with timestamps, refunds and cache meters", async () => {
    respond({
      items: [
        {
          id: 1,
          created_at: "2026-10-20T01:00:00Z",
          model: "gpt-4o",
          quota: 500000,
          prompt_tokens: 10,
          completion_tokens: 5,
          cached_tokens: 4,
          cache_write_tokens: 2,
          duration_ms: 1500,
          billing_detail: { refund_quota: 100000 },
        },
      ],
      total: 101,
      total_pages: 2,
    })
    const page = await relayForCapabilities.account!.usageHistory!.fetchPage(
      request,
      { page: 2, pageSize: 100, startTimestamp: 1, endTimestamp: 2 },
    )
    expect(page.total).toBe(101)
    expect(page.items[0]).toMatchObject({
      id: 1,
      created_at: 1792458000,
      model_name: "gpt-4o",
      quota: 400000,
      prompt_tokens: 10,
      completion_tokens: 5,
      use_time: 1.5,
    })
    const url = vi.mocked(fetchPreparedJsonResponse).mock.calls[0]?.[1].url
    expect(url).toContain("/api/user/logs?")
    expect(new URL(String(url)).searchParams.get("page")).toBe("2")
    expect(JSON.parse(page.items[0]!.other)).toMatchObject({
      cached_tokens: 4,
      cache_write_tokens: 2,
    })
  })
  it("explains TOTP at the failed mutation without replaying it", async () => {
    vi.mocked(fetchPreparedJsonResponse).mockResolvedValueOnce({
      ok: false,
      status: 403,
      headers: {},
      body: { error: { type: "totp_required", message: "TOTP required" } },
    })
    await expect(
      relayForCapabilities.account!.redemption!.redeem({
        request,
        code: "fixture",
      }),
    ).rejects.toMatchObject({
      upstreamCode: "totp_required",
      message: expect.stringMatching(/verification|验证码/i),
    })
    expect(fetchPreparedJsonResponse).toHaveBeenCalledTimes(1)
  })

  it("rejects an unconfirmed redemption and preserves subscription benefits", async () => {
    respond({})
    await expect(
      relayForCapabilities.account!.redemption!.redeem({
        request,
        code: "fixture",
      }),
    ).rejects.toThrow()
    respond({
      redeem_type: "subscription",
      subscription: { plan_name: "Monthly" },
      expires_at: "2099-01-01",
    })
    expect(
      await relayForCapabilities.account!.redemption!.redeem({
        request,
        code: "fixture",
      }),
    ).toMatchObject({
      message: expect.stringContaining("Monthly"),
      awards: [{ amount: { source: { inputs: ["subscription"] } } }],
    })
  })

  it("retains nested benefit allowances, scope and expiry in redemption feedback", async () => {
    respond({
      benefits: [
        {
          type: "subscription_trial",
          subscription: {
            plan_name: "Gift",
            quota_total: 1000000,
            expires_at: "2099-01-01T00:00:00Z",
          },
        },
        {
          type: "group_timed_quota",
          quota: 500000,
          quota_group: "premium",
          expires_at: "2099-02-01",
        },
        { type: "burst_credits", burst_credits: 100 },
      ],
    })
    const result = await relayForCapabilities.account!.redemption!.redeem({
      request,
      code: "fixture",
    })
    expect(result).toMatchObject({ message: expect.stringContaining("Gift") })
    expect(result.message).toContain("Total allowance: 2 USD")
    expect(JSON.stringify(result)).toContain("2 USD")
    expect(JSON.stringify(result)).toContain("premium")
    expect(JSON.stringify(result)).toContain("2099")
    expect(JSON.stringify(result)).toContain("100")
  })

  it("retains exact native string grants and distinguishes malformed amounts", async () => {
    respond({
      benefits: [
        { type: "quota", quota: "1000000" },
        { type: "burst_credits", burst_credits: "100" },
        { type: "quota", quota: "invalid" },
        { type: "burst_credits", burst_credits: "invalid" },
        { type: "quota", quota: "-500000" },
      ],
    })
    const result = await relayForCapabilities.account!.redemption!.redeem({
      request,
      code: "fixture",
    })
    expect(result.message).toContain("2 USD")
    expect(result.message).toContain("100")
    expect(result.awards.map((award) => award.amount.status)).toEqual([
      "known",
      "known",
      "unavailable",
      "unavailable",
      "unavailable",
    ])
    expect(result.message).not.toContain("-1 USD")
  })

  it("keeps simultaneous native benefits and subscriptions as separate awards", async () => {
    respond({
      benefits: [{ type: "burst_credits", burst_credits: 100 }],
      subscriptions: [{ plan_name: "Extra plan", quota_total: 1000000 }],
      redeem_type: "subscription",
    })
    const result = await relayForCapabilities.account!.redemption!.redeem({
      request,
      code: "fixture",
    })
    expect(result.awards).toMatchObject([
      {
        asset: { kind: "quota" },
        amount: { status: "known", value: "100" },
        target: "wallet",
      },
      {
        asset: { kind: "unknown" },
        amount: { status: "unknown" },
        target: "entitlement",
      },
    ])
    expect(result.message).toContain("Extra plan")
    expect(fetchPreparedJsonResponse).toHaveBeenCalledOnce()
  })

  it("preserves expiry of timed grants and reports partial detail failures", async () => {
    const overview = {
      user: { id: 1, username: "fixture", quota: 500000 },
      timed_quota: 1000000,
      today: { requests: 0 },
    }
    respond(overview)
    respond([
      {
        status: 1,
        name: "Prepaid",
        quota_remaining: 1000000,
        expires_at: "2099-01-01",
      },
    ])
    const first = await relayForCapabilities.account!.data!.fetchData(request)
    expect(first.balance?.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          collectionKey: "timed-grants",
          label: "Prepaid",
          reportedTiming: { expiresAt: "2099-01-01" },
          amount: expect.objectContaining({ value: "2" }),
          validity: { kind: "unknown" },
        }),
      ]),
    )
    respond(overview)
    vi.mocked(fetchPreparedJsonResponse).mockRejectedValueOnce(
      new Error("unavailable"),
    )
    const partial = await relayForCapabilities.account!.data!.fetchData(request)
    expect(partial.balanceRefreshParts).toContainEqual(
      expect.objectContaining({
        collectionKey: "timed-grants",
        enumeration: "unavailable",
      }),
    )
    expect(partial.balance?.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "timed",
          amount: expect.objectContaining({ value: "2" }),
        }),
      ]),
    )
  })
})
