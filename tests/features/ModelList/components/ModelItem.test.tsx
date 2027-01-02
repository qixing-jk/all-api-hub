import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type React from "react"
import { VirtuosoMockContext } from "react-virtuoso"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { loadModelCardSample } from "~/features/DevPanel/modelCardLoaders"
import { MODEL_LIST_GROUP_SEMANTICS } from "~/features/ModelList/catalog/modelManagementSources"
import { MODEL_GROUP_ACCESS_STATES } from "~/features/ModelList/groups/groupContext"
import { MODEL_LIST_GROUP_SELECTION_SCOPES } from "~/features/ModelList/groups/groupSelectionScopes"
import { ModelDisplay } from "~/features/ModelList/presentation/ModelDisplay"
import ModelItem from "~/features/ModelList/presentation/ModelItem"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import toast from "~/lib/notify"
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import * as siteCapabilities from "~/services/apiAdapters/registry"
import {
  createVercelCatalogSnapshot,
  parseVercelCatalogModel,
} from "~/services/apiService/vercelAiGateway/models"
import {
  createPersonalizedCatalogModelListSourceIdentity,
  createProviderCatalogModelListSourceIdentity,
} from "~/services/modelCatalog/sourceIdentity"
import {
  MODEL_PRICING_BILLING_TYPES as BILLING,
  MODEL_OFFER_DETAIL_KINDS as DETAIL,
  type ModelPricing,
} from "~/services/modelList/pricingModel"
import {
  CALCULATED_PRICE_KINDS,
  MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE,
} from "~/services/modelPricing/pricingConstants"
import {
  MODEL_DISPLAY_FACT_LABELS,
  MODEL_DISPLAY_FACT_TYPES,
  MODEL_DISPLAY_SECTION_LABELS,
  MODEL_PRESENTATION_SUMMARY_LAYOUTS,
} from "~/services/models/modelDisplayFacts"
import type { CalculatedPrice } from "~/services/models/utils/modelPricing"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { createTab } from "~/utils/browser/tabs"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { createLegacyAccountTokenSourceIdentity } from "~~/tests/test-utils/legacyModelListSourceIdentity"
import { render as renderWithProviders } from "~~/tests/test-utils/render"

const { loggerWarnSpy, descriptionRenderSpy } = vi.hoisted(() => ({
  loggerWarnSpy: vi.fn(),
  descriptionRenderSpy: vi.fn(),
}))

const { trackProductAnalyticsActionStartedMock } = vi.hoisted(() => ({
  trackProductAnalyticsActionStartedMock: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock("~/utils/browser/tabs", () => ({ createTab: vi.fn() }))

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: loggerWarnSpy,
    error: vi.fn(),
  }),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  trackProductAnalyticsActionStarted: (...args: any[]) =>
    trackProductAnalyticsActionStartedMock(...args),
}))

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()

  return {
    ...actual,
    useTranslation: () => ({
      t: (
        translationKey: string,
        options?: {
          group?: string
          name?: string
          remainingCount?: number
          count?: number
        },
      ) => {
        const key = translationKey.replace(/^modelList:/u, "")
        if (options?.group) {
          return options.remainingCount
            ? `${key}:${options.group}+${options.remainingCount}`
            : `${key}:${options.group}`
        }
        if (options?.name) {
          return `${key}:${options.name}`
        }
        if (key.startsWith("disclosure.") && options?.count !== undefined) {
          return `${key}:${options.count}`
        }
        return key
      },
      i18n: { language: "en" },
    }),
  }
})

vi.mock("~/features/ModelList/presentation/ModelItem/ModelItemHeader", () => ({
  ModelItemHeader: ({
    model,
    resolvedVendor,
    trailingContent,
    capabilityControl,
    handleCopyModelName,
    onOpenKeyDialog,
    onVerifyApi,
    onVerifyCliSupport,
    groupSummary,
    groupControl,
  }: {
    model: { model_name: string }
    resolvedVendor: { state: string; label?: string }
    trailingContent?: React.ReactNode
    capabilityControl?: React.ReactNode
    groupControl?: React.ReactNode
    handleCopyModelName: () => void
    onOpenKeyDialog?: () => void
    onVerifyApi?: () => void
    onVerifyCliSupport?: () => void
    groupSummary?: {
      label: string
      overflowCount?: number
      title: string
    }
  }) => (
    <div>
      {groupControl}
      {model.model_name}
      {capabilityControl}
      <button type="button" onClick={handleCopyModelName}>
        copy-model-name
      </button>
      <span role="status" aria-label="resolved vendor">
        {resolvedVendor.state === "resolved" ? resolvedVendor.label : "Unknown"}
      </span>
      {groupSummary ? (
        <span title={groupSummary.title}>
          {groupSummary.label}
          {typeof groupSummary.overflowCount === "number"
            ? `+${groupSummary.overflowCount}`
            : ""}
        </span>
      ) : null}
      {onOpenKeyDialog ? (
        <button type="button" onClick={onOpenKeyDialog}>
          key
        </button>
      ) : null}
      {onVerifyApi ? (
        <button type="button" onClick={onVerifyApi}>
          verify-api
        </button>
      ) : null}
      {onVerifyCliSupport ? (
        <button type="button" onClick={onVerifyCliSupport}>
          verify-cli
        </button>
      ) : null}
      {trailingContent ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto">
          {trailingContent}
        </div>
      ) : null}
    </div>
  ),
}))

vi.mock(
  "~/features/ModelList/presentation/ModelItem/ModelItemDescription",
  async (importOriginal) => {
    const { ModelItemDescription } =
      await importOriginal<
        typeof import("~/features/ModelList/presentation/ModelItem/ModelItemDescription")
      >()
    return {
      ModelItemDescription: (
        props: React.ComponentProps<typeof ModelItemDescription>,
      ) => {
        descriptionRenderSpy()
        return <ModelItemDescription {...props} />
      },
    }
  },
)

vi.mock("~/features/ModelList/presentation/ModelItem/ModelItemPricing", () => ({
  ModelItemPricing: ({
    showPricing,
    calculatedPrice,
  }: {
    showPricing: boolean
    calculatedPrice: CalculatedPrice
  }) => (
    <div
      data-testid="model-pricing"
      data-show-pricing={String(showPricing)}
      data-input-price={
        calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
          ? calculatedPrice.usdPerMillionTokens.input
          : undefined
      }
    />
  ),
}))

vi.mock("~/features/ModelList/presentation/ModelItem/ModelItemDetails", () => ({
  ModelItemDetails: () => <div data-testid="model-details" />,
}))

function createDefaultProps() {
  const model: ModelPricing = {
    model_name: "gpt-4o-mini",
    model_description: "Fast model",
    quota_type: 0,
    model_ratio: 1,
    model_price: 0,
    completion_ratio: 1,
    enable_groups: ["vip"],
    supported_endpoint_types: [],
  } as ModelPricing

  const calculatedPrice: CalculatedPrice = {
    kind: "token",
    usdPerMillionTokens: { input: 1, output: 2 },
  }

  return {
    model,
    resolvedVendor: { state: "unknown" } as const,
    calculatedPrice,
    exchangeRate: 7,
    priceDisplay: { target: CURRENCIES.USD },
    showEndpointTypes: false,
    groupRatios: {},
    groupContext: {
      accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
      supportedGroups: ["vip"],
      usableGroups: ["vip"],
      priceableGroups: [],
    },
    activeGroupContext: {
      activeUsableGroups: ["vip"],
      activePriceableGroups: [],
      actionGroups: ["vip"],
    },
    source: {
      kind: "account",
      account: {
        id: "account-1",
        name: "Account One",
        baseUrl: "https://account.example.invalid",
      },
      capabilities: {
        supportsPricing: true,
        supportsGroupFiltering: true,
        supportsAccountSummary: false,
        supportsTokenCompatibility: false,
        supportsCredentialVerification: false,
        supportsBatchCredentialVerification: false,
        supportsCliVerification: false,
      },
    } as any,
  }
}

function createExpandableProps() {
  const props = createDefaultProps()
  const groups = ["vip", "default"]
  props.model.enable_groups = groups
  props.groupContext = {
    ...props.groupContext,
    supportedGroups: groups,
    usableGroups: groups,
  }
  props.activeGroupContext = {
    ...props.activeGroupContext,
    activeUsableGroups: groups,
    actionGroups: ["vip"],
  }
  return props
}

const sampleWeights = { input: 80, output: 20, cacheRead: 0, cacheWrite: 0 }

async function pricedSample(id: Parameters<typeof loadModelCardSample>[0]) {
  const raw = (await loadModelCardSample(id)).items[0]!
  const [item] = calculateModelListPrices({
    rawItems: [raw],
    getGroupCandidates: () => undefined,
    comparisonCurrency: CURRENCIES.USD,
    priceComparisonWeights: sampleWeights,
  })
  return item!
}

describe("ModelItem", () => {
  it.each([
    { ratio: 1, large: false },
    { ratio: undefined, large: false },
    { ratio: 1, large: true },
  ])(
    "keeps the winning ID in both the best-group chip and its title (ratio $ratio, large $large)",
    async ({ ratio, large }) => {
      const props = createExpandableProps()
      const groups = large
        ? ["default", "vip", "a", "b", "c"]
        : ["default", "vip"]
      const offer = (id: string) => ({
        scope: { kind: OFFER_SCOPE.GROUP, id, label: "Gold" },
        multiplier: id === "default" ? ratio : 2,
      })
      renderWithProviders(
        <ModelItem
          {...props}
          model={{
            ...props.model,
            enable_groups: groups,
            groupDisplayNames: { default: "Gold", vip: "Gold" },
          }}
          groupContext={{
            ...props.groupContext,
            usableGroups: groups,
            supportedGroups: groups,
          }}
          groupRatios={
            ratio === undefined ? { vip: 2 } : { vip: 2, default: ratio }
          }
          effectiveGroup="default"
          effectiveOffer={offer("default")}
          readOfferPrices={(ids) => ids.map((id) => ({ offer: offer(id) }))}
          showsOptimalGroup
          onModelGroupChange={vi.fn()}
        />,
      )
      const expected =
        ratio === undefined ? "default · Gold" : "default · Gold (1x)"
      const winner = await screen.findByRole("button", { pressed: true })
      expect(winner).toHaveTextContent(
        `optimalGroup:${large ? "default · Gold (1×)" : expected}`,
      )
      expect(winner.textContent?.match(/\(1[x×]\)/g) ?? []).toHaveLength(
        ratio === undefined ? 0 : 1,
      )
      expect(winner).toHaveAttribute(
        "title",
        `optimalGroupWithinSelectedGroups:${expected}`,
      )
      expect(screen.getByRole("button", { name: /^vip · Gold/ })).toBeVisible()
    },
  )

  it("switches candidate group chips locally without locking the current chip", async () => {
    const item = await pricedSample("pm-candidates")
    const change = vi.fn()
    const user = userEvent.setup()
    render(
      <ModelItem {...item} showEndpointTypes onModelGroupChange={change} />,
    )
    const current = screen.getByRole("button", {
      name: /standard.*groupQuotes.currentRouteBadge/,
      pressed: true,
    })
    expect(current).toHaveTextContent("groupQuotes.lowest")
    await user.click(current)
    expect(change).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole("button", { name: /plus.*\+100%/, pressed: false }),
    )
    expect(change).toHaveBeenCalledWith("plus")
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).toHaveAttribute("aria-expanded", "false")
  })

  it("copies the current alias ID without changing groups and recovers from a denied clipboard", async () => {
    const props = createExpandableProps()
    const id = "supply-f7294d1"
    const groups = ["basic", "plus", "team", "pro", id]
    const offer = (key: string) => ({
      scope: {
        kind: OFFER_SCOPE.GROUP,
        id: key,
        label: key === id ? "Bedrock" : key,
      },
    })
    const user = userEvent.setup()
    const change = vi.fn()
    const copy = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("denied"))
    try {
      renderWithProviders(
        <ModelItem
          {...props}
          groupContext={{
            ...props.groupContext,
            usableGroups: groups,
            supportedGroups: groups,
          }}
          effectiveGroup={id}
          effectiveOffer={offer(id)}
          readOfferPrices={(ids) => ids.map((key) => ({ offer: offer(key) }))}
          onModelGroupChange={change}
        />,
      )
      const button = await screen.findByRole("button", {
        name: "directory.copy",
      })
      await user.click(button)
      expect(copy).toHaveBeenCalledWith(id)
      expect(toast.error).toHaveBeenCalledWith(
        "common:feedback.copyFailed",
        undefined,
      )
      await user.click(button)
      expect(toast.success).toHaveBeenCalledWith(
        "common:secret.copied",
        undefined,
      )
      expect(change).not.toHaveBeenCalled()
      expect(screen.queryByRole("searchbox")).toBeNull()
    } finally {
      copy.mockRestore()
    }
  })

  it("filters route facts by stable ID, keeping zero and missing distinct in the full panel", async () => {
    const props = createExpandableProps()
    const groups = Array.from({ length: 7 }, (_, index) => "supply-" + index)
    const offer = (id: string) => ({
      billingType: BILLING.TOKEN,
      scope: {
        kind: OFFER_SCOPE.ROUTE,
        id,
        label: id === "supply-6" ? "Late provider" : id,
        details:
          id === "supply-6" || id === "supply-5" || id === "excluded"
            ? [
                {
                  kind: DETAIL.CACHE_HIT_RATE,
                  percent: 0,
                  windowSeconds: 86400,
                  computedAtSeconds: 1797879551,
                },
                ...(id === "supply-5"
                  ? [{ kind: DETAIL.MEDIAN_TTFT, milliseconds: 200 } as const]
                  : []),
              ]
            : id === "supply-2"
              ? [{ kind: DETAIL.MEDIAN_TTFT, milliseconds: 85 }]
              : [],
      },
    })
    const change = vi.fn()
    const user = userEvent.setup()
    renderWithProviders(
      <ModelItem
        {...props}
        groupContext={{
          ...props.groupContext,
          usableGroups: groups,
          supportedGroups: groups,
        }}
        model={{
          ...props.model,
          publishedOffers: [...groups, "excluded"].map(offer),
        }}
        effectiveGroup="supply-6"
        effectiveOffer={offer("supply-6")}
        readOfferPrices={(ids) => ids.map((id) => ({ offer: offer(id) }))}
        onModelGroupChange={change}
      />,
    )
    const definitions = await screen.findAllByRole("definition")
    expect(screen.queryByRole("button", { name: "directory.panel" })).toBeNull()
    expect(screen.queryByRole("button", { name: /directory.info/ })).toBeNull()
    expect(definitions.map((el) => el.textContent)).toEqual(["—", "0%"])
    const coverage = screen.getByRole("button", {
      name: /directory.coverage.*3\/7/,
    })
    await user.click(coverage)
    expect(screen.getByRole("dialog")).toHaveTextContent("directory.none 4")
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("searchbox")).toBeNull()
    await user.click(screen.getByRole("button", { name: "directory.search" }))
    expect(screen.getByRole("searchbox")).toHaveFocus()
    await user.click(screen.getByRole("button", { name: "directory.panel" }))
    const dialog = within(screen.getByRole("dialog"))
    const list = within(
      dialog.getByRole("region", { name: "groupQuotes.allRoutes" }),
    )
    expect(dialog.getByText(/24 hr/)).toBeVisible()
    expect(dialog.getByTitle(/2026/)).toBeVisible()
    await user.click(dialog.getByRole("button", { name: /directory.has/ }))
    expect(list.getAllByRole("group")).toHaveLength(3)
    await user.click(dialog.getByRole("button", { name: /directory.both/ }))
    expect(list.getAllByRole("group")).toHaveLength(1)
    expect(list.getByRole("group", { name: "supply-5" })).toHaveTextContent(
      "0%",
    )
    await user.click(dialog.getByRole("button", { name: /directory.hit/ }))
    expect(
      list.getByRole("group", { name: "Late provider" }),
    ).toHaveTextContent("0%")
    expect(list.queryByRole("group", { name: "supply-2" })).toBeNull()
    await user.click(dialog.getByRole("button", { name: /directory.none/ }))
    expect(list.queryByText("0%")).toBeNull()
    expect(list.getByRole("group", { name: "supply-1" })).toHaveTextContent("—")
    await user.type(dialog.getByRole("searchbox"), "SUPPLY-6")
    expect(list.getByText("ui:searchableSelect.empty")).toBeVisible()
    await user.click(dialog.getByRole("button", { name: "directory.locate" }))
    expect(list.getByRole("button", { name: "Late provider" })).toHaveFocus()
    await user.click(dialog.getByRole("button", { name: "directory.back" }))
    expect(dialog.getByRole("searchbox")).toHaveValue("SUPPLY-6")
    await user.click(list.getByRole("button", { name: "emptySource.clearAll" }))
    await user.click(dialog.getByRole("button", { name: "directory.locate" }))
    await user.click(dialog.getByRole("button", { name: /directory.latency/ }))
    expect(dialog.queryByRole("button", { name: "directory.back" })).toBeNull()
    await user.type(dialog.getByRole("searchbox"), "supply-2")
    await user.click(list.getByRole("button", { name: "supply-2" }))
    expect(change).toHaveBeenCalledExactlyOnceWith("supply-2")
    await user.keyboard("{Escape}")
    expect(dialog.getByRole("searchbox")).toHaveValue("")
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it.each([OFFER_SCOPE.GROUP, OFFER_SCOPE.ROUTE] as const)(
    "limits collapsed %s quotes and keeps a late selection visible",
    async (kind) => {
      const props = createExpandableProps()
      const groups = Array.from({ length: 12 }, (_, i) => "option-" + i)
      const offer = (id: string) => ({ scope: { kind, id, label: id } })
      const read = vi.fn((ids: string[]) =>
        ids.map((id) => ({ offer: offer(id) })),
      )
      const user = userEvent.setup()
      render(
        <ModelItem
          {...props}
          groupContext={{
            ...props.groupContext,
            usableGroups: groups,
            supportedGroups: groups,
          }}
          effectiveGroup="option-11"
          effectiveOffer={offer("option-11")}
          onModelGroupChange={vi.fn()}
          readOfferPrices={read}
        />,
      )
      expect(
        screen.getByRole("button", { name: /option-11/, pressed: true }),
      ).toBeVisible()
      expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(3)
      if (kind === OFFER_SCOPE.ROUTE)
        expect(screen.getByText(/groupQuotes.allRoutes/)).toHaveTextContent(
          "(12)",
        )
      expect(read).toHaveBeenCalledWith(groups.slice(0, 4), undefined)
      const show = screen.getByRole("button", { name: /directory.expand/ })
      await user.click(show)
      expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(11)
      const search = screen.getByRole("searchbox")
      if (kind === OFFER_SCOPE.GROUP) {
        expect(search).toHaveFocus()
        expect(
          screen.queryByRole("button", { name: "directory.panel" }),
        ).toBeNull()
        expect(
          screen.queryByRole("button", { name: "directory.copy" }),
        ).toBeNull()
        expect(
          screen.queryByRole("button", {
            name: /directory.info|directory.supply/,
          }),
        ).toBeNull()
      } else expect(search).not.toHaveFocus()
      await user.type(search, "TION-1")
      expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(2)
      expect(screen.getByRole("button", { pressed: true })).toHaveTextContent(
        "option-11",
      )
      await user.clear(search)
      await user.type(search, "OPTION-9")
      expect(
        screen.getByRole("button", { name: /option-9/, pressed: false }),
      ).toBeVisible()
      expect(screen.queryByRole("button", { pressed: true })).toBeNull()
      if (kind === OFFER_SCOPE.ROUTE) {
        await user.click(
          screen.getByRole("button", { name: "directory.locate" }),
        )
        await user.type(search, "OPTION-9")
        expect(
          screen.queryByRole("button", { name: "directory.back" }),
        ).toBeNull()
        await user.click(
          screen.getByRole("button", { name: /directory.coverage/ }),
        )
        await user.keyboard("{Escape}")
        expect(search).toHaveValue("OPTION-9")
      } else {
        await user.type(search, "missing")
        expect(screen.getByText("ui:searchableSelect.empty")).toBeVisible()
        await user.click(
          screen.getByRole("button", { name: "common:actions.clear" }),
        )
        expect(search).toHaveFocus()
        expect(search).toHaveValue("")
        await user.type(search, "OPTION-9")
        await user.keyboard("{Escape}")
        expect(search).toHaveValue("")
        expect(search).toHaveFocus()
        await user.type(search, "missing")
        await user.tab()
        await user.tab()
        expect(
          screen.getByRole("button", { name: "common:actions.clear" }),
        ).toHaveFocus()
      }
      await user.keyboard("{Escape}")
      expect(search).toHaveValue("")
      if (kind === OFFER_SCOPE.GROUP) expect(search).toHaveFocus()
      expect(
        screen.getByRole("button", { name: /option-11/, pressed: true }),
      ).toBeVisible()
      await user.keyboard("{Escape}")
      expect(
        screen.getByRole("button", { name: /directory.expand/ }),
      ).toHaveFocus()
      expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(3)
    },
  )

  it("distinguishes automatic pricing from a manual route and lets the user restore it", async () => {
    const item = await pricedSample("rightcode")
    const change = vi.fn()
    const user = userEvent.setup()
    const props = {
      ...item,
      showEndpointTypes: true,
      isSelectedAccountRow: true,
      isPriceComparisonActive: true,
      onModelGroupChange: change,
    }
    const { rerender } = renderWithProviders(<ModelItem {...props} />)
    expect(await screen.findByText("groupQuotes.routeAuto")).toBeVisible()
    await user.click(screen.getByRole("combobox"))
    expect(
      screen.getByRole("option", { name: "groupQuotes.autoLowest" }),
    ).toBeVisible()
    await user.keyboard("{Escape}")

    rerender(<ModelItem {...props} selectedModelGroup={item.effectiveGroup} />)
    expect(screen.getByText("groupQuotes.routePinned")).toBeVisible()
    expect(screen.queryByText("groupQuotes.routeAuto")).toBeNull()
    await user.click(screen.getByRole("combobox"))
    await user.click(
      screen.getByRole("option", { name: "groupQuotes.restoreAuto" }),
    )
    expect(change).toHaveBeenCalledWith(undefined)
  })

  it.each(["rightcode", "foxcode", "pm-candidates", "ratios"] as const)(
    "compares %s in one selectable band and restores auto",
    async (id) => {
      const item = await pricedSample(id)
      const change = vi.fn()
      const user = userEvent.setup()
      const group = item.effectiveGroup!
      render(
        <ModelItem
          {...item}
          showEndpointTypes
          selectedModelGroup={group}
          onModelGroupChange={change}
        />,
      )
      const trigger = screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
      const route = id === "rightcode" || id === "foxcode"
      expect(trigger).toHaveTextContent(
        route ? /disclosure.routes/ : "disclosure.groups:2",
      )
      await user.click(trigger)
      expect(
        screen.getByRole("region", {
          name: route
            ? "groupQuotes.compareRoutes"
            : "groupQuotes.compareGroups",
        }),
      ).toBeVisible()
      if (id === "pm-candidates")
        expect(screen.getByText("groupQuotes.candidate")).toBeVisible()
      await user.click(
        screen.getByRole("button", {
          name: /groupQuotes.select:/,
          pressed: true,
        }),
      )
      expect(change).not.toHaveBeenCalled()
      await user.click(
        screen.getByRole("button", { name: "groupQuotes.restoreAuto" }),
      )
      expect(change).toHaveBeenCalledWith(undefined)
      expect(trigger).toHaveAttribute("aria-expanded", "true")
    },
  )

  it("uses the evaluated route for the summary and verification even when only alternatives are returned", async () => {
    const props = createExpandableProps()
    props.source.capabilities.supportsCredentialVerification = true
    const verify = vi.fn()
    const user = userEvent.setup()
    const price = (amount: number) => ({
      kind: "per-call" as const,
      usdPerCall: amount,
      publishedPricing: {
        source: { kind: "catalog" as const },
        schedule: [
          {
            id: "base",
            conditions: [],
            rates: {
              request: {
                amount,
                currency: "USD" as const,
                unit: "request" as const,
                per: 1,
              },
            },
          },
        ],
      },
    })
    const { container } = render(
      <ModelItem
        {...props}
        model={{ ...props.model, supported_endpoint_types: ["responses"] }}
        calculatedPrice={price(0.42)}
        isLowestPrice
        effectiveGroup="vip"
        effectiveOffer={{
          scope: { kind: OFFER_SCOPE.ROUTE, id: "vip", label: "Premium" },
        }}
        priceDisplay={{ showReference: false }}
        readOfferPrices={() => [
          {
            offer: {
              scope: {
                kind: OFFER_SCOPE.ROUTE,
                id: "default",
                label: "Default",
              },
            },
            price: price(0.08),
          },
        ]}
        onVerifyModel={verify}
      />,
    )
    expect(screen.queryByTestId("model-pricing")).not.toBeInTheDocument()
    expect(container).toHaveTextContent("$0.4200")
    expect(screen.getByText("lowestPrice")).toBeVisible()
    expect(container).not.toHaveTextContent("$0.0800")
    await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
    const current = screen.getByRole("listitem", { current: true })
    expect(current).toHaveTextContent("Premium")
    expect(current).toHaveTextContent("$0.4200")
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
    await user.click(screen.getByText("verify-api"))
    expect(verify).toHaveBeenCalledWith(
      props.source,
      props.model.model_name,
      ["vip"],
      ["responses"],
    )
  })

  it.each([false, true])("RightCode estimate (compare %s)", async (compare) => {
    const [raw] = loadModelCardSample("rightcode").items
    const user = userEvent.setup()
    const verify = vi.fn()
    const renderChannel = (id?: string, fixed = false, clear = false) => {
      const [item] = calculateModelListPrices({
        rawItems: [raw!],
        getGroupCandidates: () => (id ? [id] : undefined),
        expandGroups: fixed,
        isPriceComparisonActive: compare,
        comparisonCurrency: CURRENCIES.USD,
        priceComparisonWeights: sampleWeights,
      })
      return (
        <ModelItem
          {...item!}
          model={
            clear
              ? { ...item!.model, supported_endpoint_types: [] }
              : item!.model
          }
          exchangeRate={7}
          showEndpointTypes={false}
          priceDisplay={{ target: CURRENCIES.USD }}
          selectedModelGroup={id}
          onVerifyModel={verify}
        />
      )
    }
    const { rerender } = render(renderChannel())
    for (const [id, fixed, clear, group, endpoint] of [
      [undefined, false, false, "1", "responses"],
      ["2", false, false, "2", "messages"],
      ["1", false, false, "1", "responses"],
      ["2", true, false, "2", "messages"],
      ["2", false, true, "2", undefined],
      [undefined, false, false, "1", "responses"],
    ] as const) {
      rerender(renderChannel(id, fixed, clear))
      if (group === "1") {
        expect(screen.getByText("estimatedPrice")).toBeVisible()
      } else {
        expect(screen.queryByText("estimatedPrice")).not.toBeInTheDocument()
      }
      await user.click(screen.getByText("verify-api"))
      expect(verify).toHaveBeenLastCalledWith(
        raw!.source,
        "channel-model",
        [group],
        ...(endpoint ? [[endpoint]] : []),
      )
    }
  })

  it("verifies only the current FoxCode protocol on channel changes and restore", async () => {
    const raw = loadModelCardSample("foxcode").items[0]!
    const verify = vi.fn()
    const user = userEvent.setup()
    const channel = (id?: string) => {
      const [item] = calculateModelListPrices({
        rawItems: [raw],
        getGroupCandidates: () => (id ? [id] : undefined),
        comparisonCurrency: CURRENCIES.USD,
        priceComparisonWeights: sampleWeights,
      })
      return (
        <ModelItem
          {...item!}
          exchangeRate={7}
          showEndpointTypes
          priceDisplay={{ target: CURRENCIES.USD }}
          selectedModelGroup={id}
          onVerifyModel={verify}
        />
      )
    }
    const { rerender } = render(channel())
    for (const [id, group, protocol] of [
      [undefined, "priority", "openai"],
      ["standard", "standard", "anthropic"],
      ["missing", "missing", undefined],
      [undefined, "priority", "openai"],
    ] as const) {
      rerender(channel(id))
      await user.click(screen.getByText("verify-api"))
      expect(verify).toHaveBeenLastCalledWith(
        raw.source,
        "channel-token",
        [group],
        ...(protocol ? [[protocol]] : []),
      )
    }
  })

  it("keeps a single key-bound quote accessible below the source even without other details", async () => {
    const props = createDefaultProps()
    props.source.account.siteType = SITE_TYPES.SUB2API
    const offer = {
      scope: { kind: OFFER_SCOPE.KEY_BOUND, id: "vip", label: "VIP" },
    }
    render(
      <ModelItem
        {...props}
        effectiveGroup="vip"
        effectiveOffer={offer}
        readOfferPrices={() => [{ offer }]}
      />,
    )
    const toggle = screen.getByRole("button", {
      name: "disclosure.rates disclosure.expand",
    })
    expect(
      screen.getByText("Account One").compareDocumentPosition(toggle) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    await userEvent.click(toggle)
    const panel = screen.getByRole("group", { name: "disclosure.rates" })
    expect(
      screen.getByRole("region", { name: "groupQuotes.boundRates" }),
    ).toBeVisible()
    expect(screen.getByText("groupQuotes.boundReadOnly")).toBeVisible()
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /groupQuotes.select/ }),
    ).not.toBeInTheDocument()
    expect(panel).toContainElement(
      screen.getByRole("listitem", { current: true }),
    )
    expect(screen.queryByTestId("model-details")).not.toBeInTheDocument()
    await userEvent.click(toggle)
    expect(panel).not.toBeVisible()
  })

  it("opens BananaRouter routes and model details together below the source", async () => {
    const props = createExpandableProps()
    const user = userEvent.setup()
    const onModelGroupChange = vi.fn()
    const { container } = renderWithProviders(
      <ModelItem
        {...props}
        source={{
          ...props.source,
          account: {
            ...props.source.account,
            siteType: SITE_TYPES.BANANAROUTER,
          },
        }}
        model={{ ...props.model, supported_endpoint_types: ["openai"] }}
        showEndpointTypes
        effectiveGroup="vip"
        effectiveOffer={{
          scope: { kind: OFFER_SCOPE.ROUTE, id: "vip", label: "VIP" },
        }}
        onModelGroupChange={onModelGroupChange}
        readOfferPrices={(ids) =>
          ids.map((id) => ({
            offer: { scope: { kind: OFFER_SCOPE.ROUTE, id, label: id } },
          }))
        }
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const toggle = screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
    expect(toggle).toHaveTextContent("disclosure.routes:2")
    expect(toggle).toHaveTextContent("disclosure.expand")
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(container.firstElementChild).toContainElement(toggle)
    expect(
      screen.queryByRole("button", { name: "groupQuotes.viewRoute" }),
    ).not.toBeInTheDocument()
    const panel = document.getElementById(
      toggle.getAttribute("aria-controls")!,
    )!
    expect(panel).toBeInTheDocument()
    expect(panel).not.toBeVisible()

    toggle.focus()
    await user.keyboard("{Enter}")
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(toggle).toHaveTextContent("disclosure.collapse")
    expect(
      toggle.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(panel).toHaveFocus()
    expect(panel).toHaveAccessibleName("disclosure.routes:2")
    expect(
      screen.getByRole("heading", { name: "groupQuotes.compareRoutes" }),
    ).toBeVisible()
    expect(screen.getByText("groupQuotes.autoRoute:VIP")).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "groupQuotes.select:VIP" }),
    )
    expect(onModelGroupChange).toHaveBeenCalledWith("vip")
    expect(panel).toBeVisible()
    const source = screen.getByText("Account One")
    expect(
      source.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    const route = screen.getByRole("button", {
      name: "groupQuotes.select:default",
    })
    const details = screen.getByTestId("model-details")
    expect(panel).toContainElement(route)
    expect(panel).toContainElement(details)
    expect(
      route.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    await user.click(route)
    expect(onModelGroupChange).toHaveBeenCalledWith("default")
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    await user.click(toggle)
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(panel).not.toBeVisible()
  })

  it("uses the same bottom disclosure for the OpenRouter provider catalog without route counts", async () => {
    const props = createExpandableProps()
    const { container } = render(
      <ModelItem
        {...props}
        sourceIdentity={createProviderCatalogModelListSourceIdentity({
          sourceId: "openrouter-public",
          provider: SITE_TYPES.OPENROUTER,
          providerName: "OpenRouter",
        })}
      />,
    )

    const toggle = screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
    expect(container.firstElementChild).toContainElement(toggle)
    expect(toggle).toHaveAccessibleName("disclosure.details disclosure.expand")
    await userEvent.click(toggle)
    expect(toggle).toHaveAccessibleName(
      "disclosure.details disclosure.collapse",
    )
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!)
    expect(
      toggle.compareDocumentPosition(panel!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(panel).toContainElement(screen.getByTestId("model-details"))
  })

  it("does not offer expansion for a BananaRouter card with one flat route and no details", () => {
    const props = createDefaultProps()
    renderWithProviders(
      <ModelItem
        {...props}
        source={{
          ...props.source,
          account: {
            ...props.source.account,
            siteType: SITE_TYPES.BANANAROUTER,
          },
        }}
        effectiveGroup="vip"
        effectiveOffer={{
          scope: { kind: OFFER_SCOPE.ROUTE, id: "vip", label: "VIP" },
        }}
        readOfferPrices={() => [
          {
            offer: {
              scope: { kind: OFFER_SCOPE.ROUTE, id: "vip", label: "VIP" },
            },
          },
        ]}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByText(props.model.model_name)).toBeVisible()
    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).not.toBeInTheDocument()
  })

  it("keeps unpriced native routes selectable without inventing a current route", async () => {
    const props = createExpandableProps()
    const routes = props.groupContext.usableGroups.map((id) => ({
      scope: { kind: OFFER_SCOPE.ROUTE, id, label: id },
      billingType: BILLING.TOKEN,
    }))
    const change = vi.fn()
    const user = userEvent.setup()
    render(
      <ModelItem
        {...props}
        model={{ ...props.model, publishedOffers: routes }}
        activeGroupContext={{
          ...props.activeGroupContext,
          actionGroups: props.groupContext.usableGroups,
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          billingMode: "token",
        }}
        readOfferPrices={() => routes.map((offer) => ({ offer }))}
        onModelGroupChange={change}
      />,
    )
    await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
    expect(
      screen.getByRole("heading", { name: "groupQuotes.compareRoutes" }),
    ).toBeVisible()
    expect(screen.queryByRole("button", { pressed: true })).toBeNull()
    expect(
      screen.queryByText(
        /groupQuotes.autoRoute|groupQuotes.relativeToRoute|groupQuotes.lowest/,
      ),
    ).toBeNull()
    expect(screen.getByRole("group", { name: "vip" })).toHaveTextContent(
      "groupQuotes.noQuote",
    )
    await user.click(
      screen.getByRole("button", {
        name: "vip",
        pressed: false,
      }),
    )
    expect(change).toHaveBeenCalledWith("vip")
  })

  it("retains a pinned group with no rate beyond the initial preview", () => {
    const props = createExpandableProps()
    const groups = ["a", "b", "c", "d", "vip"]
    render(
      <ModelItem
        {...props}
        groupContext={{
          ...props.groupContext,
          usableGroups: groups,
          supportedGroups: groups,
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          billingMode: "token",
        }}
        selectedModelGroup="vip"
        onModelGroupChange={vi.fn()}
        readOfferPrices={(ids) =>
          ids.map((id) => ({
            offer: { scope: { kind: OFFER_SCOPE.GROUP, id, label: id } },
          }))
        }
      />,
    )
    expect(
      screen.getByRole("button", {
        name: /vip.*groupQuotes.noQuote/,
        pressed: true,
      }),
    ).toBeVisible()
    expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(3)
  })

  it("marks a pinned unpriced group as current in the offer disclosure", async () => {
    const props = createExpandableProps()
    const groups = ["default", "vip"]
    const user = userEvent.setup()
    const onModelGroupChange = vi.fn()
    render(
      <ModelItem
        {...props}
        model={{ ...props.model, enable_groups: groups }}
        groupContext={{
          ...props.groupContext,
          supportedGroups: groups,
          usableGroups: groups,
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          billingMode: "token",
        }}
        selectedModelGroup="vip"
        onModelGroupChange={onModelGroupChange}
        readOfferPrices={(ids) =>
          ids.map((id) => ({
            offer: { scope: { kind: OFFER_SCOPE.GROUP, id, label: id } },
          }))
        }
      />,
    )
    expect(
      screen.queryByRole("button", { name: "groupQuotes.view" }),
    ).not.toBeInTheDocument()
    const trigger = screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
    await user.click(trigger)
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("button", {
        name: /vip.*groupQuotes.noQuote.*groupQuotes.currentRouteBadge/,
        pressed: true,
      }),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: /^default.*groupQuotes.noQuote/,
        pressed: false,
      }),
    )
    expect(onModelGroupChange).toHaveBeenCalledWith("default")
    await user.click(
      screen.getByRole("button", { name: "groupQuotes.restoreAuto" }),
    )
    expect(onModelGroupChange).toHaveBeenCalledWith(undefined)
    expect(
      screen.getByRole("button", {
        name: "groupQuotes.select:vip",
        pressed: true,
      }),
    ).toBeVisible()
    await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).toHaveAttribute("aria-expanded", "false")
  })

  it("labels route selection separately and switches a route in place", async () => {
    const user = userEvent.setup()
    const props = createExpandableProps()
    const onModelGroupChange = vi.fn()
    const routes = ["route-a", "route-b"]
    render(
      <ModelItem
        {...props}
        model={{ ...props.model, enable_groups: routes }}
        groupContext={{
          ...props.groupContext,
          supportedGroups: routes,
          usableGroups: routes,
        }}
        activeGroupContext={{
          activeUsableGroups: routes,
          activePriceableGroups: routes,
          actionGroups: ["route-a"],
        }}
        effectiveGroup="route-a"
        effectiveOffer={{
          scope: { kind: OFFER_SCOPE.ROUTE, id: "route-a", label: "Route A" },
        }}
        onModelGroupChange={onModelGroupChange}
        readOfferPrices={(ids) =>
          ids.map((id) => ({
            offer: {
              scope: {
                kind: OFFER_SCOPE.ROUTE,
                id,
                label: id === "route-a" ? "Route A" : "Route B",
              },
            },
          }))
        }
      />,
    )

    expect(
      screen.getByRole("combobox", {
        name: "groupQuotes.currentRoute:route-a",
      }),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "Route B", pressed: false }),
    )
    expect(onModelGroupChange).toHaveBeenCalledWith("route-b")
  })

  it("hides the capabilities button without displayable capabilities", () => {
    const props = createDefaultProps()
    const { rerender } = render(<ModelItem {...props} />)
    const button = () =>
      screen.queryByRole("button", { name: "modelCapabilityFilter.label" })
    expect(button()).not.toBeInTheDocument()

    rerender(
      <ModelItem
        {...props}
        modelMetadata={{
          id: "gpt-4o-mini",
          name: "GPT-4o mini",
          provider_id: "openai",
          modalities: { input: ["text"], output: ["text"] },
        }}
      />,
    )
    expect(button()).not.toBeInTheDocument()
  })

  it("keeps the source and capability count before the price summary", () => {
    const props = createDefaultProps()
    render(
      <ModelItem
        {...props}
        modelMetadata={{
          id: "gpt-4o-mini",
          name: "GPT-4o mini",
          provider_id: "openai",
          capabilities: { reasoning: true },
          modalities: { input: ["text", "image"], output: ["text"] },
        }}
      />,
    )

    const price = screen.getByTestId("model-pricing")
    const capability = screen.getByRole("button", {
      name: "modelCapabilityFilter.label",
    })
    for (const control of [screen.getByText("Account One"), capability]) {
      expect(
        control.compareDocumentPosition(price) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
    expect(capability).toHaveTextContent("2")
  })

  it("links to the pricing source when the reference offers are open", async () => {
    const props = createDefaultProps()
    const sourceUrl = "https://midcode.cc/models"
    const user = userEvent.setup()
    render(
      <ModelItem
        {...props}
        model={{
          ...props.model,
          price_metadata: {
            source: "provider-catalog",
            precision: "unavailable",
            source_url: sourceUrl,
          },
        }}
        referenceOfferIds={["vip"]}
        readOfferPrices={() => [
          {
            offer: {
              scope: { kind: OFFER_SCOPE.REFERENCE, id: "vip", label: "VIP" },
            },
          },
        ]}
      />,
    )
    expect(screen.queryByRole("link", { name: "scenario.source" })).toBeNull()
    await user.click(screen.getByRole("button", { name: "groupQuotes.view" }))
    expect(
      screen.getByRole("link", { name: "scenario.source" }),
    ).toHaveAttribute("href", sourceUrl)
  })

  it("puts the active provider pricing group first while keeping the other available groups", () => {
    const props = createDefaultProps()
    const groups = ["promo", "standard"]
    render(
      <ModelItem
        {...props}
        model={{
          ...props.model,
          publishedOffers: [
            {
              scope: {
                kind: OFFER_SCOPE.ROUTE,
                id: "standard",
                label: "Default",
              },
              billingType: BILLING.PER_CALL,
            },
          ],
          groupDisplayNames: { promo: "Special offer", standard: "Default" },
        }}
        effectiveGroup="standard"
        groupContext={{
          ...props.groupContext,
          supportedGroups: groups,
          usableGroups: groups,
        }}
      />,
    )

    expect(screen.getByText("Default+1")).toHaveAttribute(
      "title",
      "currentUsableGroups: Default, Special offer",
    )
  })

  it("selects and clears the quote group through the latest callback without rerendering the offer", async () => {
    const props = createDefaultProps()
    props.model.enable_groups = ["default", "vip"]
    props.groupContext.supportedGroups = ["default", "vip"]
    props.groupContext.usableGroups = ["default", "vip"]
    props.activeGroupContext.activeUsableGroups = ["default", "vip"]
    const previousChange = vi.fn()
    const nextChange = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(
      <ModelItem {...props} onModelGroupChange={previousChange} />,
    )
    descriptionRenderSpy.mockClear()
    rerender(<ModelItem {...props} onModelGroupChange={nextChange} />)
    expect(descriptionRenderSpy).not.toHaveBeenCalled()

    await user.click(
      screen.getByRole("combobox", { name: "modelGroupQuickSelect" }),
    )
    await user.click(screen.getByRole("option", { name: "vip" }))
    expect(nextChange).toHaveBeenLastCalledWith("vip")
    expect(previousChange).not.toHaveBeenCalled()

    rerender(
      <ModelItem
        {...props}
        onModelGroupChange={nextChange}
        selectedModelGroup="vip"
      />,
    )
    await user.click(
      screen.getByRole("combobox", { name: "modelGroupQuickSelect" }),
    )
    await user.click(
      screen.getByRole("option", { name: "allAccountGroups (2)" }),
    )
    expect(nextChange).toHaveBeenLastCalledWith(undefined)
  })

  it("reuses an unchanged offer while calling its latest actions and updating changed data", async () => {
    const user = userEvent.setup()
    const props = createExpandableProps()
    props.source.capabilities.supportsCredentialVerification = true
    const previousVerify = vi.fn()
    const nextVerify = vi.fn()
    const previousExpand = vi.fn()
    const nextExpand = vi.fn()
    const { rerender } = render(
      <ModelItem
        {...props}
        onVerifyModel={previousVerify}
        isExpanded={false}
        onToggleExpand={previousExpand}
      />,
    )
    descriptionRenderSpy.mockClear()
    const sameOffer = structuredClone(props)

    rerender(
      <ModelItem
        {...sameOffer}
        onVerifyModel={nextVerify}
        isExpanded={false}
        onToggleExpand={nextExpand}
      />,
    )
    expect(descriptionRenderSpy).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "verify-api" }))
    await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
    expect(previousVerify).not.toHaveBeenCalled()
    expect(previousExpand).not.toHaveBeenCalled()
    expect(nextVerify).toHaveBeenCalledWith(sameOffer.source, "gpt-4o-mini", [
      "vip",
    ])
    expect(nextExpand).toHaveBeenCalledOnce()

    rerender(
      <ModelItem
        {...sameOffer}
        model={{ ...sameOffer.model, model_name: "updated-model" }}
        onVerifyModel={nextVerify}
        isExpanded={true}
        onToggleExpand={nextExpand}
      />,
    )
    expect(screen.getByText("updated-model")).toBeVisible()
    expect(screen.getByTestId("model-details")).toBeVisible()
    expect(descriptionRenderSpy).toHaveBeenCalledOnce()
    await user.click(screen.getByRole("button", { name: "verify-api" }))
    expect(nextVerify).toHaveBeenLastCalledWith(
      sameOffer.source,
      "updated-model",
      ["vip"],
    )

    rerender(
      <ModelItem
        {...sameOffer}
        calculatedPrice={{
          kind: "token",
          usdPerMillionTokens: { input: 3, output: 4 },
        }}
        onVerifyModel={nextVerify}
        isExpanded={false}
        onToggleExpand={nextExpand}
      />,
    )
    expect(screen.getByTestId("model-pricing")).toHaveAttribute(
      "data-input-price",
      "3",
    )

    rerender(<ModelItem {...sameOffer} />)
    expect(screen.queryByRole("button", { name: "verify-api" })).toBeNull()
  })

  it("keeps the expanded comparison offer fixed to its group", () => {
    const props = createDefaultProps()
    props.model.enable_groups = ["default", "vip"]
    props.groupContext.supportedGroups = ["default", "vip"]
    props.groupContext.usableGroups = ["default", "vip"]
    props.activeGroupContext.activeUsableGroups = ["default", "vip"]
    const onModelGroupChange = vi.fn()
    const { rerender } = render(
      <ModelItem {...props} onModelGroupChange={onModelGroupChange} />,
    )
    expect(
      screen.getByRole("combobox", { name: "modelGroupQuickSelect" }),
    ).toBeVisible()
    expect(screen.getByText("default+1")).toBeVisible()
    rerender(
      <ModelItem
        {...props}
        onModelGroupChange={onModelGroupChange}
        comparisonGroup="vip"
      />,
    )
    expect(
      screen.queryByRole("combobox", { name: "modelGroupQuickSelect" }),
    ).toBeNull()
    expect(screen.getByText("vip", { exact: true })).toHaveAttribute(
      "title",
      "currentUsableGroups: vip",
    )
    expect(screen.queryByText("default+1")).not.toBeInTheDocument()
  })

  it("hides expansion when a flat request price has no additional details", () => {
    const props = createDefaultProps()
    props.model.quota_type = 1
    props.source.capabilities.supportsGroupFiltering = false
    render(
      <ModelItem
        {...props}
        groupContext={{
          ...props.groupContext,
          accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
        }}
        calculatedPrice={{
          kind: "per-call",
          usdPerCall: 1,
          isComparisonActive: false,
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: [
              {
                id: "base",
                conditions: [],
                rates: {
                  request: {
                    amount: 1,
                    currency: "USD",
                    per: 1,
                    unit: "request",
                  },
                },
              },
            ],
          },
        }}
      />,
    )
    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).not.toBeInTheDocument()
  })

  it("hides expansion for an unknown key group with no renderable pricing details", () => {
    const props = createDefaultProps()
    props.model.quota_type = 0
    props.source.capabilities.supportsPricing = false
    props.model.price_metadata = {
      unavailable_reason: "key-group-unknown",
    } as any
    render(
      <ModelItem
        {...props}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          billingMode: "per-call",
        }}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.UNKNOWN,
          supportedGroups: [],
          usableGroups: [],
          priceableGroups: [],
        }}
        activeGroupContext={{
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        }}
      />,
    )

    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).not.toBeInTheDocument()
  })
  it("cannot write a provider preference without a container action", () => {
    const props = createDefaultProps()
    render(
      <ModelItem
        {...props}
        source={{
          ...props.source,
          account: buildDisplaySiteData({ siteType: SITE_TYPES.RELAYFOR }),
        }}
        model={{
          ...props.model,
          providerGroup: {
            selected: "standard",
            options: [{ value: "standard", available: true }],
          },
        }}
      />,
    )
    expect(
      screen.queryByRole("button", { name: "providerGroup.action" }),
    ).not.toBeInTheDocument()
  })
  it.each([true, false])(
    "delegates official routing once and refreshes only on success (accepted=%s)",
    async (accepted) => {
      const props = createDefaultProps()
      const updateGroup = vi.fn().mockResolvedValue({})
      if (!accepted)
        updateGroup.mockRejectedValueOnce(new Error("Rejected by provider"))
      const capabilitySpy = vi
        .spyOn(siteCapabilities, "getSiteTypeCapabilities")
        .mockReturnValue({
          siteType: SITE_TYPES.RELAYFOR,
          account: { modelPricing: { fetchPricing: vi.fn(), updateGroup } },
        })
      const onCatalogChanged = vi.fn()
      const user = userEvent.setup()
      render(
        <VirtuosoMockContext.Provider
          value={{ viewportHeight: 600, itemHeight: 120 }}
        >
          <ModelDisplay
            verificationSummariesByKey={{}}
            priceDisplay={{ target: CURRENCIES.USD }}
            showEndpointTypes={false}
            handleGroupClick={vi.fn()}
            onCatalogChanged={onCatalogChanged}
            models={[
              {
                ...props,
                comparableModelIdentity: {
                  key: "gpt-4o-mini",
                  displayName: "gpt-4o-mini",
                },
                source: {
                  ...props.source,
                  account: buildDisplaySiteData({
                    id: "relayfor-account",
                    siteType: SITE_TYPES.RELAYFOR,
                    baseUrl: "https://relayfor.xyz",
                  }),
                },
                model: {
                  ...props.model,
                  providerGroup: {
                    selected: "standard",
                    options: [
                      { value: "standard", available: true },
                      { value: "premium", available: true },
                    ],
                  },
                },
              },
            ]}
          />
        </VirtuosoMockContext.Provider>,
      )
      await user.click(
        screen.getByRole("button", { name: "providerGroup.action" }),
      )
      await user.click(screen.getByRole("combobox"))
      await user.click(screen.getByRole("option", { name: "premium" }))
      expect(updateGroup).not.toHaveBeenCalled()
      expect(onCatalogChanged).not.toHaveBeenCalled()
      await user.click(
        screen.getByRole("button", { name: "providerGroup.apply" }),
      )
      expect(updateGroup).toHaveBeenCalledOnce()
      expect(updateGroup).toHaveBeenCalledWith(
        expect.objectContaining({ baseUrl: "https://relayfor.xyz" }),
        props.model.model_name,
        "premium",
      )
      if (accepted) {
        expect(onCatalogChanged).toHaveBeenCalledOnce()
        expect(updateGroup).toHaveBeenCalledBefore(onCatalogChanged)
      } else {
        expect(await screen.findByRole("alert")).toHaveTextContent(
          "providerGroup.refreshRequired",
        )
        expect(screen.getByText(/providerGroup.label.*standard/)).toBeVisible()
        expect(onCatalogChanged).not.toHaveBeenCalled()
      }
      capabilitySpy.mockRestore()
    },
  )
  it("marks a full-site fallback catalog on its model row", () => {
    const props = createDefaultProps()
    props.source.capabilities.supportsPricing = false
    props.source.capabilities.supportsGroupFiltering = false
    const { rerender } = render(
      <ModelItem {...props} isProviderCatalogFallback />,
    )
    expect(
      screen.getByText("providerCatalogFallbackNotice.badge"),
    ).toBeInTheDocument()
    rerender(<ModelItem {...props} />)
    expect(
      screen.queryByText("providerCatalogFallbackNotice.badge"),
    ).not.toBeInTheDocument()
  })

  it("reveals the full provider description only inside model details", async () => {
    const user = userEvent.setup()
    const props = createExpandableProps()
    props.model.presentation = { descriptionInDetails: true }
    renderWithProviders(<ModelItem {...props} />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    expect(screen.queryByTitle("Fast model")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "disclosure.details disclosure.expand",
      }),
    )
    expect(screen.getByTitle("Fast model")).toBeVisible()
    expect(screen.getByTitle("Fast model").style.webkitLineClamp).toBeFalsy()
  })

  it("focuses the panel from the single account disclosure and collapses it again", async () => {
    const user = userEvent.setup()
    const props = createExpandableProps()
    props.source.account.siteType = SITE_TYPES.NEW_API
    render(<ModelItem {...props} />)
    const toggle = screen.getByRole("button", {
      name: "disclosure.details disclosure.expand",
    })
    expect(screen.queryByTestId("model-details")).not.toBeInTheDocument()
    toggle.focus()
    await user.keyboard("{Enter}")
    const panel = screen.getByRole("group", { name: "disclosure.details" })
    expect(panel).toHaveFocus()
    expect(panel).toContainElement(screen.getByTestId("model-details"))
    await user.click(toggle)
    expect(panel).not.toBeVisible()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
  })

  it("passes the supplied resolved vendor to the row header unchanged", () => {
    render(
      <ModelItem
        {...createExpandableProps()}
        resolvedVendor={{
          state: "resolved",
          kind: "known",
          key: "known:anthropic",
          knownId: "anthropic",
          label: "Anthropic",
          source: "publisher-evidence",
        }}
      />,
    )

    expect(
      screen.getByRole("status", { name: "resolved vendor" }),
    ).toHaveTextContent("Anthropic")
  })

  it("uses a connected row surface only for comparison offers", () => {
    const { container, rerender } = render(
      <ModelItem {...createDefaultProps()} />,
    )

    expect(container.firstElementChild).toHaveClass("rounded-lg")
    expect(container.firstElementChild).not.toHaveClass("rounded-none")

    rerender(
      <ModelItem
        {...createExpandableProps()}
        isComparisonOffer={true}
        isLowestPrice={true}
      />,
    )

    expect(container.firstElementChild).toHaveClass("rounded-none")
    expect(container.firstElementChild).not.toHaveClass("border-l-2")
    expect(container.firstElementChild).not.toHaveClass("opacity-75")
  })

  it("shows local no-usable guidance for known-empty group access", () => {
    const props = createDefaultProps()

    render(
      <ModelItem
        {...props}
        model={{ ...props.model, enable_groups: ["vip", "default"] }}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
          supportedGroups: ["vip", "default"],
          usableGroups: [],
          priceableGroups: [],
        }}
        activeGroupContext={{
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        }}
      />,
    )

    expect(screen.getByText("noUsableGroupsForModel")).toBeInTheDocument()
    expect(screen.queryByText(/^clickSwitchGroup:/)).not.toBeInTheDocument()
    expect(screen.queryByText(/^availableGroups:/)).not.toBeInTheDocument()
  })

  it("preserves unknown catalog rows without showing no-usable guidance", () => {
    const props = createDefaultProps()

    render(
      <ModelItem
        {...props}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.UNKNOWN,
          supportedGroups: ["vip"],
          usableGroups: [],
          priceableGroups: [],
        }}
        activeGroupContext={{
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        }}
      />,
    )

    expect(screen.queryByText("noUsableGroupsForModel")).not.toBeInTheDocument()
  })

  it("renders token-scoped account labels from source identity", () => {
    render(
      <ModelItem
        {...createDefaultProps()}
        sourceIdentity={createLegacyAccountTokenSourceIdentity({
          accountId: "account-1",
          tokenId: 41,
          tokenName: "VIP runtime key",
        })}
      />,
    )

    expect(
      screen.getByText("Account One / VIP runtime key"),
    ).toBeInTheDocument()
  })

  it("explains Vercel plan restrictions without expanding the model card", () => {
    const model = parseVercelCatalogModel({
      id: "deepseek/deepseek-v4.1-flash-1017",
      type: "language",
      model_eligibility: {
        status: "ineligible",
        category: "policy",
        reason: "plan_restricted",
        evaluated_runtime: "http",
      },
    })!
    const snapshot = createVercelCatalogSnapshot([model])

    const { container } = render(
      <ModelItem {...createDefaultProps()} model={snapshot.data[0]!} />,
    )

    expect(screen.getByText("availability.unavailable")).toBeVisible()
    expect(screen.getByText("displayFacts.planRestricted")).toBeVisible()
    expect(container.firstElementChild).not.toHaveClass("opacity-75")
  })

  it.each([
    { status: "eligible", reason: "plan_restricted", shownReason: null },
    { status: "ineligible", reason: undefined, shownReason: null },
    {
      status: "ineligible",
      reason: "provider_policy_changed",
      shownReason: "provider_policy_changed",
    },
  ])(
    "handles Vercel eligibility $status with reason $reason",
    ({ status, reason, shownReason }) => {
      const model = parseVercelCatalogModel({
        id: "vercel/test",
        model_eligibility: { status, reason },
      })!
      const snapshot = createVercelCatalogSnapshot([model])

      render(<ModelItem {...createDefaultProps()} model={snapshot.data[0]!} />)

      if (shownReason) {
        expect(screen.getByText("availability.unavailable")).toBeVisible()
        expect(screen.getByText("availability.restrictedHint")).toBeVisible()
        expect(
          screen.getByRole("button", { name: "availability.details" }),
        ).toBeEnabled()
        expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
      } else {
        expect(screen.queryByText("displayFacts.unavailableReason")).toBeNull()
        expect(screen.queryByText("displayFacts.planRestricted")).toBeNull()
      }
    },
  )

  it("keeps explicitly unknown Vercel eligibility unconfirmed and preserves manual verification", async () => {
    const props = createDefaultProps()
    const onVerifyModel = vi.fn()
    const model = parseVercelCatalogModel({
      id: "vercel/unknown-model",
      model_eligibility: { status: "unknown" },
    })!
    const snapshot = createVercelCatalogSnapshot([model])
    expect(snapshot.data[0]!.availability?.available).toBeNull()
    const { container } = render(
      <ModelItem
        {...props}
        model={snapshot.data[0]!}
        source={{
          ...props.source,
          capabilities: {
            ...props.source.capabilities,
            supportsCredentialVerification: true,
          },
        }}
        onVerifyModel={onVerifyModel}
      />,
    )
    expect(screen.getByText("availability.unknown")).toBeVisible()
    expect(screen.queryByText("availability.unavailable")).toBeNull()
    expect(container.firstElementChild).not.toHaveClass("opacity-75")
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "verify-api" }))
    expect(onVerifyModel).toHaveBeenCalled()
  })

  it("keeps manual verification usable when the provider explicitly denies access", async () => {
    const props = createDefaultProps()
    const onVerifyModel = vi.fn()
    render(
      <ModelItem
        {...props}
        model={{
          ...props.model,
          availability: { available: false, reason: "policy_changed" },
        }}
        source={{
          ...props.source,
          capabilities: {
            ...props.source.capabilities,
            supportsCredentialVerification: true,
          },
        }}
        onVerifyModel={onVerifyModel}
      />,
    )
    expect(screen.getByText("availability.unavailable")).toBeVisible()
    const user = userEvent.setup()
    await user.click(screen.getByRole("button", { name: "verify-api" }))
    expect(onVerifyModel).toHaveBeenCalled()
    await user.hover(
      screen.getByRole("button", { name: "availability.details" }),
    )
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "policy_changed",
    )
  })

  it("renders provider-selected facts and keeps unsupported actions absent during keyboard expansion", async () => {
    const user = userEvent.setup()
    const props = createDefaultProps()

    render(
      <ModelItem
        {...props}
        model={{
          ...props.model,
          presentation: {
            summaryFacts: [
              {
                type: MODEL_DISPLAY_FACT_TYPES.StringList,
                label: MODEL_DISPLAY_FACT_LABELS.OutputModalities,
                values: ["text", "image"],
              },
            ],
            sections: [
              {
                id: "specifications",
                label: MODEL_DISPLAY_SECTION_LABELS.Specifications,
                facts: [
                  {
                    type: MODEL_DISPLAY_FACT_TYPES.TokenQuantity,
                    label: MODEL_DISPLAY_FACT_LABELS.MaximumOutputTokens,
                    value: 8192,
                  },
                ],
              },
            ],
          },
        }}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
          supportedGroups: [],
          usableGroups: [],
          priceableGroups: [],
        }}
        activeGroupContext={{
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        }}
        source={{
          ...props.source,
          capabilities: {
            ...props.source.capabilities,
            supportsGroupFiltering: false,
            supportsTokenCompatibility: false,
            supportsCredentialVerification: false,
            supportsBatchCredentialVerification: false,
            supportsCliVerification: false,
          },
        }}
        onOpenModelKeyDialog={vi.fn()}
        onVerifyModel={vi.fn()}
        onVerifyCliSupport={vi.fn()}
      />,
    )

    expect(
      screen.getByText("displayFacts.outputModalities"),
    ).toBeInTheDocument()
    expect(screen.getByText("text")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "key" })).toBeNull()
    expect(screen.queryByRole("button", { name: "verify-api" })).toBeNull()
    expect(screen.queryByRole("button", { name: "verify-cli" })).toBeNull()

    const expandButton = screen.getByRole("button", {
      name: "disclosure.specs disclosure.expand",
    })
    expandButton.focus()
    await user.keyboard("{Enter}")

    expect(screen.getByTestId("model-presentation-details")).toBeInTheDocument()
    expect(
      screen.getByText("displayFacts.maximumOutputTokens"),
    ).toBeInTheDocument()
    expect(screen.getByText("displayFacts.tokenCount")).toBeInTheDocument()
  })

  it("keeps native per-call facts and published pricing on one compact row", async () => {
    const props = createDefaultProps()
    renderWithProviders(
      <ModelItem
        {...props}
        model={{
          ...props.model,
          presentation: {
            summaryLayout: MODEL_PRESENTATION_SUMMARY_LAYOUTS.Inline,
            summaryFacts: [
              {
                type: MODEL_DISPLAY_FACT_TYPES.Text,
                label: MODEL_DISPLAY_FACT_LABELS.NativeRequestPrice,
                value: "1 幕票",
                unit: "request",
              },
            ],
          },
          price_metadata: {
            source: "provider-catalog",
            precision: "exact",
            usd_to_cny_rate: 7.2,
          },
        }}
        calculatedPrice={{
          kind: "per-call",
          usdPerCall: 0.0020833333333333333,
        }}
      />,
    )

    const facts = await screen.findByTestId("model-display-fact")
    expect(facts).toHaveTextContent("1 幕票/scenario.requestUnit")
    const summaryRow = facts.parentElement?.parentElement
    const pricing = screen.getByTestId("model-pricing")

    expect(summaryRow).toContainElement(pricing)
    expect(summaryRow).toHaveClass("flex", "flex-wrap")
  })

  it("copies the exact request model id when a readable display name is present", async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })
    const props = createDefaultProps()

    render(
      <ModelItem
        {...props}
        model={{
          ...props.model,
          model_name: "example/request-model-id",
          display_name: "Readable Model Name",
        }}
      />,
    )

    await user.click(screen.getByRole("button", { name: "copy-model-name" }))

    expect(writeText).toHaveBeenCalledWith("example/request-model-id")
  })

  it("shows shared copy feedback when the clipboard rejects the model ID", async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("Clipboard unavailable"))
    const props = createDefaultProps()
    render(<ModelItem {...props} />)

    try {
      await user.click(screen.getByRole("button", { name: "copy-model-name" }))

      expect(writeText).toHaveBeenCalledWith(props.model.model_name)
      expect(toast.error).toHaveBeenCalledWith("common:feedback.copyFailed")
      expect(toast.success).not.toHaveBeenCalled()
    } finally {
      writeText.mockRestore()
    }
  })

  it("summarizes model groups in the row header without showing availability status", () => {
    const props = createDefaultProps()

    render(
      <ModelItem
        {...props}
        model={{
          ...props.model,
          enable_groups: ["vip", "default"],
        }}
        groupRatios={{
          default: 1,
        }}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
          supportedGroups: ["vip", "default"],
          usableGroups: ["default"],
          priceableGroups: ["default"],
        }}
        activeGroupContext={{
          activeUsableGroups: ["default"],
          activePriceableGroups: ["default"],
          actionGroups: ["default"],
        }}
      />,
    )

    const groupSummary = screen.getByText("default (1x)")
    expect(groupSummary).toHaveAttribute(
      "title",
      "currentUsableGroups: default (1x)",
    )
    expect(screen.queryByText("vip (1x)")).not.toBeInTheDocument()
    expect(screen.queryByText("available")).not.toBeInTheDocument()
  })

  it("shows named groups and rates while key creation receives native group IDs", async () => {
    const props = createDefaultProps()
    const open = vi.fn()
    const user = userEvent.setup()
    render(
      <ModelItem
        {...props}
        model={{
          ...props.model,
          enable_groups: ["13"],
          groupDisplayNames: { "13": "max-stable(only for CC)" },
        }}
        groupRatios={{ "13": 1.75 }}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
          supportedGroups: ["13"],
          usableGroups: ["13"],
          priceableGroups: ["13"],
        }}
        activeGroupContext={{
          activeUsableGroups: ["13"],
          activePriceableGroups: ["13"],
          actionGroups: ["13"],
        }}
        onOpenModelKeyDialog={open}
        source={{
          ...props.source,
          capabilities: {
            ...props.source.capabilities,
            supportsTokenCompatibility: true,
          },
        }}
      />,
    )
    expect(screen.getByText("max-stable(only for CC) (1.75x)")).toHaveAttribute(
      "title",
      "currentUsableGroups: max-stable(only for CC) (1.75x)",
    )
    await user.click(screen.getByRole("button", { name: "key" }))
    expect(open).toHaveBeenCalledWith(
      expect.anything(),
      props.model.model_name,
      ["13"],
    )
  })

  it("summarizes additional usable groups in the row header", () => {
    const props = createDefaultProps()

    render(
      <ModelItem
        {...props}
        groupRatios={{ default: 1, vip: 2 }}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
          supportedGroups: ["default", "vip"],
          usableGroups: ["default", "vip"],
          priceableGroups: ["default", "vip"],
        }}
        activeGroupContext={{
          activeUsableGroups: ["default", "vip"],
          activePriceableGroups: ["default", "vip"],
          actionGroups: ["default", "vip"],
        }}
      />,
    )

    expect(screen.getByText("default (1x)+1")).toHaveAttribute(
      "title",
      "currentUsableGroups: default (1x), vip (2x)",
    )
  })

  it("suppresses pricing when display capabilities disable account pricing", () => {
    render(
      <ModelItem
        {...createDefaultProps()}
        displayCapabilities={{
          supportsPricing: false,
          supportsGroupFiltering: true,
          supportsAccountSummary: true,
          supportsTokenCompatibility: true,
          supportsCredentialVerification: true,
          supportsBatchCredentialVerification: true,
          supportsCliVerification: true,
        }}
      />,
    )

    expect(screen.getByTestId("model-pricing")).toHaveAttribute(
      "data-show-pricing",
      "false",
    )
  })

  it("keeps row-level account actions available when an aggregate display source disables them", async () => {
    const user = userEvent.setup()
    const onOpenModelKeyDialog = vi.fn()
    const onVerifyModel = vi.fn()
    const onVerifyCliSupport = vi.fn()
    const props = createDefaultProps()

    render(
      <ModelItem
        {...props}
        source={{
          ...props.source,
          capabilities: {
            ...props.source.capabilities,
            supportsTokenCompatibility: true,
            supportsCredentialVerification: true,
            supportsCliVerification: true,
          },
        }}
        displayCapabilities={{
          supportsPricing: true,
          supportsGroupFiltering: true,
          supportsAccountSummary: true,
          supportsTokenCompatibility: false,
          supportsCredentialVerification: false,
          supportsBatchCredentialVerification: true,
          supportsCliVerification: false,
        }}
        onOpenModelKeyDialog={onOpenModelKeyDialog}
        onVerifyModel={onVerifyModel}
        onVerifyCliSupport={onVerifyCliSupport}
        effectiveGroup="vip"
      />,
    )

    await user.click(screen.getByRole("button", { name: "key" }))
    await user.click(screen.getByRole("button", { name: "verify-api" }))
    await user.click(screen.getByRole("button", { name: "verify-cli" }))

    expect(onOpenModelKeyDialog).toHaveBeenCalledWith(
      props.source.account,
      props.model.model_name,
      ["vip"],
    )
    expect(onVerifyModel).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "account" }),
      props.model.model_name,
      ["vip"],
    )
    expect(onVerifyCliSupport).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "account" }),
      props.model.model_name,
      ["vip"],
    )
  })

  it.each([
    {
      accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
      supportedGroups: [],
      expectedGroups: [],
    },
    {
      accessState: MODEL_GROUP_ACCESS_STATES.UNKNOWN,
      supportedGroups: [],
      expectedGroups: undefined,
    },
    {
      accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
      supportedGroups: ["vip"],
      expectedGroups: [],
    },
    {
      accessState: MODEL_GROUP_ACCESS_STATES.UNKNOWN,
      supportedGroups: ["vip"],
      expectedGroups: { supportedGroups: ["vip"] },
    },
    {
      accessState: MODEL_GROUP_ACCESS_STATES.COMPATIBLE_PRICED_FALLBACK,
      supportedGroups: ["vip"],
      expectedGroups: { supportedGroups: ["vip"] },
    },
  ])(
    "preserves $accessState group evidence for account actions with support $supportedGroups",
    async ({ accessState, supportedGroups, expectedGroups }) => {
      const user = userEvent.setup()
      const onOpenModelKeyDialog = vi.fn()
      const onVerifyModel = vi.fn()
      const onVerifyCliSupport = vi.fn()
      const props = createDefaultProps()
      const candidates =
        accessState === MODEL_GROUP_ACCESS_STATES.COMPATIBLE_PRICED_FALLBACK
          ? ["vip"]
          : []

      render(
        <ModelItem
          {...props}
          model={{
            ...props.model,
            enable_groups: supportedGroups,
          }}
          source={{
            ...props.source,
            capabilities: {
              ...props.source.capabilities,
              supportsTokenCompatibility: true,
              supportsCredentialVerification: true,
              supportsCliVerification: true,
            },
          }}
          displayCapabilities={{
            supportsPricing: true,
            supportsGroupFiltering: true,
            supportsAccountSummary: true,
            supportsTokenCompatibility: true,
            supportsCredentialVerification: true,
            supportsBatchCredentialVerification: true,
            supportsCliVerification: true,
          }}
          groupContext={{
            accessState,
            supportedGroups,
            usableGroups: candidates,
            priceableGroups: candidates,
          }}
          activeGroupContext={{
            activeUsableGroups: candidates,
            activePriceableGroups: candidates,
            actionGroups: candidates,
          }}
          onOpenModelKeyDialog={onOpenModelKeyDialog}
          onVerifyModel={onVerifyModel}
          onVerifyCliSupport={onVerifyCliSupport}
        />,
      )

      await user.click(screen.getByRole("button", { name: "key" }))
      await user.click(screen.getByRole("button", { name: "verify-api" }))
      await user.click(screen.getByRole("button", { name: "verify-cli" }))

      expect(onOpenModelKeyDialog).toHaveBeenCalledWith(
        props.source.account,
        props.model.model_name,
        expectedGroups,
      )
      expect(onVerifyModel).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "account" }),
        props.model.model_name,
        expectedGroups,
      )
      expect(onVerifyCliSupport).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "account" }),
        props.model.model_name,
        expectedGroups,
      )
    },
  )

  it("passes no group restriction for not-applicable profile verification", async () => {
    const user = userEvent.setup()
    const onVerifyModel = vi.fn()
    const props = createDefaultProps()
    const profileSource = {
      kind: "profile",
      profile: {
        id: "profile-1",
        name: "Example profile",
        baseUrl: "https://profile.example.invalid",
      },
      capabilities: {
        ...props.source.capabilities,
        supportsGroupFiltering: false,
        supportsCredentialVerification: true,
      },
    } as any

    render(
      <ModelItem
        {...props}
        source={profileSource}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
          supportedGroups: ["vip"],
          usableGroups: [],
          priceableGroups: [],
        }}
        activeGroupContext={{
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        }}
        onVerifyModel={onVerifyModel}
      />,
    )

    await user.click(screen.getByRole("button", { name: "verify-api" }))

    expect(onVerifyModel).toHaveBeenCalledWith(
      profileSource,
      props.model.model_name,
      undefined,
    )
    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).not.toBeInTheDocument()
  })

  it("keeps account actions disabled when source capabilities disallow them", () => {
    const props = createDefaultProps()

    render(
      <ModelItem
        {...props}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
          supportedGroups: [],
          usableGroups: [],
          priceableGroups: [],
        }}
        activeGroupContext={{
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        }}
        onOpenModelKeyDialog={vi.fn()}
        onVerifyModel={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole("button", { name: "key" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "verify-api" }),
    ).not.toBeInTheDocument()
  })

  it.each([
    {
      name: "endpoint details",
      props: {
        model: {
          ...createDefaultProps().model,
          supported_endpoint_types: ["openai"],
        },
        showEndpointTypes: true,
        displayCapabilities: {
          supportsPricing: false,
          supportsGroupFiltering: true,
          supportsAccountSummary: true,
          supportsTokenCompatibility: true,
          supportsCredentialVerification: true,
          supportsBatchCredentialVerification: true,
          supportsCliVerification: true,
        },
      },
    },
  ])(
    "allows not-applicable account rows to expand for $name",
    async ({ props }) => {
      const user = userEvent.setup()

      render(
        <ModelItem
          {...createDefaultProps()}
          {...props}
          groupContext={{
            accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
            supportedGroups: [],
            usableGroups: [],
            priceableGroups: [],
          }}
          activeGroupContext={{
            activeUsableGroups: [],
            activePriceableGroups: [],
            actionGroups: [],
          }}
        />,
      )

      await user.click(
        screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
      )

      expect(screen.getByTestId("model-details")).toBeInTheDocument()
    },
  )

  it("opens and dismisses model capabilities independently of card details", async () => {
    const user = userEvent.setup()
    render(
      <ModelItem
        {...createDefaultProps()}
        modelMetadata={{
          id: "gpt-4o-mini",
          name: "GPT-4o mini",
          provider_id: "openai",
          modalities: { input: ["text", "image"], output: ["text"] },
        }}
      />,
    )
    expect(
      screen.queryByText("modelCapabilityFilter.options.imageInput"),
    ).not.toBeInTheDocument()
    const capabilityButton = screen.getByRole("button", {
      name: "modelCapabilityFilter.label",
    })
    await user.click(capabilityButton)
    expect(
      screen.getByText("modelCapabilityFilter.options.imageInput"),
    ).toBeVisible()
    expect(screen.queryByTestId("model-details")).not.toBeInTheDocument()
    await user.keyboard("{Escape}")
    expect(
      screen.queryByText("modelCapabilityFilter.options.imageInput"),
    ).not.toBeInTheDocument()
    expect(capabilityButton).toHaveFocus()
  })

  it("guides unavailable active selections to a usable group", () => {
    const props = createDefaultProps()

    render(
      <ModelItem
        {...props}
        groupRatios={{ vip: 2 }}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
          supportedGroups: ["vip"],
          usableGroups: ["vip"],
          priceableGroups: ["vip"],
        }}
        activeGroupContext={{
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        }}
      />,
    )

    expect(screen.getByText("clickSwitchGroup:vip (2x)")).toBeInTheDocument()
    expect(
      screen.getByText("currentUsableGroups", { exact: false }),
    ).toHaveTextContent("currentUsableGroups: vip (2x)")
  })

  it("uses internal expansion state when expansion props are omitted", async () => {
    const user = userEvent.setup()

    render(<ModelItem {...createExpandableProps()} />)

    expect(screen.queryByTestId("model-details")).not.toBeInTheDocument()
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).toHaveAttribute("aria-expanded", "false")

    await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))

    expect(screen.getByTestId("model-details")).toBeInTheDocument()
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).toHaveAttribute("aria-expanded", "true")
    expect(
      trackProductAnalyticsActionStartedMock,
    ).toHaveBeenCalledExactlyOnceWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ToggleModelDetails,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
  })

  it("hides orphaned details when an expanded row becomes catalog-only", async () => {
    const user = userEvent.setup()
    const props = createDefaultProps()
    props.model.supported_endpoint_types = ["openai"]
    const catalogOnlyDisplayCapabilities = {
      ...props.source.capabilities,
      supportsPricing: false,
      supportsGroupFiltering: false,
      supportsAccountSummary: false,
    }
    const { rerender } = render(
      <ModelItem {...props} showEndpointTypes={true} />,
    )

    await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
    expect(screen.getByTestId("model-details")).toBeInTheDocument()

    rerender(
      <ModelItem
        {...props}
        showEndpointTypes={true}
        displayCapabilities={catalogOnlyDisplayCapabilities}
        groupContext={{
          accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
          supportedGroups: [],
          usableGroups: [],
          priceableGroups: [],
        }}
        activeGroupContext={{
          activeUsableGroups: [],
          activePriceableGroups: [],
          actionGroups: [],
        }}
      />,
    )

    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).not.toBeInTheDocument()
    expect(screen.queryByTestId("model-details")).not.toBeInTheDocument()
  })

  it("opens and copies the address shown in the model source label", async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockRejectedValue(new Error("clipboard denied"))
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })

    render(
      <ModelItem
        {...createExpandableProps()}
        source={{
          ...createDefaultProps().source,
          account: {
            ...createDefaultProps().source.account,
            baseUrl: "https://api.example.com",
          },
        }}
      />,
    )

    const sourceBadge = screen.getByText("Account One").closest("[data-slot]")
    expect(sourceBadge).toHaveAttribute("title", "https://api.example.com")

    await user.hover(sourceBadge!)

    expect(
      await screen.findByRole("button", { name: "actions.copySiteUrl" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "actions.openSite" }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "actions.openSite" }))
    expect(createTab).toHaveBeenCalledWith("https://api.example.com/", true)

    await user.hover(sourceBadge!)
    await user.click(
      await screen.findByRole("button", { name: "actions.copySiteUrl" }),
    )
    expect(writeText).toHaveBeenCalledWith("https://api.example.com")
    expect(toast.error).toHaveBeenCalledWith("common:feedback.copyFailed")
  })

  it("shows the source host in compact labels when requested", () => {
    const props = createDefaultProps()
    render(
      <ModelItem
        {...props}
        source={{
          ...props.source,
          account: {
            ...props.source.account,
            baseUrl: "https://api.example.com",
          },
        }}
        showSourceHost
      />,
    )

    expect(screen.getByText("Account One · api.example.com")).toBeVisible()
  })

  it("uses the account name as the accessible source title without a base URL", () => {
    const props = createDefaultProps()
    render(
      <ModelItem
        {...props}
        source={{
          ...props.source,
          account: { ...props.source.account, baseUrl: "" },
        }}
      />,
    )

    const sourceBadge = screen.getByText("Account One").closest("[data-slot]")
    expect(sourceBadge).toHaveAttribute("title", "Account One")
  })

  it("does not expose representative-account controls for provider-wide catalogs", () => {
    const onFilterAccount = vi.fn()

    render(
      <ModelItem
        {...createExpandableProps()}
        sourceIdentity={createProviderCatalogModelListSourceIdentity({
          sourceId: "example-public",
          provider: SITE_TYPES.OPENROUTER,
          providerName: "Example Provider",
        })}
        onFilterAccount={onFilterAccount}
      />,
    )

    expect(
      screen.getByText("sourceLabels.providerCatalogBadge"),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "sourceLabels.providerCatalogBadge",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "actions.copySiteUrl" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "actions.openSite" }),
    ).not.toBeInTheDocument()
    expect(onFilterAccount).not.toHaveBeenCalled()
  })

  it("labels personalized catalogs with the saved account", () => {
    render(
      <ModelItem
        {...createDefaultProps()}
        sourceIdentity={createPersonalizedCatalogModelListSourceIdentity(
          "account-1",
        )}
      />,
    )

    expect(
      screen.getByText("sourceLabels.personalizedCatalogBadge"),
    ).toBeInTheDocument()
  })

  it("keeps public provenance while offering account actions for a selected account", async () => {
    const props = createDefaultProps()
    const open = vi.fn()
    const verifyApi = vi.fn()
    const verifyCli = vi.fn()
    const user = userEvent.setup()
    const accountProps = {
      ...props,
      source: {
        ...props.source,
        groupSemantics: MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG,
        capabilities: {
          ...props.source.capabilities,
          supportsTokenCompatibility: true,
          supportsCredentialVerification: true,
          supportsCliVerification: true,
        },
      },
      sourceIdentity: createProviderCatalogModelListSourceIdentity({
        sourceId: "gptgod-public",
        provider: SITE_TYPES.GPTGOD,
        providerName: "GPT-GOD",
      }),
      groupContext: {
        accessState: MODEL_GROUP_ACCESS_STATES.PUBLISHED,
        supportedGroups: ["default", "vip"],
        usableGroups: ["default", "vip"],
        priceableGroups: ["default", "vip"],
      },
      activeGroupContext: {
        activeUsableGroups: ["vip"],
        activePriceableGroups: ["vip"],
        actionGroups: ["vip"],
      },
      onOpenModelKeyDialog: open,
    }
    const { rerender } = renderWithProviders(
      <ModelItem
        {...accountProps}
        groupSelectionScope={MODEL_LIST_GROUP_SELECTION_SCOPES.ALL_ACCOUNTS}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.queryByRole("button", { name: "key" })).toBeNull()

    rerender(
      <ModelItem
        {...accountProps}
        sourceIdentity={createProviderCatalogModelListSourceIdentity({
          sourceId: "gptgod-public",
          provider: SITE_TYPES.GPTGOD,
          providerName: "GPT-GOD",
          catalogUrl: "https://gptgod.online/token/price",
          hasSelectedAccount: true,
        })}
        onVerifyModel={verifyApi}
        onVerifyCliSupport={verifyCli}
      />,
    )
    expect(
      screen.getByRole("link", { name: "sourceLabels.publicCatalogBadge" }),
    ).toHaveAttribute("href", "https://gptgod.online/token/price")
    expect(
      screen.getByRole("button", { name: "actions.copySiteUrl" }),
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "actions.openSite" }),
    ).toBeVisible()
    await user.click(screen.getByRole("button", { name: "key" }))
    await user.click(screen.getByRole("button", { name: "verify-api" }))
    await user.click(screen.getByRole("button", { name: "verify-cli" }))
    expect(open).toHaveBeenCalledWith(
      props.source.account,
      props.model.model_name,
      ["vip"],
    )
    expect(verifyApi.mock.calls[0]?.slice(1, 3)).toEqual([
      props.model.model_name,
      ["vip"],
    ])
    expect(verifyCli.mock.calls[0]?.slice(1, 3)).toEqual([
      props.model.model_name,
      ["vip"],
    ])
  })

  it("treats expansion as controlled only when both props are provided", async () => {
    const user = userEvent.setup()
    const onToggleExpand = vi.fn()
    const { rerender } = render(
      <ModelItem
        {...createExpandableProps()}
        isExpanded={false}
        onToggleExpand={onToggleExpand}
      />,
    )

    await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))

    expect(onToggleExpand).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId("model-details")).not.toBeInTheDocument()
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).toHaveAttribute("aria-expanded", "false")

    rerender(
      <ModelItem
        {...createExpandableProps()}
        isExpanded={true}
        onToggleExpand={onToggleExpand}
      />,
    )

    expect(screen.getByTestId("model-details")).toBeInTheDocument()
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).toHaveAttribute("aria-expanded", "true")
  })

  it.each([
    {
      name: "isExpanded without onToggleExpand",
      props: { isExpanded: true },
      expectedCallbackCalls: 0,
    },
    {
      name: "onToggleExpand without isExpanded",
      props: { onToggleExpand: vi.fn() },
      expectedCallbackCalls: 0,
    },
  ])(
    "warns and falls back to uncontrolled expansion for %s",
    async ({ props, expectedCallbackCalls }) => {
      const user = userEvent.setup()

      render(<ModelItem {...createExpandableProps()} {...props} />)

      expect(loggerWarnSpy).toHaveBeenCalledWith(
        "ModelItem expects isExpanded and onToggleExpand to be provided together. Falling back to uncontrolled expansion state.",
        {
          controlledIsExpandedProvided: "isExpanded" in props,
          onToggleExpandProvided: "onToggleExpand" in props,
        },
      )

      await user.click(
        screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
      )

      expect(screen.getByTestId("model-details")).toBeInTheDocument()
      expect(
        screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
      ).toHaveAttribute("aria-expanded", "true")

      if ("onToggleExpand" in props) {
        expect(props.onToggleExpand).toHaveBeenCalledTimes(
          expectedCallbackCalls,
        )
      }
    },
  )

  it("suppresses expansion prop mismatch warnings in custom production build modes", () => {
    vi.stubEnv("MODE", "staging")
    vi.stubEnv("PROD", true)

    render(<ModelItem {...createDefaultProps()} isExpanded={true} />)

    expect(loggerWarnSpy).not.toHaveBeenCalled()
  })
})
