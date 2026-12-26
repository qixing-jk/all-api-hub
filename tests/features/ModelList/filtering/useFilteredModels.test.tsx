import { renderHook as renderVerification } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { CURRENCIES, DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { countCatalogModels } from "~/features/ModelList/catalog/catalogModelCounts"
import {
  createAccountSource,
  createAllAccountsSource,
  createProfileSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  getModelCapabilityBadges,
  matchesModelCapabilityFilters,
  MODEL_CAPABILITY_FILTER_VALUES,
} from "~/features/ModelList/filtering/modelCapabilityFilters"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import { useFilteredModels } from "~/features/ModelList/filtering/useFilteredModels"
import { MODEL_GROUP_ACCESS_STATES } from "~/features/ModelList/groups/groupContext"
import { getModelItemKey } from "~/features/ModelList/presentation/modelListItems"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import type { ModelPriceComparisonWeights } from "~/features/ModelList/pricing/priceComparison"
import { useModelListVerificationResults } from "~/features/ModelList/verification/useModelListVerificationResults"
import { MODEL_LIST_VERIFICATION_RESULT_FILTERS as RESULTS } from "~/features/ModelList/verification/verificationResultFilters"
import { createGptGodCatalog } from "~/services/apiAdapters/gptgod/modelCatalog"
import { normalizeOpenRouterPricingPlan } from "~/services/apiAdapters/openrouter/models/pricingPlan"
import { buildRightCodePricingResponse } from "~/services/apiAdapters/rightcode/models/catalogMapping"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import {
  createAccountRuntimeKeyModelListSourceIdentity,
  createProviderCatalogModelListSourceIdentity,
  MODEL_LIST_SOURCE_IDENTITY_KINDS,
} from "~/services/modelCatalog/sourceIdentity"
import {
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import {
  CALCULATED_PRICE_KINDS,
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_IMAGE_SIZES,
  PRICING_METERS,
  PRICING_PURPOSES,
  PRICING_RANGE_AXES,
  PRICING_SOURCE_KINDS,
  PRICING_USAGE_MODES,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_ROUNDING_MODES,
  type QuotaPricingPlan,
} from "~/services/modelPricing/quotaPricing"
import * as pricingQuotes from "~/services/modelPricing/quoteCanonicalModelPrice"
import { DEFAULT_MODEL_GROUP } from "~/services/models/constants"
import { MODEL_VENDOR_EVIDENCE_KINDS } from "~/services/models/modelDescriptor"
import type { ModelMetadata } from "~/services/models/modelMetadata/types"
import { MODEL_VENDOR_FILTER_VALUES } from "~/services/models/modelVendor"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import {
  createAccountModelVerificationHistoryTarget,
  serializeVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"
import { verificationResultHistoryStorage } from "~/services/verification/verificationResultHistory/storage"
import { AuthTypeEnum, SiteHealthStatus, type DisplaySiteData } from "~/types"
import { buildCompleteTodayStatsAvailability } from "~~/tests/test-utils/accountTodayStats"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { requireHistoryTarget } from "~~/tests/test-utils/history"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { createLegacyAccountTokenSourceIdentity } from "~~/tests/test-utils/legacyModelListSourceIdentity"
import { buildAIHubMixModelListSource } from "~~/tests/test-utils/modelListSource"
import { renderHook, waitFor } from "~~/tests/test-utils/render"

const createDisplayAccount = (
  overrides: Partial<DisplaySiteData>,
): DisplaySiteData => ({
  id: "account",
  name: "Account",
  username: "user",
  balance: { USD: 0, CNY: 0 },
  todayConsumption: { USD: 0, CNY: 0 },
  todayIncome: { USD: 0, CNY: 0 },
  todayTokens: { upload: 0, download: 0 },
  todayStatsAvailability: buildCompleteTodayStatsAvailability(),
  health: { status: SiteHealthStatus.Healthy },
  siteType: SITE_TYPES.UNKNOWN,
  baseUrl: "https://example.com",
  token: "token",
  userId: "1",
  authType: AuthTypeEnum.AccessToken,
  checkIn: buildCheckInConfig(),
  ...overrides,
})

const createPricingModel = (
  overrides: Partial<ModelCatalogSnapshot["data"][number]>,
): ModelCatalogSnapshot["data"][number] => ({
  model_name: "gpt-4o-mini",
  quota_type: 0,
  model_ratio: 0,
  model_price: 0,
  completion_ratio: 1,
  enable_groups: [DEFAULT_MODEL_GROUP],
  supported_endpoint_types: [],
  ...overrides,
})

const createPricingResponse = (
  models: Array<string | Partial<ModelCatalogSnapshot["data"][number]>>,
  overrides: Partial<ModelCatalogSnapshot> = {},
): ModelCatalogSnapshot => {
  return {
    data: models.map((model) =>
      typeof model === "string"
        ? createPricingModel({ model_name: model })
        : createPricingModel(model),
    ),
    groupRatios: { default: 1 },
    success: true,
    // Access and pricing are independent facts; scenarios override each explicitly.
    groupAccess: {
      kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
      usableGroups: ["default"],
    },
    ...overrides,
  }
}

function renderUseFilteredModels(
  initialOverrides: Partial<Parameters<typeof useFilteredModels>[0]> = {},
) {
  return renderHook(
    (overrides: Partial<Parameters<typeof useFilteredModels>[0]>) =>
      useFilteredModels({
        pricingData: null,
        pricingContexts: [],
        selectedSource: null,
        selectedBillingMode: MODEL_LIST_BILLING_MODES.ALL,
        selectedGroups: [],
        searchTerm: "",
        selectedProvider: MODEL_VENDOR_FILTER_VALUES.All,
        selectedModelCapabilities: [],
        modelMetadata: [],
        sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
        priceComparisonWeights: {
          input: 1,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
        comparisonCurrency: CURRENCIES.USD,
        ...overrides,
      }),
    {
      initialProps: initialOverrides,
    },
  )
}

describe("verification filters and free-only recovery", () => {
  it("checks for a paid search match directly when verification results are unrestricted", async () => {
    const searchTerm = "paid-model"
    const catalog = renderUseFilteredModels({
      selectedSource: createAccountSource(
        createDisplayAccount({ siteType: SITE_TYPES.NEW_API }),
      ),
      pricingData: createPricingResponse([
        { model_name: searchTerm, model_ratio: 1 },
      ]),
      showFreeModelsOnly: true,
      searchTerm,
    })
    await waitFor(() =>
      expect(
        catalog.result.current.getFilteredResultCount({
          showFreeModelsOnly: false,
        }),
      ).toBe(1),
    )
    const { result } = renderVerification(() =>
      useModelListVerificationResults({
        ...catalog.result.current,
        sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
        selectedVerificationResults: Object.values(RESULTS),
        searchTerm,
        showFreeModelsOnly: true,
      }),
    )
    expect(result.current.recoverableFreeConflict).toBe(true)
  })

  it.each([RESULTS.PASS, RESULTS.UNVERIFIED] as const)(
    "only promises matches that survive the %s filter",
    async (status) => {
      const account = createDisplayAccount({ siteType: SITE_TYPES.NEW_API })
      const searchTerm = "paid-model"
      const options = {
        selectedSource: createAccountSource(account),
        pricingData: createPricingResponse([
          {
            model_name: searchTerm,
            model_ratio: 1,
            enable_groups: ["default"],
          },
        ]),
        searchTerm,
      }
      const target = requireHistoryTarget(
        createAccountModelVerificationHistoryTarget(account.id, searchTerm),
      )
      const read = vi
        .spyOn(verificationResultHistoryStorage, "listSummaries")
        .mockResolvedValue([
          {
            target,
            targetKey: serializeVerificationHistoryTarget(target),
            status: "pass",
            verifiedAt: 1,
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            probes: [],
          },
        ])
      try {
        const catalog = renderUseFilteredModels({
          ...options,
          showFreeModelsOnly: true,
        })
        await waitFor(() =>
          expect(
            catalog.result.current.getFilteredResultCount({
              showFreeModelsOnly: false,
            }),
          ).toBe(1),
        )
        const results = renderVerification(
          (showFreeModelsOnly: boolean) =>
            useModelListVerificationResults({
              ...catalog.result.current,
              sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
              selectedVerificationResults: [status],
              searchTerm,
              showFreeModelsOnly,
            }),
          { initialProps: true },
        )
        expect(results.result.current.displayedModels).toHaveLength(0)
        expect(results.result.current.recoverableFreeConflict).toBeFalsy()
        await waitFor(() =>
          expect(results.result.current.recoverableFreeConflict).toBe(
            status === RESULTS.PASS,
          ),
        )
        await waitFor(() => expect(read).toHaveBeenCalled())
        expect(results.result.current.recoverableFreeConflict).toBe(
          status === RESULTS.PASS,
        )
        catalog.rerender({ ...options, showFreeModelsOnly: false })
        await waitFor(() =>
          expect(catalog.result.current.filteredModels).toHaveLength(1),
        )
        results.rerender(false)
        expect(results.result.current.displayedModels).toHaveLength(
          status === RESULTS.PASS ? 1 : 0,
        )
      } finally {
        read.mockRestore()
      }
    },
  )
})

describe("useFilteredModels", () => {
  function publicCatalog(
    prices: Record<string, Record<string, unknown> | undefined>,
  ) {
    return createGptGodCatalog({
      models: [{ model: "o1" }],
      groups: Object.entries(prices).map(([code, price]) => ({
        summary: {
          code,
          name: code,
          is_default: code === "standard",
          models: ["*"],
        },
        detail: price && {
          multiplier: 1,
          pricing: [{ model: "o1", ...price }],
        },
      })),
    })
  }

  it.each([true, false])(
    "predicts free-only recovery from public offers without account history (selected account: %s)",
    async (hasSelectedAccount) => {
      const account = createDisplayAccount({ siteType: SITE_TYPES.GPTGOD })
      const searchTerm = "o1"
      const options = {
        searchTerm,
        selectedSource: hasSelectedAccount
          ? createAccountSource(account)
          : createAllAccountsSource(),
        expandGroups: hasSelectedAccount,
        pricingContexts: [
          {
            account,
            pricing: publicCatalog({
              standard: { billing_type: "times", input_price: 15 },
              low: { billing_type: "times", input_price: 5 },
            }),
            sourceIdentity: createProviderCatalogModelListSourceIdentity({
              sourceId: "gptgod",
              provider: SITE_TYPES.GPTGOD,
              providerName: "GPTGOD",
              hasSelectedAccount,
            }),
          },
        ],
      }
      const target = requireHistoryTarget(
        createAccountModelVerificationHistoryTarget(account.id, searchTerm),
      )
      const read = vi
        .spyOn(verificationResultHistoryStorage, "listSummaries")
        .mockResolvedValue([
          {
            target,
            targetKey: serializeVerificationHistoryTarget(target),
            status: "pass",
            verifiedAt: 1,
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            probes: [],
          },
        ])
      try {
        const catalog = renderUseFilteredModels({
          ...options,
          showFreeModelsOnly: true,
        })
        await waitFor(() =>
          expect(
            catalog.result.current.getFilteredResultCount({
              showFreeModelsOnly: false,
            }),
          ).toBe(1),
        )
        const initialProps: {
          showFreeModelsOnly: boolean
          status: typeof RESULTS.PASS | typeof RESULTS.UNVERIFIED
        } = { showFreeModelsOnly: true, status: RESULTS.UNVERIFIED }
        const results = renderVerification(
          ({ showFreeModelsOnly, status }) =>
            useModelListVerificationResults({
              ...catalog.result.current,
              searchTerm,
              showFreeModelsOnly,
              selectedVerificationResults: [status],
              sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
            }),
          { initialProps },
        )
        expect(results.result.current.recoverableFreeConflict).toBe(true)
        results.rerender({ showFreeModelsOnly: true, status: RESULTS.PASS })
        expect(results.result.current.recoverableFreeConflict).toBe(false)
        catalog.rerender({ ...options, showFreeModelsOnly: false })
        results.rerender({ showFreeModelsOnly: false, status: RESULTS.PASS })
        expect(results.result.current.displayedModels).toHaveLength(0)
        results.rerender({
          showFreeModelsOnly: false,
          status: RESULTS.UNVERIFIED,
        })
        expect(results.result.current.displayedModels).toHaveLength(
          hasSelectedAccount ? 2 : 1,
        )
        expect(read).not.toHaveBeenCalled()
      } finally {
        read.mockRestore()
      }
    },
  )

  it("selects the default published route and binds actions to the priced group without inferring account access", async () => {
    const pricingData = publicCatalog({
      missing: undefined,
      official: {
        billing_type: "official",
        input_credits: 675000,
        output_credits: 2700000,
      },
      standard: { billing_type: "times", input_price: 6000 },
    })
    expect(countCatalogModels(pricingData.data).missingPriceCount).toBe(0)
    expect(pricingData.groupAccess).toEqual({ kind: "not-applicable" })
    const inputs = {
      pricingData,
      selectedSource: createAccountSource(
        createDisplayAccount({ siteType: SITE_TYPES.GPTGOD }),
      ),
    }
    const { result, rerender } = renderUseFilteredModels(inputs)
    const current = () => result.current.filteredModels[0]
    await waitFor(() =>
      expect(current()).toMatchObject({
        effectiveOffer: { scope: { kind: "route", id: "standard" } },
        activeGroupContext: { actionGroups: ["standard"] },
        model: { publishedUnitPrices: [{ amount: 6000, unit: "request" }] },
      }),
    )
    rerender({ ...inputs, selectedGroups: ["official"] })
    expect(current()?.activeGroupContext.actionGroups).toEqual(["official"])
    expect(current()?.model.quotaPricing?.rates.input?.amount).toBe(675000)
    rerender({ ...inputs, selectedGroups: ["missing"] })
    expect(current()?.activeGroupContext.actionGroups).toEqual(["missing"])
    expect(current()?.model.quotaPricing).toBeUndefined()
    expect(current()?.model.publishedUnitPrices).toEqual([])
    expect(current()?.isPriceComparable).toBeFalsy()
  })

  it("sorts credit schedules and keeps conditional tiers out of numeric comparison", async () => {
    const catalog = publicCatalog({
      vip: {
        billing_type: "official",
        input_credits: 675000,
        output_credits: 2025000,
      },
      tiered: {
        billing_type: "official",
        tiers: [{ min: 0, input_credits: 1, output_credits: 1 }],
      },
      standard: {
        billing_type: "official",
        input_credits: 600000,
        output_credits: 1800000,
      },
      free: { billing_type: "official", input_credits: 0, output_credits: 0 },
    })
    const inputs = {
      selectedSource: createAccountSource(
        createDisplayAccount({ siteType: SITE_TYPES.GPTGOD }),
      ),
      pricingData: catalog,
      expandGroups: true,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    }
    const { result, rerender } = renderUseFilteredModels(inputs)
    const groups = () =>
      result.current.filteredModels.map((item) => item.comparisonGroup)
    await waitFor(() =>
      expect(groups()).toEqual(["free", "standard", "vip", "tiered"]),
    )
    expect(result.current.filteredModels[3]?.isPriceComparable).toBe(false)
    rerender({ ...inputs, showFreeModelsOnly: true })
    expect(groups()).toEqual(["free"])
  })

  it("keeps zero-cost calls distinct from missing prices and conditional zero rates", async () => {
    const pricingData = publicCatalog({
      standard: { billing_type: "times", input_price: 10 },
      missing: undefined,
      free: { billing_type: "times", input_price: 0 },
      tiered: {
        billing_type: "official",
        tiers: [{ min: 0, input_credits: 0, output_credits: 0 }],
      },
    })
    const { result } = renderUseFilteredModels({
      pricingData,
      selectedSource: createAccountSource(
        createDisplayAccount({ siteType: SITE_TYPES.GPTGOD }),
      ),
      showFreeModelsOnly: true,
      expandGroups: true,
    })
    await waitFor(() =>
      expect(
        result.current.filteredModels.map((item) => item.comparisonGroup),
      ).toEqual(["free"]),
    )
  })

  it("expands and sorts published groups using the shared per-call filter without treating seconds as calls", async () => {
    const account = createDisplayAccount({ siteType: SITE_TYPES.GPTGOD })
    const pricingData = publicCatalog({
      standard: { billing_type: "times", input_price: 15 },
      low: { billing_type: "times", input_price: 5 },
      timed: { billing_type: "times", price_unit: "second", input_price: 1 },
      metered: { billing_type: "token", input_price: 0.000002 },
      missing: undefined,
    })
    const inputs = {
      selectedSource: createAccountSource(account),
      pricingData,
      expandGroups: true,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
    }
    const { result, rerender } = renderUseFilteredModels(inputs)
    const groups = () =>
      result.current.filteredModels.map((item) => item.comparisonGroup)
    await waitFor(() => expect(groups()).toEqual(["low", "standard"]))
    rerender({ ...inputs, sortMode: MODEL_LIST_SORT_MODES.PRICE_DESC })
    expect(groups()).toEqual(["standard", "low"])
    rerender({ ...inputs, selectedGroups: ["timed"] })
    expect(groups()).toEqual([])
    rerender({
      ...inputs,
      selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
    })
    expect(groups()).toEqual(["metered"])
    rerender({
      ...inputs,
      selectedSource: createAllAccountsSource(),
      pricingData: null,
      pricingContexts: [{ account, pricing: pricingData }],
    })
    expect(groups()).toEqual(["low", "standard"])
    expect(result.current.filteredModels[0]?.isLowestPrice).toBe(true)
  })

  it.each([false, true])(
    "finds a free native channel after an unpriced channel (expanded=%s)",
    async (expandGroups) => {
      const account = createDisplayAccount({
        id: "rightcode",
        siteType: SITE_TYPES.RIGHT_CODE,
      })
      const pricing = buildRightCodePricingResponse(
        [undefined, 0].map((requestPrice, index) => ({
          upstream_id: index + 1,
          name: `Channel ${index + 1}`,
          prefix: `/channel-${index + 1}`,
          copy_with_v1: true,
          models: [
            {
              model_id: index + 1,
              name: "mixed-free",
              billing_mode: "request",
              effective_price_config: { request_price: requestPrice },
            },
          ],
        })),
      )
      const { result } = renderUseFilteredModels({
        selectedSource: createAllAccountsSource(),
        pricingContexts: [{ account, pricing }],
        showFreeModelsOnly: true,
        isPriceComparisonActive: true,
        expandGroups,
      })
      await waitFor(() =>
        expect(result.current?.filteredModels).toHaveLength(1),
      )
      expect(result.current.filteredModels[0]?.effectiveGroup).toBe("2")
      expect(
        result.current.filteredModels[0]?.calculatedPrice.quote,
      ).toMatchObject({ status: "complete", amount: 0 })
    },
  )

  it("keeps a model with a free group when its paid quote is pinned", async () => {
    const account = createDisplayAccount({
      id: "free-group-account",
      siteType: SITE_TYPES.NEW_API,
    })
    const pricing = createPricingResponse(
      [
        {
          model_name: "free-with-paid-group",
          model_ratio: 1,
          enable_groups: ["free", "paid"],
        },
      ],
      {
        groupRatios: { free: 0, paid: 1 },
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: ["free", "paid"],
        },
      },
    )
    const inputs = {
      selectedSource: createAccountSource(account),
      pricingData: pricing,
      showFreeModelsOnly: true,
    }
    const { result, rerender } = renderUseFilteredModels(inputs)

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
    const target = atIndex(result.current.filteredModels, 0)

    rerender({
      ...inputs,
      modelGroupOverrides: { [getModelItemKey(target)]: "paid" },
    })

    await waitFor(() =>
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["free-with-paid-group"]),
    )
    expect(atIndex(result.current.filteredModels, 0).effectiveGroup).toBe(
      "free",
    )
  })

  it("reads source exclusions once for a catalog and preserves row group selection", async () => {
    let reads = 0
    const account = createDisplayAccount({ id: "catalog" })
    const pricing = createPricingResponse(
      Array.from({ length: 30 }, (_, i) => ({
        model_name: `model-${i}`,
        enable_groups: ["default", "vip"],
      })),
      {
        groupRatios: { default: 1, vip: 2 },
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: ["default", "vip"],
        },
      },
    )
    const { result } = renderUseFilteredModels({
      selectedSource: createAllAccountsSource(),
      pricingContexts: [{ account, pricing }],
      allAccountsExcludedGroupsByAccountId: {
        get catalog() {
          reads += 1
          return [" vip "]
        },
      },
    })
    await waitFor(() => expect(result.current).not.toBeNull())
    expect(result.current.filteredModels).toHaveLength(30)
    expect(
      result.current.filteredModels.every(
        (item) => item.effectiveGroup === "default",
      ),
    ).toBe(true)
    expect(reads).toBe(1)
  })

  it.each(["single", "collapsed", "expanded"] as const)(
    "filters mixed billing routes in the %s view",
    async (view) => {
      const expandGroups = view === "expanded"
      const account = createDisplayAccount({
        id: "native-catalog",
        siteType: SITE_TYPES.RIGHT_CODE,
      })
      const plan = {
        rates: {
          input: {
            amount: 0.2,
            per: TOKENS_PER_MILLION,
            currency: CURRENCIES.USD,
            unit: PRICE_RATE_UNITS.TOKEN,
          },
          request: {
            amount: 0.01,
            per: 1,
            currency: CURRENCIES.USD,
            unit: PRICE_RATE_UNITS.REQUEST,
          },
        },
        rules: [],
        groupMultiplier: "included" as const,
        source: { kind: "account" as const },
        issues: [],
      }
      const pricing = createPricingResponse(
        [
          {
            model_name: "gpt-image-1.5",
            quota_type: 1,
            enable_groups: ["call", "token", "premium"],
            publishedOffers: [
              {
                scope: { kind: "route", id: "call", label: "Call" },
                pricingPlan: { ...plan, usageMode: "request" },
                billingType: 1,
                browsePriority: 0,
              },
              {
                scope: { kind: "route", id: "token", label: "Token" },
                pricingPlan: { ...plan, usageMode: "tokens" },
                billingType: 0,
                browsePriority: 1,
              },
              {
                scope: { kind: "route", id: "premium", label: "Premium" },
                pricingPlan: { ...plan, usageMode: "tokens" },
                billingType: 0,
                browsePriority: 2,
              },
            ],
          },
        ],
        {
          groupRatios: {},
          groupAccess: {
            kind: "authoritative",
            usableGroups: ["call", "token", "premium"],
          },
        },
      )
      const inputs =
        view === "single"
          ? {
              selectedSource: createAccountSource(account),
              pricingData: pricing,
            }
          : {
              selectedSource: createAllAccountsSource(),
              pricingContexts: [{ account, pricing }],
            }
      const { result, rerender } = renderUseFilteredModels(inputs)
      await waitFor(() =>
        expect(result.current?.filteredModels).toHaveLength(1),
      )
      const target = atIndex(result.current.filteredModels, 0)
      expect(target.effectiveGroup).toBe("call")
      const selection = {
        ...inputs,
        expandGroups,
        modelGroupOverrides: { [getModelItemKey(target)]: "premium" },
      }
      rerender({
        ...selection,
        selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      })
      expect(
        result.current.filteredModels.map((item) => item.effectiveGroup),
      ).toEqual(expandGroups ? ["token", "premium"] : ["premium"])
      expect(result.current.getFilteredResultCount()).toBe(1)
      if (view !== "single") {
        expect(
          result.current.accountSummaryCountsByAccountId.get("native-catalog"),
        ).toBe(1)
      }
      expect(
        result.current.getFilteredResultCount({
          selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
        }),
      ).toBe(1)
      rerender({
        ...selection,
        selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
      })
      expect(
        result.current.filteredModels.map((item) => item.effectiveGroup),
      ).toEqual(["call"])

      rerender({
        ...selection,
        ...(view === "single"
          ? { selectedGroups: ["call", "token"] }
          : {
              allAccountsExcludedGroupsByAccountId: {
                "native-catalog": ["premium"],
              },
            }),
        selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      })
      expect(
        result.current.filteredModels.map((item) => item.effectiveGroup),
      ).toEqual(["token"])
    },
  )

  it("filters on complete zero prices, including zero-price groups and per-call models", async () => {
    const account = createDisplayAccount({ siteType: SITE_TYPES.NEW_API })
    const paidAccount = createDisplayAccount({
      id: "paid-account",
      siteType: SITE_TYPES.NEW_API,
    })
    const groups = ["default", "zero"]
    const pricing = createPricingResponse(
      [
        { model_name: "free-token" },
        { model_name: "free-call", quota_type: 1 },
        { model_name: "group-discount", model_ratio: 1, enable_groups: groups },
        { model_name: "paid", model_ratio: 1 },
        { model_name: "identifier:free", model_ratio: 1 },
        {
          model_name: "no-pricing",
          price_metadata: {
            precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
            source: MODEL_PRICE_SOURCE_KINDS.NONE,
          },
        },
      ],
      {
        groupRatios: { default: 1, zero: 0 },
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: groups,
        },
      },
    )
    const inputs = {
      selectedSource: createAllAccountsSource(),
      pricingContexts: [
        { account, pricing },
        {
          account: paidAccount,
          pricing: createPricingResponse([
            { model_name: "group-discount", model_ratio: 1 },
          ]),
        },
      ],
      showFreeModelsOnly: true,
    }
    const { result, rerender } = renderUseFilteredModels(inputs)
    const names = () =>
      result.current.filteredModels.map((row) => row.model.model_name).sort()
    await waitFor(() =>
      expect(names()).toEqual(["free-call", "free-token", "group-discount"]),
    )
    const groupDiscount = result.current.filteredModels.find(
      (row) => row.model.model_name === "group-discount",
    )
    expect(groupDiscount).toMatchObject({
      effectiveGroup: "zero",
      groupContext: { usableGroups: ["zero"] },
      source: { account: { id: account.id } },
    })
    expect(result.current.accountSummaryCountsByAccountId.get(account.id)).toBe(
      3,
    )
    expect(result.current.getFilteredResultCount({ searchTerm: "free" })).toBe(
      2,
    )

    rerender({ ...inputs, expandGroups: true })
    expect(names()).toEqual(["free-call", "free-token", "group-discount"])
    expect(
      result.current.filteredModels.find(
        (row) => row.model.model_name === "group-discount",
      )?.comparisonGroup,
    ).toBe("zero")

    rerender({
      ...inputs,
      allAccountsExcludedGroupsByAccountId: { [account.id]: ["zero"] },
    })
    expect(names()).toEqual(["free-call", "free-token"])
  })

  it("uses explicit provider rates, including additional charges and conditional overrides", async () => {
    const account = createDisplayAccount({ siteType: SITE_TYPES.OPENROUTER })
    const pricingData = createPricingResponse(
      [
        {
          model_name: "free-catalog-model",
          pricingPlan: normalizeOpenRouterPricingPlan({
            prompt: "0",
            completion: "0",
            request: "0",
          }),
        },
        {
          model_name: "partial",
          pricingPlan: normalizeOpenRouterPricingPlan({ prompt: "0" }),
        },
        {
          model_name: "paid-output",
          pricingPlan: normalizeOpenRouterPricingPlan({
            prompt: "0",
            completion: "0.000001",
          }),
        },
        {
          model_name: "paid-extra",
          pricingPlan: normalizeOpenRouterPricingPlan({
            prompt: "0",
            completion: "0",
            web_search: "0.001",
          }),
        },
        {
          model_name: "unknown-extra",
          pricingPlan: normalizeOpenRouterPricingPlan({
            prompt: "0",
            completion: "0",
            request: "-1",
          }),
        },
        {
          model_name: "paid-override",
          pricingPlan: normalizeOpenRouterPricingPlan({
            prompt: "0",
            completion: "0",
            overrides: [{ min_prompt_tokens: 1000, completion: "0.001" }],
          }),
        },
      ],
      {
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE,
        },
        model_list_source: {
          kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
          provider: SITE_TYPES.OPENROUTER,
          supportsPricing: true,
        },
      },
    )
    const { result } = renderUseFilteredModels({
      selectedSource: createAccountSource(account),
      pricingData,
      showFreeModelsOnly: true,
    })
    await waitFor(() =>
      expect(
        result.current.filteredModels.map((row) => row.model.model_name),
      ).toEqual(["free-catalog-model"]),
    )
  })

  it("includes zero point prices only when the quota rates and multipliers are known", async () => {
    const zeroRate = { amount: 0, per: 1 }
    const quotaPricing: QuotaPricingPlan = {
      unit: {
        id: "points",
        label: "Points",
        displayScale: 1,
        displayLabel: "Points",
      },
      rates: { input: zeroRate, output: zeroRate },
      adjustments: [],
      comparisonScope: QUOTA_COMPARISON_SCOPES.Unit,
      rounding: QUOTA_ROUNDING_MODES.Floor,
      sourceUrl: "https://example.com/pricing",
    }
    const account = createDisplayAccount({ siteType: SITE_TYPES.NEW_API })
    const pricingData = createPricingResponse([
      { model_name: "zero-points", quotaPricing },
      {
        model_name: "some-points",
        quotaPricing: {
          ...quotaPricing,
          rates: { ...quotaPricing.rates, output: { amount: 0.001, per: 1 } },
        },
      },
      {
        model_name: "missing-multiplier",
        quotaPricing: {
          ...quotaPricing,
          adjustments: [{ id: "tier", label: { en: "Tier" } }],
        },
      },
    ])
    const { result } = renderUseFilteredModels({
      selectedSource: createAccountSource(account),
      pricingData,
      showFreeModelsOnly: true,
    })
    await waitFor(() =>
      expect(
        result.current.filteredModels.map((row) => row.model.model_name),
      ).toEqual(["zero-points"]),
    )
  })

  it("changes one model's quote without excluding other models or another account", async () => {
    const accountA = createDisplayAccount({
      id: "a",
      siteType: SITE_TYPES.NEW_API,
    })
    const accountB = createDisplayAccount({
      id: "b",
      siteType: SITE_TYPES.NEW_API,
    })
    const pricing = createPricingResponse(
      [
        {
          model_name: "shared",
          model_ratio: 1,
          enable_groups: ["default", "vip"],
        },
        {
          model_name: "default-only",
          model_ratio: 1,
          enable_groups: ["default"],
        },
      ],
      {
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: ["default", "vip"],
        },
        groupRatios: { default: 1, vip: 3 },
      },
    )
    const inputs = {
      selectedSource: createAllAccountsSource(),
      pricingContexts: [
        { account: accountA, pricing },
        { account: accountB, pricing },
      ],
    }
    const { result, rerender } = renderUseFilteredModels(inputs)
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(4))
    const target = result.current.filteredModels.find(
      (item) =>
        item.source.kind === "account" &&
        item.source.account.id === "a" &&
        item.model.model_name === "shared",
    )!
    rerender({
      ...inputs,
      modelGroupOverrides: { [getModelItemKey(target)]: "vip" },
    })
    await waitFor(() =>
      expect(
        result.current.filteredModels.find(
          (item) => getModelItemKey(item) === getModelItemKey(target),
        )?.effectiveGroup,
      ).toBe("vip"),
    )
    expect(result.current.filteredModels).toHaveLength(4)
    expect(
      result.current.filteredModels
        .filter((item) => getModelItemKey(item) !== getModelItemKey(target))
        .map((item) => item.effectiveGroup),
    ).toEqual(["default", "default", "default"])
    expect(result.current.availableAccountGroupsByAccountId.a).toEqual([
      "default",
      "vip",
    ])
    rerender({
      ...inputs,
      modelGroupOverrides: { [getModelItemKey(target)]: "vip" },
      allAccountsExcludedGroupsByAccountId: { a: ["vip"] },
    })
    await waitFor(() =>
      expect(
        result.current.filteredModels.find(
          (item) => getModelItemKey(item) === getModelItemKey(target),
        )?.effectiveGroup,
      ).toBe("default"),
    )
    rerender({
      ...inputs,
      modelGroupOverrides: { [getModelItemKey(target)]: "vip" },
      expandGroups: true,
    })
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(6))
  })
  it.each(["priced", "unavailable", "catalog"] as const)(
    "keeps vendor previews and displayed rows in the same scope for %s models with stale groups",
    async (kind) => {
      const { result } = renderUseFilteredModels({
        selectedSource: createAccountSource(createDisplayAccount({})),
        selectedGroups: ["stale-group"],
        selectedProvider: "known:openai",
        pricingData: createPricingResponse(
          [
            {
              model_name: "gpt-4o",
              ...(kind === "unavailable"
                ? {
                    price_metadata: {
                      source: MODEL_PRICE_SOURCE_KINDS.NONE,
                      precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
                      unavailable_reason:
                        MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
                    },
                  }
                : {}),
            },
          ],
          kind === "catalog"
            ? {
                model_list_source: {
                  kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
                  supportsPricing: false,
                },
              }
            : {},
        ),
      })
      // Known access obeys group selection even when its prices are missing.
      const count = kind === "catalog" ? 1 : 0
      await waitFor(() =>
        expect(result.current?.allVendorsFilteredCount).toBe(count),
      )
      expect(result.current.filteredModels).toHaveLength(count)
      expect(result.current.getFilteredResultCount()).toBe(count)
      expect(
        result.current.vendorCatalog.map(({ key, count }) => ({ key, count })),
      ).toEqual(count ? [{ key: "known:openai", count: 1 }] : [])
      expect(result.current.effectiveSelectedVendor).toBe(
        count ? "known:openai" : MODEL_VENDOR_FILTER_VALUES.All,
      )
      expect(result.current.shouldRepairSelectedVendor).toBe(count === 0)
    },
  )
  it("provides a model pricing destination on the originating account deployment", async () => {
    const account = createDisplayAccount({
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://site.example/gateway/",
    })
    const { result } = renderUseFilteredModels({
      selectedSource: createAccountSource(account),
      pricingData: createPricingResponse(["vendor/model"]),
    })
    await waitFor(() =>
      expect(
        atIndex(result.current.filteredModels, 0).calculatedPrice
          .publishedPricing?.source.url,
      ).toBe("https://site.example/gateway/pricing?search=vendor%2Fmodel"),
    )
  })
  it("keeps account link enrichment out of shared pricing evidence", async () => {
    const pricingPlan: PricingPlan = {
      rates: {
        input: {
          amount: 1,
          currency: CURRENCIES.USD,
          unit: PRICE_RATE_UNITS.TOKEN,
          per: TOKENS_PER_MILLION,
        },
      },
      rules: [],
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
      issues: [],
    }
    const account = createDisplayAccount({
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://first.example",
    })
    const { result } = renderUseFilteredModels({
      selectedSource: createAccountSource(account),
      pricingData: createPricingResponse([{ pricingPlan }]),
    })
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
    expect(
      atIndex(result.current.filteredModels, 0).calculatedPrice.publishedPricing
        ?.source.url,
    ).toContain("https://first.example/pricing")
    expect(pricingPlan.source.url).toBeUndefined()
  })
  it("browses display rows and previews filter counts without generating quotes", async () => {
    const quote = vi.spyOn(pricingQuotes, "quoteCanonicalModelPrice")
    try {
      const { result } = renderUseFilteredModels({
        pricingData: createPricingResponse(["gpt-4o", "gpt-4o-mini"]),
        selectedSource: createAccountSource(createDisplayAccount({})),
      })
      await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))
      expect(result.current.modelCapabilityMetadataCoverage.total).toBe(2)
      expect(quote).not.toHaveBeenCalled()
      quote.mockClear()
      expect(
        result.current.getFilteredResultCount({ searchTerm: "mini" }),
      ).toBe(1)
      expect(
        result.current
          .getFilteredModels({ searchTerm: "mini" })
          .map((item) => item.model.model_name),
      ).toEqual(["gpt-4o-mini"])
      expect(quote).not.toHaveBeenCalled()
    } finally {
      quote.mockRestore()
    }
  })

  it("reuses evaluated prices when only the vendor selection changes", async () => {
    const quote = vi.spyOn(pricingQuotes, "quoteCanonicalModelPrice")
    try {
      const inputs = {
        pricingData: createPricingResponse(["gpt-4o", "claude-3-5-sonnet"]),
        selectedSource: createAccountSource(createDisplayAccount({})),
        pricingContexts: [],
        selectedGroups: [],
        selectedModelCapabilities: [],
        modelMetadata: [],
        priceComparisonWeights: {
          input: 1,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
      }
      const { result, rerender } = renderUseFilteredModels(inputs)
      await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))
      quote.mockClear()
      rerender({ ...inputs, selectedProvider: "known:openai" })
      await waitFor(() =>
        expect(
          result.current.filteredModels.map((item) => item.model.model_name),
        ).toEqual(["gpt-4o"]),
      )
      expect(quote).not.toHaveBeenCalled()
    } finally {
      quote.mockRestore()
    }
  })

  function searchInputs() {
    return {
      selectedSource: createAllAccountsSource(),
      pricingContexts: [
        {
          account: createDisplayAccount({ siteType: SITE_TYPES.NEW_API }),
          pricing: createPricingResponse([
            { model_name: "model-a", model_ratio: 1 },
            { model_name: "model-b", model_ratio: 2, completion_ratio: 3 },
          ]),
        },
      ],
      isPriceComparisonActive: true,
      selectedGroups: [],
      modelMetadata: [],
      priceComparisonWeights: {
        input: 1,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
      },
    }
  }

  it("reuses the ranked rows for unchanged search matches", async () => {
    const inputs = searchInputs()
    const { result, rerender } = renderUseFilteredModels(inputs)
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))
    const ranked = result.current.filteredModels
    rerender({ ...inputs, searchTerm: "MODEL" })
    expect(result.current.filteredModels).toBe(ranked)
    rerender({ ...inputs, searchTerm: "model-b" })
    expect(result.current.accountSummaryCountsByAccountId.get("account")).toBe(
      1,
    )
    expect(
      result.current.filteredModels.map((item) => item.model.model_name),
    ).toEqual(["model-b"])
  })

  it("restores hidden offers without quoting again and invalidates them on pricing changes", async () => {
    const inputs = searchInputs()
    const { result, rerender } = renderUseFilteredModels(inputs)
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))
    const initial = result.current.baseFilteredModels
    rerender({ ...inputs, searchTerm: "model-a" })
    expect(result.current.filteredModels).toHaveLength(1)
    rerender(inputs)
    expect(atIndex(result.current.baseFilteredModels, 1)).toBe(
      atIndex(initial, 1),
    )
    rerender({ ...inputs, searchTerm: "model-a" })
    const changed = {
      ...inputs,
      priceComparisonWeights: {
        ...inputs.priceComparisonWeights,
        input: 0,
        output: 1,
      },
    }
    rerender({ ...changed, searchTerm: "model-a" })
    rerender(changed)
    expect(
      result.current.filteredModels.map(
        (item) => item.calculatedPrice.quote?.amount,
      ),
    ).toEqual([2, 12])
  })

  it("only evaluates new or changed offers as account catalogs arrive", async () => {
    const quote = vi.spyOn(pricingQuotes, "quoteCanonicalModelPrice")
    try {
      const first = {
        account: createDisplayAccount({
          id: "first",
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://first.example",
        }),
        pricing: createPricingResponse([{ model_ratio: 1 }]),
      }
      const second = {
        account: createDisplayAccount({
          id: "second",
          siteType: SITE_TYPES.NEW_API,
        }),
        pricing: createPricingResponse([{ model_ratio: 2 }]),
      }
      const inputs = {
        selectedSource: createAllAccountsSource(),
        pricingContexts: [first],
        isPriceComparisonActive: true,
      }
      const { result, rerender } = renderUseFilteredModels(inputs)
      await waitFor(() =>
        expect(
          atIndex(result.current.filteredModels, 0).calculatedPrice.quote
            ?.amount,
        ).toBe(2),
      )
      quote.mockClear()
      rerender({ ...inputs, pricingContexts: [first, second] })
      await waitFor(() =>
        expect(
          result.current.filteredModels.map(
            (item) => item.calculatedPrice.quote?.amount,
          ),
        ).toEqual([2, 4]),
      )
      expect(quote).toHaveBeenCalledTimes(1)

      quote.mockClear()
      const updated = {
        ...first,
        account: { ...first.account, baseUrl: "https://updated.example" },
        pricing: createPricingResponse([
          { model_ratio: 3, completion_ratio: 2 },
        ]),
      }
      rerender({ ...inputs, pricingContexts: [updated, second] })
      await waitFor(() =>
        expect(
          result.current.filteredModels.some(
            (item) => item.calculatedPrice.quote?.amount === 6,
          ),
        ).toBe(true),
      )
      const updatedOffer = result.current.filteredModels.find(
        (item) =>
          item.source.kind === "account" && item.source.account.id === "first",
      )!
      expect(updatedOffer.calculatedPrice.quote?.amount).toBe(6)
      expect(
        updatedOffer.calculatedPrice.publishedPricing?.source.url,
      ).toContain("https://updated.example/pricing")
      expect(quote).toHaveBeenCalledTimes(1)

      // Discarded catalogs must not remain retained in the calculator.
      rerender({ ...inputs, pricingContexts: [second] })
      await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
      quote.mockClear()
      rerender({ ...inputs, pricingContexts: [updated, second] })
      await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))
      expect(quote).toHaveBeenCalledTimes(1)

      const converted = {
        ...updated,
        account: { ...updated.account, exchangeRate: 4 },
      }
      const convertedInputs = {
        ...inputs,
        pricingContexts: [converted, second],
        comparisonCurrency: CURRENCIES.CNY,
      }
      const firstAmount = () =>
        result.current.filteredModels.find(
          (item) =>
            item.source.kind === "account" &&
            item.source.account.id === "first",
        )?.calculatedPrice.quote?.amount
      rerender(convertedInputs)
      await waitFor(() => expect(firstAmount()).toBe(24))
      const outputOnly = {
        ...convertedInputs,
        priceComparisonWeights: {
          input: 0,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
        },
      }
      rerender(outputOnly)
      await waitFor(() => expect(firstAmount()).toBe(48))
      rerender({
        ...outputOnly,
        pricingContexts: [
          {
            ...converted,
            pricing: { ...converted.pricing, groupRatios: { default: 2 } },
          },
          second,
        ],
      })
      await waitFor(() => expect(firstAmount()).toBe(96))
    } finally {
      quote.mockRestore()
    }
  })

  it("retains all published length tiers while browsing regardless of reference conditions", async () => {
    const pricingPlan: PricingPlan = {
      rates: {},
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
      issues: [],
      requiresRuleMatch: true,
      rules: [
        {
          id: "short",
          conditions: [
            {
              kind: PRICING_CONDITION_KINDS.RANGE,
              axis: PRICING_RANGE_AXES.INPUT_TOKENS,
              maxExclusive: 200001,
            },
          ],
          rates: {
            input: {
              amount: 2,
              currency: CURRENCIES.USD,
              unit: PRICE_RATE_UNITS.TOKEN,
              per: TOKENS_PER_MILLION,
            },
          },
        },
        {
          id: "long",
          conditions: [
            {
              kind: PRICING_CONDITION_KINDS.RANGE,
              axis: PRICING_RANGE_AXES.INPUT_TOKENS,
              min: 200001,
            },
          ],
          rates: {
            input: {
              amount: 4,
              currency: CURRENCIES.USD,
              unit: PRICE_RATE_UNITS.TOKEN,
              per: TOKENS_PER_MILLION,
            },
          },
        },
      ],
    }
    const props = {
      pricingData: createPricingResponse([
        { model_name: "tiered", pricingPlan },
      ]),
      selectedSource: createAccountSource(createDisplayAccount({})),
      pricingScenario: {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        inputTokens: 32000,
        usage: { input: 1 },
      },
      isPriceComparisonActive: false,
    }
    const { result, rerender } = renderUseFilteredModels(props)
    await waitFor(() =>
      expect(
        result.current.filteredModels[0]?.calculatedPrice.quote,
      ).toBeUndefined(),
    )
    expect(
      atIndex(result.current.filteredModels, 0).calculatedPrice
        .isComparisonActive,
    ).toBe(false)
    expect(
      result.current.filteredModels[0]?.calculatedPrice.publishedPricing
        ?.schedule,
    ).toHaveLength(3)
    rerender({
      ...props,
      pricingScenario: { ...props.pricingScenario, inputTokens: 300000 },
    })
    await waitFor(() =>
      expect(
        result.current.filteredModels[0]?.calculatedPrice.quote,
      ).toBeUndefined(),
    )
  })
  it("reorders token-priced models when the workload weights change", async () => {
    const account = createDisplayAccount({
      id: "weighted-price-account",
      name: "Weighted Price Account",
      balance: { USD: 10, CNY: 70 },
    })
    const pricingData = createPricingResponse([
      {
        model_name: "cheap-input-expensive-cache",
        token_price_usd_per_million: {
          input: 1,
          output: 1,
          cache_read: 10,
          cache_write: 10,
        },
      },
      {
        model_name: "expensive-input-cheap-cache",
        token_price_usd_per_million: {
          input: 2,
          output: 1,
          cache_read: 0.1,
          cache_write: 0.2,
        },
      },
    ])
    const inputOnlyWeights: ModelPriceComparisonWeights = {
      input: 1,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    }
    const cacheHeavyWeights: ModelPriceComparisonWeights = {
      input: 1,
      output: 0,
      cacheRead: 10,
      cacheWrite: 2,
    }

    const { result, rerender } = renderUseFilteredModels({
      pricingData,
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      priceComparisonWeights: inputOnlyWeights,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["cheap-input-expensive-cache", "expensive-input-cheap-cache"])
    })

    rerender({
      pricingData,
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      priceComparisonWeights: cacheHeavyWeights,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["expensive-input-cheap-cache", "cheap-input-expensive-cache"])
    })
  })

  it("places models with missing positively weighted cache prices after comparable models", async () => {
    const account = createDisplayAccount({
      id: "missing-cache-price-account",
      name: "Missing Cache Price Account",
      balance: { USD: 10, CNY: 70 },
    })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        {
          model_name: "missing-cache-price",
          token_price_usd_per_million: { input: 0.1, output: 0.1 },
        },
        {
          model_name: "complete-cache-price",
          token_price_usd_per_million: {
            input: 1,
            output: 1,
            cache_read: 0.1,
            cache_write: 0.2,
          },
        },
      ]),
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      priceComparisonWeights: {
        input: 1,
        output: 1,
        cacheRead: 1,
        cacheWrite: 1,
      },
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["complete-cache-price", "missing-cache-price"])
    })

    expect(
      result.current.filteredModels.map((item) => item.isPriceComparable),
    ).toEqual([true, false])
  })

  it("returns no rows or vendor catalog without pricing and a selected source", async () => {
    const { result } = renderUseFilteredModels()

    await waitFor(() => expect(result.current.filteredModels).toEqual([]))

    expect(result.current.baseFilteredModels).toEqual([])
    expect(result.current.vendorCatalog).toEqual([])
    expect(result.current.unclassifiedVendorCount).toBe(0)
  })

  it("does not reuse single-source pricing for an all-accounts source without contexts", async () => {
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(["gpt-4o-mini"]),
      pricingContexts: [],
      selectedSource: createAllAccountsSource(),
    })

    await waitFor(() => expect(result.current.filteredModels).toEqual([]))

    expect(result.current.vendorCatalog).toEqual([])
    expect(result.current.allVendorsFilteredCount).toBe(0)
  })

  it("preserves profile-backed items when an account filter is active", async () => {
    const profileSource = createProfileSource({
      id: "profile-1",
      name: "Reusable Key",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example.com/v1",
      apiKey: "sk-secret",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(["gpt-4o-mini"]),
      selectedSource: profileSource,
      accountFilterAccountIds: ["account-1"],
    })

    await waitFor(() => expect(result.current).not.toBeNull())

    expect(result.current.filteredModels).toHaveLength(1)
    expect(result.current.filteredModels[0]?.source.kind).toBe("profile")
    expect(result.current.filteredModels[0]).toMatchObject({
      groupContext: {
        accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
        usableGroups: [],
        priceableGroups: [],
      },
      activeGroupContext: {
        activeUsableGroups: [],
        activePriceableGroups: [],
        actionGroups: [],
      },
      effectiveGroup: undefined,
    })
  })

  it("ignores stale account filters outside the all-accounts source", async () => {
    const account = createDisplayAccount({
      id: "account-single",
      name: "Single Account",
      baseUrl: "https://single.example.com",
      userId: "1",
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(["gpt-4o-mini", "claude-3-5-sonnet"]),
      selectedSource: createAccountSource(account),
      accountFilterAccountIds: ["different-account"],
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))

    expect(
      result.current.filteredModels.map((item) => item.model.model_name),
    ).toEqual(["gpt-4o-mini", "claude-3-5-sonnet"])
    expect(result.current.accountSummaryCountsByAccountId.size).toBe(0)
  })

  it("computes vendor counts from the account-filtered model set", async () => {
    const accountA = createDisplayAccount({
      id: "account-a",
      name: "Account A",
      baseUrl: "https://a.example.com",
      userId: "1",
    })
    const accountB = createDisplayAccount({
      id: "account-b",
      name: "Account B",
      baseUrl: "https://b.example.com",
      userId: "2",
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: accountA,
          pricing: createPricingResponse(["gpt-4o-mini", "claude-3-5-sonnet"]),
        },
        {
          account: accountB,
          pricing: createPricingResponse(["gemini-1.5-pro"]),
        },
      ],
      selectedSource: createAllAccountsSource(),
      accountFilterAccountIds: ["account-a"],
    })

    await waitFor(() => expect(result.current).not.toBeNull())

    expect(result.current.filteredModels).toHaveLength(2)
    expect(result.current.allVendorsFilteredCount).toBe(2)
    expect(result.current.vendorCatalog).toEqual([
      {
        kind: "known",
        key: "known:anthropic",
        knownId: "anthropic",
        label: "Anthropic",
        count: 1,
      },
      {
        kind: "known",
        key: "known:openai",
        knownId: "openai",
        label: "OpenAI",
        count: 1,
      },
    ])
  })

  it("keeps rows from every selected account when multiple account filters are active", async () => {
    const accountA = createDisplayAccount({
      id: "account-a",
      name: "Account A",
      baseUrl: "https://a.example.com",
      userId: "1",
    })
    const accountB = createDisplayAccount({
      id: "account-b",
      name: "Account B",
      baseUrl: "https://b.example.com",
      userId: "2",
    })
    const accountC = createDisplayAccount({
      id: "account-c",
      name: "Account C",
      baseUrl: "https://c.example.com",
      userId: "3",
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: accountA,
          pricing: createPricingResponse(["gpt-4o-mini"]),
        },
        {
          account: accountB,
          pricing: createPricingResponse(["claude-3-5-sonnet"]),
        },
        {
          account: accountC,
          pricing: createPricingResponse(["gemini-1.5-pro"]),
        },
      ],
      selectedSource: createAllAccountsSource(),
      accountFilterAccountIds: ["account-a", "account-c"],
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))

    expect(
      result.current.filteredModels.map((item) =>
        item.source.kind === "account" ? item.source.account.id : "profile",
      ),
    ).toEqual(["account-a", "account-c"])
    expect(
      Array.from(result.current.accountSummaryCountsByAccountId.entries()),
    ).toEqual([
      ["account-a", 1],
      ["account-b", 1],
      ["account-c", 1],
    ])
  })

  it("applies single-account group pricing and exposes available account groups", async () => {
    const account = createDisplayAccount({
      id: "account-pricing",
      balance: { USD: 10, CNY: 70 },
    })

    const source = createAccountSource(account)

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "gpt-4o-mini",
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: ["vip"],
          },
          {
            model_name: "claude-3-5-sonnet",
            model_ratio: 2,
            completion_ratio: 1,
            enable_groups: ["default"],
          },
        ],
        {
          groupRatios: { vip: 2, "": 5 },
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["vip"],
          },
        },
      ),
      selectedSource: source,
      selectedGroups: ["vip"],
    })

    await waitFor(() => expect(result.current.availableGroups).toEqual(["vip"]))

    expect(result.current.baseFilteredModels).toHaveLength(1)
    expect(result.current.filteredModels).toHaveLength(1)
    const pricedSource = result.current.filteredModels[0]?.source
    expect(pricedSource?.kind).toBe("account")
    if (!pricedSource || pricedSource.kind !== "account") {
      throw new Error("Expected an account-backed filtered model")
    }
    expect(pricedSource.account.id).toBe("account-pricing")
    expect(result.current.filteredModels[0]?.calculatedPrice).toMatchObject({
      kind: "token",
      usdPerMillionTokens: { input: 4, output: 4 },
    })
  })

  it("searches model descriptions before applying vendor filters", async () => {
    const account = createDisplayAccount({
      id: "account-search",
      balance: { USD: 5, CNY: 35 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        {
          model_name: "claude-3-5-sonnet",
          model_description: "Batch summarizer",
          enable_groups: ["default"],
        },
        {
          model_name: "gemini-1.5-pro",
          model_description: "Batch multimodal pipeline",
          enable_groups: ["default"],
        },
        {
          model_name: "gpt-4o-mini",
          enable_groups: ["default"],
        },
      ]),
      selectedSource: createAccountSource(account),
      selectedGroups: [],
      searchTerm: "batch",
      selectedProvider: "known:anthropic",
    })

    await waitFor(() =>
      expect(result.current.baseFilteredModels).toHaveLength(2),
    )

    expect(
      result.current.baseFilteredModels.map((item) => item.model.model_name),
    ).toEqual(["claude-3-5-sonnet", "gemini-1.5-pro"])
    expect(
      result.current.filteredModels.map((item) => item.model.model_name),
    ).toEqual(["claude-3-5-sonnet"])
    expect(result.current.vendorCatalog).toEqual([
      expect.objectContaining({ key: "known:anthropic", count: 1 }),
      expect.objectContaining({ key: "known:google", count: 1 }),
    ])
  })

  it("searches the provider-neutral display name shown in model rows", async () => {
    const account = createDisplayAccount({
      id: "account-provider-display-name",
      siteType: SITE_TYPES.OPENROUTER,
    })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "example/catalog-alpha",
            display_name: "Visible Catalog Alpha",
            enable_groups: [],
          },
          {
            model_name: "example/catalog-beta",
            display_name: "Visible Catalog Beta",
            enable_groups: [],
          },
        ],
        {
          groupRatios: {},
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: [],
          },
          model_list_source: {
            kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
            provider: SITE_TYPES.OPENROUTER,
            supportsPricing: true,
          },
        },
      ),
      selectedSource: createAccountSource(account),
      searchTerm: "catalog alpha",
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    expect(result.current.filteredModels[0]?.model.model_name).toBe(
      "example/catalog-alpha",
    )
  })

  it("estimates filtered models and counts from pending filters", async () => {
    const account = createDisplayAccount({
      id: "account-pending-filter-estimate",
      balance: { USD: 5, CNY: 35 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        {
          model_name: "gpt-4o-mini",
          model_description: "Fast OpenAI model",
          enable_groups: ["default"],
        },
        {
          model_name: "claude-3-5-sonnet",
          model_description: "Batch reasoning model",
          enable_groups: ["default"],
        },
        {
          model_name: "gemini-1.5-pro",
          model_description: "Batch multimodal model",
          enable_groups: ["default"],
        },
      ]),
      selectedSource: createAccountSource(account),
      selectedProvider: "known:anthropic",
    })

    await waitFor(() =>
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["claude-3-5-sonnet"]),
    )

    expect(
      result.current
        .getFilteredModels({ searchTerm: "batch" })
        .map((item) => item.model.model_name),
    ).toEqual(["claude-3-5-sonnet"])
    expect(result.current.getFilteredResultCount({ searchTerm: "batch" })).toBe(
      1,
    )
  })

  it("keeps pending-filter estimates scoped to unclassified rows", async () => {
    const account = createDisplayAccount({
      id: "account-unclassified-estimate",
    })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        {
          model_name: "gpt-4o-mini",
          model_description: "Batch known model",
        },
        {
          model_name: "unclassified-batch-model",
          model_description: "Batch unresolved model",
        },
        {
          model_name: "other-unclassified-model",
          model_description: "Other unresolved model",
        },
      ]),
      selectedSource: createAccountSource(account),
      selectedProvider: MODEL_VENDOR_FILTER_VALUES.Unclassified,
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))

    expect(
      result.current
        .getFilteredModels({ searchTerm: "batch" })
        .map((item) => item.model.model_name),
    ).toEqual(["unclassified-batch-model"])
    expect(result.current.getFilteredResultCount({ searchTerm: "batch" })).toBe(
      1,
    )
  })

  it("resolves vendors for direct-pricing rows and preserves row alignment", async () => {
    const account = createDisplayAccount({ id: "account-direct-vendors" })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        {
          model_name: "example-direct-a",
          vendorEvidence: {
            kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
            name: "Example Lab",
          },
        },
        { model_name: "unclassified-direct" },
        {
          model_name: "example-direct-b",
          vendorEvidence: {
            kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
            name: "Other Lab",
          },
        },
      ]),
      selectedSource: createAccountSource(account),
    })

    await waitFor(() =>
      expect(result.current.baseFilteredModels).toHaveLength(3),
    )

    expect(
      result.current.baseFilteredModels.map((item) => [
        item.model.model_name,
        item.resolvedVendor.state === "resolved"
          ? item.resolvedVendor.label
          : "Unknown",
      ]),
    ).toEqual([
      ["example-direct-a", "Example Lab"],
      ["unclassified-direct", "Unknown"],
      ["example-direct-b", "Other Lab"],
    ])
  })

  it("classifies reported fallback model ids and filters them by the aligned vendor", async () => {
    const account = createDisplayAccount({ id: "account-curated-vendors" })
    const pricingData = createPricingResponse([
      "codex-auto-review",
      "LongCat-Flash-Lite",
      "alibaba/qwen3.5-flash",
    ])
    const selectedSource = createAccountSource(account)
    const { result, rerender } = renderUseFilteredModels({
      pricingData,
      selectedSource,
      modelMetadata: [],
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(3))

    for (const [modelId, key, label] of [
      ["codex-auto-review", "known:openai", "OpenAI"],
      ["LongCat-Flash-Lite", "known:meituan", "Meituan"],
      ["alibaba/qwen3.5-flash", "known:alibaba", "Alibaba"],
    ] as const) {
      expect(
        result.current.baseFilteredModels.find(
          (item) => item.model.model_name === modelId,
        )?.resolvedVendor,
      ).toMatchObject({ state: "resolved", key, label })
      expect(result.current.vendorCatalog).toContainEqual(
        expect.objectContaining({ key, label, count: 1 }),
      )
    }
    expect(result.current.vendorCatalog).toHaveLength(3)

    rerender({
      pricingData,
      selectedSource,
      selectedProvider: "known:meituan",
      modelMetadata: [],
    })

    expect(result.current.effectiveSelectedVendor).toBe("known:meituan")
    expect(result.current.filteredModels).toHaveLength(1)
    expect(result.current.filteredModels[0]?.model.model_name).toBe(
      "LongCat-Flash-Lite",
    )
  })

  it("resolves vendors for catalog-only rows without requiring pricing", async () => {
    const account = createDisplayAccount({ id: "account-catalog-vendors" })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "example-catalog-model",
            vendorEvidence: {
              kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
              name: "Catalog Lab",
            },
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.NONE,
              precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
              unavailable_reason:
                MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
            },
          },
        ],
        {
          model_list_source: {
            kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
            supportsPricing: false,
          },
        },
      ),
      selectedSource: createAccountSource(account),
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    expect(result.current.filteredModels[0]?.resolvedVendor).toMatchObject({
      state: "resolved",
      kind: "custom",
      label: "Catalog Lab",
    })
  })

  it("keeps publisher evidence authoritative when metadata arrives later", async () => {
    const account = createDisplayAccount({ id: "account-publisher-vendor" })
    const pricingData = createPricingResponse([
      {
        model_name: "example-late-metadata",
        vendorEvidence: {
          kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
          name: "Publisher Lab",
        },
      },
    ])
    const { result, rerender } = renderUseFilteredModels({
      pricingData,
      selectedSource: createAccountSource(account),
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
    rerender({
      pricingData,
      selectedSource: createAccountSource(account),
      modelMetadata: [
        {
          id: "openai/example-late-metadata",
          name: "Example Late Metadata",
          provider_id: "openai",
        },
      ],
    })

    expect(result.current.filteredModels[0]?.resolvedVendor).toMatchObject({
      state: "resolved",
      kind: "custom",
      label: "Publisher Lab",
      source: "publisher-evidence",
    })
  })

  it("derives a counted catalog after account, group, search, capability, and billing filters", async () => {
    const accountA = createDisplayAccount({ id: "vendor-filter-account-a" })
    const accountB = createDisplayAccount({ id: "vendor-filter-account-b" })
    const publisher = (name: string) => ({
      kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
      name,
    })
    const metadata = (
      id: string,
      providerId: string,
      reasoning: boolean,
    ): ModelMetadata => ({
      id: `${providerId}/${id}`,
      name: id,
      provider_id: providerId,
      capabilities: { reasoning },
    })
    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: accountA,
          pricing: createPricingResponse(
            [
              {
                model_name: "account-a-model",
                vendorEvidence: publisher("Account A Lab"),
                enable_groups: ["vip"],
              },
            ],
            {
              groupRatios: { vip: 1 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
            },
          ),
        },
        {
          account: accountB,
          pricing: createPricingResponse(
            [
              {
                model_name: "wrong-group-model",
                model_description: "target",
                vendorEvidence: publisher("Wrong Group Lab"),
                enable_groups: ["default"],
              },
              {
                model_name: "wrong-search-model",
                model_description: "other",
                vendorEvidence: publisher("Wrong Search Lab"),
                enable_groups: ["vip"],
              },
              {
                model_name: "wrong-capability-model",
                model_description: "target",
                vendorEvidence: publisher("Wrong Capability Lab"),
                enable_groups: ["vip"],
              },
              {
                model_name: "wrong-billing-model",
                model_description: "target",
                vendorEvidence: publisher("Wrong Billing Lab"),
                enable_groups: ["vip"],
                quota_type: 0,
              },
              {
                model_name: "selected-model",
                model_description: "target",
                vendorEvidence: publisher("Selected Lab"),
                enable_groups: ["vip"],
                quota_type: 1,
              },
            ],
            {
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["default", "vip"],
              },
              groupRatios: { default: 1, vip: 1 },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      accountFilterAccountIds: [accountB.id],
      selectedGroups: ["vip"],
      searchTerm: "target",
      selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.REASONING],
      selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
      modelMetadata: [
        metadata("wrong-capability-model", "example-capability", false),
        metadata("wrong-billing-model", "example-billing", true),
        metadata("selected-model", "example-selected", true),
      ],
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    expect(result.current.vendorCatalog).toEqual([
      expect.objectContaining({
        key: "custom:selected%20lab",
        label: "Selected Lab",
        count: 1,
      }),
    ])
    expect(result.current.allVendorsFilteredCount).toBe(1)
  })

  it("clamps a missing stored vendor for the same render while leaving storage repair to the caller", async () => {
    const account = createDisplayAccount({ id: "account-stale-vendor" })
    const pricingData = createPricingResponse([
      "gpt-4o-mini",
      "claude-3-5-sonnet",
    ])
    const { result, rerender } = renderUseFilteredModels({
      pricingData,
      selectedSource: createAccountSource(account),
      selectedProvider: "known:openai",
    })

    await waitFor(() =>
      expect(result.current.filteredModels[0]?.model.model_name).toBe(
        "gpt-4o-mini",
      ),
    )
    rerender({
      pricingData,
      selectedSource: createAccountSource(account),
      selectedProvider: "known:openai",
      searchTerm: "claude",
    })

    expect(result.current.effectiveSelectedVendor).toBe(
      MODEL_VENDOR_FILTER_VALUES.All,
    )
    expect(result.current.shouldRepairSelectedVendor).toBe(true)
    expect(
      result.current.filteredModels.map((item) => item.model.model_name),
    ).toEqual(["claude-3-5-sonnet"])
  })

  it("counts unclassified rows from the same base-filtered model set", async () => {
    const account = createDisplayAccount({ id: "account-unclassified-count" })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        "gpt-4o-mini",
        "unclassified-model",
        "another-unclassified-model",
      ]),
      selectedSource: createAccountSource(account),
      searchTerm: "unclassified",
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))

    expect(result.current.unclassifiedVendorCount).toBe(2)
    expect(result.current.allVendorsFilteredCount).toBe(2)
    expect(result.current.vendorCatalog).toEqual([])
  })

  it("filters the model list to unresolved vendor rows", async () => {
    const account = createDisplayAccount({ id: "account-unclassified-filter" })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(["gpt-4o-mini", "unclassified-model"]),
      selectedSource: createAccountSource(account),
      selectedProvider: MODEL_VENDOR_FILTER_VALUES.Unclassified,
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    expect(result.current.effectiveSelectedVendor).toBe(
      MODEL_VENDOR_FILTER_VALUES.Unclassified,
    )
    expect(result.current.filteredModels[0]?.model.model_name).toBe(
      "unclassified-model",
    )
  })

  it("clamps an unclassified selection when base filters remove every unresolved row", async () => {
    const account = createDisplayAccount({ id: "account-unclassified-stale" })
    const pricingData = createPricingResponse([
      "gpt-4o-mini",
      "unclassified-model",
    ])
    const { result, rerender } = renderUseFilteredModels({
      pricingData,
      selectedSource: createAccountSource(account),
      selectedProvider: MODEL_VENDOR_FILTER_VALUES.Unclassified,
    })

    await waitFor(() =>
      expect(result.current.effectiveSelectedVendor).toBe(
        MODEL_VENDOR_FILTER_VALUES.Unclassified,
      ),
    )
    rerender({
      pricingData,
      selectedSource: createAccountSource(account),
      selectedProvider: MODEL_VENDOR_FILTER_VALUES.Unclassified,
      searchTerm: "gpt",
    })

    expect(result.current.effectiveSelectedVendor).toBe(
      MODEL_VENDOR_FILTER_VALUES.All,
    )
    expect(result.current.shouldRepairSelectedVendor).toBe(true)
    expect(result.current.unclassifiedVendorCount).toBe(0)
    expect(result.current.filteredModels[0]?.model.model_name).toBe(
      "gpt-4o-mini",
    )
  })

  it("excludes unknown vendors and sorts counted catalog entries by count then key", async () => {
    const account = createDisplayAccount({ id: "account-vendor-order" })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        "gpt-4o-mini",
        "claude-3-5-sonnet",
        "gpt-4.1-mini",
        "unclassified-model",
      ]),
      selectedSource: createAccountSource(account),
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(4))

    expect(
      result.current.vendorCatalog.map(({ key, count }) => ({ key, count })),
    ).toEqual([
      { key: "known:openai", count: 2 },
      { key: "known:anthropic", count: 1 },
    ])
  })

  it("filters models by explicit metadata capabilities and modalities", async () => {
    const account = createDisplayAccount({
      id: "account-model-capability-filter",
      balance: { USD: 5, CNY: 35 },
    })
    const modelMetadata: ModelMetadata[] = [
      {
        id: "openai/gpt-4o",
        name: "GPT-4o",
        provider_id: "openai",
        capabilities: {
          reasoning: false,
          toolCall: true,
        },
        modalities: {
          input: ["text", "image"],
          output: ["text"],
        },
      },
      {
        id: "deepseek/deepseek-reasoner",
        name: "DeepSeek Reasoner",
        provider_id: "deepseek",
        capabilities: {
          reasoning: true,
          toolCall: false,
        },
        modalities: {
          input: ["text"],
          output: ["text"],
        },
      },
      {
        id: "openai/gpt-image-1",
        name: "GPT Image 1",
        provider_id: "openai",
        modalities: {
          input: ["text"],
          output: ["image"],
        },
      },
      {
        id: "example/media-model",
        name: "Media Model",
        provider_id: "example",
        modalities: {
          input: ["text", "audio", "video"],
          output: ["text", "audio", "video"],
        },
      },
    ]

    const { result, rerender } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        "gpt-4o",
        "gpt-image-1",
        "deepseek-reasoner",
        "media-model",
        "unknown-audio-model",
      ]),
      selectedSource: createAccountSource(account),
      modelMetadata,
      selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT],
    })

    await waitFor(() =>
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["gpt-4o"]),
    )

    rerender({
      pricingData: createPricingResponse([
        "gpt-4o",
        "gpt-image-1",
        "deepseek-reasoner",
        "media-model",
        "unknown-audio-model",
      ]),
      selectedSource: createAccountSource(account),
      modelMetadata,
      selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.REASONING],
    })

    expect(
      result.current.filteredModels.map((item) => item.model.model_name),
    ).toEqual(["deepseek-reasoner"])
    expect(
      result.current
        .getFilteredModels({
          selectedModelCapabilities: [
            MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT,
            MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL,
          ],
        })
        .map((item) => item.model.model_name),
    ).toEqual(["gpt-4o"])
    expect(
      result.current
        .getFilteredModels({
          selectedModelCapabilities: [
            MODEL_CAPABILITY_FILTER_VALUES.IMAGE_OUTPUT,
          ],
        })
        .map((item) => item.model.model_name),
    ).toEqual(["gpt-image-1"])
    expect(
      result.current
        .getFilteredModels({
          selectedModelCapabilities: [
            MODEL_CAPABILITY_FILTER_VALUES.AUDIO_OUTPUT,
            MODEL_CAPABILITY_FILTER_VALUES.VIDEO_INPUT,
          ],
        })
        .map((item) => item.model.model_name),
    ).toEqual(["media-model"])
  })

  it("skips ambiguous bare aliases while preserving exact provider identities", async () => {
    const metadata: ModelMetadata[] = [
      {
        id: "provider-a/shared-model",
        name: "Shared Model A",
        provider_id: "provider-a",
        capabilities: { toolCall: true },
      },
      {
        id: "provider-b/shared-model",
        name: "Shared Model B",
        provider_id: "provider-b",
        capabilities: { toolCall: false },
      },
    ]
    const account = createDisplayAccount({
      id: "account-ambiguous-model-metadata",
      balance: { USD: 5, CNY: 35 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        "shared-model",
        "provider-a/shared-model",
      ]),
      selectedSource: createAccountSource(account),
      modelMetadata: metadata,
      selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL],
    })

    await waitFor(() =>
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["provider-a/shared-model"]),
    )
  })

  it("matches every model when no capability filters are selected", () => {
    expect(
      matchesModelCapabilityFilters({
        metadata: undefined,
        filters: [],
      }),
    ).toBe(true)
  })

  it("returns no capability badges when metadata is missing", () => {
    expect(getModelCapabilityBadges()).toEqual([])
  })

  it("reports capability metadata coverage before applying capability filters", async () => {
    const account = createDisplayAccount({
      id: "account-model-capability-coverage",
      balance: { USD: 5, CNY: 35 },
    })
    const modelMetadata: ModelMetadata[] = [
      {
        id: "openai/gpt-4o",
        name: "GPT-4o",
        provider_id: "openai",
        modalities: {
          input: ["text", "image"],
          output: ["text"],
        },
      },
      {
        id: "anthropic/claude-sonnet-4-5",
        name: "Claude Sonnet 4.5",
        provider_id: "anthropic",
        capabilities: {
          reasoning: true,
        },
        modalities: {
          input: ["text"],
          output: ["text"],
        },
      },
    ]

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        "gpt-4o",
        "claude-4.5-sonnet-20250929",
        "unknown-custom-model",
      ]),
      selectedSource: createAccountSource(account),
      modelMetadata,
      selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT],
    })

    await waitFor(() =>
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["gpt-4o"]),
    )

    expect(result.current.modelCapabilityMetadataCoverage).toEqual({
      matched: 2,
      total: 3,
      unmatched: 1,
    })
    expect(
      result.current
        .getFilteredModels({
          selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.REASONING],
        })
        .map((item) => item.model.model_name),
    ).toEqual(["claude-4.5-sonnet-20250929"])
  })

  it("does not apply capability filters when capability metadata is unavailable", async () => {
    const account = createDisplayAccount({
      id: "account-missing-model-capability-metadata",
      balance: { USD: 5, CNY: 35 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        "gpt-4o",
        "deepseek-reasoner",
        "unknown-audio-model",
      ]),
      selectedSource: createAccountSource(account),
      modelMetadata: [],
      selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT],
    })

    await waitFor(() =>
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["gpt-4o", "deepseek-reasoner", "unknown-audio-model"]),
    )
    expect(result.current.supportsModelCapabilityFilter).toBe(false)
  })

  it("skips malformed account pricing payloads while keeping valid account models and groups", async () => {
    const accountA = createDisplayAccount({
      id: "account-valid",
      name: "Valid Account",
      balance: { USD: 2, CNY: 14 },
    })
    const accountB = createDisplayAccount({
      id: "account-invalid",
      name: "Invalid Account",
      balance: { USD: 0, CNY: 0 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: accountA,
          pricing: createPricingResponse([
            {
              model_name: "gemini-1.5-pro",
              enable_groups: ["default"],
            },
          ]),
        },
        {
          account: accountB,
          pricing: {
            data: null,
            success: true,
            groupAccess: {
              kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
              usableGroups: [],
            },
          } as any,
        },
      ],
      selectedSource: createAllAccountsSource(),
      selectedGroups: [],
      selectedProvider: "known:google",
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["gemini-1.5-pro"])
    })

    expect(result.current.availableGroups).toEqual([])
    expect(result.current.availableAccountGroupsByAccountId).toEqual({
      "account-valid": ["default"],
    })
    const filteredSource = result.current.filteredModels[0]?.source
    expect(filteredSource?.kind).toBe("account")
    if (!filteredSource || filteredSource.kind !== "account") {
      throw new Error("Expected a valid account-backed filtered model")
    }
    expect(filteredSource.account.id).toBe("account-valid")
    expect(result.current.vendorCatalog).toEqual([
      expect.objectContaining({ key: "known:google", count: 1 }),
    ])
  })

  it("keeps authoritative known-empty single-account rows unavailable", async () => {
    const account = createDisplayAccount({
      id: "account-missing-group-ratio",
      balance: { USD: 0, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "ungrouped-model",
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: [],
          },
        ],
        {
          groupRatios: {},
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: [],
          },
        },
      ),
      selectedSource: createAccountSource(account),
      comparisonCurrency: CURRENCIES.CNY,
    })

    await waitFor(() => {
      expect(result.current.availableGroups).toEqual([])
    })

    expect(result.current.filteredModels).toHaveLength(1)
    expect(result.current.filteredModels[0]).toMatchObject({
      calculatedPrice: {
        kind: "unavailable",
        reason: MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP,
      },
      groupContext: {
        accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
        usableGroups: [],
        priceableGroups: [],
      },
      activeGroupContext: {
        activeUsableGroups: [],
        activePriceableGroups: [],
        actionGroups: [],
      },
    })
    expect(result.current.baseFilteredModels).toHaveLength(1)
  })

  it("keeps authoritative known-empty all-account rows unavailable", async () => {
    const account = createDisplayAccount({
      id: "account-missing-all-groups",
      balance: { USD: 0, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account,
          pricing: createPricingResponse(
            [
              {
                model_name: "ungrouped-model",
                model_ratio: 1,
                completion_ratio: 1,
                enable_groups: [],
              },
            ],
            {
              groupRatios: {},
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: [],
              },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      comparisonCurrency: CURRENCIES.CNY,
    })

    await waitFor(() => {
      expect(result.current.filteredModels).toHaveLength(1)
    })

    expect(result.current.filteredModels[0]).toMatchObject({
      calculatedPrice: {
        kind: "unavailable",
        reason: MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP,
      },
      effectiveGroup: undefined,
      groupContext: {
        accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
        usableGroups: [],
      },
    })
  })

  it("keeps account contexts usable when all-accounts pricing metadata omits group ratios", async () => {
    const account = createDisplayAccount({
      id: "account-context-missing-group-ratio",
      balance: { USD: 0, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account,
          pricing: createPricingResponse(
            [
              {
                model_name: "context-model",
                model_ratio: 1,
                completion_ratio: 1,
                enable_groups: ["default"],
              },
            ],
            {
              groupRatios: undefined as any,
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      comparisonCurrency: CURRENCIES.CNY,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["context-model"])
    })

    expect(result.current.availableGroups).toEqual([])
    expect(result.current.availableAccountGroupsByAccountId).toEqual({
      "account-context-missing-group-ratio": ["default"],
    })
    expect(result.current.availableAccountGroupOptionsByAccountId).toEqual({
      "account-context-missing-group-ratio": [{ name: "default" }],
    })
  })

  it("keeps single-account AIHubMix catalog fallback rows visible without groups", async () => {
    const account = createDisplayAccount({
      id: "account-aihubmix-single",
      name: "AIHubMix",
      siteType: SITE_TYPES.AIHUBMIX,
      baseUrl: "https://aihubmix.com",
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "gpt-4o-mini",
            enable_groups: [],
          },
        ],
        {
          model_list_source: buildAIHubMixModelListSource(
            MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
          ),
        },
      ),
      selectedSource: createAccountSource(account),
      selectedGroups: [],
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["gpt-4o-mini"])
    })

    expect(result.current.filteredModels[0]?.effectiveGroup).toBeUndefined()
  })

  it("keeps single-account AIHubMix user-scoped rows visible without groups", async () => {
    const account = createDisplayAccount({
      id: "account-aihubmix-user-scoped",
      name: "AIHubMix",
      siteType: SITE_TYPES.AIHUBMIX,
      baseUrl: "https://aihubmix.com",
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "gpt-4o-mini",
            enable_groups: [],
          },
          {
            model_name: "claude-3-5-sonnet",
            enable_groups: [],
          },
        ],
        {
          model_list_source: buildAIHubMixModelListSource(
            MODEL_LIST_SOURCE_KINDS.USER_SCOPED,
          ),
        },
      ),
      selectedSource: createAccountSource(account),
      selectedGroups: ["default"],
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["gpt-4o-mini", "claude-3-5-sonnet"])
    })

    expect(result.current.availableGroups).toEqual([])
    expect(result.current.filteredModels[0]?.source.capabilities).toMatchObject(
      {
        supportsPricing: true,
        supportsGroupFiltering: false,
        supportsTokenCompatibility: false,
        supportsCredentialVerification: false,
        supportsBatchCredentialVerification: false,
        supportsCliVerification: false,
      },
    )
    expect(result.current.filteredModels[0]?.effectiveGroup).toBeUndefined()
    expect(result.current.filteredModels[0]?.groupContext.accessState).toBe(
      MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
    )
    expect(result.current.filteredModels[0]?.activeGroupContext).toEqual({
      activeUsableGroups: [],
      activePriceableGroups: [],
      actionGroups: [],
    })
  })

  it("downgrades only AIHubMix catalog fallback rows in all-accounts mode", async () => {
    const aihubmixAccount = createDisplayAccount({
      id: "account-aihubmix",
      name: "AIHubMix",
      siteType: SITE_TYPES.AIHUBMIX,
      baseUrl: "https://aihubmix.com",
    })
    const normalAccount = createDisplayAccount({
      id: "account-normal",
      name: "Normal Account",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://normal.example.com",
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: aihubmixAccount,
          pricing: createPricingResponse(
            [
              {
                model_name: "gpt-4o-mini",
                enable_groups: [],
              },
            ],
            {
              model_list_source: buildAIHubMixModelListSource(
                MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
              ),
            },
          ),
        },
        {
          account: normalAccount,
          pricing: createPricingResponse(["claude-3-5-sonnet"]),
        },
      ],
      selectedSource: createAllAccountsSource(),
    })

    await waitFor(() => {
      expect(result.current.filteredModels).toHaveLength(2)
    })

    const aihubmixRow = result.current.filteredModels.find(
      (item) =>
        item.source.kind === "account" &&
        item.source.account.id === aihubmixAccount.id,
    )
    const normalRow = result.current.filteredModels.find(
      (item) =>
        item.source.kind === "account" &&
        item.source.account.id === normalAccount.id,
    )

    expect(aihubmixRow?.source.capabilities).toMatchObject({
      supportsPricing: true,
      supportsGroupFiltering: false,
      supportsAccountSummary: false,
      supportsTokenCompatibility: false,
      supportsCredentialVerification: false,
      supportsBatchCredentialVerification: false,
      supportsCliVerification: false,
    })
    expect(normalRow?.source.capabilities).toMatchObject({
      supportsPricing: true,
      supportsGroupFiltering: true,
      supportsTokenCompatibility: true,
    })
    expect(
      Array.from(result.current.accountSummaryCountsByAccountId.entries()),
    ).toEqual([[normalAccount.id, 1]])
  })

  it("applies billing filters to AIHubMix catalog fallback rows with pricing metadata", async () => {
    const aihubmixAccount = createDisplayAccount({
      id: "account-aihubmix",
      name: "AIHubMix",
      siteType: SITE_TYPES.AIHUBMIX,
      baseUrl: "https://aihubmix.com",
    })
    const normalAccount = createDisplayAccount({
      id: "account-normal",
      name: "Normal Account",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://normal.example.com",
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: aihubmixAccount,
          pricing: createPricingResponse(
            [
              {
                model_name: "catalog-token-metadata",
                quota_type: 0,
                enable_groups: [],
              },
            ],
            {
              model_list_source: buildAIHubMixModelListSource(
                MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
              ),
            },
          ),
        },
        {
          account: normalAccount,
          pricing: createPricingResponse([
            {
              model_name: "normal-per-call",
              quota_type: 1,
              model_price: 0.25,
              enable_groups: ["default"],
            },
          ]),
        },
      ],
      selectedSource: createAllAccountsSource(),
      selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["normal-per-call"])
    })
  })

  it("includes AIHubMix catalog fallback rows in price-derived sorting", async () => {
    const expensiveAccount = createDisplayAccount({
      id: "account-expensive",
      name: "Expensive Account",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://expensive.example.com",
    })
    const aihubmixAccount = createDisplayAccount({
      id: "account-aihubmix",
      name: "AIHubMix",
      siteType: SITE_TYPES.AIHUBMIX,
      baseUrl: "https://aihubmix.com",
    })
    const cheapAccount = createDisplayAccount({
      id: "account-cheap",
      name: "Cheap Account",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://cheap.example.com",
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: expensiveAccount,
          pricing: createPricingResponse([
            {
              model_name: "expensive-token",
              quota_type: 0,
              model_ratio: 3,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
          ]),
        },
        {
          account: aihubmixAccount,
          pricing: createPricingResponse(
            [
              {
                model_name: "catalog-priced-token",
                quota_type: 0,
                model_ratio: 2,
                completion_ratio: 1,
                enable_groups: [],
              },
            ],
            {
              model_list_source: buildAIHubMixModelListSource(
                MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
              ),
            },
          ),
        },
        {
          account: cheapAccount,
          pricing: createPricingResponse([
            {
              model_name: "cheap-token",
              quota_type: 0,
              model_ratio: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
          ]),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["cheap-token", "catalog-priced-token", "expensive-token"])
    })
  })

  it("keeps duplicate single-account rows in their original order when every sort key ties", async () => {
    const account = createDisplayAccount({
      id: "account-duplicate-order",
      name: "Duplicate Order Account",
      balance: { USD: 10, CNY: 70 },
    })

    const sourceWithoutGroupFiltering = {
      ...createAccountSource(account),
      capabilities: {
        ...createAccountSource(account).capabilities,
        supportsGroupFiltering: undefined,
      },
    } as any

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "duplicate-model",
            model_description: "first duplicate",
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: ["default"],
          },
          {
            model_name: "duplicate-model",
            model_description: "second duplicate",
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: ["default"],
          },
        ],
        {
          groupRatios: undefined as any,
        },
      ),
      selectedSource: sourceWithoutGroupFiltering,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map(
          (item) => item.model.model_description,
        ),
      ).toEqual(["first duplicate", "second duplicate"])
    })

    expect(
      result.current.filteredModels.every(
        (item) => item.effectiveGroup === undefined,
      ),
    ).toBe(true)
  })

  it("keeps unpriced rows in place while sorting priced rows around them", async () => {
    const account = createDisplayAccount({
      id: "account-mixed-priced",
      name: "Mixed Priced Account",
      siteType: SITE_TYPES.AIHUBMIX,
      baseUrl: "https://aihubmix.com",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "priced-expensive",
            quota_type: 0,
            model_ratio: 3,
            completion_ratio: 1,
            enable_groups: ["default"],
          },
          {
            model_name: "unpriced-catalog-row",
            quota_type: 0,
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: [],
          },
          {
            model_name: "priced-cheap",
            quota_type: 0,
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: ["default"],
          },
        ],
        {
          model_list_source: buildAIHubMixModelListSource(
            MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
          ),
        },
      ),
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["priced-cheap", "unpriced-catalog-row", "priced-expensive"])
    })
  })

  it("leaves lowest-price badges unset when all-accounts rows have no comparable per-call prices", async () => {
    const accountA = createDisplayAccount({
      id: "account-unpriced-a",
      name: "Account A",
      balance: { USD: 10, CNY: 70 },
    })
    const accountB = createDisplayAccount({
      id: "account-unpriced-b",
      name: "Account B",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: accountA,
          pricing: createPricingResponse([
            {
              model_name: "per-call-unpriced",
              quota_type: 1,
              model_price: { input: Number.NaN, output: Number.NaN } as any,
              enable_groups: ["default"],
            },
          ]),
        },
        {
          account: accountB,
          pricing: createPricingResponse([
            {
              model_name: "per-call-unpriced",
              quota_type: 1,
              model_price: { input: Number.NaN, output: Number.NaN } as any,
              enable_groups: ["default"],
            },
          ]),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    })

    await waitFor(() => {
      expect(result.current.filteredModels).toHaveLength(2)
    })

    expect(
      result.current.filteredModels.map((item) => item.isLowestPrice),
    ).toEqual([false, false])
  })

  it("uses effective group names as the next tie-breaker when prices tie", async () => {
    const account = createDisplayAccount({
      id: "account-group-tie-breaker",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "shared-model",
            model_description: "beta row",
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: ["beta"],
          },
          {
            model_name: "shared-model",
            model_description: "alpha row",
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: ["alpha"],
          },
        ],
        {
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["alpha", "beta"],
          },
          groupRatios: { alpha: 1, beta: 1 },
        },
      ),
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map(
          (item) => item.model.model_description,
        ),
      ).toEqual(["alpha row", "beta row"])
    })
  })

  it("uses code-point order without marking equal-price groups as optimal", async () => {
    const account = createDisplayAccount({
      id: "account-equal-group-price",
      exchangeRate: 7,
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "shared-model",
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: ["a", "B"],
          },
        ],
        {
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["a", "B"],
          },
          groupRatios: { a: 1, B: 1 },
        },
      ),
      selectedSource: createAccountSource(account),
      comparisonCurrency: CURRENCIES.CNY,
    })

    await waitFor(() => {
      expect(result.current.filteredModels).toHaveLength(1)
    })

    expect(result.current.filteredModels[0]).toMatchObject({
      effectiveGroup: "B",
      hasUniquelyOptimalGroup: false,
    })
  })

  it("falls back to model-name ordering when prices and groups tie", async () => {
    const account = createDisplayAccount({
      id: "account-model-name-tie-breaker",
      balance: { USD: 10, CNY: 70 },
    })

    const sourceWithoutGroupFiltering = {
      ...createAccountSource(account),
      capabilities: {
        ...createAccountSource(account).capabilities,
        supportsGroupFiltering: false,
      },
    } as any

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        {
          model_name: "z-model",
          model_ratio: 1,
          completion_ratio: 1,
          enable_groups: ["default"],
        },
        {
          model_name: "a-model",
          model_ratio: 1,
          completion_ratio: 1,
          enable_groups: ["default"],
        },
      ]),
      selectedSource: sourceWithoutGroupFiltering,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["a-model", "z-model"])
    })
  })

  it("falls back to stable item keys when all-accounts rows share the same source label and price", async () => {
    const accountA = createDisplayAccount({
      id: "account-a",
      name: "Duplicate Name",
      balance: { USD: 10, CNY: 70 },
    })
    const accountB = createDisplayAccount({
      id: "account-b",
      name: "Duplicate Name",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: accountB,
          pricing: createPricingResponse([
            {
              model_name: "shared-model",
              model_ratio: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
          ]),
        },
        {
          account: accountA,
          pricing: createPricingResponse([
            {
              model_name: "shared-model",
              model_ratio: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
          ]),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) =>
          item.source.kind === "account" ? item.source.account.id : "profile",
        ),
      ).toEqual(["account-a", "account-b"])
    })
  })

  it("sorts priced rows ascending and descending within each billing mode", async () => {
    const account = createDisplayAccount({
      id: "account-prices",
      balance: { USD: 10, CNY: 70 },
    })

    const pricingData = createPricingResponse([
      {
        model_name: "gpt-expensive",
        quota_type: 0,
        model_ratio: 3,
        completion_ratio: 1,
        enable_groups: ["default"],
      },
      {
        model_name: "gpt-cheap",
        quota_type: 0,
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: ["default"],
      },
      {
        model_name: "image-cheap",
        quota_type: 1,
        model_price: 0.01,
        enable_groups: ["default"],
      },
      {
        model_name: "image-expensive",
        quota_type: 1,
        model_price: 0.04,
        enable_groups: ["default"],
      },
    ])

    const source = createAccountSource(account)

    const { result, rerender } = renderUseFilteredModels({
      pricingData,
      selectedSource: source,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual([
        "gpt-cheap",
        "gpt-expensive",
        "image-cheap",
        "image-expensive",
      ])
    })

    rerender({
      pricingData,
      selectedSource: source,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_DESC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual([
        "gpt-expensive",
        "gpt-cheap",
        "image-expensive",
        "image-cheap",
      ])
    })
  })

  it("groups same-model rows and puts the cheapest account first in all-accounts mode", async () => {
    const cheaperAccount = createDisplayAccount({
      id: "account-cheaper",
      name: "Cheaper Account",
      balance: { USD: 10, CNY: 65 },
    })
    const expensiveAccount = createDisplayAccount({
      id: "account-expensive",
      name: "Expensive Account",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: expensiveAccount,
          pricing: createPricingResponse([
            {
              model_name: "shared-model",
              quota_type: 0,
              model_ratio: 2,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
            {
              model_name: "other-model",
              quota_type: 0,
              model_ratio: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
          ]),
        },
        {
          account: cheaperAccount,
          pricing: createPricingResponse([
            {
              model_name: "shared-model",
              quota_type: 0,
              model_ratio: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
          ]),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.model.model_name,
          item.source.kind === "account" ? item.source.account.id : "profile",
        ]),
      ).toEqual([
        ["other-model", "account-expensive"],
        ["shared-model", "account-cheaper"],
        ["shared-model", "account-expensive"],
      ])
    })

    expect(
      result.current.filteredModels
        .filter((item) => item.model.model_name === "shared-model")
        .map((item) => item.isLowestPrice),
    ).toEqual([true, false])
  })

  it("groups normalized model aliases and puts the cheapest offer first", async () => {
    const expensiveAccount = createDisplayAccount({
      id: "normalized-expensive",
      name: "Normalized Expensive",
      balance: { USD: 10, CNY: 70 },
    })
    const cheaperAccount = createDisplayAccount({
      id: "normalized-cheaper",
      name: "Normalized Cheaper",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: expensiveAccount,
          pricing: createPricingResponse([
            {
              model_name: "claude-4.5-sonnet",
              quota_type: 0,
              model_ratio: 2,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
          ]),
        },
        {
          account: cheaperAccount,
          pricing: createPricingResponse([
            {
              model_name: "gateway/claude_sonnet_4_5:free",
              quota_type: 0,
              model_ratio: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
          ]),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => ({
          modelName: item.model.model_name,
          isLowestPrice: item.isLowestPrice,
        })),
      ).toEqual([
        {
          modelName: "gateway/claude_sonnet_4_5:free",
          isLowestPrice: true,
        },
        { modelName: "claude-4.5-sonnet", isLowestPrice: false },
      ])
    })
  })

  it("uses the cheapest eligible group per row and updates when account-specific group filters narrow", async () => {
    const multiGroupAccount = createDisplayAccount({
      id: "account-multi-group",
      name: "Multi Group Account",
      balance: { USD: 10, CNY: 70 },
    })
    const defaultOnlyAccount = createDisplayAccount({
      id: "account-default-only",
      name: "Default Only Account",
      balance: { USD: 10, CNY: 70 },
    })

    const pricingContexts = [
      {
        account: multiGroupAccount,
        pricing: createPricingResponse(
          [
            {
              model_name: "shared-model",
              quota_type: 0,
              model_ratio: 1,
              completion_ratio: 1,
              enable_groups: ["default", "vip"],
            },
          ],
          {
            groupAccess: {
              kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
              usableGroups: ["default", "vip"],
            },
            groupRatios: { default: 1, vip: 0.5 },
          },
        ),
      },
      {
        account: defaultOnlyAccount,
        pricing: createPricingResponse(
          [
            {
              model_name: "shared-model",
              quota_type: 0,
              model_ratio: 1,
              completion_ratio: 1,
              enable_groups: ["default"],
            },
          ],
          {
            groupRatios: { default: 0.6 },
          },
        ),
      },
    ]

    const source = createAllAccountsSource()

    const { result, rerender } = renderUseFilteredModels({
      pricingContexts,
      selectedSource: source,
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      allAccountsExcludedGroupsByAccountId: {},
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.effectiveGroup,
          item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
            ? item.calculatedPrice.usdPerMillionTokens.input
            : undefined,
          item.isLowestPrice,
        ]),
      ).toEqual([
        ["account-multi-group", "vip", 1, true],
        ["account-default-only", "default", 1.2, false],
      ])
    })
    expect(result.current.filteredModels[0]).toMatchObject({
      effectiveGroup: "vip",
      hasUniquelyOptimalGroup: true,
    })

    rerender({
      pricingContexts,
      selectedSource: source,
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      allAccountsExcludedGroupsByAccountId: {
        "account-multi-group": ["vip"],
      },
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.effectiveGroup,
          item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
            ? item.calculatedPrice.usdPerMillionTokens.input
            : undefined,
          item.isLowestPrice,
        ]),
      ).toEqual([
        ["account-default-only", "default", 1.2, true],
        ["account-multi-group", "default", 2, false],
      ])
    })
  })

  it("compares AIHubMix direct token prices against ratio-based accounts in all-accounts mode", async () => {
    const ratioAccount = createDisplayAccount({
      id: "account-ratio",
      name: "Ratio Account",
      siteType: SITE_TYPES.NEW_API,
      balance: { USD: 10, CNY: 70 },
    })
    const aihubmixAccount = createDisplayAccount({
      id: "account-aihubmix-direct",
      name: "AIHubMix",
      siteType: SITE_TYPES.AIHUBMIX,
      baseUrl: "https://aihubmix.com",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: ratioAccount,
          pricing: createPricingResponse([
            {
              model_name: "gemini-3.5-flash",
              quota_type: 0,
              model_ratio: 1,
              completion_ratio: 3,
              enable_groups: ["default"],
            },
          ]),
        },
        {
          account: aihubmixAccount,
          pricing: createPricingResponse(
            [
              {
                model_name: "gemini-3.5-flash",
                quota_type: 0,
                model_ratio: 0,
                completion_ratio: 0,
                enable_groups: [],
                token_price_usd_per_million: {
                  input: 1.5,
                  output: 9,
                },
              },
            ],
            {
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: [],
              },
              groupRatios: {},
              model_list_source: buildAIHubMixModelListSource(
                MODEL_LIST_SOURCE_KINDS.USER_SCOPED,
              ),
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.effectiveGroup,
          item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
            ? item.calculatedPrice.usdPerMillionTokens.input
            : undefined,
          item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
            ? item.calculatedPrice.usdPerMillionTokens.output
            : undefined,
          item.isLowestPrice,
        ]),
      ).toEqual([
        ["account-aihubmix-direct", undefined, 1.5, 9, true],
        ["account-ratio", "default", 2, 6, false],
      ])
    })
  })

  it("keeps token sorting primary-only when cache prices differ", async () => {
    const account = createDisplayAccount({
      id: "cache-sort-account",
      name: "Cache Sort Account",
      siteType: SITE_TYPES.NEW_API,
      balance: { USD: 10, CNY: 70 },
    })
    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account,
          pricing: createPricingResponse([
            {
              model_name: "higher-input-cheap-cache",
              model_ratio: 2,
              completion_ratio: 1,
              token_price_ratios_to_input: { cache_read: 0 },
            },
            {
              model_name: "lower-input-expensive-cache",
              model_ratio: 1,
              completion_ratio: 1,
              token_price_ratios_to_input: { cache_read: 10 },
            },
          ]),
        },
      ],
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["lower-input-expensive-cache", "higher-input-cheap-cache"])
    })
  })

  it("filters and compares provider-catalog prices without inflating account summaries", async () => {
    const ordinaryAccount = createDisplayAccount({
      id: "ordinary-comparable",
      name: "Ordinary Account",
      siteType: SITE_TYPES.NEW_API,
      balance: { USD: 10, CNY: 70 },
    })
    const providerAccount = createDisplayAccount({
      id: "provider-comparable",
      name: "Provider Account",
      siteType: SITE_TYPES.OPENROUTER,
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: ordinaryAccount,
          pricing: createPricingResponse([
            {
              model_name: "example/shared-model",
              model_ratio: 1,
              completion_ratio: 2,
              enable_groups: ["default"],
            },
            { model_name: "example/ordinary-only" },
          ]),
        },
        {
          account: providerAccount,
          sourceIdentity: createProviderCatalogModelListSourceIdentity({
            sourceId: "example-provider-public",
            provider: SITE_TYPES.OPENROUTER,
            providerName: "Example Provider",
          }),
          pricing: createPricingResponse(
            [
              {
                model_name: "example/shared-model",
                model_ratio: 0,
                completion_ratio: 1,
                enable_groups: [],
                token_price_usd_per_million: {
                  input: 1,
                  output: 3,
                },
                price_metadata: {
                  source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
                  precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
                },
              },
              { model_name: "example/provider-only", enable_groups: [] },
            ],
            {
              groupRatios: {},
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: [],
              },
              model_list_source: {
                kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
                provider: SITE_TYPES.OPENROUTER,
                supportsRuntimeModelList: false,
                supportsPricing: true,
                actionPolicy: {
                  supportsGroupFiltering: false,
                  supportsAccountSummary: false,
                  supportsTokenCompatibility: false,
                  supportsCredentialVerification: false,
                  supportsBatchCredentialVerification: false,
                  supportsCliVerification: false,
                },
              },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      searchTerm: "shared-model",
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
            ? item.calculatedPrice.usdPerMillionTokens.input
            : undefined,
          item.isLowestPrice,
        ]),
      ).toEqual([
        ["provider-comparable", 1, true],
        ["ordinary-comparable", 2, false],
      ])
    })

    expect(
      Array.from(result.current.accountSummaryCountsByAccountId.entries()),
    ).toEqual([[ordinaryAccount.id, 1]])
    expect(
      result.current.filteredModels.find(
        (item) =>
          item.source.kind === "account" &&
          item.source.account.id === providerAccount.id,
      )?.source.capabilities,
    ).toMatchObject({
      supportsGroupFiltering: false,
      supportsAccountSummary: false,
      supportsTokenCompatibility: false,
      supportsCredentialVerification: false,
      supportsBatchCredentialVerification: false,
      supportsCliVerification: false,
    })
  })

  it("compares complete Sub2API estimates with account prices in all-accounts mode", async () => {
    const sub2apiAccount = createDisplayAccount({
      id: "account-sub2api-estimated",
      name: "Sub2API",
      siteType: SITE_TYPES.SUB2API,
      baseUrl: "https://sub2api.example.invalid",
    })
    const ratioAccount = createDisplayAccount({
      id: "account-ratio",
      name: "Ratio Account",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://ratio.example.invalid",
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: sub2apiAccount,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                quota_type: 0,
                model_ratio: 0,
                completion_ratio: 1,
                enable_groups: ["default"],
                token_price_usd_per_million: {
                  input: 0.5,
                  output: 2,
                },
                price_metadata: {
                  source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
                  precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
                },
              },
            ],
            {
              groupRatios: { default: 1 },
              model_list_source: {
                kind: MODEL_LIST_SOURCE_KINDS.SUB2API_RUNTIME_KEY,
                provider: SITE_TYPES.SUB2API,
                supportsRuntimeModelList: true,
                supportsPricing: true,
              },
            },
          ),
        },
        {
          account: ratioAccount,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                quota_type: 0,
                model_ratio: 1,
                completion_ratio: 3,
                enable_groups: ["default"],
              },
            ],
            {
              groupRatios: { default: 1 },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
            ? item.calculatedPrice.usdPerMillionTokens.input
            : undefined,
          item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
            ? item.calculatedPrice.usdPerMillionTokens.output
            : undefined,
          item.isLowestPrice,
        ]),
      ).toEqual([
        ["account-sub2api-estimated", 0.5, 2, true],
        ["account-ratio", 2, 6, false],
      ])
    })
  })

  it("keeps same-account token sources distinct when they expose the same model", async () => {
    const account = createDisplayAccount({
      id: "account-sub2api-multi-key",
      name: "Sub2API",
      siteType: SITE_TYPES.SUB2API,
      baseUrl: "https://sub2api.example.invalid",
    })
    const defaultTokenSourceIdentity = createLegacyAccountTokenSourceIdentity({
      accountId: account.id,
      tokenId: 11,
      tokenName: "Default key",
    })
    const vipTokenSourceIdentity = createLegacyAccountTokenSourceIdentity({
      accountId: account.id,
      tokenId: 12,
      tokenName: "VIP key",
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account,
          sourceIdentity: defaultTokenSourceIdentity,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                quota_type: 0,
                model_ratio: 0,
                completion_ratio: 1,
                enable_groups: ["default"],
                token_price_usd_per_million: {
                  input: 0.5,
                  output: 1,
                },
                price_metadata: {
                  source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
                  precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
                },
              },
            ],
            {
              groupRatios: { default: 1 },
              model_list_source: {
                kind: MODEL_LIST_SOURCE_KINDS.SUB2API_RUNTIME_KEY,
                provider: SITE_TYPES.SUB2API,
                supportsRuntimeModelList: true,
                supportsPricing: true,
              },
            },
          ),
        },
        {
          account,
          sourceIdentity: vipTokenSourceIdentity,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                quota_type: 0,
                model_ratio: 0,
                completion_ratio: 1,
                enable_groups: ["vip"],
                token_price_usd_per_million: {
                  input: 0.25,
                  output: 0.75,
                },
                price_metadata: {
                  source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
                  precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
                },
              },
            ],
            {
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
              groupRatios: { vip: 0.5 },
              model_list_source: {
                kind: MODEL_LIST_SOURCE_KINDS.SUB2API_RUNTIME_KEY,
                provider: SITE_TYPES.SUB2API,
                supportsRuntimeModelList: true,
                supportsPricing: true,
              },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.sourceIdentity?.id,
          item.sourceIdentity?.kind,
          item.effectiveGroup,
          item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
            ? item.calculatedPrice.usdPerMillionTokens.input
            : undefined,
          item.isLowestPrice,
        ]),
      ).toEqual([
        [
          "account-sub2api-multi-key",
          "account-sub2api-multi-key:token:12",
          MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
          "vip",
          0.25,
          true,
        ],
        [
          "account-sub2api-multi-key",
          "account-sub2api-multi-key:token:11",
          MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
          "default",
          0.5,
          false,
        ],
      ])
    })
  })

  it("treats same-named groups on different accounts as unrelated filters", async () => {
    const accountA = createDisplayAccount({
      id: "account-a",
      name: "Account A",
      balance: { USD: 10, CNY: 70 },
    })
    const accountB = createDisplayAccount({
      id: "account-b",
      name: "Account B",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: accountA,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                model_ratio: 1,
                completion_ratio: 1,
                enable_groups: ["vip"],
              },
            ],
            {
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
              groupRatios: { vip: 0.5 },
            },
          ),
        },
        {
          account: accountB,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                model_ratio: 1,
                completion_ratio: 1,
                enable_groups: ["vip"],
              },
            ],
            {
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
              groupRatios: { vip: 0.8 },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      allAccountsExcludedGroupsByAccountId: {
        "account-a": ["vip"],
      },
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.effectiveGroup,
        ]),
      ).toEqual([["account-b", "vip"]])
    })

    expect(result.current.availableAccountGroupsByAccountId).toEqual({
      "account-a": ["vip"],
      "account-b": ["vip"],
    })
    expect(result.current.availableAccountGroupOptionsByAccountId).toEqual({
      "account-a": [{ name: "vip", ratio: 0.5 }],
      "account-b": [{ name: "vip", ratio: 0.8 }],
    })
  })

  it("keeps token-scoped group candidates separate under the same account", async () => {
    const account = createDisplayAccount({
      id: "account-sub2api-token-groups",
      name: "Sub2API",
      siteType: SITE_TYPES.SUB2API,
      baseUrl: "https://sub2api.example.invalid",
    })

    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account,
          sourceIdentity: createLegacyAccountTokenSourceIdentity({
            accountId: account.id,
            tokenId: 31,
            tokenName: "Default key",
          }),
          pricing: createPricingResponse(
            [
              {
                model_name: "default-model",
                model_ratio: 1,
                completion_ratio: 1,
                enable_groups: ["default"],
              },
            ],
            {
              groupRatios: { default: 1 },
            },
          ),
        },
        {
          account,
          sourceIdentity: createLegacyAccountTokenSourceIdentity({
            accountId: account.id,
            tokenId: 32,
            tokenName: "VIP key",
          }),
          pricing: createPricingResponse(
            [
              {
                model_name: "vip-model",
                model_ratio: 1,
                completion_ratio: 1,
                enable_groups: ["default", "vip"],
              },
            ],
            {
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
              groupRatios: { vip: 0.5 },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      allAccountsExcludedGroupsByAccountId: {
        "account-sub2api-token-groups": ["vip"],
      },
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.model.model_name,
          item.sourceIdentity?.id,
          item.effectiveGroup,
        ]),
      ).toEqual([
        ["default-model", "account-sub2api-token-groups:token:31", "default"],
      ])
    })

    expect(result.current.availableAccountGroupsByAccountId).toEqual({
      "account-sub2api-token-groups": ["default", "vip"],
    })
    expect(result.current.availableAccountGroupOptionsByAccountId).toEqual({
      "account-sub2api-token-groups": [
        { name: "default", ratio: 1 },
        { name: "vip", ratio: 0.5 },
      ],
    })
  })

  it("filters out models that do not support any selected candidate group", async () => {
    const account = createDisplayAccount({
      id: "account-group-filter",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "default-model",
            enable_groups: ["default"],
          },
          {
            model_name: "vip-model",
            enable_groups: ["vip"],
          },
        ],
        {
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["default", "vip"],
          },
          groupRatios: { default: 1, vip: 2 },
        },
      ),
      selectedSource: createAccountSource(account),
      selectedGroups: ["vip"],
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["vip-model"])
    })
  })

  it("filters models by the selected billing mode", async () => {
    const account = createDisplayAccount({
      id: "account-billing-filter",
      balance: { USD: 10, CNY: 70 },
    })

    const pricingData = createPricingResponse([
      {
        model_name: "token-model",
        quota_type: 0,
        model_ratio: 2,
        completion_ratio: 1,
        enable_groups: ["default"],
      },
      {
        model_name: "per-call-model",
        quota_type: 1,
        model_price: 0.5,
        enable_groups: ["default"],
      },
    ])

    const source = createAccountSource(account)

    const { result, rerender } = renderUseFilteredModels({
      pricingData,
      selectedSource: source,
      selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["token-model"])
    })

    rerender({
      pricingData,
      selectedSource: source,
      selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["per-call-model"])
    })
  })

  it("recomputes cheapest order and badges using configured recharge rates even when balances are empty", async () => {
    const higherRechargeRate = createDisplayAccount({
      id: "account-low-usd",
      name: "Low USD",
      balance: { USD: 0, CNY: 0 },
      exchangeRate: 9,
    })
    const lowerRechargeRate = createDisplayAccount({
      id: "account-high-usd",
      name: "High USD",
      balance: { USD: 0, CNY: 0 },
      exchangeRate: 6,
    })

    const pricingContexts = [
      {
        account: higherRechargeRate,
        pricing: createPricingResponse([
          {
            model_name: "shared-model",
            quota_type: 0,
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: ["default"],
          },
        ]),
      },
      {
        account: lowerRechargeRate,
        pricing: createPricingResponse([
          {
            model_name: "shared-model",
            quota_type: 0,
            model_ratio: 1.2,
            completion_ratio: 1,
            enable_groups: ["default"],
          },
        ]),
      },
    ]

    const source = createAllAccountsSource()

    const { result, rerender } = renderUseFilteredModels({
      pricingContexts,
      selectedSource: source,
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      comparisonCurrency: CURRENCIES.USD,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.isLowestPrice,
        ]),
      ).toEqual([
        ["account-low-usd", true],
        ["account-high-usd", false],
      ])
    })

    rerender({
      pricingContexts,
      selectedSource: source,
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      comparisonCurrency: CURRENCIES.CNY,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.isLowestPrice,
        ]),
      ).toEqual([
        ["account-high-usd", true],
        ["account-low-usd", false],
      ])
    })
  })

  it("excludes a missing exchange rate from CNY comparison even for legacy per-call prices", async () => {
    const defaultRateAccount = createDisplayAccount({
      id: "account-default-rate",
      name: "Default Rate",
      balance: { USD: 0, CNY: 0 },
    })
    const explicitRateAccount = createDisplayAccount({
      id: "account-explicit-rate",
      name: "Explicit Rate",
      balance: { USD: 0, CNY: 0 },
      exchangeRate: DEFAULT_USD_TO_CNY_RATE / 2,
    })

    const pricingContexts = [
      {
        account: explicitRateAccount,
        pricing: createPricingResponse([
          {
            model_name: "shared-per-call-model",
            quota_type: 1,
            model_price: 1,
            enable_groups: ["default"],
          },
        ]),
      },
      {
        account: defaultRateAccount,
        pricing: createPricingResponse([
          {
            model_name: "shared-per-call-model",
            quota_type: 1,
            model_price: 0.9,
            enable_groups: ["default"],
          },
        ]),
      },
    ]

    const source = createAllAccountsSource()

    const { result, rerender } = renderUseFilteredModels({
      pricingContexts,
      selectedSource: source,
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      comparisonCurrency: CURRENCIES.USD,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.isLowestPrice,
        ]),
      ).toEqual([
        ["account-default-rate", true],
        ["account-explicit-rate", false],
      ])
    })

    rerender({
      pricingContexts,
      selectedSource: source,
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      comparisonCurrency: CURRENCIES.CNY,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => [
          item.source.kind === "account" ? item.source.account.id : "profile",
          item.isLowestPrice,
          item.isPriceComparable,
          item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.PER_CALL
            ? item.calculatedPrice.usdPerCall
            : undefined,
        ]),
      ).toEqual([
        ["account-explicit-rate", false, true, 1],
        ["account-default-rate", false, false, 0.9],
      ])
    })
  })

  it("leaves profile prices unranked when CNY comparison has no conversion rate", async () => {
    const profileSource = createProfileSource({
      id: "profile-per-call",
      name: "Reusable Key",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example.com/v1",
      apiKey: "sk-secret",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        {
          model_name: "per-call-b",
          quota_type: 1,
          model_price: 2,
          enable_groups: ["default"],
        },
        {
          model_name: "per-call-a",
          quota_type: 1,
          model_price: 1,
          enable_groups: ["default"],
        },
      ]),
      selectedSource: profileSource,
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      comparisonCurrency: CURRENCIES.CNY,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["per-call-b", "per-call-a"])
      expect(
        result.current.filteredModels.every((item) => !item.isPriceComparable),
      ).toBe(true)
    })
  })

  it("keeps token-based and per-call models in separate price-sorting groups", async () => {
    const account = createDisplayAccount({
      id: "account-mixed",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        {
          model_name: "token-model",
          quota_type: 0,
          model_ratio: 2,
          completion_ratio: 1,
          enable_groups: ["default"],
        },
        {
          model_name: "per-call-model",
          quota_type: 1,
          model_price: 0.0001,
          enable_groups: ["default"],
        },
      ]),
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["token-model", "per-call-model"])
    })
  })

  it("sorts per-call object pricing by input then output values", async () => {
    const account = createDisplayAccount({
      id: "account-per-call",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse([
        {
          model_name: "per-call-b",
          quota_type: 1,
          model_price: { input: 20, output: 30 },
          enable_groups: ["default"],
        },
        {
          model_name: "per-call-a",
          quota_type: 1,
          model_price: { input: 10, output: 50 },
          enable_groups: ["default"],
        },
      ]),
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["per-call-a", "per-call-b"])
    })
  })

  it("sorts model-list-only rows after comparable priced rows", async () => {
    const account = createDisplayAccount({
      id: "account-model-list-only-pricing",
      balance: { USD: 10, CNY: 70 },
    })

    const pricingData = createPricingResponse([
      {
        model_name: "priced-expensive-model",
        model_ratio: 4,
        completion_ratio: 1,
        enable_groups: ["default"],
      },
      {
        model_name: "example-runtime-model",
        model_ratio: 0,
        completion_ratio: 0,
        enable_groups: [],
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason: MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
        },
      },
      {
        model_name: "priced-cheap-model",
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: ["default"],
      },
    ])

    const { result, rerender } = renderUseFilteredModels({
      pricingData,
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual([
        "priced-cheap-model",
        "priced-expensive-model",
        "example-runtime-model",
      ])
    })

    rerender({
      pricingData,
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_DESC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual([
        "priced-expensive-model",
        "priced-cheap-model",
        "example-runtime-model",
      ])
    })
  })

  it("keeps unavailable-price model-list-only rows visible for token and per-call billing filters", async () => {
    const account = createDisplayAccount({
      id: "account-model-list-only-filters",
      balance: { USD: 10, CNY: 70 },
    })

    const pricingData = createPricingResponse([
      {
        model_name: "example-runtime-model",
        quota_type: 0,
        model_ratio: 0,
        completion_ratio: 0,
        enable_groups: [],
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason: MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
        },
      },
      {
        model_name: "example-priced-model",
        quota_type: 0,
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: ["default"],
      },
    ])

    const source = createAccountSource(account)

    const { result, rerender } = renderUseFilteredModels({
      pricingData,
      selectedSource: source,
      selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["example-runtime-model", "example-priced-model"])
    })

    rerender({
      pricingData,
      selectedSource: source,
      selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["example-runtime-model"])
    })
  })

  it("keeps unavailable-price rows stable after sorting comparable priced rows", async () => {
    const account = createDisplayAccount({
      id: "account-stable-unavailable",
      balance: { USD: 10, CNY: 70 },
    })

    const pricingData = createPricingResponse([
      {
        model_name: "priced-expensive-model",
        model_ratio: 4,
        completion_ratio: 1,
        enable_groups: ["default"],
      },
      {
        model_name: "example-runtime-model-a",
        model_ratio: 0,
        completion_ratio: 0,
        enable_groups: [],
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason: MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
        },
      },
      {
        model_name: "priced-cheap-model",
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: ["default"],
      },
      {
        model_name: "example-runtime-model-b",
        model_ratio: 0,
        completion_ratio: 0,
        enable_groups: [],
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason:
            MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
        },
      },
    ])

    const { result } = renderUseFilteredModels({
      pricingData,
      selectedSource: createAccountSource(account),
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual([
        "priced-cheap-model",
        "priced-expensive-model",
        "example-runtime-model-a",
        "example-runtime-model-b",
      ])
    })

    expect(
      result.current.filteredModels.map((item) => [
        item.model.model_name,
        item.calculatedPrice.kind,
        item.isLowestPrice,
      ]),
    ).toEqual([
      ["priced-cheap-model", "token", false],
      ["priced-expensive-model", "token", false],
      ["example-runtime-model-a", "unavailable", false],
      ["example-runtime-model-b", "unavailable", false],
    ])
  })

  it("ignores stale pricing filters when response metadata disables pricing", async () => {
    const account = createDisplayAccount({
      id: "account-runtime-list-only",
      balance: { USD: 10, CNY: 70 },
    })

    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "example-runtime-token-model",
            quota_type: 0,
            model_ratio: 1,
            completion_ratio: 1,
            enable_groups: ["default"],
          },
          {
            model_name: "example-runtime-call-model",
            quota_type: 1,
            model_price: 1,
            enable_groups: ["default"],
          },
        ],
        {
          model_list_source: {
            kind: MODEL_LIST_SOURCE_KINDS.SUB2API_RUNTIME_KEY,
            supportsRuntimeModelList: true,
            supportsPricing: false,
          },
        },
      ),
      selectedSource: createAccountSource(account),
      selectedBillingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
      selectedGroups: ["stale-group"],
    })

    await waitFor(() => {
      expect(
        result.current.filteredModels.map((item) => item.model.model_name),
      ).toEqual(["example-runtime-token-model", "example-runtime-call-model"])
    })
  })

  it("derives single-account row groups from viewer-usable groups", async () => {
    const account = createDisplayAccount({ id: "account-viewer-groups" })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [{ model_name: "shared-model", enable_groups: ["vip", "default"] }],
        {
          groupRatios: { default: 1 },
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["default"],
          },
        },
      ),
      selectedSource: createAccountSource(account),
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    const row = atIndex(result.current.filteredModels, 0)
    expect(result.current.availableGroups).toEqual(["default"])
    expect(row.groupContext).toEqual({
      accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
      supportedGroups: ["vip", "default"],
      usableGroups: ["default"],
      priceableGroups: ["default"],
    })
    expect(row.activeGroupContext).toEqual({
      activeUsableGroups: ["default"],
      activePriceableGroups: ["default"],
      actionGroups: ["default"],
    })
    expect(row.effectiveGroup).toBe("default")
  })

  it("keeps a selected usable group visible when its ratio is unavailable", async () => {
    const account = createDisplayAccount({ id: "account-unpriced-vip" })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "shared-model",
            model_ratio: 1,
            enable_groups: ["default", "vip"],
          },
        ],
        {
          groupRatios: { default: 1 },
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["default", "vip"],
          },
        },
      ),
      selectedSource: createAccountSource(account),
      selectedGroups: ["vip"],
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    const row = atIndex(result.current.filteredModels, 0)
    expect(row.calculatedPrice).toEqual({
      kind: "unavailable",
      billingMode: "token",
      reason: MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE,
    })
    expect(row.effectiveGroup).toBeUndefined()
    expect(row.activeGroupContext).toEqual({
      activeUsableGroups: ["vip"],
      activePriceableGroups: [],
      actionGroups: ["vip"],
    })
  })

  it("preserves per-call billing mode when a selected group ratio is unavailable", async () => {
    const account = createDisplayAccount({ id: "account-unpriced-per-call" })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "per-call-model",
            quota_type: 1,
            model_price: 0.5,
            enable_groups: ["default", "vip"],
          },
        ],
        {
          groupRatios: { default: 1 },
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["default", "vip"],
          },
        },
      ),
      selectedSource: createAccountSource(account),
      selectedGroups: ["vip"],
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    expect(result.current.filteredModels[0]?.calculatedPrice).toEqual({
      kind: "unavailable",
      billingMode: "per-call",
      reason: MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE,
    })
  })

  it.each([
    SITE_TYPES.NEW_API,
    SITE_TYPES.ONE_HUB,
    SITE_TYPES.DONE_HUB,
    SITE_TYPES.UNKNOWN,
  ])(
    "treats all as a literal permission, pricing and action group for %s",
    async (siteType) => {
      const selectedSource = createAccountSource(
        createDisplayAccount({ siteType }),
      )
      const model = {
        model_name: "all-group-model",
        enable_groups: ["all"],
        model_ratio: 1,
      }
      const denied = {
        selectedSource,
        pricingData: createPricingResponse([model]),
      }
      const { result, rerender } = renderUseFilteredModels(denied)
      await waitFor(() => expect(result.current?.filteredModels).toEqual([]))

      rerender({ ...denied, showUnavailableModels: true })
      await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
      expect(result.current.filteredModels[0]).toMatchObject({
        groupContext: { supportedGroups: ["all"], usableGroups: [] },
        activeGroupContext: { actionGroups: [] },
        calculatedPrice: {
          kind: "unavailable",
          reason: MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP,
        },
      })

      const allowed = {
        selectedSource,
        pricingData: createPricingResponse([model], {
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["all", "default"],
          },
          groupRatios: { all: 0.25, default: 1 },
        }),
        selectedGroups: ["all"],
      }
      rerender(allowed)
      await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
      expect(result.current.availableGroups).toEqual(["all"])
      expect(result.current.filteredModels[0]).toMatchObject({
        effectiveGroup: "all",
        groupContext: { usableGroups: ["all"], priceableGroups: ["all"] },
        activeGroupContext: { actionGroups: ["all"] },
        calculatedPrice: { usdPerMillionTokens: { input: 0.5, output: 0.5 } },
      })

      rerender({ ...allowed, selectedGroups: ["default"] })
      await waitFor(() => expect(result.current.filteredModels).toEqual([]))

      rerender({
        selectedSource,
        pricingData: createPricingResponse([
          { ...model, enable_groups: ["all", "default"] },
        ]),
      })
      await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
      expect(result.current.filteredModels[0]).toMatchObject({
        effectiveGroup: "default",
        groupContext: {
          supportedGroups: ["all", "default"],
          usableGroups: ["default"],
        },
        activeGroupContext: { actionGroups: ["default"] },
      })
    },
  )

  it("applies default all-account groups, exclusions and unavailable visibility in one scope", async () => {
    const account = createDisplayAccount({ id: "group-scope" })
    const unknownAccount = createDisplayAccount({ id: "unknown-scope" })
    const inputs = {
      selectedSource: createAllAccountsSource(),
      pricingContexts: [
        {
          account,
          pricing: createPricingResponse([
            { model_name: "allowed", enable_groups: ["default"] },
            { model_name: "denied", enable_groups: ["contributors"] },
          ]),
        },
        {
          account: unknownAccount,
          pricing: createPricingResponse(
            [
              {
                model_name: "unknown",
                enable_groups: ["contributors"],
                price_metadata: {
                  source: MODEL_PRICE_SOURCE_KINDS.NONE,
                  precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
                  unavailable_reason:
                    MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
                },
              },
            ],
            {
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.UNAVAILABLE,
              },
              groupRatios: {},
            },
          ),
        },
      ],
    }
    const { result, rerender } = renderUseFilteredModels(inputs)
    await waitFor(() =>
      expect(
        result.current?.filteredModels
          .map((row) => row.model.model_name)
          .sort(),
      ).toEqual(["allowed", "unknown"]),
    )
    const excluded = {
      ...inputs,
      allAccountsExcludedGroupsByAccountId: { [account.id]: ["default"] },
    }
    rerender(excluded)
    await waitFor(() =>
      expect(
        result.current.filteredModels.map((row) => row.model.model_name),
      ).toEqual(["unknown"]),
    )
    rerender({ ...excluded, showUnavailableModels: true })
    await waitFor(() =>
      expect(
        result.current.filteredModels.map((row) => row.model.model_name).sort(),
      ).toEqual(["denied", "unknown"]),
    )
    expect(result.current.getFilteredResultCount()).toBe(
      result.current.filteredModels.length,
    )
    expect(
      result.current.filteredModels.find(
        (row) => row.model.model_name === "denied",
      )?.activeGroupContext.actionGroups,
    ).toEqual([])
    rerender({ ...inputs, showUnavailableModels: true })
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(3))
  })

  it("hides known-empty rows by default and reveals them without enabling actions", async () => {
    const account = createDisplayAccount({ id: "account-known-empty" })
    const inputs = {
      pricingData: createPricingResponse(
        [{ model_name: "shared-model", enable_groups: ["default"] }],
        {
          groupRatios: {},
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: [],
          },
        },
      ),
      selectedSource: createAccountSource(account),
    }
    const { result, rerender } = renderUseFilteredModels(inputs)

    await waitFor(() => expect(result.current?.filteredModels).toEqual([]))
    rerender({ ...inputs, showUnavailableModels: true })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    const row = atIndex(result.current.filteredModels, 0)
    expect(result.current.availableGroups).toEqual([])
    expect(row.groupContext.accessState).toBe(MODEL_GROUP_ACCESS_STATES.KNOWN)
    expect(row.activeGroupContext.activeUsableGroups).toEqual([])
    expect(row.activeGroupContext.actionGroups).toEqual([])
    expect(row.calculatedPrice).toEqual({
      kind: "unavailable",
      billingMode: "token",
      reason: MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP,
    })
    rerender({ ...inputs, showUnavailableModels: false })
    await waitFor(() => expect(result.current.filteredModels).toEqual([]))
  })

  it("updates visibility when refreshed access becomes known without hiding unknown rows", async () => {
    const inputs = {
      selectedSource: createAccountSource(
        createDisplayAccount({ id: "refresh" }),
      ),
      pricingData: createPricingResponse(
        [
          {
            model_name: "restricted",
            enable_groups: ["vip"],
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.NONE,
              precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
              unavailable_reason:
                MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
            },
          },
        ],
        {
          groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.UNAVAILABLE },
          groupRatios: {},
        },
      ),
    }
    const { result, rerender } = renderUseFilteredModels(inputs)
    await waitFor(() => expect(result.current?.filteredModels).toHaveLength(1))
    expect(
      atIndex(result.current.filteredModels, 0).groupContext.accessState,
    ).toBe(MODEL_GROUP_ACCESS_STATES.UNKNOWN)
    const refreshed = {
      ...inputs,
      pricingData: createPricingResponse([
        { model_name: "restricted", enable_groups: ["vip"] },
      ]),
    }
    rerender(refreshed)
    await waitFor(() => expect(result.current.filteredModels).toEqual([]))
    rerender({ ...refreshed, showUnavailableModels: true })
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
  })

  it("omits globally supported-only groups from all-account controls", async () => {
    const account = createDisplayAccount({ id: "account-supported-only" })
    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                enable_groups: ["default", "vip"],
              },
            ],
            {
              groupRatios: { default: 1 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["default"],
              },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    expect(result.current.availableAccountGroupsByAccountId).toEqual({
      "account-supported-only": ["default"],
    })
    expect(result.current.availableAccountGroupOptionsByAccountId).toEqual({
      "account-supported-only": [{ name: "default", ratio: 1 }],
    })
  })

  it("keeps group pricing isolated across account rows", async () => {
    const accountA = createDisplayAccount({ id: "account-isolated-a" })
    const accountB = createDisplayAccount({ id: "account-isolated-b" })
    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: accountA,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                model_ratio: 1,
                enable_groups: ["default", "vip"],
              },
            ],
            {
              groupRatios: { default: 1, vip: 0.1 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["default"],
              },
            },
          ),
        },
        {
          account: accountB,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                model_ratio: 1,
                enable_groups: ["team"],
              },
            ],
            {
              groupRatios: { team: 0.5 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["team"],
              },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))

    expect(
      result.current.filteredModels.map((row) => ({
        accountId:
          row.source.kind === "account" ? row.source.account.id : "profile",
        effectiveGroup: row.effectiveGroup,
        supportedGroups: row.groupContext.supportedGroups,
        usableGroups: row.groupContext.usableGroups,
        isLowestPrice: row.isLowestPrice,
      })),
    ).toEqual([
      {
        accountId: "account-isolated-b",
        effectiveGroup: "team",
        supportedGroups: ["team"],
        usableGroups: ["team"],
        isLowestPrice: true,
      },
      {
        accountId: "account-isolated-a",
        effectiveGroup: "default",
        supportedGroups: ["default", "vip"],
        usableGroups: ["default"],
        isLowestPrice: false,
      },
    ])
  })

  it("normalizes group keys once for row pricing and account options", async () => {
    const account = createDisplayAccount({ id: "account-normalized-group" })
    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account,
          pricing: createPricingResponse(
            [
              {
                model_name: "shared-model",
                model_ratio: 1,
                enable_groups: ["vip"],
              },
            ],
            {
              groupRatios: { " vip ": 0.5 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: [" vip "],
              },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    const row = atIndex(result.current.filteredModels, 0)
    expect(row.groupRatios).toEqual({ vip: 0.5 })
    expect(row.groupContext.priceableGroups).toEqual(["vip"])
    expect(row.effectiveGroup).toBe("vip")
    expect(row.calculatedPrice).toMatchObject({
      kind: "token",
      usdPerMillionTokens: { input: 1 },
    })
    expect(result.current.availableAccountGroupOptionsByAccountId).toEqual({
      "account-normalized-group": [{ name: "vip", ratio: 0.5 }],
    })
  })

  it("exposes normalized single-source ratios for group filter labels", async () => {
    const account = createDisplayAccount({ id: "account-normalized-filter" })
    const { result } = renderUseFilteredModels({
      pricingData: createPricingResponse(
        [
          {
            model_name: "shared-model",
            enable_groups: [" vip "],
          },
        ],
        {
          groupRatios: { " vip ": 0.5 },
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: [" vip "],
          },
        },
      ),
      selectedSource: createAccountSource(account),
    })

    await waitFor(() => {
      expect(result.current.availableGroups).toEqual(["vip"])
    })
    expect(result.current.singleSourceGroupRatios).toEqual({ vip: 0.5 })
    expect(result.current.filteredModels[0]?.groupRatios).toEqual({ vip: 0.5 })
  })

  it("projects production-shape account context facts without losing source identity", async () => {
    const account = createDisplayAccount({ id: "account-production-shape" })
    const pricing = createPricingResponse(
      [{ model_name: "shared-model", enable_groups: [" vip "] }],
      {
        groupRatios: { " vip ": 0.5 },
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [" vip "],
        },
      },
    )
    const sourceIdentity = createAccountRuntimeKeyModelListSourceIdentity({
      accountId: account.id,
      runtimeKeyId: "runtime-key-17",
      runtimeKeyName: "Example runtime key",
    })
    const { result } = renderUseFilteredModels({
      pricingData: pricing,
      pricingContexts: [{ account, pricing, sourceIdentity }],
      selectedSource: createAccountSource(account),
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))

    expect(result.current.filteredModels[0]).toMatchObject({
      sourceIdentity,
      groupRatios: { vip: 0.5 },
      effectiveGroup: "vip",
    })
    expect(result.current.canRepairGroupSelection).toBe(true)
    expect(result.current.singleSourceGroupRatios).toEqual({ vip: 0.5 })
    expect(result.current.availableGroups).toEqual(["vip"])
  })

  it("projects only matching account contexts and treats multiple matches conservatively", async () => {
    const account = createDisplayAccount({ id: "account-selected-context" })
    const otherAccount = createDisplayAccount({ id: "account-other-context" })
    const selectedPricing = createPricingResponse(
      [{ model_name: "selected-model", enable_groups: ["vip"] }],
      {
        groupRatios: { vip: 0.5 },
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: ["vip"],
        },
      },
    )
    const otherPricing = createPricingResponse(
      [{ model_name: "other-model", enable_groups: ["team"] }],
      {
        groupRatios: {},
        groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.UNAVAILABLE },
        model_list_source: {
          kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
          supportsPricing: false,
        },
      },
    )
    const { result, rerender } = renderUseFilteredModels({
      pricingData: selectedPricing,
      pricingContexts: [
        { account: otherAccount, pricing: otherPricing },
        { account, pricing: selectedPricing },
      ],
      selectedSource: createAccountSource(account),
    })

    await waitFor(() => {
      expect(result.current.canRepairGroupSelection).toBe(true)
    })
    expect(result.current.singleSourceGroupRatios).toEqual({ vip: 0.5 })

    rerender({
      pricingData: selectedPricing,
      pricingContexts: [
        { account, pricing: selectedPricing },
        {
          account,
          pricing: createPricingResponse(
            [{ model_name: "unknown-model", enable_groups: ["vip"] }],
            {
              groupRatios: { team: 0.8 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.UNAVAILABLE,
              },
              model_list_source: {
                kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
                supportsPricing: false,
              },
            },
          ),
        },
      ],
      selectedSource: createAccountSource(account),
    })

    await waitFor(() => {
      expect(result.current.canRepairGroupSelection).toBe(false)
    })
    expect(result.current.singleSourceGroupRatios).toEqual({})
  })

  it("omits an account group ratio when source-scoped rows disagree", async () => {
    const account = createDisplayAccount({ id: "account-ratio-conflict" })
    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account,
          sourceIdentity: createLegacyAccountTokenSourceIdentity({
            accountId: account.id,
            tokenId: 1,
          }),
          pricing: createPricingResponse(
            [{ model_name: "priced-vip", enable_groups: ["vip"] }],
            {
              groupRatios: { vip: 0.5 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
            },
          ),
        },
        {
          account,
          sourceIdentity: createLegacyAccountTokenSourceIdentity({
            accountId: account.id,
            tokenId: 2,
          }),
          pricing: createPricingResponse(
            [{ model_name: "unpriced-vip", enable_groups: ["vip"] }],
            {
              groupRatios: {},
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))

    expect(result.current.availableAccountGroupOptionsByAccountId).toEqual({
      "account-ratio-conflict": [{ name: "vip" }],
    })
  })

  it("omits an account group ratio when finite source ratios conflict", async () => {
    const account = createDisplayAccount({
      id: "account-finite-ratio-conflict",
    })
    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account,
          sourceIdentity: createLegacyAccountTokenSourceIdentity({
            accountId: account.id,
            tokenId: 3,
          }),
          pricing: createPricingResponse(
            [{ model_name: "vip-half", enable_groups: ["vip"] }],
            {
              groupRatios: { vip: 0.5 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
            },
          ),
        },
        {
          account,
          sourceIdentity: createLegacyAccountTokenSourceIdentity({
            accountId: account.id,
            tokenId: 4,
          }),
          pricing: createPricingResponse(
            [{ model_name: "vip-four-fifths", enable_groups: ["vip"] }],
            {
              groupRatios: { vip: 0.8 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
    })

    await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))

    expect(result.current.availableAccountGroupOptionsByAccountId).toEqual({
      "account-finite-ratio-conflict": [{ name: "vip" }],
    })
  })

  it.each([
    {
      name: "known viewer groups",
      source: createAccountSource(
        createDisplayAccount({ id: "authority-known" }),
      ),
      pricing: createPricingResponse(
        [{ model_name: "known-model", enable_groups: ["vip"] }],
        {
          groupRatios: { vip: 1 },
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
            usableGroups: ["vip"],
          },
        },
      ),
      expected: true,
    },
    {
      name: "compatible priced fallback groups",
      source: createAccountSource(
        createDisplayAccount({ id: "authority-compatible" }),
      ),
      pricing: createPricingResponse(
        [{ model_name: "compatible-model", enable_groups: ["vip"] }],
        {
          groupRatios: { vip: 1 },
          groupAccess: {
            kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.COMPATIBLE_PRICED_FALLBACK,
            candidateGroups: ["vip"],
          },
        },
      ),
      expected: true,
    },
    {
      name: "unknown catalog groups",
      source: createAccountSource(
        createDisplayAccount({ id: "authority-unknown" }),
      ),
      pricing: createPricingResponse(
        [{ model_name: "unknown-model", enable_groups: ["vip"] }],
        {
          groupRatios: {},
          groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.UNAVAILABLE },
          model_list_source: {
            kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
            supportsPricing: false,
          },
        },
      ),
      expected: false,
    },
    {
      name: "not-applicable profile groups",
      source: createProfileSource({
        id: "authority-profile",
        name: "Authority profile",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://profile.example.invalid/v1",
        apiKey: "example-key",
        tagIds: [],
        notes: "",
        createdAt: 1,
        updatedAt: 1,
      }),
      pricing: createPricingResponse(
        [{ model_name: "profile-model", enable_groups: ["vip"] }],
        {
          groupRatios: {},
          groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.UNAVAILABLE },
          model_list_source: {
            kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
            supportsPricing: false,
          },
        },
      ),
      expected: true,
    },
    {
      name: "empty direct response",
      source: createAccountSource(
        createDisplayAccount({ id: "authority-empty-direct" }),
      ),
      pricing: createPricingResponse([], {
        groupRatios: {},
        groupAccess: {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [],
        },
      }),
      expected: true,
    },
    {
      name: "empty unsupported catalog response",
      source: createAccountSource(
        createDisplayAccount({ id: "authority-empty-catalog" }),
      ),
      pricing: createPricingResponse([], {
        groupRatios: {},
        groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.UNAVAILABLE },
        model_list_source: {
          kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
          supportsPricing: false,
        },
      }),
      expected: false,
    },
  ])("reports group-access authority for $name", async (testCase) => {
    const { result } = renderUseFilteredModels({
      pricingData: testCase.pricing,
      selectedSource: testCase.source,
    })

    await waitFor(() => {
      expect(result.current.canRepairGroupSelection).toBe(testCase.expected)
    })
  })

  it("requires every pricing context for an account to have authoritative group access", async () => {
    const mixedAccount = createDisplayAccount({ id: "authority-mixed" })
    const knownAccount = createDisplayAccount({ id: "authority-known-only" })
    const { result } = renderUseFilteredModels({
      pricingContexts: [
        {
          account: mixedAccount,
          sourceIdentity: createLegacyAccountTokenSourceIdentity({
            accountId: mixedAccount.id,
            tokenId: 1,
          }),
          pricing: createPricingResponse(
            [{ model_name: "known-context", enable_groups: ["vip"] }],
            {
              groupRatios: { vip: 1 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
            },
          ),
        },
        {
          account: mixedAccount,
          sourceIdentity: createLegacyAccountTokenSourceIdentity({
            accountId: mixedAccount.id,
            tokenId: 2,
          }),
          pricing: createPricingResponse(
            [{ model_name: "unknown-context", enable_groups: ["vip"] }],
            {
              groupRatios: {},
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.UNAVAILABLE,
              },
              model_list_source: {
                kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
                supportsPricing: false,
              },
            },
          ),
        },
        {
          account: knownAccount,
          pricing: createPricingResponse(
            [{ model_name: "known-only-context", enable_groups: ["vip"] }],
            {
              groupRatios: { vip: 1 },
              groupAccess: {
                kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
                usableGroups: ["vip"],
              },
            },
          ),
        },
      ],
      selectedSource: createAllAccountsSource(),
    })

    await waitFor(() => {
      expect(result.current.canRepairGroupSelectionByAccountId).toEqual({
        "authority-mixed": false,
        "authority-known-only": true,
      })
    })
  })
})

it("reverses same-model rankings across context thresholds using one shared quote and preserves all available groups", async () => {
  const rate = (amount: number) => ({
    amount,
    currency: CURRENCIES.USD,
    unit: PRICE_RATE_UNITS.TOKEN,
    per: TOKENS_PER_MILLION,
  })
  const shortPlan: PricingPlan = {
    rates: {
      input: rate(1),
      output: rate(0),
      request: {
        amount: 0,
        currency: CURRENCIES.USD,
        unit: PRICE_RATE_UNITS.REQUEST,
        per: 1,
      },
    },
    rules: [
      {
        id: "long",
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.RANGE,
            axis: PRICING_RANGE_AXES.INPUT_TOKENS,
            min: 272001,
          },
        ],
        rates: { input: rate(10) },
      },
    ],
    source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.PENDING,
    issues: [],
  }
  const a = createDisplayAccount({ id: "a", name: "A" })
  const b = createDisplayAccount({ id: "b", name: "B" })
  const props: Partial<Parameters<typeof useFilteredModels>[0]> = {
    selectedSource: createAllAccountsSource(),
    sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    pricingContexts: [
      {
        account: a,
        pricing: createPricingResponse(
          [
            {
              pricingPlan: shortPlan,
              enable_groups: ["default", "half", "third", "fourth"],
            },
          ],
          {
            groupAccess: {
              kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
              usableGroups: ["default", "half", "third", "fourth"],
            },
            groupRatios: { default: 1, half: 0.5, third: 2, fourth: 3 },
          },
        ),
      },
      {
        account: b,
        pricing: createPricingResponse([
          {
            pricingPlan: {
              ...shortPlan,
              rates: { ...shortPlan.rates, input: rate(2) },
              rules: [],
            },
          },
        ]),
      },
    ],
    pricingScenario: {
      purpose: PRICING_PURPOSES.REQUEST,
      inputTokens: 272000,
      outputTokens: 0,
      usage: { input: 272000, output: 0, request: 1 },
    },
  }
  const { result, rerender } = renderUseFilteredModels(props)
  await waitFor(() =>
    expect(atIndex(result.current.filteredModels, 0).effectiveGroup).toBe(
      "half",
    ),
  )
  expect(
    atIndex(result.current.filteredModels, 0).groupContext.usableGroups,
  ).toHaveLength(4)
  expect(
    atIndex(result.current.filteredModels, 0).calculatedPrice.quote,
  ).toMatchObject({
    amount: expect.closeTo(0.136, 10),
    status: "complete",
  })
  rerender({
    ...props,
    pricingScenario: {
      purpose: PRICING_PURPOSES.REQUEST,
      inputTokens: 272001,
      outputTokens: 0,
      usage: { input: 272001, output: 0, request: 1 },
    },
  })
  await waitFor(() =>
    expect(atIndex(result.current.filteredModels, 0).source).toMatchObject({
      account: { id: "b" },
    }),
  )
  expect(
    atIndex(
      result.current.filteredModels,
      1,
    ).calculatedPrice.quote?.matchedRules.map((rule) => rule.id),
  ).toEqual(["long"])
})

it("keeps catalog quotes out of recharge-cost comparisons without a purchase conversion basis", async () => {
  const account = createDisplayAccount({
    id: "catalog-holder",
    siteType: SITE_TYPES.OPENROUTER,
    balance: { USD: 0, CNY: 0 },
  })
  const plan: PricingPlan = {
    rates: {
      input: {
        amount: 1,
        currency: CURRENCIES.USD,
        unit: PRICE_RATE_UNITS.TOKEN,
        per: TOKENS_PER_MILLION,
      },
    },
    rules: [],
    source: { kind: PRICING_SOURCE_KINDS.CATALOG },
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    issues: [],
  }
  const { result } = renderUseFilteredModels({
    selectedSource: createAccountSource(account),
    pricingData: createPricingResponse([{ pricingPlan: plan }]),
    comparisonCurrency: CURRENCIES.CNY,
    pricingScenario: {
      purpose: PRICING_PURPOSES.TOKEN_INDEX,
      usage: { input: 1 },
    },
  })
  await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
  expect(atIndex(result.current.filteredModels, 0).isPriceComparable).toBe(
    false,
  )
})

it.each([0, -2])(
  "uses the configured account exchange rate for catalog pricing at balance %s",
  async (balance) => {
    const account = createDisplayAccount({
      siteType: SITE_TYPES.AIHUBMIX,
      exchangeRate: 6.5,
      balance: { USD: balance, CNY: balance * 6.5 },
    })
    const plan: PricingPlan = {
      rates: {
        input: {
          amount: 0.02,
          currency: CURRENCIES.USD,
          unit: PRICE_RATE_UNITS.TOKEN,
          per: TOKENS_PER_MILLION,
        },
      },
      rules: [],
      source: { kind: PRICING_SOURCE_KINDS.CATALOG },
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      issues: [],
    }
    const { result } = renderUseFilteredModels({
      selectedSource: createAccountSource(account),
      pricingData: createPricingResponse([{ pricingPlan: plan }]),
      comparisonCurrency: CURRENCIES.CNY,
      pricingScenario: {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        usage: { input: 1 },
      },
    })
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
    expect(
      atIndex(result.current.filteredModels, 0).calculatedPrice.quote,
    ).toMatchObject({
      status: "complete",
      currency: "CNY",
      amount: expect.closeTo(0.13),
      calculation: { cnyPerUsd: 6.5 },
    })
  },
)

it.each([
  PRICING_SOURCE_KINDS.ACCOUNT,
  PRICING_SOURCE_KINDS.CATALOG,
  PRICING_SOURCE_KINDS.ESTIMATE,
] as const)(
  "compares complete catalog quotes with %s quotes regardless of provenance",
  async (kind) => {
    const plan: PricingPlan = {
      rates: {
        input: {
          amount: 1,
          currency: CURRENCIES.USD,
          unit: PRICE_RATE_UNITS.TOKEN,
          per: TOKENS_PER_MILLION,
        },
      },
      rules: [],
      source: { kind: PRICING_SOURCE_KINDS.CATALOG },
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      issues: [],
    }
    const { result } = renderUseFilteredModels({
      selectedSource: createAllAccountsSource(),
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      pricingContexts: ["expensive", "cheap", "incomplete"].map((id) => ({
        account: createDisplayAccount({ id }),
        pricing: createPricingResponse([
          {
            pricingPlan: {
              ...plan,
              source: {
                kind: id === "expensive" ? kind : PRICING_SOURCE_KINDS.CATALOG,
              },
              rates:
                id === "incomplete"
                  ? {}
                  : {
                      input: {
                        ...plan.rates.input!,
                        amount: id === "expensive" ? 2 : 1,
                      },
                    },
            },
          },
        ]),
      })),
      pricingScenario: {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        usage: { input: 1 },
      },
    })
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(3))
    expect(
      result.current.filteredModels.map((item) => ({
        id:
          item.source?.kind === "account" ? item.source.account.id : undefined,
        comparable: item.isPriceComparable,
        lowest: item.isLowestPrice,
      })),
    ).toEqual([
      { id: "cheap", comparable: true, lowest: true },
      { id: "expensive", comparable: true, lowest: false },
      { id: "incomplete", comparable: false, lowest: false },
    ])
  },
)

it("awards lowest price only within matching text or video token units", async () => {
  const { result } = renderUseFilteredModels({
    selectedSource: createAllAccountsSource(),
    pricingContexts: ["text", "video-cheap", "video-expensive"].map((id) => ({
      account: createDisplayAccount({ id }),
      pricing: createPricingResponse([
        {
          pricingPlan: {
            usageMode:
              id === "text"
                ? PRICING_USAGE_MODES.TOKENS
                : PRICING_USAGE_MODES.VIDEO,
            rates: {
              [id === "text" ? "input" : PRICING_METERS.VIDEO_OUTPUT]: {
                amount: id === "video-expensive" ? 3 : 1,
                currency: CURRENCIES.USD,
                unit: PRICE_RATE_UNITS.TOKEN,
                per: TOKENS_PER_MILLION,
              },
            },
            rules: [],
            groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
            source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
            issues: [],
          },
        },
      ]),
    })),
    pricingScenario: {
      purpose: PRICING_PURPOSES.TOKEN_INDEX,
      usage: { input: 1 },
    },
  })
  await waitFor(() => expect(result.current.filteredModels).toHaveLength(3))
  expect(
    result.current.filteredModels
      .filter((item) => item.isLowestPrice)
      .map((item) =>
        item.source.kind === "account" ? item.source.account.id : "",
      ),
  ).toEqual(["video-cheap"])
})

it("compares legacy and planned token prices in the same units during default browsing", async () => {
  const { result } = renderUseFilteredModels({
    selectedSource: createAllAccountsSource(),
    priceComparisonWeights: {
      input: 85,
      output: 15,
      cacheRead: 0,
      cacheWrite: 0,
    },
    pricingContexts: [
      {
        account: createDisplayAccount({ id: "expensive" }),
        pricing: createPricingResponse([
          {
            pricingPlan: {
              rates: {
                input: {
                  amount: 10,
                  currency: CURRENCIES.USD,
                  unit: PRICE_RATE_UNITS.TOKEN,
                  per: TOKENS_PER_MILLION,
                },
                output: {
                  amount: 10,
                  currency: CURRENCIES.USD,
                  unit: PRICE_RATE_UNITS.TOKEN,
                  per: TOKENS_PER_MILLION,
                },
              },
              rules: [],
              source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
              groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
              issues: [],
            },
          },
        ]),
      },
      {
        account: createDisplayAccount({ id: "cheap" }),
        pricing: createPricingResponse([
          {
            token_price_usd_per_million: { input: 1, output: 1 },
          },
        ]),
      },
    ],
  })
  await waitFor(() => expect(result.current.filteredModels).toHaveLength(2))
  expect(
    result.current.filteredModels.find((item) => item.isLowestPrice)?.source,
  ).toMatchObject({ account: { id: "cheap" } })
})

it("quotes image plans through the list even when their flat display price is unavailable", async () => {
  const account = createDisplayAccount({ id: "images" })
  const { result } = renderUseFilteredModels({
    selectedSource: createAccountSource(account),
    pricingData: createPricingResponse([
      {
        quota_type: 1,
        pricingPlan: {
          usageMode: PRICING_USAGE_MODES.IMAGE,
          rates: {
            image: {
              amount: 0.2,
              currency: CURRENCIES.USD,
              unit: PRICE_RATE_UNITS.IMAGE,
              per: 1,
            },
          },
          rules: [],
          source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
          groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
          issues: [],
        },
      },
    ]),
    pricingScenario: {
      purpose: PRICING_PURPOSES.REQUEST,
      imageSize: PRICING_IMAGE_SIZES.K1,
      usage: { image: 2, input: 32000, output: 2000 },
    },
  })
  await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
  expect(
    atIndex(result.current.filteredModels, 0).calculatedPrice.quote,
  ).toMatchObject({
    status: "complete",
    amount: 0.4,
  })
  expect(atIndex(result.current.filteredModels, 0).isPriceComparable).toBe(true)
})

it.each([false, true])(
  "preserves fixed per-request comparisons in token-price mode (plan: %s)",
  async (withPlan) => {
    const account = createDisplayAccount({ id: "fixed-request" })
    const { result } = renderUseFilteredModels({
      selectedSource: createAccountSource(account),
      pricingData: createPricingResponse([
        {
          quota_type: 1,
          model_price: 0.2,
          ...(withPlan
            ? {
                pricingPlan: {
                  rates: {
                    request: {
                      amount: 0.2,
                      currency: CURRENCIES.USD,
                      unit: PRICE_RATE_UNITS.REQUEST,
                      per: 1,
                    },
                  },
                  rules: [],
                  issues: [],
                  source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
                  groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
                },
              }
            : {}),
        },
      ]),
      pricingScenario: {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        usage: { input: 85, output: 15 },
      },
    })
    await waitFor(() => expect(result.current.filteredModels).toHaveLength(1))
    expect(
      atIndex(result.current.filteredModels, 0).calculatedPrice.quote,
    ).toMatchObject({ status: "complete", unit: "request", amount: 0.2 })
    expect(atIndex(result.current.filteredModels, 0).isPriceComparable).toBe(
      true,
    )
  },
)
