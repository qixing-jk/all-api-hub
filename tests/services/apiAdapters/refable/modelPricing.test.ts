import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { refableModelPricing } from "~/services/apiAdapters/refable/modelPricing"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { calculateModelPrice } from "~/services/models/utils/modelPricing"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://refable.ai"

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: origin,
  accountId: "refable-account",
  auth: {
    authType: AuthTypeEnum.Cookie,
    accessToken: "console-access-token",
    userId: "424242",
  },
}

/** Live `/api/models/available` rows captured on 2026-10-28. */
const tokenPricedRow = {
  name: "claude-opus-5",
  display_name: "Claude Opus 5",
  provider_type: "anthropic",
  description: null,
  knowledge_cutoff: null,
  release_date: null,
  context_length: 1000000,
  max_output: 128000,
  is_vision: true,
  is_function_call: true,
  is_image_generation: false,
  is_video_generation: false,
  input_price: 5,
  output_price: 25,
  cache_price: 0.5,
  cache_write_price: 6.25,
  per_request_price: null,
}

/**
 * `claude-opus-4.6` publishes token rates *and* a per-request price: the group
 * bills per request, while the same model also has published token rates.
 */
const dualPricedRow = {
  ...tokenPricedRow,
  name: "claude-opus-4.6",
  display_name: "Claude Opus 4.6",
  provider_type: "anthropic",
  input_price: 5,
  output_price: 25,
  cache_price: 0.5,
  cache_write_price: 6.25,
  per_request_price: 0.00746,
}

const catalog = (...rows: unknown[]) =>
  server.use(
    http.get(`${origin}/api/auth/me`, () =>
      HttpResponse.json({
        code: 1,
        message: "ok",
        data: {
          id: 424242,
          username: "refable fixture",
          balance: "0.000000",
          used_amount: "0.000000",
        },
      }),
    ),
    http.get(`${origin}/api/models/available`, () =>
      HttpResponse.json({
        code: 1,
        message: "ok",
        data: { list: rows, count: rows.length, updated_at: null },
      }),
    ),
    http.get(`${origin}/api/public/config`, () =>
      HttpResponse.json({ code: 1, data: { currency: { cnyRate: 6.7 } } }),
    ),
  )

describe("Refable model pricing", () => {
  it("observes pricing reads without reporting writes", async () => {
    catalog(tokenPricedRow)
    const observer = { onDispatch: vi.fn(), onResponse: vi.fn() }
    const fetchObserver = { onDispatch: vi.fn(), onResponse: vi.fn() }
    await refableModelPricing.fetchPricing({
      ...request,
      observer,
      fetchObserver,
    })
    // Identity, available models and display currency.
    expect(fetchObserver.onDispatch).toHaveBeenCalledTimes(3)
    expect(fetchObserver.onResponse).toHaveBeenCalledTimes(3)
    expect(observer.onDispatch).not.toHaveBeenCalled()
    expect(observer.onResponse).not.toHaveBeenCalled()
  })

  it("only advertises chat for rows without media generation flags", async () => {
    catalog(
      tokenPricedRow,
      { ...tokenPricedRow, name: "image", is_image_generation: true },
      { ...tokenPricedRow, name: "video", is_video_generation: true },
    )
    const result = await refableModelPricing.fetchPricing(request)
    expect(result.data.map((model) => model.supported_endpoint_types)).toEqual([
      ["/v1/chat/completions"],
      [],
      [],
    ])
  })

  it("keeps price and context details unknown when the catalog omits them", async () => {
    catalog({
      ...tokenPricedRow,
      display_name: "",
      context_length: -1,
      max_output: null,
      cache_price: null,
      cache_write_price: "unknown",
    })
    server.use(
      http.get(`${origin}/api/public/config`, () =>
        HttpResponse.json({ code: 1, data: {} }),
      ),
    )
    const [model] = (await refableModelPricing.fetchPricing(request)).data
    expect(model?.presentation?.summaryFacts).toEqual([])
    expect(model?.token_price_usd_per_million).toEqual({ input: 5, output: 25 })
    expect(model?.price_metadata?.usd_to_cny_rate).toBeUndefined()
  })

  it.each([null, 0, -2, "6.7"])(
    "keeps USD prices when the optional CNY rate is invalid: %s",
    async (rate) => {
      catalog(tokenPricedRow)
      server.use(
        http.get(`${origin}/api/public/config`, () =>
          HttpResponse.json({ code: 1, data: { currency: { cnyRate: rate } } }),
        ),
      )
      const snapshot = await refableModelPricing.fetchPricing(request)
      expect(snapshot.data[0]?.price_metadata?.usd_to_cny_rate).toBeUndefined()
      expect(snapshot.data[0]?.token_price_usd_per_million?.input).toBe(5)
    },
  )
  it("retains published USD prices when public config cannot be loaded", async () => {
    catalog(tokenPricedRow)
    server.use(
      http.get(
        `${origin}/api/public/config`,
        () => new HttpResponse(null, { status: 503 }),
      ),
    )
    const snapshot = await refableModelPricing.fetchPricing(request)
    expect(snapshot.data[0]?.price_metadata?.usd_to_cny_rate).toBeUndefined()
    expect(snapshot.data[0]?.token_price_usd_per_million?.output).toBe(25)
  })
  it("propagates cancellation during public exchange-rate lookup", async () => {
    catalog(tokenPricedRow)
    const cancellation = new AbortController()
    const lookup = vi.fn(() => {
      cancellation.abort()
      return HttpResponse.error()
    })
    server.use(http.get(`${origin}/api/public/config`, lookup))
    await expect(
      refableModelPricing.fetchPricing({
        ...request,
        abortSignal: cancellation.signal,
      }),
    ).rejects.toBeDefined()
    expect(lookup).toHaveBeenCalledOnce()
  })
  it("carries the console's CNY display rate without changing the USD catalog", async () => {
    catalog(tokenPricedRow)
    const snapshot = await refableModelPricing.fetchPricing(request)
    expect(snapshot.data[0]?.price_metadata).toMatchObject({
      usd_to_cny_rate: 6.7,
    })
    expect(snapshot.data[0]?.token_price_usd_per_million?.input).toBe(5)
  })
  it("publishes the console's token rates as exact USD per million tokens", async () => {
    catalog(tokenPricedRow)
    const snapshot = await refableModelPricing.fetchPricing(request)
    const model = snapshot.data[0]
    expect(model).toMatchObject({
      model_name: "claude-opus-5",
      quota_type: 0,
      token_price_usd_per_million: {
        input: 5,
        output: 25,
        cache_read: 0.5,
        cache_write: 6.25,
      },
      price_metadata: { precision: "exact" },
    })
    expect(calculateModelPrice(model!, 1)).toMatchObject({
      kind: "token",
      usdPerMillionTokens: {
        input: 5,
        output: 25,
        cacheRead: 0.5,
        cacheWrite: 6.25,
      },
    })
  })

  it("keeps token rates on a model that also publishes a per-request price", async () => {
    catalog(dualPricedRow)
    const snapshot = await refableModelPricing.fetchPricing(request)
    const model = snapshot.data[0]
    // The console publishes both billing modes for this model. Marking it
    // per-call drops the published token rates from the list entirely.
    expect(model?.token_price_usd_per_million).toMatchObject({
      input: 5,
      output: 25,
    })
    expect(calculateModelPrice(model!, 1)).toMatchObject({
      kind: "token",
      usdPerMillionTokens: { input: 5, output: 25 },
    })
    // The per-request price is still the console's own published value, and it
    // is shown as its own labeled fact rather than suppressing the token list.
    expect(model).toMatchObject({ model_price: 0.00746, quota_type: 0 })
    expect(model?.presentation?.summaryFacts).toContainEqual({
      type: "currency-price",
      label: {
        translationKey: "displayFacts.requestPrice",
        fallback: "Request price (per-request groups only)",
      },
      amount: 0.00746,
      currency: "USD",
      unit: "request",
    })
  })

  it("reports an unpriced model as unavailable instead of zero", async () => {
    catalog({
      ...tokenPricedRow,
      name: "unpriced-model",
      input_price: null,
      output_price: null,
      cache_price: null,
      cache_write_price: null,
    })
    const snapshot = await refableModelPricing.fetchPricing(request)
    expect(snapshot.data[0]).toMatchObject({
      price_metadata: {
        precision: "unavailable",
        unavailable_reason: "official-price-missing",
      },
    })
    expect(snapshot.data[0]?.token_price_usd_per_million).toBeUndefined()
  })

  it("declares its own provider catalog scope", async () => {
    catalog(tokenPricedRow)
    const snapshot = await refableModelPricing.fetchPricing(request)
    expect(snapshot.model_list_source).toMatchObject({
      kind: "provider-catalog",
      provider: SITE_TYPES.REFABLE,
      catalogScope: "provider",
      supportsPricing: true,
    })
  })
})
