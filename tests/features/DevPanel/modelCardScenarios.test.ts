import { expect, it, vi } from "vitest"

import { ACCOUNT_SITE_TYPES, MANAGED_SITE_TYPES } from "~/constants/siteType"
import {
  loadModelCardSample,
  replayAIHubMixCatalog,
} from "~/features/DevPanel/modelCardLoaders"
import { aiHubMixResponses } from "~/features/DevPanel/modelCardProtocolResponses"
import {
  mixedSamples,
  modelCardFixtures,
  modelCardShapes,
} from "~/features/DevPanel/modelCardScenarios"
import { getModelItemKey } from "~/features/ModelList/presentation/modelListItems"
import {
  MODEL_LIST_ACCOUNT_SOURCE_ROUTES,
  resolveModelListAccountSourceReadiness,
} from "~/services/modelList/accountSources/readiness"

it("accounts for every registered site exactly once and identifies unsupported sources", () => {
  const sites = Object.values(modelCardShapes).flatMap((shape) => shape.sites)
  expect(sites.sort()).toEqual(
    [...new Set([...ACCOUNT_SITE_TYPES, ...MANAGED_SITE_TYPES])].sort(),
  )
  expect(new Set(mixedSamples).size).toBe(mixedSamples.length)
  const routes = ACCOUNT_SITE_TYPES.map(
    (siteType) => resolveModelListAccountSourceReadiness({ siteType }).route,
  )
  expect(
    routes.filter(
      (route) => route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing,
    ),
  ).toHaveLength(40)
  expect(
    routes.filter(
      (route) => route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog,
    ),
  ).toHaveLength(7)
  expect(
    routes.filter(
      (route) =>
        route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog,
    ),
  ).toHaveLength(2)
  expect(
    ACCOUNT_SITE_TYPES.filter(
      (siteType) =>
        resolveModelListAccountSourceReadiness({ siteType }).route ===
        MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported,
    ),
  ).toEqual(["voapi-v2", "nofxone", "workbuddy"])
})

it("keeps all cross-cutting variants under their owning site without duplicating mixed packets", () => {
  const bySite = new Map<string, string[]>()
  for (const id of mixedSamples) {
    const { site } = modelCardFixtures[id]
    bySite.set(site, [...(bySite.get(site) ?? []), id])
  }
  expect(
    Object.fromEntries([...bySite].filter(([, ids]) => ids.length > 1)),
  ).toEqual({
    bananarouter: ["route", "meters"],
    openrouter: ["detail", "specs", "personal", "public-retry"],
    "new-api": ["six-groups", "new-api", "unresolved", "timed"],
    sub2api: ["sub2api", "sub-image", "sub-missing", "sub-ids"],
    relayfor: ["relay", "relay-error"],
    midcode: ["reference", "reference-text"],
    sharedchat: ["ids", "empty"],
    pmapi: ["pm-candidates", "pm-unknown", "pm-empty", "pm-unpriced"],
  })
})

it("loads every declared packet through the matching site and covers every applicable provider", async () => {
  const covered = new Set<string>()
  for (const id of mixedSamples) {
    const sample = await loadModelCardSample(id)
    expect(sample.failed, id).toBe(false)
    expect(sample.items.length === 0, id).toBe(id === "empty")
    expect(new Set(sample.items.map(getModelItemKey)).size, id).toBe(
      sample.items.length,
    )
    for (const item of sample.items) {
      expect(item.source, id).toMatchObject({
        kind: "account",
        account: { siteType: sample.site },
      })
      covered.add(sample.site)
    }
  }
  const applicable = ACCOUNT_SITE_TYPES.filter(
    (siteType) =>
      resolveModelListAccountSourceReadiness({ siteType }).route !==
      MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported,
  )
  expect([...covered].sort()).toEqual(applicable.sort())
})

it.each([
  ["both fail", undefined, true, 2],
  ["empty API", "/api/user/available_models", false, 1],
  ["empty website", "/call/usr/avail_mdls", false, 2],
] as const)(
  "replays the AIHubMix scope requests with no real I/O (%s)",
  async (_, empty, fallback, attempts) => {
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected network"))
    const read = vi.fn((endpoint: keyof typeof aiHubMixResponses) =>
      endpoint === empty
        ? { success: true, data: [] }
        : aiHubMixResponses[endpoint],
    )
    const catalog = await replayAIHubMixCatalog(read)
    const endpoints = read.mock.calls.map(([endpoint]) => endpoint)
    expect(endpoints.filter((path) => path.includes("avail"))).toEqual(
      ["/api/user/available_models", "/call/usr/avail_mdls"].slice(0, attempts),
    )
    expect(endpoints).toContain("/api/v1/models")
    expect(endpoints).toContain("/call/mdl_info")
    expect(catalog.model_list_source).toMatchObject({
      kind: fallback ? "catalog-fallback" : "user-scoped",
      catalogScope: fallback ? "provider" : "personalized",
      actionPolicy: {
        supportsAccountSummary: !fallback,
        supportsCredentialVerification: !fallback,
        supportsCliVerification: !fallback,
        supportsTokenCompatibility: !fallback,
      },
    })
    expect(catalog.data.map((row) => row.model_name)).toEqual(
      fallback ? ["daily-window"] : [],
    )
    expect(network).not.toHaveBeenCalled()
  },
)

it("keeps a successful empty AIHubMix account catalog distinct from a broken packet", async () => {
  const path = "/api/user/available_models"
  const original = aiHubMixResponses[path]
  try {
    aiHubMixResponses[path] = { success: true, data: [] }
    expect(await loadModelCardSample("aihubmix")).toMatchObject({
      failed: false,
      items: [],
    })
  } finally {
    aiHubMixResponses[path] = original
  }
})

it("uses the personalized account scope and replays public fallback without account or network I/O", async () => {
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Unexpected network"))
  const personal = await loadModelCardSample("personal")
  const fallback = await loadModelCardSample("public-retry")
  expect(personal.items[0]?.sourceIdentity?.kind).toBe("personalized-catalog")
  expect(personal.items[0]?.model.model_name).toBe("demo/private")
  expect(personal.items[0]?.model.pricingPlan?.rates.request?.amount).toBe(0.03)
  expect(fallback.items[0]?.sourceIdentity?.kind).toBe("provider-catalog")
  expect(fallback.items[0]?.model.model_name).toBe("demo/public")
  expect(fallback.variant).toContain("network")
  expect(network).not.toHaveBeenCalled()
})

it("uses the fixture timestamp for the public quote instead of the current clock", () => {
  expect(
    loadModelCardSample("detail").items[0]?.model.pricingPlan?.source
      .capturedAt,
  ).toBe("2026-12-14T00:00:00.000Z")
})

it("replays channel protocols and tier estimates, missing multipliers and unparsed formulas", () => {
  const right = loadModelCardSample("rightcode").items[0]!
  expect(right.model.publishedOffers).toMatchObject([
    {
      supportedEndpointTypes: ["responses"],
      pricingPlan: {
        source: { kind: "estimate" },
        rates: { input: { amount: 1 } },
      },
    },
    {
      supportedEndpointTypes: ["messages"],
      presentation: {},
      pricingPlan: { rates: { input: { amount: 4 } } },
    },
  ])
  const fox = loadModelCardSample("foxcode").items[0]!
  expect(fox.groupContext.usableGroups).toEqual([
    "standard",
    "priority",
    "missing",
  ])
  expect(fox.groupRatios).toEqual({ standard: 1, priority: 0.5 })
  expect(fox.groupContext.priceableGroups).toEqual(["standard", "priority"])
  const formula = loadModelCardSample("unresolved").items[0]!
  expect(formula.model.pricingPlan?.issues.length).toBeGreaterThan(0)
})

it("distinguishes failed, empty and successful group lookups without granting candidates access", async () => {
  const candidates = await loadModelCardSample("pm-candidates")
  expect(candidates.items[0]?.groupContext).toMatchObject({
    accessState: "compatible-priced-fallback",
    usableGroups: ["standard", "plus"],
  })
  const unknown = await loadModelCardSample("pm-unknown")
  expect(unknown.items[0]?.groupContext.accessState).toBe("unknown")
  const empty = await loadModelCardSample("pm-empty")
  expect(empty.items[0]?.groupContext).toMatchObject({
    accessState: "known",
    usableGroups: [],
  })
  const unpriced = await loadModelCardSample("pm-unpriced")
  expect(unpriced.items[0]?.groupContext.usableGroups).toEqual(["standard"])
  expect(unpriced.items[0]?.model.price_metadata?.unavailable_reason).toBe(
    "official-price-missing",
  )
  const shared = await loadModelCardSample("cubence")
  expect(
    shared.items.map((item) => item.model.price_metadata?.precision),
  ).toEqual(["exact", "unavailable", "unavailable"])
})

it("keeps native price bases, conditional charges and eligibility separate", () => {
  const [chat, image] = loadModelCardSample("daya").items
  expect(chat?.model.token_price_usd_per_million).toMatchObject({
    input: 2,
    output: 8,
  })
  expect(image?.model.token_price_usd_per_million).toBeUndefined()
  expect(image?.model.price_metadata?.precision).toBe("unavailable")
  const [dual] = loadModelCardSample("refable").items
  expect(dual?.model.presentation?.summaryFacts).toContainEqual(
    expect.objectContaining({
      type: "currency-price",
      amount: 0.25,
      unit: "request",
    }),
  )
  const [eligible, restricted] = loadModelCardSample("pmplan").items
  expect(eligible?.model.availability?.available).toBe(true)
  expect(eligible?.model.pricingPlan?.rates.input?.amount).toBe(3)
  expect(restricted?.model.availability?.available).toBe(false)
  expect(restricted?.model.pricingPlan?.rates.input?.amount).toBe(2)
  for (const item of [eligible, restricted])
    expect(item?.model.price_metadata?.precision).toBe("estimated")
  const [credits, variable] = loadModelCardSample("grsai").items
  expect(credits?.model.model_price).toBeCloseTo(0.05)
  expect(credits?.model.price_metadata?.precision).toBe("estimated")
  expect(variable?.model.price_metadata?.precision).toBe("unavailable")
})

it("propagates a cancelled AIHubMix web discovery without substituting the public catalog", async () => {
  const error = new DOMException("Cancelled", "AbortError")
  await expect(
    replayAIHubMixCatalog((endpoint) => {
      if (endpoint === "/call/usr/avail_mdls") throw error
      return aiHubMixResponses[endpoint]
    }),
  ).rejects.toBe(error)
})
