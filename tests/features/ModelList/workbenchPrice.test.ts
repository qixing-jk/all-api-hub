import { beforeEach, describe, expect, it } from "vitest"

import { Storage } from "@plasmohq/storage"

import { CURRENCIES, type CURRENCY_TYPES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import {
  DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
  MODEL_PRICE_COMPARISON_PRESETS,
} from "~/features/ModelList/pricing/priceComparison"
import {
  calculateModelListPrices,
  rankModelListPrices,
} from "~/features/ModelList/pricing/priceEvaluation"
import {
  catalogQuote,
  getOffers,
  sharedFavoriteCatalogs,
  toWorkbenchSourceSnapshot,
} from "~/features/ModelList/workbench/workbenchPrice"
import { MODEL_LIST_WORKBENCH_STORAGE_KEY } from "~/services/core/storageKeys"
import { createAccountModelListSourceIdentity } from "~/services/modelCatalog/sourceIdentity"
import { modelListWorkbench } from "~/services/modelList/workbench"
import { resolveSharedCatalogs } from "~/services/modelList/workbenchQuotes"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_PURPOSES,
  PRICING_SOURCE_KINDS,
  QUOTE_UNITS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import type { PricingScenario } from "~/services/modelPricing/pricingPlan"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { buildModelListItemFixture } from "~~/tests/test-utils/modelListSource"

function quote(
  id: string,
  settings: Partial<PricingScenario> = {},
  comparisonCurrency: (typeof CURRENCY_TYPES)[number] = CURRENCIES.USD,
  perCall?: number,
) {
  const raw = buildModelListItemFixture(id, { a: 1 }, ["a"])
  raw.sourceIdentity = createAccountModelListSourceIdentity(id)
  if (raw.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT)
    raw.source.account.exchangeRate = 7
  if (id === "timed") {
    const rate = {
      amount: 2,
      currency: CURRENCIES.USD,
      unit: PRICE_RATE_UNITS.TOKEN,
      per: TOKENS_PER_MILLION,
    } as const
    raw.model.pricingPlan = {
      rates: { input: rate, output: rate },
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      source: { kind: PRICING_SOURCE_KINDS.CATALOG },
      rules: [
        {
          id: "night",
          conditions: [
            {
              kind: PRICING_CONDITION_KINDS.UTC_WINDOW,
              startMinute: 0,
              endMinute: 60,
            },
          ],
          rates: {
            input: { ...rate, amount: 0.1 },
            output: { ...rate, amount: 0.1 },
          },
        },
      ],
      issues: [],
    }
  }
  raw.model.model_ratio = id === "A" ? 0.6 : id === "C" ? 0.02 : 0.5
  raw.model.completion_ratio = id === "A" ? 2.5 : 10
  if (perCall !== undefined) {
    raw.model.quota_type = 1
    raw.model.model_price = perCall
  }
  const pricingScenario: PricingScenario = {
    purpose: PRICING_PURPOSES.TOKEN_INDEX,
    usage: DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
    at: "2026-12-24T00:00:00Z",
    ...settings,
  }
  const params = {
    comparisonCurrency,
    priceComparisonWeights: DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
  }
  const items = calculateModelListPrices({
    ...params,
    pricingScenario,
    rawItems: [raw],
    getGroupCandidates: () => undefined,
    isPriceComparisonActive: false,
  })
  return atIndex(
    rankModelListPrices({
      ...params,
      items,
      sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
      compareAcrossSources: true,
    }),
    0,
  )
}

const read = async () => atIndex((await modelListWorkbench.read()).snapshots, 0)

const square = { id: "provider-catalog:apione", name: "APIONE" }
const sharedCatalogs = new Map([
  ["Alpha", square],
  ["Beta", square],
])

function legacyQuote(accountId: string, amount: number) {
  return {
    id: `${accountId}:`,
    accountId,
    name: accountId,
    price: {
      amount,
      currency: CURRENCIES.USD,
      unit: QUOTE_UNITS.MILLION_SELECTED_TOKENS,
    },
  }
}

/** The old development build saved one row per account, even for a shared square. */
async function seedLegacySquare(first = "Alpha") {
  const accounts = first === "Alpha" ? ["Alpha", "Beta"] : ["Beta", "Alpha"]
  await modelListWorkbench.applyRefresh("model", {
    capturedAt: 100,
    successfulSources: accounts.map((id) => legacyQuote(id, 3)),
    failedSourceIds: [],
  })
}

describe("favorite quote comparison", () => {
  it("retains a profile offer's own name and catalog timestamp", () => {
    const item = quote("A")
    item.source = {
      kind: MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
      value: "profile:profile-one",
      profile: { id: "profile-one", name: "Profile One" },
    } as CalculatedModelItem["source"]
    delete item.sourceIdentity
    expect(
      catalogQuote(item, new Map([["profile:profile-one", 123]])),
    ).toMatchObject({
      id: "profile:profile-one:a",
      name: "Profile One",
      catalogUpdatedAt: 123,
    })
    expect(toWorkbenchSourceSnapshot(item)).not.toHaveProperty("accountId")
  })

  beforeEach(async () => {
    await new Storage({ area: "local" }).remove(
      MODEL_LIST_WORKBENCH_STORAGE_KEY,
    )
  })

  it("rejects cached first-time failures until their own catalog recovers", async () => {
    const b = toWorkbenchSourceSnapshot(quote("B", {}, CURRENCIES.USD, 2))
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [b],
      failedSourceIds: ["A"],
    })
    const a = quote("A", {}, CURRENCIES.USD, 1)
    const save = async (id: string, time: number) => {
      const item = id === "A" ? a : quote(id, {}, CURRENCIES.USD, 2)
      const times = new Map([[id, time]])
      const live = getOffers([item], await read(), times)
      await modelListWorkbench.saveSnapshot({
        modelId: "model",
        sources: [catalogQuote(item, times)],
      })
      expect(await read()).toEqual(live.snapshot)
      return live
    }
    for (const [id, time] of [
      ["B", 200],
      ["B", 201],
      ["A", 100],
      ["A", 200],
    ] as const) {
      expect(await save(id, time)).toMatchObject({
        count: 1,
        lowest: { amount: 2 },
        snapshot: { refreshFailedAt: 200 },
      })
    }
    const recovered = await save("A", 202)
    expect(recovered).toMatchObject({ count: 2, lowest: { amount: 1 } })
    expect(recovered.snapshot?.refreshFailedAt).toBeUndefined()
  })

  it("takes the latest APIONE square observation, keeping account prices separate", async () => {
    const items = [quote("A"), quote("B")]
    for (const item of items) {
      if (item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT)
        item.source.account.siteType = SITE_TYPES.APIONE
      item.effectiveGroup = undefined
    }
    const times = new Map([
      ["A", 100],
      ["B", 200],
    ])
    const expected = toWorkbenchSourceSnapshot(items[1]!).price
    const current = getOffers([...items, quote("C")], undefined, times)
    expect(current.count).toBe(2)
    expect(current.rows).toContainEqual(
      expect.objectContaining({
        id: "provider-catalog:apione:",
        name: "APIONE",
        catalogUpdatedAt: 200,
        price: expected,
      }),
    )
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      sources: items.map((item) => catalogQuote(item, times)),
    })
    const saved = await read()
    expect(saved.capturedAt).toBe(200)
    expect(saved.sources).toHaveLength(1)
    expect(saved.sources[0]).not.toHaveProperty("accountId")
    expect(getOffers([], saved, undefined, true)).toMatchObject({
      count: 0,
      lowest: expected,
      referenceMinimum: true,
    })
  })

  it("replaces old account snapshots with the shared square without inferring from names", async () => {
    const rows = ["A", "B", "C"].map((id) => quote(id))
    const accounts = rows.flatMap((item) =>
      item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
        ? [item.source.account]
        : [],
    )
    const sharedCatalogs = sharedFavoriteCatalogs(
      accounts
        .slice(0, 2)
        .map((account) => ({ ...account, siteType: SITE_TYPES.APIONE })),
    )
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 100,
      sources: rows.map((item) => ({
        ...toWorkbenchSourceSnapshot({ ...item, effectiveGroup: undefined }),
        name: "APIONE",
      })),
    })
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 150,
      successfulSources: [],
      failedSourceIds: ["provider-catalog:apione:"],
      sharedCatalogs,
    })
    const failed = await read()
    expect(failed.sources).toMatchObject([
      { id: "provider-catalog:apione:", staleReason: "failed" },
      { accountId: "C", staleReason: "skipped" },
    ])
    expect(failed).not.toHaveProperty("sharedCatalogs")
    expect(getOffers([], failed)).toMatchObject({
      count: 0,
      referenceMinimum: false,
    })
  })

  it.each([
    { first: "Alpha", partial: false },
    { first: "Beta", partial: false },
    { first: "Alpha", partial: true },
    { first: "Beta", partial: true },
  ])(
    "keeps a failed legacy APIONE request when Alpha was skipped ($first first, partial: $partial)",
    async ({ first, partial }) => {
      await seedLegacySquare(first)
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 200,
        successfulSources: partial ? [legacyQuote("Other", 5)] : [],
        failedSourceIds: ["Beta:"],
      })

      const current = resolveSharedCatalogs(await read(), sharedCatalogs)
      const offers = getOffers([], current)
      expect(offers.snapshot?.refreshFailedAt).toBe(200)
      expect(offers.count).toBe(partial ? 1 : 0)
      expect(offers.lowest?.amount).toBe(partial ? 5 : 3)
      expect(offers.referenceMinimum).toBe(!partial)
      expect(offers.rows.filter((row) => row.referenceCatalog)).toMatchObject([
        { price: { amount: 3 }, stale: true, staleReason: "failed" },
      ])

      const save = (id: string, catalogUpdatedAt: number) =>
        modelListWorkbench.saveSnapshot({
          modelId: "model",
          sharedCatalogs,
          sources: [
            {
              id,
              name: id,
              price: legacyQuote("Beta", 4).price,
              stale: false,
              catalogUpdatedAt,
            },
          ],
        })
      await save("Other:", 210)
      await save(`${square.id}:`, 200)
      expect((await read()).refreshFailedAt).toBe(200)
      await save(`${square.id}:`, 220)
      expect((await read()).refreshFailedAt).toBeUndefined()
    },
  )

  it("keeps the successful legacy APIONE quote on reopen and through the next failed refresh", async () => {
    await seedLegacySquare()
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [legacyQuote("Beta", 4)],
      failedSourceIds: ["Alpha:"],
    })
    const legacy = await read()
    const current = resolveSharedCatalogs(legacy, sharedCatalogs)
    expect(getOffers([], current)).toMatchObject({
      count: 1,
      referenceMinimum: true,
      lowest: { amount: 4 },
      rows: [
        { id: "provider-catalog:apione:", price: { amount: 4 }, stale: false },
      ],
    })
    expect(current.refreshFailedAt).toBeUndefined()

    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 300,
      successfulSources: [],
      failedSourceIds: ["provider-catalog:apione:"],
      sharedCatalogs,
    })
    expect(getOffers([], await read())).toMatchObject({
      count: 0,
      referenceMinimum: true,
      lowest: { amount: 4 },
      snapshot: { capturedAt: 200, refreshFailedAt: 300 },
      rows: [{ price: { amount: 4 }, staleReason: "failed" }],
    })
  })

  it.each([
    { skipped: false, failed: ["Alpha:", "Beta:"] },
    { skipped: true, failed: ["Alpha:"] },
  ])(
    "retains the last successful legacy APIONE price when failure predates upgrade (Beta skipped: $skipped)",
    async ({ failed }) => {
      await seedLegacySquare()
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 200,
        successfulSources: [legacyQuote("Beta", 4)],
        failedSourceIds: ["Alpha:"],
      })
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 300,
        successfulSources: [],
        failedSourceIds: failed,
      })

      const current = resolveSharedCatalogs(await read(), sharedCatalogs)
      expect(getOffers([], current)).toMatchObject({
        count: 0,
        referenceMinimum: true,
        lowest: { amount: 4 },
        snapshot: { capturedAt: 200, refreshFailedAt: 300 },
        rows: [{ price: { amount: 4 }, stale: true, staleReason: "failed" }],
      })
    },
  )

  it("does not attribute another source's saved minimum to an older APIONE row", async () => {
    await seedLegacySquare()
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [legacyQuote("Beta", 4), legacyQuote("Other", 3)],
      failedSourceIds: ["Alpha:"],
    })
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 300,
      successfulSources: [],
      failedSourceIds: ["Alpha:", "Beta:", "Other:"],
    })
    const current = resolveSharedCatalogs(await read(), sharedCatalogs)
    expect(getOffers([], current)).toMatchObject({
      referenceMinimum: false,
      lowest: { amount: 3 },
      rows: [
        { name: "APIONE", price: { amount: 4 } },
        { name: "Other", price: { amount: 3 } },
      ],
    })
  })

  it("uses the saved minimum when a legacy catalog updated the second APIONE row in place", async () => {
    await seedLegacySquare()
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [],
      failedSourceIds: ["Alpha:", "Beta:"],
    })
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      sources: [
        { ...legacyQuote("Beta", 4), stale: false, catalogUpdatedAt: 250 },
      ],
    })
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 300,
      successfulSources: [],
      failedSourceIds: ["Alpha:", "Beta:"],
    })
    const current = resolveSharedCatalogs(await read(), sharedCatalogs)
    expect(getOffers([], current)).toMatchObject({
      referenceMinimum: true,
      lowest: { amount: 4 },
      snapshot: { capturedAt: 250, refreshFailedAt: 300 },
      rows: [{ price: { amount: 4 }, staleReason: "failed" }],
    })
  })

  it.each([
    { other: "none", failed: [], missing: undefined, warning: undefined },
    { other: "missing", failed: ["Other"], missing: ["Other"], warning: 200 },
    { other: "retained", failed: ["Other:"], missing: undefined, warning: 200 },
  ])(
    "clears only the resolved legacy APIONE failure without a row (other failure: $other)",
    async ({ other, failed, missing, warning }) => {
      if (other === "retained") {
        await modelListWorkbench.applyRefresh("model", {
          capturedAt: 100,
          successfulSources: [legacyQuote("Other", 1)],
          failedSourceIds: [],
        })
      }
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 200,
        successfulSources: [legacyQuote("Beta", 4)],
        failedSourceIds: ["Alpha", ...failed],
      })
      const current = resolveSharedCatalogs(await read(), sharedCatalogs)
      expect(current.missingSourceIds).toEqual(missing)
      expect(current.refreshFailedAt).toBe(warning)
      expect(getOffers([], current)).toMatchObject({
        count: 1,
        referenceMinimum: true,
        lowest: { amount: 4 },
      })
      if (other === "retained") {
        expect(current.sources).toContainEqual(
          expect.objectContaining({
            accountId: "Other",
            staleReason: "failed",
          }),
        )
      }
    },
  )

  it("keeps a legacy APIONE total failure when no request returned a quote or a source ID", async () => {
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 100,
      successfulSources: [legacyQuote("Beta", 4)],
      failedSourceIds: [],
    })
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [],
      failedSourceIds: [],
    })
    const current = resolveSharedCatalogs(await read(), sharedCatalogs)
    expect(current.refreshFailedAt).toBe(200)
    expect(getOffers([], current)).toMatchObject({
      count: 0,
      referenceMinimum: true,
      lowest: { amount: 4 },
    })
  })

  it("only excludes explicitly unavailable quotes, including a previously eligible source", async () => {
    const a = quote("A")
    const b = quote("B")
    b.model.availability = { available: null }
    const c = quote("C")
    const rows = [a, b, c]
    expect(getOffers(rows).count).toBe(3)
    expect(getOffers(rows).lowest?.amount).toBeCloseTo(0.095656, 6)
    c.model.availability = { available: false, reason: "plan_restricted" }
    const offers = getOffers(rows)
    expect(offers.count).toBe(2)
    expect(offers.lowest?.amount).toBeCloseTo(1.47828, 6)
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: rows.map(toWorkbenchSourceSnapshot),
      failedSourceIds: [],
    })
    const saved = await read()
    expect(saved.lowestPrice?.amount).toBeCloseTo(1.47828, 6)
    expect(
      getOffers([], saved).rows.filter((row) => row.planRestricted),
    ).toEqual([expect.objectContaining({ accountId: "C" })])
  })

  it("keeps ordinary quotes across reopen but rechecks time-dependent offers", async () => {
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      sources: [quote("timed"), quote("B")].map(toWorkbenchSourceSnapshot),
    })
    const saved = await read()
    expect(saved.lowestPrice?.amount).toBeCloseTo(0.1)
    expect(getOffers([quote("A")], saved).count).toBe(3)
    const later = getOffers([quote("A", { at: "2026-12-24T12:00:00Z" })], saved)
    expect(later.count).toBe(2)
    expect(later.lowest?.amount).toBeCloseTo(1.47828, 6)
  })

  it("preserves version one history without admitting it to a current comparison", async () => {
    const price = { amount: 0.2, currency: "USD", unit: "per-million" }
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 100,
      sources: [{ id: "old:a", name: "old", group: "a", stale: false, price }],
      testSummary: "1 passed",
    })
    const saved = await read()
    expect(getOffers([], saved).lowest?.amount).toBe(0.2)
    expect(getOffers([], saved, undefined, true)).toMatchObject({
      stale: true,
      count: 0,
      lowest: { amount: 0.2 },
    })
    const live = getOffers([quote("A")], saved)
    expect(live.count).toBe(1)
    expect(live.lowest?.amount).toBeCloseTo(1.47828, 6)
    expect(live.rows[0]).toMatchObject({ stale: true, price: { amount: 0.2 } })
    expect(live.snapshot?.testSummary).toBe("1 passed")
  })

  it("uses the current currency even when the retained source comes first", async () => {
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      sources: [toWorkbenchSourceSnapshot(quote("B"))],
    })
    const switched = getOffers([quote("A", {}, CURRENCIES.CNY)], await read())
    expect(switched.count).toBe(1)
    expect(switched.lowest?.currency).toBe("CNY")
    expect(switched.lowest?.amount).toBeCloseTo(10.34796, 6)
  })

  it.each([true, false])(
    "uses the first current quote's billing unit before collapsing aliases (token first: %s)",
    async (tokenFirst) => {
      const a = quote("A", {}, CURRENCIES.USD, 4)
      const token = quote("B")
      const call = quote("B", {}, CURRENCIES.USD, 1)
      call.model = { ...call.model, model_name: "openai/gpt-4o-mini" }
      const rows = [a, ...(tokenFirst ? [token, call] : [call, token])]
      const check = (offers: ReturnType<typeof getOffers>) => {
        expect(offers.lowest).toMatchObject({ amount: 1, unit: "request" })
        expect(offers.count).toBe(2)
        expect(offers.rows.map((row) => row.price?.amount)).toEqual([4, 1])
      }
      check(getOffers(rows))
      await modelListWorkbench.saveSnapshot({
        modelId: "model",
        capturedAt: 100,
        sources: rows.map(toWorkbenchSourceSnapshot),
      })
      check(getOffers([], await read()))
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 200,
        successfulSources: rows.map(toWorkbenchSourceSnapshot),
        failedSourceIds: [],
      })
      check(getOffers([], await read()))
      // An older A row cannot dictate the unit of B's new observation.
      const later = getOffers(
        [a, token, call],
        await read(),
        new Map([
          ["A", 190],
          ["B", 210],
        ]),
      )
      expect(later.lowest?.amount).toBeCloseTo(2.3914)
      expect(later.count).toBe(1)
    },
  )

  it("collapses aliases retained from a v1 snapshot in the current billing unit", async () => {
    const saved = {
      modelId: "model",
      capturedAt: 100,
      sources: [quote("B"), quote("B", {}, CURRENCIES.USD, 1)].map(
        toWorkbenchSourceSnapshot,
      ),
    }
    await new Storage({ area: "local" }).set(MODEL_LIST_WORKBENCH_STORAGE_KEY, {
      schemaVersion: 1,
      favorites: [],
      snapshots: [saved],
    })
    const offers = getOffers([quote("A", {}, CURRENCIES.USD, 4)], await read())
    expect(offers.rows.map((row) => row.price?.amount)).toEqual([1, 4])
    expect(offers.count).toBe(2)
    expect(offers.lowest?.amount).toBe(1)
  })

  it("keeps the first complete billing unit when a later alias fills a missing price", async () => {
    const token = toWorkbenchSourceSnapshot(quote("B"))
    const call = toWorkbenchSourceSnapshot(quote("A", {}, CURRENCIES.USD, 4))
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [{ ...token, price: undefined }, call, token],
      failedSourceIds: [],
    })
    const saved = await read()
    expect(saved.lowestPrice).toMatchObject({ amount: 4, unit: "request" })
    expect(getOffers([], saved).count).toBe(1)
  })

  it("collapses complete aliases without waiting for a snapshot", () => {
    const cheap = quote("A")
    const costly = { ...cheap, calculatedPrice: quote("B").calculatedPrice }
    for (const items of [
      [cheap, costly],
      [costly, cheap],
    ]) {
      const offers = getOffers(items)
      expect(offers.rows).toHaveLength(1)
      expect(offers.lowest?.amount).toBeCloseTo(1.47828, 6)
      expect(offers.count).toBe(1)
    }
  })

  it("reprices only successful manual rows at their original time, even after partial failure", async () => {
    const code = { usage: MODEL_PRICE_COMPARISON_PRESETS["azure-code"].weights }
    const a = toWorkbenchSourceSnapshot(quote("A", code))
    const b = toWorkbenchSourceSnapshot(quote("B", code))
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 100,
      sources: [a, b],
    })
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [a],
      failedSourceIds: [b.id],
    })
    const times = new Map([
      ["A", 190],
      ["B", 200],
      ["C", 200],
    ])
    const saved = await read()
    const old = getOffers([quote("A"), quote("B"), quote("C")], saved, times)
    expect(old.count).toBe(0)
    const current = { ...quote("A", {}, CURRENCIES.CNY), refreshedAt: 200 }
    const rows = [quote("B", {}, CURRENCIES.CNY), current]
    const live = getOffers(rows, saved, times)
    expect(live.count).toBe(1)
    expect(live.lowest?.amount).toBeCloseTo(10.34796, 6)
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      sources: rows.map((item) => catalogQuote(item, times)),
    })
    expect(await read()).toMatchObject({
      capturedAt: 200,
      refreshFailedAt: 200,
      sources: [
        { catalogUpdatedAt: 200, stale: false, price: { currency: "CNY" } },
        {
          catalogUpdatedAt: 200,
          stale: true,
          staleReason: "failed",
          price: b.price,
        },
      ],
    })
  })

  it("keeps the old use case as history through capture, failure and recovery", async () => {
    const code = { usage: MODEL_PRICE_COMPARISON_PRESETS["azure-code"].weights }
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 100,
      failedSourceIds: [],
      successfulSources: [quote("B", code), quote("A", code)].map(
        toWorkbenchSourceSnapshot,
      ),
    })
    const chat = quote("A")
    const times = new Map([["A", 200]])
    const offers = getOffers([chat], await read(), times)
    expect(offers.lowest?.amount).toBeCloseTo(1.47828, 6)
    expect(offers.count).toBe(1)
    expect(offers.rows[0]?.price?.amount).toBeCloseTo(1.1206, 6)
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      sources: [catalogQuote(chat, times)],
    })
    const saved = await read()
    expect(saved.lowestPrice?.amount).toBeCloseTo(1.47828, 6)
    expect(getOffers([], saved).count).toBe(1)
    expect(getOffers([], saved, undefined, true).lowest?.amount).toBeCloseTo(
      1.47828,
      6,
    )
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 300,
      failedSourceIds: saved.sources.map(({ id }) => id),
      successfulSources: [],
    })
    expect(getOffers([chat], await read(), times)).toMatchObject({
      stale: true,
      count: 0,
    })
    const recovery = getOffers([chat], await read(), new Map([["A", 400]]))
    expect(recovery.count).toBe(1)
    expect(recovery.lowest?.amount).toBeCloseTo(1.47828, 6)
  })
})
