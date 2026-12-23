import { describe, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import {
  loadModelCardSample,
  type LoadedModelCardSample,
  type SyncModelSample,
} from "~/features/DevPanel/modelCardLoaders"
import {
  projectModelCard,
  projectOfferPrice,
} from "~/features/ModelList/presentation/modelCardProjection"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import {
  MODEL_PRICING_BILLING_TYPES as BILLING,
  MODEL_OFFER_DETAIL_KINDS,
} from "~/services/modelList/pricingModel"
import { MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE } from "~/services/modelPricing/pricingConstants"
import { buildModelListItemFixture } from "~~/tests/test-utils/modelListSource"

describe("projectModelCard", () => {
  it.each([0.02, Number.NaN])(
    "retains a standalone reference-image charge unless its detail displays the price (%s)",
    (amount) => {
      const rate = {
        amount: 0.02,
        currency: CURRENCIES.USD,
        unit: "image",
        per: 1,
      } as const
      const projection = projectOfferPrice(
        {
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: [
              { id: "base", conditions: [], rates: { referenceImage: rate } },
            ],
          },
        },
        undefined,
        {
          kind: OFFER_SCOPE.ROUTE,
          id: "fifth",
          label: "Route five",
          details: [
            {
              kind: MODEL_OFFER_DETAIL_KINDS.EXCESS_INPUT_IMAGE,
              currency: CURRENCIES.USD,
              amount,
            },
          ],
        },
      )
      expect(projection.rates).toEqual(
        Number.isNaN(amount) ? [["referenceImage", rate]] : [],
      )
    },
  )

  it("projects only supported groups when access is unknown and skips blank endpoints", () => {
    const raw = buildModelListItemFixture("unknown", {}, [])
    raw.groupContext.accessState = "unknown"
    raw.model.supported_endpoint_types = [" ", ""]
    const [item] = calculateModelListPrices({
      rawItems: [raw],
      getGroupCandidates: () => undefined,
      comparisonCurrency: CURRENCIES.USD,
      priceComparisonWeights: {
        input: 80,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0,
      },
    })
    const card = projectModelCard(item!, { showEndpointTypes: true })
    expect(card.access.availabilityUnknown).toBe(true)
    expect(card.sections.canExpand).toBe(true)
    expect(card.sections.modelDetails?.groups).toEqual({
      usableGroups: [],
      supportedOnlyGroups: ["a", "b"],
    })
    expect(card.sections.modelDetails?.endpointTypes).toBeUndefined()
    expect(card.verification.groups).toEqual({ supportedGroups: ["a", "b"] })
  })

  it.each([false, true])(
    "preserves explicit pre-multiplier prices separately from the evaluated group (comparison=%s)",
    (isPriceComparisonActive) => {
      const [raw] = loadModelCardSample("ratios").items
      const [item] = calculateModelListPrices({
        rawItems: [raw!],
        getGroupCandidates: () => ["priority"],
        isPriceComparisonActive,
        comparisonCurrency: CURRENCIES.USD,
        priceComparisonWeights: {
          input: 80,
          output: 20,
          cacheRead: 0,
          cacheWrite: 0,
        },
      })
      const card = projectModelCard(item!, { selectedModelGroup: "priority" })
      expect(card.summary.schedule[0]?.rates).toMatchObject({
        input: { amount: 4 },
        output: { amount: 12 },
      })
      if (isPriceComparisonActive) expect(card.summary.amount).toBeCloseTo(5.6)
      expect(card.sections.baseSchedule?.[0]?.rates).toMatchObject({
        input: { amount: 2 },
        output: { amount: 6 },
      })
      const included = {
        ...item!,
        model: {
          ...item!.model,
          pricingPlan: {
            ...item!.model.pricingPlan!,
            groupMultiplier: "included" as const,
          },
        },
      }
      expect(
        projectModelCard(included, {}).sections.baseSchedule,
      ).toBeUndefined()
    },
  )

  it("keeps multiplier prices and comparison rows in the evaluated scope without eagerly reading alternatives", () => {
    const raw = buildModelListItemFixture("one", { a: 1, b: 3 })
    const evaluate = (group?: string, expandGroups = false) =>
      calculateModelListPrices({
        rawItems: [raw],
        getGroupCandidates: () => (group ? [group] : undefined),
        expandGroups,
        comparisonCurrency: CURRENCIES.USD,
        isPriceComparisonActive: true,
        priceComparisonWeights: {
          input: 80,
          output: 20,
          cacheRead: null,
          cacheWrite: null,
        },
      })
    const [item] = evaluate("b")
    const read = vi.fn(item!.readOfferPrices!)
    const card = projectModelCard(
      { ...item!, readOfferPrices: read },
      { selectedModelGroup: "b" },
    )
    expect(read).not.toHaveBeenCalled()
    expect(card.selection).toMatchObject({
      lockedGroup: "b",
      currentGroup: "b",
    })
    expect(card.summary).toMatchObject({
      amount: 6,
      schedule: [{ rates: { input: { amount: 6 }, output: { amount: 6 } } }],
    })
    const rows = card.quotes!.readRows()
    expect(rows.map((row) => row.amount)).toEqual([2, 6])
    expect(card.quotes!.readRows()).toBe(rows)
    const incomplete = projectModelCard(
      { ...item!, readOfferPrices: () => [{ offer: item!.effectiveOffer! }] },
      { selectedModelGroup: "b" },
    )
    expect(incomplete.quotes?.readRows().map((row) => row.amount)).toEqual([6])
    expect(card.verification.groups).toEqual(["b"])
    expect(card.sections.modelDetails?.quote).toBe(item!.calculatedPrice.quote)
    expect(read).toHaveBeenCalledExactlyOnceWith(["a"], undefined)
    const filtered = projectModelCard(
      { ...item!, offerGroupCandidates: ["b"] },
      { selectedModelGroup: "a", canSelect: true },
    )
    expect(filtered.selection.canReset).toBe(false)
    expect(filtered.quotes).toBeUndefined()
    expect(raw.model.model_ratio).toBe(1)
    const [auto] = evaluate()
    expect(
      projectModelCard(auto!, { selectedModelGroup: "removed" }).selection
        .lockedGroup,
    ).toBeUndefined()
    expect(projectModelCard(auto!, {}).summary.amount).toBe(2)
    const [browse] = calculateModelListPrices({
      rawItems: [raw],
      getGroupCandidates: () => ["b"],
      comparisonCurrency: CURRENCIES.USD,
      priceComparisonWeights: {
        input: 80,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0,
      },
    })
    const browsing = projectModelCard(browse!, { selectedModelGroup: "b" })
    expect(browsing.sections.modelDetails?.showPricingDetails).toBe(true)
    expect(browsing.summary.schedule[0]?.rates.input?.amount).toBe(6)
    expect(browsing.sections.modelDetails?.quote).toBeUndefined()
    for (const row of evaluate(undefined, true)) {
      const fixed = projectModelCard(row, {
        selectedModelGroup: row.comparisonGroup,
      })
      expect(fixed.selection).toMatchObject({
        fixed: true,
        groups: [row.comparisonGroup],
        lockedGroup: undefined,
      })
      expect(fixed.verification.groups).toEqual([row.comparisonGroup])
      expect(fixed.summary.amount).toBe(row.comparisonGroup === "a" ? 2 : 6)
    }
  })
  it("projects only the active route's conditions, contributions, endpoint overrides and evidence", () => {
    const raw = buildModelListItemFixture("route", { a: 2, b: 3 })
    if (raw.source.kind !== "account") throw new Error("expected account")
    raw.source.account.siteType = SITE_TYPES.BANANAROUTER
    raw.model.supported_endpoint_types = ["openai"]
    raw.model.presentation = { sections: [] }
    raw.model.publishedOffers = ["a", "b"].map((id, index) => {
      const input = {
        amount: index ? 10 : 1,
        unit: "token" as const,
        currency: "USD" as const,
        per: 1_000_000,
      }
      return {
        scope: {
          kind: OFFER_SCOPE.ROUTE,
          id,
          label: id,
          details: index
            ? []
            : [
                { kind: MODEL_OFFER_DETAIL_KINDS.DISCOUNT, percent: 40 },
                { kind: MODEL_OFFER_DETAIL_KINDS.FREE_INPUT_IMAGES, count: 3 },
              ],
        },
        billingType: BILLING.TOKEN,
        ...(index ? { supportedEndpointTypes: [], presentation: {} } : {}),
        pricingPlan: {
          groupMultiplier: "included",
          issues: [],
          source: {
            kind: index ? "estimate" : "catalog",
            url: "https://example.invalid/" + id,
          },
          rates: { input, output: { ...input, amount: index ? 20 : 6 } },
          rules: index
            ? []
            : [
                {
                  id: "peak",
                  conditions: [
                    {
                      kind: "time-window",
                      timeZone: "UTC",
                      startMinute: 540,
                      endMinute: 720,
                    },
                  ],
                  rates: { input: { ...input, amount: 5 } },
                },
              ],
        },
      }
    })
    const project = (selectedModelGroup?: string) => {
      const [item] = calculateModelListPrices({
        rawItems: [raw],
        getGroupCandidates: () =>
          selectedModelGroup ? [selectedModelGroup] : undefined,
        comparisonCurrency: CURRENCIES.USD,
        isPriceComparisonActive: true,
        pricingScenario: {
          purpose: "token-index",
          at: "2026-12-14T00:00:00Z",
          usage: { input: 80, output: 20 },
        },
        priceComparisonWeights: {
          input: 80,
          output: 20,
          cacheRead: 0,
          cacheWrite: 0,
        },
      })
      return projectModelCard(item!, {
        selectedModelGroup,
        showEndpointTypes: true,
      })
    }
    for (const auto of [project(), project("a")]) {
      expect(auto.summary.amount).toBe(2)
      expect(auto.sections.route?.schedule.map((rule) => rule.id)).toEqual([
        "base",
        "peak",
      ])
      expect(
        auto.sections.route?.breakdown?.lines.map((line) => line.amount),
      ).toEqual([0.8, 1.2])
      expect(auto.sections.route?.source?.url).toBe("https://example.invalid/a")
      expect(auto.sections.modelDetails?.quote).toBeUndefined()
      expect(auto.verification.endpoints).toEqual(["openai"])
      expect(auto.sections.modelDetails?.endpointTypes).toEqual(["openai"])
      expect(auto.current.effectiveOffer?.scope).toMatchObject({
        id: "a",
        details: [{ percent: 40 }, { count: 3 }],
      })
    }
    const locked = project("b")
    expect(locked.summary.amount).toBe(12)
    expect(locked.sections.route?.schedule).toEqual([])
    expect(
      locked.sections.route?.breakdown?.lines.map((line) => line.amount),
    ).toEqual([8, 4])
    expect(locked.sections.route?.source?.url).toBe("https://example.invalid/b")
    expect(locked.current.model.price_metadata?.precision).toBe("estimated")
    expect(locked.current.effectiveOffer?.scope).toMatchObject({
      id: "b",
      details: [],
    })
    expect(locked.current.model.presentation).toEqual({})
    expect(locked.verification.endpoints).toEqual([])
    expect(locked.sections.modelDetails?.endpointTypes).toBeUndefined()
    expect(project().selection.lockedGroup).toBeUndefined()
    expect(project().summary.amount).toBe(2)
  })
})

describe("protocol variants, binding and reference evidence", () => {
  function project(
    id: SyncModelSample | LoadedModelCardSample,
    group?: string,
    index = 0,
    pricingScenario?: Parameters<
      typeof calculateModelListPrices
    >[0]["pricingScenario"],
  ) {
    const sample = typeof id === "string" ? loadModelCardSample(id) : id
    const raw = sample.items[index]
    expect(raw, sample.id).toBeDefined()
    const [item] = calculateModelListPrices({
      rawItems: [raw!],
      getGroupCandidates: () => (group ? [group] : undefined),
      comparisonCurrency: CURRENCIES.USD,
      priceComparisonWeights: {
        input: 80,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0,
      },
      pricingScenario,
      isPriceComparisonActive: !!pricingScenario,
    })
    return projectModelCard(item!, {
      canSelect: true,
      canSaveProviderGroup: true,
      selectedModelGroup: group,
    })
  }
  it("opens catalog specifications without a price section and omits empty parameter drawers", () => {
    const specs = project("specs")
    expect(specs.verification.modelId).toBe("demo/specs")
    expect(specs.current.model.display_name).toBe("Catalog Vision")
    expect(specs.summary.rates).toHaveLength(0)
    expect(specs.sections).toMatchObject({
      canExpand: true,
      modelDetails: undefined,
    })
    expect(project("specs", undefined, 1).sections.canExpand).toBe(false)
    expect(specs.selection.canSelect).toBe(false)
    const comparison = {
      purpose: "token-index" as const,
      usage: { input: 80, output: 20 },
    }
    expect(
      project("specs", undefined, 0, comparison).sections.modelDetails,
    ).toBeUndefined()
    expect(project("specs", undefined, 1, comparison).sections.canExpand).toBe(
      false,
    )
  })
  it("normalizes per-token catalogs, keeps regional rates and never fills an absent price with zero", () => {
    expect(project("requesty").summary.schedule[0]?.rates).toMatchObject({
      input: { amount: 2, per: 1000000 },
      output: { amount: 7, per: 1000000 },
    })
    expect(project("kimi").summary.schedule[0]?.rates).toMatchObject({
      input: { currency: "CNY", amount: 6 },
      cacheWrite: { amount: 8 },
      cacheWrite1h: { amount: 12 },
    })
    expect(project("global").summary.schedule[0]?.rates.output).toMatchObject({
      currency: "USD",
      amount: 4,
    })
    expect(project("novita").summary.schedule[0]?.rates.input?.amount).toBe(
      1.25,
    )
    for (const index of [1, 2]) {
      const partial = project("novita", undefined, index)
      expect(partial.summary.amount).toBeNull()
      expect(partial.sections.canExpand).toBe(false)
      expect(partial.summary.rates).toEqual([])
    }
    const media = project("nano")
    expect(media.summary.schedule[0]?.rates.audioInput?.amount).toBe(9)
    expect(media.summary.schedule[1]?.rates.input?.amount).toBe(5)
    expect(media.summary.schedule[1]?.conditions).toEqual([
      { kind: "selection", axis: "videoInput", value: "with-video" },
    ])
  })
  it("projects official preferences only with a save action, without exposing local group selection", () => {
    const pref = project("relay")
    expect(pref.providerGroup?.selected).toBe("standard")
    expect(pref.selection.canSelect).toBe(false)
    expect(project("relay", undefined, 1).providerGroup?.locked).toBe(true)
  })
  it("retains native group access, both call components and multimodal rates", () => {
    expect(project("vapi").selection.groups).toEqual(["default", "priority"])
    const card = project("onehub", "priority")
    expect(card.summary.schedule[0]?.rates).toMatchObject({
      input: { unit: "request", amount: 0.12 },
      output: { unit: "request", amount: 0.36 },
    })
    expect(card.sections.baseSchedule?.[0]?.rates).toMatchObject({
      input: { amount: 0.06 },
      output: { amount: 0.18 },
    })
    expect(card.quotes?.readRows().map((row) => row.rates.length)).toEqual([
      2, 2,
    ])
    expect(project("rix", "priority").summary.schedule[0]?.rates).toMatchObject(
      { audioOutput: { amount: 12 }, imageInput: { amount: 8 } },
    )
  })
  it.each([999, 1000, 1001])(
    "keeps the inclusive context boundary at %i tokens",
    (input) => {
      const usage = {
        input,
        output: 0,
        request: 1,
        cacheRead: 0,
        cacheWrite: 0,
        cacheWrite1h: 0,
      }
      for (const id of ["apiyi", "laozhang", "shell", "donehub"] as const) {
        const card = project(id, "default", 0, {
          purpose: "request",
          inputTokens: input,
          outputTokens: 0,
          usage,
        })
        expect(card.summary.amount, id).toBeCloseTo(
          (input * (input > 1000 ? 4 : 2)) / 1e6,
          9,
        )
      }
      const cached = project("apiyi", "default", 0, {
        purpose: "request",
        inputTokens: input,
        outputTokens: 0,
        usage: { ...usage, input: input - 50, cacheRead: 50 },
      })
      expect(cached.summary.amount).toBeNull()
      expect(cached.summary.hasConditions).toBe(true)
    },
  )
  it("keeps key rates, estimates and unavailable rows independent of local groups", () => {
    const bound = project("sub-image", undefined, 0, {
      purpose: "request",
      imageSize: "2k",
      usage: { image: 2 },
    })
    expect(bound.summary.amount).toBeCloseTo(0.32)
    expect(bound.sections.baseSchedule).toBeUndefined()
    expect(bound.selection.canSelect).toBe(false)
    expect(
      project("sub-image", undefined, 1).current.model.price_metadata
        ?.precision,
    ).toBe("estimated")
    expect(project("sub-missing").access.priceUnavailable).toBe(true)
    expect(project("sub-ids").access.showPricing).toBe(false)
    const route = project("krill")
    expect(route.summary.schedule[0]?.rates.input?.amount).toBeCloseTo(3.6)
    expect(route.sections.baseSchedule).toBeUndefined()
    expect(route.selection.canSelect).toBe(false)
  })
  it.each([
    ["08:59", 3.2],
    ["09:00", 1.6],
    ["11:59", 1.6],
    ["12:00", 3.2],
  ] as const)("projects AIHubMix rates at %s UTC", async (time, amount) => {
    const sample = await loadModelCardSample("aihubmix")
    expect(sample.items[0]?.isProviderCatalogFallback).toBe(true)
    expect(
      sample.items[0]?.source.capabilities.supportsCredentialVerification,
    ).toBe(false)
    const card = project(sample, undefined, 0, {
      purpose: "token-index",
      at: `2026-12-14T${time}:00.000Z`,
      usage: { input: 80, output: 20 },
    })
    expect(card.summary.amount).toBeCloseTo(amount)
    expect(card.summary.hasConditions).toBe(true)
  })
  it("retains required selections without inventing a base or a complete amount", () => {
    const card = project("vercel", undefined, 0, {
      purpose: "request",
      usage: { videoSeconds: 5 },
    })
    expect(card.summary.amount).toBeNull()
    expect(card.summary.rates).toEqual([])
    expect(card.summary.schedule.map((rule) => rule.conditions.length)).toEqual(
      [3, 3],
    )
    expect(card.sections.canExpand).toBe(true)
    expect(
      project("vercel", undefined, 0, {
        purpose: "request",
        videoMode: "pro",
        videoQuality: "720p",
        videoAudio: "with-audio",
        usage: { videoSeconds: 5 },
      }).summary.amount,
    ).toBeCloseTo(1.5)
    expect(
      project("aiml", undefined, 0, {
        purpose: "request",
        usage: { input: 1000 },
      }).current.calculatedPrice.quote,
    ).toMatchObject({ status: "partial", amount: 0.002 })
    expect(project("teamo").summary.schedule[0]?.rates.input?.amount).toBe(0.5)
  })
  it("does not rank, grant access or offer selection for raw and missing references", () => {
    const card = project("reference-text")
    expect(card.selection.canSelect).toBe(false)
    expect(card.quotes).toBeUndefined()
    expect(
      card.reference?.readRows().map((row) => row.publishedPriceText),
    ).toEqual(["By agreement", undefined])
    expect(card.verification.groups).toBeUndefined()
  })
})

it("filters existing keys by model support without turning candidate quotes into confirmed memberships", async () => {
  const evaluate = async (
    id: "pm-candidates" | "pm-unknown" | "pm-empty" | "pm-unpriced" | "cubence",
  ) => {
    const sample = await loadModelCardSample(id)
    return calculateModelListPrices({
      rawItems: sample.items,
      getGroupCandidates: () => undefined,
      comparisonCurrency: CURRENCIES.USD,
      isPriceComparisonActive: true,
      priceComparisonWeights: {
        input: 80,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0,
      },
    }).map((item) => projectModelCard(item, { canSelect: true }))
  }
  const [candidate] = await evaluate("pm-candidates")
  expect(candidate!.verification.groups).toEqual({
    supportedGroups: ["standard", "plus"],
  })
  expect(candidate!.selection.canSelect).toBe(true)
  expect(candidate!.summary.amount).toBeCloseTo(2.8)
  const [unknown] = await evaluate("pm-unknown")
  expect(unknown!.access.isAvailableForUser).toBe(true)
  expect(unknown!.verification.groups).toEqual({
    supportedGroups: ["standard", "plus"],
  })
  expect(unknown!.summary.amount).toBeNull()
  const [empty] = await evaluate("pm-empty")
  expect(empty!.access.isAvailableForUser).toBe(false)
  expect(empty!.verification.groups).toEqual([])
  expect(empty!.summary.amount).toBeNull()
  const [unpriced] = await evaluate("pm-unpriced")
  expect(unpriced!.access.isAvailableForUser).toBe(true)
  expect(unpriced!.verification.groups).toEqual(["standard"])
  expect(unpriced!.summary.amount).toBeNull()
  const shared = await evaluate("cubence")
  expect(shared[0]!.summary.amount).toBeCloseTo(8.4)
  for (const card of shared.slice(1)) {
    expect(card.verification.groups).toEqual(["11"])
    expect(card.summary.amount).toBeNull()
  }
})

it("keeps group-specific call prices out of token quotes and estimates credit costs only from known units", () => {
  const quote = (id: "refable" | "grsai" | "daya") =>
    calculateModelListPrices({
      rawItems: loadModelCardSample(id).items,
      getGroupCandidates: () => undefined,
      comparisonCurrency: CURRENCIES.USD,
      isPriceComparisonActive: true,
      priceComparisonWeights: {
        input: 80,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0,
      },
    }).map((item) => projectModelCard(item, {}))
  expect(quote("refable")[0]?.summary.amount).toBeCloseTo(7)
  const [discounted, image] = quote("daya")
  expect(discounted?.summary.amount).toBeCloseTo(3.2)
  expect(image?.summary.amount).toBeNull()
  const [credit, variable] = quote("grsai")
  expect(credit?.summary.amount).toBeCloseTo(0.05)
  expect(variable?.summary.amount).toBeNull()
  for (const item of [image, variable])
    expect(item?.current.model.price_metadata?.unavailable_reason).toBe(
      "no-fixed-unit-price",
    )
})
