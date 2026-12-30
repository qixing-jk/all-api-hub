import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { SITE_TYPES } from "~/constants/siteType"
import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import { trustedRouterCapabilities } from "~/services/apiAdapters/trustedrouter"
import { trustedRouterAccountBootstrap } from "~/services/apiAdapters/trustedrouter/account/accountBootstrap"
import { trustedRouterAccountCompletion } from "~/services/apiAdapters/trustedrouter/account/accountCompletion"
import { trustedRouterAccountPersistence } from "~/services/apiAdapters/trustedrouter/account/accountPersistence"
import { trustedRouterAccountRefresh } from "~/services/apiAdapters/trustedrouter/account/accountRefresh"
import { trustedRouterAccountKeyResources } from "~/services/apiAdapters/trustedrouter/keys/accountKeyResource"
import { createTrustedRouterCatalog } from "~/services/apiAdapters/trustedrouter/models/providerModelCatalog"
import { parseTrustedRouterCatalog } from "~/services/apiService/trustedrouter/publicModelCatalog"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { createAccountCompletionHelpersMock } from "~~/tests/services/apiAdapters/checkInFixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const API = "https://trustedrouter.com/v1"
const KEY_URL = `${API}/keys/key-hash`

const request: ApiServiceAccountRequest = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://trustedrouter.com",
  accountId: "account-1",
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "management-key",
    userId: "workspace-1",
  },
  checkIn: buildCheckInConfig(),
}

const account = {
  id: "account-1",
  name: "Example",
  siteType: SITE_TYPES.TRUSTED_ROUTER,
}

const keyRef = {
  accountId: "account-1",
  siteType: SITE_TYPES.TRUSTED_ROUTER,
  scopeKey: "default",
  resourceId: "key-hash",
}

const key = (overrides: Record<string, unknown> = {}) => ({
  hash: "key-hash",
  name: "agent",
  label: "sk-tr-v1-a...wxyz",
  disabled: false,
  management: false,
  scopes: [],
  created_at: "2026-12-01T00:00:00Z",
  expires_at: null,
  include_byok_in_limit: false,
  budget_alert_only: false,
  reserved_microdollars: 0,
  usage_microdollars: 1_250_000,
  byok_usage_microdollars: 0,
  usage_daily_microdollars: 250_000,
  usage_weekly_microdollars: 500_000,
  usage_monthly_microdollars: 1_000_000,
  limit_microdollars: null,
  limit_remaining_microdollars: null,
  limit_daily_microdollars: null,
  limit_weekly_microdollars: null,
  limit_monthly_microdollars: null,
  ...overrides,
})

const apiError = (status: number, message: string) =>
  HttpResponse.json(
    { error: { code: status, message, type: "error", source: "router" } },
    { status },
  )

const mockWorkspace = (id = "workspace-1", name = "Example") =>
  http.get(`${API}/workspaces`, () =>
    HttpResponse.json({ data: [{ id, name }] }),
  )

const openKeys = async () => {
  const session = await trustedRouterAccountKeyResources.open({
    account,
    request,
  })
  return session.openCollection("default")
}

const listKeys = async (...rows: ReturnType<typeof key>[]) => {
  server.use(
    http.get(`${API}/keys`, () => HttpResponse.json({ data: rows })),
    http.get(`${API}/key`, () =>
      HttpResponse.json({ data: { hash: "account-key" } }),
    ),
  )
  return (await (await openKeys()).list()).items
}

describe("TrustedRouter account", () => {
  it("identifies the account by the management key's workspace", async () => {
    server.use(mockWorkspace())
    await expect(
      trustedRouterAccountBootstrap.fetchUserInfo(request),
    ).resolves.toEqual({
      id: "workspace-1",
      username: "Example",
      access_token: "management-key",
    })
  })

  it("refuses a key without management permission", async () => {
    server.use(
      http.get(`${API}/workspaces`, () =>
        apiError(403, "Management key required"),
      ),
    )
    await expect(
      trustedRouterAccountBootstrap.getOrCreateAccessToken(request),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: "Management key required",
    })
  })

  it("fails detection when no key was pasted", async () => {
    const { helpers } = createAccountCompletionHelpersMock(
      SITE_TYPES.TRUSTED_ROUTER,
      { automaticExecutionEnabled: false },
    )
    await expect(
      trustedRouterAccountCompletion.complete(
        {
          url: "https://trustedrouter.com",
          requestedAuthType: AuthTypeEnum.AccessToken,
          detected: {
            userId: "",
            user: {},
            siteType: SITE_TYPES.TRUSTED_ROUTER,
          },
          context: {},
        },
        helpers,
      ),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing,
    })
  })

  it("reads the workspace again only when the saved key changes", async () => {
    const existingAccount = {
      site_type: SITE_TYPES.TRUSTED_ROUTER,
      account_info: {
        access_token: "management-key",
        username: "Example",
        id: "workspace-1",
        quota: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    }
    server.use(mockWorkspace("workspace-2"))
    await expect(
      trustedRouterAccountPersistence.prepareIdentity({
        accessToken: " management-key ",
        userId: "workspace-1",
        existingAccount,
      }),
    ).resolves.toBe("workspace-1")
    await expect(
      trustedRouterAccountPersistence.prepareIdentity({
        accessToken: "replacement-key",
        userId: "workspace-1",
        existingAccount,
      }),
    ).resolves.toEqual({ id: "workspace-2", username: "Example" })
  })

  it("keeps available, ledger and reserved credits apart", async () => {
    let sent: Request | undefined
    server.use(
      http.get(`${API}/credits`, ({ request: received }) => {
        sent = received
        return HttpResponse.json({
          data: {
            total_credits_microdollars: 20_000_000,
            total_usage_microdollars: 7_000_001,
            reserved_microdollars: 500_000,
            available_microdollars: 12_499_999,
          },
        })
      }),
    )
    const result = await trustedRouterAccountRefresh.refreshAccount(request)
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(
      result.data.balance?.positions.map(({ role, amount }) => [
        role,
        "value" in amount ? amount.value : amount.status,
      ]),
    ).toEqual([
      ["available", "12.499999"],
      ["ledger", "12.999999"],
      ["reserved", "0.5"],
    ])
    expect(sent?.headers.get("Authorization")).toBe("Bearer management-key")
    // A redirect would hand the management key to another origin.
    expect(sent?.redirect).toBe("error")
    expect(sent?.credentials).toBe("omit")
  })

  it("does not ask for usage logs the API does not have", async () => {
    // No handler is registered, so any request would fail with another code.
    await expect(
      trustedRouterCapabilities.account!.usageHistory!.fetchPage(request, {
        page: 1,
        pageSize: 10,
        startTimestamp: 0,
        endTimestamp: 1,
      }),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
  })

  it("reports a revoked key as a failed refresh", async () => {
    server.use(
      http.get(`${API}/credits`, () => apiError(401, "Invalid API key")),
    )
    const result = await trustedRouterAccountRefresh.refreshAccount(request)
    expect(result.success).toBe(false)
  })
})

describe("TrustedRouter keys", () => {
  it("shows status, identity and which keys can call models", async () => {
    const items = await listKeys(
      key(),
      key({ hash: "account-key", management: true }),
      key({ hash: "read-only", scopes: ["balance:read"], disabled: true }),
      key({
        hash: "expired",
        scopes: ["inference"],
        expires_at: "2020-01-01T00:00:00Z",
      }),
    )
    expect(
      items.map((item) => [
        item.ref.resourceId,
        item.maskedLabel,
        item.status,
        item.accountCredentialIdentity?.status,
        item.runtimeKey?.inference,
      ]),
    ).toEqual([
      ["key-hash", "sk-tr-v1-a...wxyz", "enabled", "mismatch", true],
      ["account-key", "sk-tr-v1-a...wxyz", "enabled", "confirmed", false],
      ["read-only", "sk-tr-v1-a...wxyz", "disabled", "mismatch", false],
      ["expired", "sk-tr-v1-a...wxyz", "expired", "mismatch", true],
    ])
  })

  it("shows the lifetime budget and only the window limits that are set", async () => {
    const [item] = await listKeys(
      key({
        limit_microdollars: 10_000_000,
        limit_remaining_microdollars: 8_750_000,
        limit_daily_microdollars: 2_000_000,
        limit_daily_remaining_microdollars: 1_750_000,
        limit_daily_resets_at: "2026-12-30T00:00:00Z",
        budget_alert_only: true,
      }),
    )
    const budgets = item?.displayFacts?.filter(
      ({ kind }) => kind === "budget-constraint",
    )
    expect(budgets).toMatchObject([
      {
        fieldId: "limit",
        budget: {
          enforcement: "advisory",
          limitState: "finite",
          limit: { value: "10" },
          remaining: { value: "8.75" },
          used: { value: "1.25" },
        },
      },
      {
        fieldId: "limit_daily",
        budget: {
          limit: { value: "2" },
          remaining: { value: "1.75" },
          used: { value: "0.25" },
          window: {
            period: "day",
            timeZone: "UTC",
            resetsAt: Date.UTC(2026, 11, 30),
          },
        },
      },
    ])
  })

  it("does not present lifetime usage as usage in the current window", async () => {
    const [item] = await listKeys(
      key({
        limit_monthly_microdollars: 5_000_000,
        usage_monthly_microdollars: 1_250_000,
        limit_monthly_remaining_microdollars: null,
      }),
    )
    const monthly = item?.displayFacts?.find(
      ({ fieldId }) => fieldId === "limit_monthly",
    )
    expect(monthly).toMatchObject({
      budget: { limit: { value: "5" } },
    })
    expect(JSON.stringify(monthly)).not.toContain("1.25")
  })

  it("still lists keys when the current key cannot be identified", async () => {
    server.use(
      http.get(`${API}/keys`, () => HttpResponse.json({ data: [key()] })),
      http.get(`${API}/key`, () => apiError(500, "Unavailable")),
    )
    const { items } = await (await openKeys()).list()
    expect(atIndex(items, 0).accountCredentialIdentity?.status).toBe("unknown")
  })

  it("lists the other keys when one has a limit too large to be exact", async () => {
    const items = await listKeys(
      key(),
      key({ hash: "huge", limit_microdollars: 9.2e18 }),
    )
    expect(items).toHaveLength(2)
  })

  it("creates a key with only the limits that were filled in", async () => {
    let body: unknown
    server.use(
      http.post(`${API}/keys`, async ({ request: received }) => {
        body = await received.json()
        return HttpResponse.json(
          { data: key(), key: "sk-tr-v1-created" },
          { status: 201 },
        )
      }),
    )
    const session = await trustedRouterAccountKeyResources.open({
      account,
      request,
    })
    const editor = await session.openCreateEditor("default")
    const created = await editor.submit({
      ...editor.initialValues,
      name: " agent ",
      limit_daily: 2.5,
      limit_monthly: 0,
    })
    // Zero is a real limit that blocks spending; an empty field is no limit.
    expect(body).toEqual({ name: "agent", limit_daily: 2.5, limit_monthly: 0 })
    expect(JSON.stringify(created)).toContain("sk-tr-v1-created")
    expect(JSON.stringify(created)).toContain("https://api.trustedrouter.com")
  })

  it("updates only what changed and refuses to clear a saved limit", async () => {
    let body: unknown
    const saved = key({ limit_microdollars: 10_000_000 })
    server.use(
      http.get(KEY_URL, () => HttpResponse.json({ data: saved })),
      http.patch(KEY_URL, async ({ request: received }) => {
        body = await received.json()
        return HttpResponse.json({
          data: { ...saved, limit_weekly_microdollars: 3_000_000 },
        })
      }),
    )
    const editor = await (await openKeys()).openEditEditor(keyRef)
    // Read as a number this would be 0, which blocks all spending.
    expect(
      editor.validate({ ...editor.initialValues, limit_daily: " " }),
    ).toMatchObject({ valid: true })
    // The server ignores a null limit, so this must not look like it saved.
    expect(editor.validate({ ...editor.initialValues, limit: "" })).toEqual({
      valid: false,
      issues: [{ fieldId: "limit", code: "required" }],
    })
    await editor.submit({
      ...editor.initialValues,
      limit_daily: " ",
      limit_weekly: 3,
    })
    expect(body).toEqual({ limit_weekly: 3 })
  })

  it.each([
    ["still marks the account's own key after an edit", 200, "confirmed"],
    ["can edit a key when the current key is unknown", 500, "unknown"],
  ])("%s", async (_label, currentKeyStatus, identity) => {
    const saved = key({ hash: "account-key", management: true })
    const url = `${API}/keys/account-key`
    server.use(
      http.get(`${API}/key`, () =>
        currentKeyStatus === 200
          ? HttpResponse.json({ data: { hash: "account-key" } })
          : apiError(currentKeyStatus, "Unavailable"),
      ),
      http.get(url, () => HttpResponse.json({ data: saved })),
      http.patch(url, () => HttpResponse.json({ data: saved })),
    )
    // The app opens a new session for each edit, so nothing was listed in it.
    const editor = await (
      await openKeys()
    ).openEditEditor({ ...keyRef, resourceId: "account-key" })
    const result = await editor.submit({
      ...editor.initialValues,
      limit_weekly: 3,
    })
    // Losing the mark would drop the warning shown before deleting this key.
    expect(result).toMatchObject({
      facts: { accountCredentialIdentity: { status: identity } },
    })
  })

  it.each([
    ["disable", false],
    ["enable", true],
  ] as const)(
    "can %s a key without touching its limits",
    async (action, disabled) => {
      let body: unknown
      server.use(
        http.get(KEY_URL, () => HttpResponse.json({ data: key({ disabled }) })),
        http.patch(KEY_URL, async ({ request: received }) => {
          body = await received.json()
          return HttpResponse.json({ data: key({ disabled: !disabled }) })
        }),
      )
      const editor = await (
        await openKeys()
      ).openEditEditor(keyRef, undefined, { action })
      await editor.submit(editor.initialValues)
      expect(body).toEqual({ disabled: !disabled })
    },
  )

  it.each([
    ["the detail route's usage", true, "8"],
    ["the saved change when that read fails", false, "1.25"],
  ])("shows %s after an update", async (_name, canReadAgain, used) => {
    let name = "agent"
    server.use(
      http.get(KEY_URL, () =>
        name === "agent" || canReadAgain
          ? HttpResponse.json({ data: key({ name, usage_microdollars: 8e6 }) })
          : apiError(500, "Read failed"),
      ),
      http.patch(KEY_URL, () => {
        name = "renamed"
        // The update route answers with older usage.
        return HttpResponse.json({ data: key({ name }) })
      }),
    )
    const editor = await (await openKeys()).openEditEditor(keyRef)
    const { facts } = await editor.submit({
      ...editor.initialValues,
      name: "renamed",
    })
    expect(facts?.displayName).toBe("renamed")
    expect(facts?.displayFacts).toContainEqual(
      expect.objectContaining({
        fieldId: "limit",
        budget: expect.objectContaining({
          used: expect.objectContaining({ value: used }),
        }),
      }),
    )
  })

  it.each([
    [400, false],
    [500, true],
  ])(
    "separates a refused update from an uncertain one (%s)",
    async (status, uncertain) => {
      server.use(
        http.get(KEY_URL, () => HttpResponse.json({ data: key() })),
        http.patch(KEY_URL, () => apiError(status, "Update failed")),
      )
      const editor = await (await openKeys()).openEditEditor(keyRef)
      const error = await editor
        .submit({ ...editor.initialValues, name: "renamed" })
        .catch((reason: unknown) => reason)
      expect(
        (error as { failure: { code: string } }).failure.code ===
          "mutation_state_uncertain",
      ).toBe(uncertain)
    },
  )
})

describe("TrustedRouter model prices", () => {
  const buildCatalog = (...rows: Record<string, unknown>[]) => {
    const catalog = createTrustedRouterCatalog(
      parseTrustedRouterCatalog({ data: rows }),
    )
    expect(
      isValidProviderModelCatalogPricing(catalog, SITE_TYPES.TRUSTED_ROUTER),
    ).toBe(true)
    return catalog.data
  }

  it("labels prices as the lowest among a model's routes", () => {
    const [model] = buildCatalog({
      id: "vendor/model",
      name: "Model",
      context_length: 128000,
      pricing: {
        prompt: "0.000001",
        completion: "0.000005",
        input_cache_read: "0.0000001",
        prompt_max: "0.000002",
      },
    })
    expect(model).toMatchObject({
      display_name: "Model",
      price_metadata: { precision: "estimated" },
      pricingPlan: {
        rates: {
          input: { amount: 0.000001 },
          output: { amount: 0.000005 },
          cacheRead: { amount: 0.0000001 },
        },
        limits: { totalTokens: 128000 },
        source: {
          notes: [
            { kind: "channel-minimum", scope: "catalog" },
            { kind: "runtime-dependent" },
          ],
        },
        issues: [],
      },
    })
  })

  it("does not present a video model without a listed price as free", () => {
    const zero = { prompt: "0", completion: "0" }
    const [video, free] = buildCatalog(
      {
        id: "vendor/video",
        architecture: { output_modalities: ["video"] },
        pricing: zero,
      },
      {
        id: "vendor/free",
        architecture: { output_modalities: ["text"] },
        pricing: zero,
      },
    )
    expect(video?.price_metadata.precision).toBe("unavailable")
    expect(video?.pricingPlan).toMatchObject({
      rates: {},
      source: { notes: [] },
    })
    expect(free?.pricingPlan?.rates).toMatchObject({
      input: { amount: 0 },
      output: { amount: 0 },
    })
  })

  it("starts each prompt tier after the previous inclusive bound", () => {
    const [model] = buildCatalog({
      id: "vendor/tiered",
      pricing: {
        prompt: "0.000001",
        completion: "0.000005",
        tiers: [
          {
            max_prompt_tokens: 100,
            prompt: "0.000001",
            completion: "0.000005",
          },
          { max_prompt_tokens: 200, prompt: "0.000002", completion: "0.00002" },
          {
            max_prompt_tokens: null,
            prompt: "0.000003",
            completion: "0.00003",
          },
        ],
      },
    })
    expect(
      model?.pricingPlan?.rules.map(({ conditions, rates }) => [
        conditions[0],
        rates.input?.amount,
      ]),
    ).toEqual([
      [
        { kind: "range", axis: "inputTokens", min: 101, maxExclusive: 201 },
        0.000002,
      ],
      [{ kind: "range", axis: "inputTokens", min: 201 }, 0.000003],
    ])
  })

  it("prices short prompts by the first tier when the listed price differs", () => {
    const [model] = buildCatalog({
      id: "vendor/differing",
      pricing: {
        prompt: "0.1",
        completion: "0.2",
        tiers: [
          { max_prompt_tokens: 100, prompt: "0.1", completion: "0.3" },
          { max_prompt_tokens: null, prompt: "0.2", completion: "0.6" },
        ],
      },
    })
    expect(
      model?.pricingPlan?.rules.map(({ conditions, rates }) => [
        conditions[0],
        rates.output?.amount,
      ]),
    ).toEqual([
      [{ kind: "range", axis: "inputTokens", min: 0, maxExclusive: 101 }, 0.3],
      [{ kind: "range", axis: "inputTokens", min: 101 }, 0.6],
    ])
  })

  it("flags tiers whose bounds do not increase", () => {
    const [model] = buildCatalog({
      id: "vendor/unordered",
      pricing: {
        tiers: [
          { max_prompt_tokens: null, prompt: "0.1", completion: "0.1" },
          { max_prompt_tokens: 100, prompt: "0.2", completion: "0.2" },
        ],
      },
    })
    expect(model?.pricingPlan).toMatchObject({
      rules: [],
      issues: [{ code: "unsupported-rule" }],
    })
  })

  it.each([
    ["image", "0.04", "outputImage", { unit: "image", per: 1 }],
    ["request", "0.01", "request", { unit: "request", per: 1 }],
    ["input_character", "0.00001", "characters", { unit: "character", per: 1 }],
    ["input_audio_minute", "0.006", "audio", { unit: "second", per: 60 }],
    ["input_audio_hour", "0.36", "audio", { unit: "second", per: 3600 }],
  ])("maps the %s price to its own unit", (field, price, meter, rate) => {
    const [model] = buildCatalog({
      id: "vendor/media",
      architecture: { output_modalities: ["image"] },
      pricing: { prompt: "0", completion: "0", [field]: price },
    })
    expect(model?.pricingPlan?.rates).toEqual({
      [meter]: { amount: Number(price), currency: "USD", ...rate },
    })
  })

  it("lists models with unknown prices without inventing a rate", () => {
    const [unknown, unmapped, partial, complete] = buildCatalog(
      { id: "vendor/unknown", pricing: { prompt: "-1", completion: "-1" } },
      { id: "vendor/per-byte", pricing: { input_byte: "0.00001" } },
      {
        id: "vendor/minimum",
        pricing: { prompt: "0.1", completion: "0.1", minimum: "0.001" },
      },
      {
        id: "vendor/null-field",
        pricing: { prompt: "0.1", completion: "0.1", minimum: null },
      },
    )
    for (const model of [unknown, unmapped]) {
      expect(model?.price_metadata.precision).toBe("unavailable")
      expect(model?.pricingPlan?.rates).toEqual({})
    }
    expect(partial?.price_metadata.precision).toBe("estimated")
    expect(partial?.pricingPlan?.issues).toEqual([{ code: "unknown-fees" }])
    expect(complete?.pricingPlan?.issues).toEqual([])
  })
})
