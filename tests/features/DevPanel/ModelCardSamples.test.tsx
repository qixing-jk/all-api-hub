import { fireEvent, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"
import { browser } from "wxt/browser"

import { CURRENCIES } from "~/constants/money"
import {
  ACCOUNT_SITE_TYPES,
  MANAGED_SITE_TYPES,
  SITE_TYPES,
} from "~/constants/siteType"
import {
  loadModelCardSample,
  type LoadedModelCardSample,
} from "~/features/DevPanel/modelCardLoaders"
import ModelCardSamples from "~/features/DevPanel/ModelCardSamples"
import { mixedSamples } from "~/features/DevPanel/modelCardScenarios"
import { projectModelCard } from "~/features/ModelList/presentation/modelCardProjection"
import ModelItem from "~/features/ModelList/presentation/ModelItem"
import type { ModelPriceComparisonWeights } from "~/features/ModelList/pricing/priceComparison"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { userPreferences } from "~/services/preferences/userPreferences"
import * as analytics from "~/services/productAnalytics/actions"
import * as tabs from "~/utils/browser/tabs"
import { render as renderWithProviders } from "~~/tests/test-utils/render"

// The preview owns its preferences. Mounting live preference providers
// would read extension storage before the in-memory checks run.
function render(element: React.ReactElement) {
  return renderWithProviders(element, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
}

vi.mock("~/features/DevPanel/modelCardResponses", async (original) => {
  const wire =
    await original<typeof import("~/features/DevPanel/modelCardResponses")>()
  const pricing = wire.newApiPricing
  return {
    ...wire,
    newApiPricing: {
      ...pricing,
      data: [
        ...pricing.data,
        { ...pricing.data[0], model_name: "second-model" },
      ],
    },
    openRouterPage: { data: "invalid" },
  }
})

vi.mock("~/features/DevPanel/modelCardProtocolResponses", async (original) => {
  const packets =
    await original<
      typeof import("~/features/DevPanel/modelCardProtocolResponses")
    >()
  const { imagePricing } = packets
  const image = structuredClone(imagePricing)
  const group = image.plaza.groups[0]!
  const { pricing } = group.models[0]!
  image.runtime.data.push({ id: "partial-image", object: "model" })
  group.models.push({
    name: "partial-image",
    pricing: {
      ...pricing,
      intervals: [
        ...pricing.intervals,
        { tier_label: "8K", min_tokens: 0, per_request_price: 0.3 },
      ],
    },
  })
  return { ...packets, imagePricing: image }
})

it("retains key binding and the independent image multiplier for incomplete reference tiers", () => {
  const { items } = loadModelCardSample("sub-image")
  const [item] = calculateModelListPrices({
    rawItems: items.filter(({ model }) => model.model_name === "partial-image"),
    getGroupCandidates: () => undefined,
    comparisonCurrency: CURRENCIES.USD,
    isPriceComparisonActive: false,
    priceComparisonWeights: {
      input: 80,
      output: 20,
      cacheRead: 0,
      cacheWrite: 0,
    },
  })
  expect(item!.model.price_metadata).toMatchObject({
    precision: "unavailable",
    included_multiplier: 0.8,
  })
  expect(item!.effectiveOffer?.scope.kind).toBe("source")
  expect(item!.calculatedPrice.quote).toBeUndefined()
  const reference = projectModelCard(item!, { canSelect: true })
  expect(reference.access.priceUnavailable).toBe(true)
  expect(reference.selection.canSelect).toBe(false)
  expect(reference.verification.groups).toEqual(
    item!.activeGroupContext.actionGroups,
  )
  expect(reference.summary.amount).toBeNull()
  expect(reference.quotes?.readRows()[0]?.amount).toBeNull()
  render(
    <ModelItem
      {...item!}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showEndpointTypes
      isSelectedAccountRow
      isExpanded
      onToggleExpand={vi.fn()}
      onModelGroupChange={vi.fn()}
    />,
  )
  expect(screen.getByText(/scenario.referenceRate/)).toBeVisible()
  expect(screen.getByText(/groupQuotes.currentKeyGroup/)).toBeVisible()
  expect(screen.getByText("0.8×")).toBeVisible()
  expect(screen.queryByText(/0\.5[x×]/)).not.toBeInTheDocument()
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
  for (const rate of ["USD: $0.0800", "USD: $0.1600"]) {
    expect(screen.getAllByText(rate)).toHaveLength(1)
  }
})

it("compares the active group against other rates and keeps only the active calculation open", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["donehub"]} />)
  await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
  const alternative = screen.getByRole("listitem", { current: false })
  expect(alternative).toHaveTextContent("+100%")
  const preview = within(alternative).getByText(/scenario.conditional$/)
  expect(preview).toBeVisible()
  expect(within(alternative).getByText(/scenario.baseRates/)).not.toBeVisible()
  expect(screen.getAllByText(/scenario.source$/)).toHaveLength(1)
  await user.click(preview)
  expect(within(alternative).getByText(/scenario.baseRates/)).toBeVisible()
  expect(screen.getByRole("listitem", { current: true })).toHaveTextContent(
    "default",
  )
  await user.click(within(alternative).getByRole("button", { pressed: false }))
  expect(screen.getByRole("listitem", { current: true })).toHaveTextContent(
    "priority",
  )
  expect(screen.getAllByText(/scenario.source$/)).toHaveLength(1)
})

it("keeps source rates stable when locking and restoring a group", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["ratios"]} />)
  await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
  expect(
    screen.queryByRole("heading", { name: /currentUsableGroups/ }),
  ).not.toBeInTheDocument()
  const checkBase = () => {
    const base = screen.getByRole("group", { name: /baseRates/ })
    expect(base).toHaveTextContent("$2.0000")
    expect(base).toHaveTextContent("$6.0000")
  }
  checkBase()
  await user.click(
    screen.getByText("priority", { exact: true, selector: "button" }),
  )
  expect(screen.getByRole("listitem", { current: true })).toHaveTextContent(
    "$4.00/M",
  )
  checkBase()
  await user.click(screen.getByText(/groupQuotes.restoreAuto/))
  checkBase()
})

it.each(["requests", "super"] as const)(
  "keeps the published call price while changing %s groups",
  async (id) => {
    const user = userEvent.setup()
    render(<ModelCardSamples samples={[id]} />)
    await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
    const check = (price: string) => {
      expect(
        screen.getByRole("group", { name: /baseRates/ }),
      ).toHaveTextContent("$0.1600")
      expect(screen.getByRole("listitem", { current: true })).toHaveTextContent(
        price,
      )
      expect(
        screen.getByRole("article").querySelector('[data-slot="card-content"]'),
      ).toHaveTextContent(price)
    }
    check("$0.1600")
    await user.click(
      screen.getByText("priority", { exact: true, selector: "button" }),
    )
    check("$0.3200")
    await user.click(screen.getByText(/groupQuotes.restoreAuto/))
    check("$0.1600")
  },
)

function timedCard({
  rawItems = loadModelCardSample("timed").items,
  selected,
  responseFormat,
  expandGroups = false,
  usage = { input: 70, output: 20, cacheRead: 0, cacheWrite: 10 },
}: {
  rawItems?: LoadedModelCardSample["items"]
  selected?: string
  responseFormat?: "openai"
  expandGroups?: boolean
  usage?: ModelPriceComparisonWeights
} = {}) {
  const [item] = calculateModelListPrices({
    rawItems,
    expandGroups,
    getGroupCandidates: () => (selected ? [selected] : undefined),
    comparisonCurrency: CURRENCIES.USD,
    priceComparisonWeights: usage,
    pricingScenario: {
      purpose: "token-index",
      at: "2026-12-14T10:00:00+08:00",
      usage,
      responseFormat,
    },
  })
  return (
    <ModelItem
      {...item!}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showEndpointTypes
      isExpanded
      onToggleExpand={vi.fn()}
      selectedModelGroup={selected}
    />
  )
}

const peak = { name: /^Asia.*>= 9 · Asia.*< 12$/ }
const openAiPeak = {
  name: /^Asia.*>= 9 · Asia.*< 12 · .*responseFormat: OpenAI$/,
}

function checkPeak(section: HTMLElement, doubled: boolean) {
  const rates = within(section).getByRole("group", peak)
  expect(rates).toHaveTextContent(doubled ? "$6.0000" : "$3.0000")
  expect(rates).toHaveTextContent(doubled ? "$18.0000" : "$9.0000")
  expect(rates).toHaveTextContent(doubled ? "$0.2000" : "$0.1000")
  const openAi = within(section).getByRole("group", openAiPeak)
  const write = within(openAi).getByText(/meters.cacheWrite$/)
  expect(write.nextElementSibling).toHaveTextContent(
    doubled ? "$6.0000" : "$3.0000",
  )
}

it("leaves an independent time-window group unpriced without its multiplier", () => {
  const rawItems = loadModelCardSample("timed").items.map((item) => ({
    ...item,
    groupRatios: { default: 1 },
    groupContext: { ...item.groupContext, priceableGroups: ["default"] },
  }))
  const { container } = render(
    timedCard({
      rawItems,
      selected: "priority",
      expandGroups: true,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 100 },
    }),
  )
  expect(container).toHaveTextContent(
    "unavailablePriceReasons.groupRatioUnavailable",
  )
  expect(screen.queryByRole("group", peak)).not.toBeInTheDocument()
  expect(screen.queryByRole("group", openAiPeak)).not.toBeInTheDocument()
  expect(screen.queryByRole("table")).not.toBeInTheDocument()
})

it.each([false, true])(
  "keeps priority rates when only cache writes need pricing (independent row: %s)",
  (expandGroups) => {
    const priority = (input: number, responseFormat?: "openai") =>
      timedCard({
        selected: "priority",
        expandGroups,
        responseFormat,
        usage: { input, output: 0, cacheRead: 0, cacheWrite: 100 - input },
      })
    const check = () => {
      const calculation = screen.getByRole("region", {
        name: /calculationDetails/,
      })
      expect(screen.getAllByRole("group", peak)).toHaveLength(
        expandGroups ? 1 : 2,
      )
      expect(screen.getAllByRole("group", openAiPeak)).toHaveLength(
        expandGroups ? 1 : 2,
      )
      expect(within(calculation).getByRole("group", peak)).toHaveTextContent(
        /scenario.matched/,
      )
      checkPeak(calculation, true)
    }
    const { rerender } = render(priority(1))
    expect(screen.getByRole("table")).toHaveTextContent("$0.060000")
    check()
    rerender(priority(0))
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(screen.getByText(/scenario.selectionMissing/)).toBeVisible()
    expect(screen.queryByText(/scenario.knownPrice/)).not.toBeInTheDocument()
    check()
    rerender(priority(0, "openai"))
    expect(screen.getByRole("table")).toHaveTextContent(
      /calculationTotal.*\$6.000000/,
    )
    expect(
      screen.queryByText(/scenario.selectionMissing/),
    ).not.toBeInTheDocument()
    check()
  },
)

it("keeps each group's effective peak rates through partial and complete quotes", () => {
  const { rerender } = render(timedCard())
  const check = (priority: boolean, complete = false) => {
    const calculation = screen.getByRole("region", {
      name: /calculationDetails/,
    })
    const alternative = screen
      .getAllByRole("listitem", { current: false })
      .find((row) =>
        within(row).queryByText(priority ? "default" : "priority", {
          exact: true,
        }),
      )!
    expect(screen.getAllByRole("group", peak)).toHaveLength(2)
    checkPeak(calculation, priority)
    checkPeak(alternative, !priority)
    expect(priority ? calculation : alternative).toHaveTextContent(
      "groupQuotes.groupRates",
    )
    expect(priority ? alternative : calculation).not.toHaveTextContent(
      "groupQuotes.groupRates",
    )
    const table = within(calculation).getByRole("table")
    expect(table).toHaveTextContent(
      complete ? /calculationTotal/ : /knownPrice/,
    )
    expect(table).toHaveTextContent(
      complete ? "$8.400000" : priority ? "$7.800000" : "$3.900000",
    )
    expect(table).toHaveTextContent(priority ? "$6.000000" : "$3.000000")
    expect(table).toHaveTextContent(priority ? "$18.000000" : "$9.000000")
    expect(table).toHaveTextContent("$3.000000")
    expect(table).toHaveTextContent("$9.000000")
  }
  check(false)
  rerender(timedCard({ selected: "priority" }))
  check(true)
  rerender(timedCard({ selected: "priority", responseFormat: "openai" }))
  check(true, true)
  rerender(timedCard({ selected: "priority" }))
  check(true)
  rerender(timedCard())
  check(false)

  // The same selection can occupy its own fixed comparison row.
  rerender(timedCard({ selected: "priority", expandGroups: true }))
  checkPeak(screen.getByRole("region", { name: /calculationDetails/ }), true)
})

it("keeps the current and alternative time windows in one place per group", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["timed"]} />)
  await user.click(screen.getByRole("button", { name: /pricePreview.adjust/ }))
  fireEvent.change(
    screen.getByLabelText(/pricePreview.time/, { selector: "input" }),
    { target: { value: "14:30" } },
  )
  expect(screen.getAllByRole("slider")).toHaveLength(2)
  expect(screen.getByRole("article")).toHaveTextContent("$3.00/M")
  await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
  const check = () => {
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
    expect(screen.getAllByRole("group", { name: /baseRates/ })).toHaveLength(2)
    const [standard, priority] = screen.getAllByRole("listitem")
    expect(standard).toHaveTextContent("$4.5000")
    expect(priority).toHaveTextContent("$18.0000")
    expect(priority).toHaveTextContent("$0.2000")
  }
  check()
  await user.click(
    screen.getByText("priority", { exact: true, selector: "button" }),
  )
  check()
  expect(screen.getByRole("article")).toHaveTextContent("$6.00/M")
  await user.click(screen.getByText(/groupQuotes.restoreAuto/))
  check()
})

it.each(["ratios", "timed"] as const)(
  "keeps the %s calculation and each schedule once while comparing",
  (id) => {
    const [item] = calculateModelListPrices({
      rawItems: loadModelCardSample(id).items,
      getGroupCandidates: () => ["priority"],
      comparisonCurrency: CURRENCIES.USD,
      isPriceComparisonActive: true,
      priceComparisonWeights: {
        input: 80,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0,
      },
    })
    render(
      <ModelItem
        {...item!}
        exchangeRate={7}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes
        isExpanded
        onToggleExpand={vi.fn()}
        selectedModelGroup="priority"
      />,
    )
    const bases = screen.getAllByRole("group", { name: /baseRates/ })
    expect(bases).toHaveLength(id === "timed" ? 2 : 1)
    if (id === "ratios") {
      expect(bases[0]).toHaveTextContent("$2.0000")
      expect(bases[0]).toHaveTextContent("$6.0000")
      expect(screen.getByRole("table")).toHaveTextContent("$5.600000")
    }
  },
)

it("explains an unsupported formula before and after expansion", async () => {
  const user = userEvent.setup()
  const { container } = render(<ModelCardSamples samples={["unresolved"]} />)
  const check = () => {
    expect(container).toHaveTextContent("scenario.unsupportedRule")
    expect(screen.getByText("modelList:scenario.source")).toHaveAttribute(
      "aria-disabled",
      "true",
    )
    expect(container).not.toHaveTextContent("scenario.baseRates")
    expect(container).not.toHaveTextContent(/pricingSourceUnavailable|\$0/)
  }
  check()
  await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
  check()
})

it("keeps per-second quality rates without an unpublished fallback before and after expansion", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["meters"]} />)
  const card = screen.getByText("duration").closest("article")!
  expect(card).toHaveTextContent("¥0.0800")
  expect(card).toHaveTextContent("¥0.1500")
  expect(card).not.toHaveTextContent("groupQuotes.unpublished")
  await user.click(
    within(card).getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  )
  expect(within(card).getByRole("table")).toHaveTextContent("720p")
  expect(card).not.toHaveTextContent("groupQuotes.unpublished")
})

it("shows only one missing-price explanation and the source when a route has no prices", () => {
  render(<ModelCardSamples samples={["meters"]} />)
  const card = screen.getByText("no-price").closest("article")!
  expect(card).not.toHaveTextContent(
    "unavailablePriceReasons.pricingRulesUnavailable",
  )
  expect(within(card).getAllByText(/groupQuotes.unpublished/)).toHaveLength(1)
  expect(card).toHaveTextContent("scenario.source")
})

it("renders every model in a response and expands only the selected card", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["new-api"]} />)
  expect(screen.getByText("second-model")).toBeVisible()
  const toggles = screen.getAllByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  expect(toggles).toHaveLength(2)
  await user.click(toggles[1]!)
  expect(toggles[0]).toHaveAttribute("aria-expanded", "false")
  expect(toggles[1]).toHaveAttribute("aria-expanded", "true")
})

it("identifies the broken response while leaving the other cards usable", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["detail", "route"]} />)
  expect(screen.getByRole("alert")).toHaveTextContent(
    /OpenRouter.*parse failed/i,
  )
  expect(screen.getByText(/1 failed/i)).toBeVisible()
  const toggle = screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  await user.click(toggle)
  expect(toggle).toHaveAttribute("aria-expanded", "true")
  await user.click(screen.getByRole("searchbox"))
  await user.paste("Parse failed (detail)")
  expect(screen.getByRole("alert")).toHaveTextContent(
    /OpenRouter.*parse failed/i,
  )
  expect(screen.queryAllByRole("article")).toHaveLength(0)
})

it("disables external commands even after disclosure", async () => {
  const user = userEvent.setup()
  const track = vi.spyOn(analytics, "trackProductAnalyticsActionStarted")
  const { container } = render(<ModelCardSamples samples={["route"]} />)
  await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
  expect(track).not.toHaveBeenCalled()
  expect(container.querySelector("a[href]")).toBeNull()
  expect(screen.getByRole("button", { name: /copyModelName/ })).toBeDisabled()
  expect(screen.queryByRole("button", { name: "BananaRouter" })).toBeNull()
})

it("shows only known standalone rates when a catalog omits input or output", () => {
  render(<ModelCardSamples samples={["novita"]} />)
  const [, input, output] = screen.getAllByRole("article")
  expect(input).toHaveTextContent("$1/M")
  expect(input).toHaveTextContent("$0.25/M")
  expect(output).toHaveTextContent("$4/M")
  for (const row of [input!, output!]) {
    expect(row).toHaveTextContent("scenario.missingPrice")
    expect(row).not.toHaveTextContent(/lowestPrice|\$0\/M/)
    expect(
      within(row).queryByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).toBeNull()
  }
})

it("keeps the published regional currency and both cache lifetimes in the summary", () => {
  render(<ModelCardSamples samples={["kimi", "global"]} />)
  const [cn, global] = screen.getAllByRole("article")
  const rates = (row: HTMLElement) =>
    Array.from(
      row.querySelectorAll('[data-slot="model-rate-value"]'),
      (node) => node.textContent,
    )
  expect(rates(cn!)).toEqual(["¥6.00/M", "¥20.00/M", "¥8.00/M", "¥12.00/M"])
  expect(cn).toHaveTextContent("5 min")
  expect(cn).toHaveTextContent("cacheWrite1h")
  expect(rates(global!)).toEqual(["$1.00/M", "$4.00/M", "$1.25/M", "$2.00/M"])
})

it("shows native quota and text without monetary prices or group selectors", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={mixedSamples} />)
  await user.click(screen.getByText("Native quota"))
  await user.click(screen.getByRole("button", { name: "Show shape 09" }))
  expect(await screen.findAllByRole("article")).toHaveLength(4)
  expect(screen.getAllByText("1 M Token")).toHaveLength(2)
  expect(screen.getByText("3 M Token")).toBeVisible()
  expect(screen.getByText("0 M Token")).toBeVisible()
  expect(screen.getByText(/quotaBilling.floor/)).toBeVisible()
  expect(screen.getByText(/15 credits per call/)).toBeVisible()
  await user.click(screen.getByRole("button", { name: "Expand all" }))
  for (const card of screen.getAllByRole("article")) {
    expect(card).not.toHaveTextContent(/[$¥]|lowestPrice/)
    expect(within(card).queryByRole("combobox")).toBeNull()
  }
})

it("distinguishes missing inputs, unsupported sources and an empty catalog", async () => {
  const user = userEvent.setup()
  const { container } = render(<ModelCardSamples samples={mixedSamples} />)
  await user.click(screen.getByText("IDs and unavailable sources"))
  await user.click(screen.getByRole("button", { name: "Show shape 10" }))
  expect(await screen.findByText("free-chat")).toBeVisible()
  expect(container.querySelectorAll('[data-slot="card"]')).toHaveLength(3)
  expect(screen.getByText(/Inference route fallback/)).toBeVisible()
  expect(screen.getByText("park-chat")).toBeVisible()
  for (const card of screen.getAllByRole("article")) {
    expect(card).not.toHaveTextContent(/[$¥]|priceUnavailable|lowestPrice/)
    expect(within(card).queryByRole("combobox")).toBeNull()
    expect(
      within(card).getByRole("button", { name: /copyModelName/ }),
    ).toBeDisabled()
  }
  expect(screen.getByText("gpt-5-codex")).toBeVisible()
  expect(screen.getByRole("status")).toHaveTextContent(
    "3 cards · 3/3 applicable sites",
  )
  expect(screen.getByRole("status")).toHaveTextContent("10 not applicable")
  expect(screen.queryByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)).toBeNull()
  expect(screen.getAllByText(/No account model source/i)).toHaveLength(3)
  expect(screen.getAllByText(/Management only/i)).toHaveLength(7)
  expect(screen.getByText(/Expected empty catalog/i)).toBeVisible()
  expect(screen.queryByText(/Missing response/i)).toBeNull()
  await user.click(screen.getByRole("button", { name: "octopus" }))
  expect(screen.getByRole("button", { name: "octopus" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  expect(container.querySelector('[data-slot="card"]')).toBeNull()
  expect(screen.getByText(/Management only · octopus/)).toBeVisible()
  await user.click(screen.getByRole("button", { name: "voapi-v2" }))
  expect(container.querySelector('[data-slot="card"]')).toBeNull()
  expect(screen.getByText(/No account model source · voapi-v2/)).toBeVisible()
  await user.click(screen.getByRole("button", { name: "Show shape 10" }))
  expect(await screen.findByText("gpt-5-codex")).toBeVisible()
})

it("replays the AIHubMix public fallback without contacting the site", async () => {
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Unexpected network"))
  const { container } = render(<ModelCardSamples samples={["aihubmix"]} />)
  expect(await screen.findByText("daily-window")).toBeVisible()
  expect(container).toHaveTextContent("providerCatalogFallbackNotice.badge")
  expect(container).toHaveTextContent("$1.60")
  expect(network).not.toHaveBeenCalled()
})

it("replays successful, locked and failed preferences locally without external I/O", async () => {
  const user = userEvent.setup()
  const pricing = getSiteTypeCapabilities(SITE_TYPES.RELAYFOR).account!
    .modelPricing!
  const update = vi
    .spyOn(pricing, "updateGroup")
    .mockRejectedValue(new Error("Unexpected write"))
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Unexpected request"))
  const open = vi.spyOn(tabs, "createTab")
  const clipboard = vi.spyOn(navigator.clipboard, "writeText")
  const storage = vi.spyOn(Storage.prototype, "setItem")
  const reads = vi.spyOn(accountQueries, "getAllAccountsOrThrow")
  const writes = vi.spyOn(accountMutations, "updateAccount")
  const preferences = vi.spyOn(userPreferences, "savePreferencesWithResult")
  const persist = vi.spyOn(browser.storage.local, "set")
  const external = vi.spyOn(window, "open")
  const { container } = render(
    <ModelCardSamples samples={["relay", "relay-error"]} />,
  )
  const cards = [
    ...container.querySelectorAll<HTMLElement>('[data-slot="card"]'),
  ].map((node) => within(node))
  expect(cards).toHaveLength(3)
  const change = (index: number) =>
    cards[index]!.getByRole("button", { name: /providerGroup.action/ })
  expect(change(1)).toBeDisabled()
  for (const index of [0, 2]) {
    await user.click(change(index))
    await user.click(
      screen.getByRole("combobox", { name: /providerGroup.label/ }),
    )
    await user.click(screen.getByRole("option", { name: "premium" }))
    await user.click(
      screen.getByRole("button", { name: "MOCK · Save in memory" }),
    )
  }
  expect(cards[0]!.getByText(/providerGroup.label.*premium/)).toBeVisible()
  expect(cards[0]!.getByText(/\$4\.00/)).toBeVisible()
  expect(cards[2]!.queryByText(/\$4\.00/)).toBeNull()
  expect(cards[2]!.getByText(/providerGroup.label.*standard/)).toBeVisible()
  expect(screen.getByRole("alert")).toHaveTextContent("MOCK · Save rejected")
  for (const action of [
    update,
    network,
    open,
    clipboard,
    storage,
    reads,
    writes,
    preferences,
    persist,
    external,
  ])
    expect(action).not.toHaveBeenCalled()
})

it("keeps the reference disclosure independent and includes it in bulk actions", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["reference"]} />)
  const details = screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  const reference = screen.getByRole("button", { name: /groupQuotes.view/ })
  await user.click(reference)
  expect(reference).toHaveAttribute("aria-expanded", "true")
  expect(screen.getByText(/gpt-pro · VIP/)).toBeVisible()
  expect(details).toHaveAttribute("aria-expanded", "false")
  await user.click(screen.getByRole("button", { name: "Collapse all" }))
  expect(reference).toHaveAttribute("aria-expanded", "false")
  await user.click(screen.getByRole("button", { name: "Expand all" }))
  expect(details).toHaveAttribute("aria-expanded", "true")
  expect(reference).toHaveAttribute("aria-expanded", "true")
  await user.click(details)
  expect(details).toHaveAttribute("aria-expanded", "false")
  await user.click(screen.getByRole("button", { name: "Reset cards" }))
  expect(
    screen.getByRole("button", { name: /groupQuotes.view/ }),
  ).toHaveAttribute("aria-expanded", "false")
})

it.each([
  ["apiyi", "$0.004", "2.0000", "4.0000", "sourceRates"],
  ["shell", "$0.008008", "4.0000", "8.0000", "sourceRates"],
  ["donehub", "$0.003996", "4.0000", "4.0000", "groupRates"],
] as const)(
  "labels the multiplier on the %s tiers before and after selecting priority",
  async (id, total, published, effective, basis) => {
    const user = userEvent.setup()
    render(<ModelCardSamples samples={[id]} />)
    await user.click(screen.getByRole("button", { name: "Expand all" }))
    const select = screen.getByText("priority", { selector: "button" })
    const row = select.closest("li")!
    expect(row).toHaveTextContent(total)
    expect(row).toHaveTextContent("USD: $" + published)
    expect(row).toHaveTextContent("groupQuotes." + basis)
    await user.click(select)
    const calculation = screen.getByRole("region", {
      name: /calculationDetails/,
    })
    expect(calculation).toHaveTextContent(total)
    expect(calculation).toHaveTextContent("USD: $" + effective)
    expect(calculation).toHaveTextContent("groupQuotes.groupRates")
    expect(
      screen.queryByText(/groupQuotes.sourceRates/),
    ).not.toBeInTheDocument()
  },
)

it("shows missing selections and unpriced charges next to the public rates", async () => {
  const user = userEvent.setup()
  const { container } = render(
    <ModelCardSamples samples={["vercel", "aiml", "sub-image", "laozhang"]} />,
  )
  await user.click(screen.getByRole("button", { name: "Expand all" }))
  const sample = (id: string) =>
    container.querySelector<HTMLElement>(
      `[data-sample="${id}"] [data-slot="card"]`,
    )!
  expect(sample("vercel")).toHaveTextContent("scenario.noComparisonTotal")
  expect(sample("vercel")).not.toHaveTextContent("scenario.baseRates")
  expect(sample("aiml")).toHaveTextContent("pricingNotes.excludedCharges")
  expect(within(sample("aiml")).getByRole("table")).not.toHaveTextContent(
    "$2.00e-6",
  )
  expect(within(sample("aiml")).getByRole("table")).toHaveTextContent(
    "$2.000000 / modelList:scenario.perMillionTokens",
  )
  expect(sample("aiml")).toHaveTextContent("scenario.knownCost")
  expect(sample("sub-image")).toHaveTextContent("$0.32")
  expect(sample("sub-image")).toHaveTextContent("0.8×")
  expect(sample("sub-image")).not.toHaveTextContent(/0\.5[x×]/)
  expect(within(sample("sub-image")).getAllByText(/1k/i)).toHaveLength(1)
  expect(sample("laozhang")).toHaveTextContent("scenario.noComparisonTotal")
  expect(sample("laozhang")).toHaveTextContent("scenario.unverifiedCacheBasis")
  expect(sample("laozhang")).toHaveTextContent(
    "scenario.inputCacheBasisUnknown",
  )
  expect(sample("laozhang")).not.toHaveTextContent(
    "scenario.rateItems.request: $0",
  )
  expect(sample("sub-image")).not.toHaveTextContent("scenario.contribution")
  expect(sample("sub-image")).toHaveTextContent("scenario.calculationQuantity")

  // Unknown cache treatment prevents a complete quote. Even after selection,
  // this card still shows the original site schedule.
  const unknown = within(sample("laozhang"))
  await user.click(unknown.getByText("priority", { selector: "button" }))
  const details = unknown.getByRole("region", { name: /calculationDetails/ })
  expect(details).toHaveTextContent("groupQuotes.sourceRates")
  expect(details).not.toHaveTextContent("groupQuotes.groupRates")
})

it("keeps the reference source available once with either or both disclosures open", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["reference"]} />)
  await user.click(screen.getByRole("button", { name: /groupQuotes.view/ }))
  expect(screen.getAllByText(/scenario.source$/)).toHaveLength(1)
  const toggle = screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  await user.click(toggle)
  expect(screen.getAllByText(/scenario.source$/)).toHaveLength(1)
  await user.click(toggle)
  expect(screen.getAllByText(/scenario.source$/)).toHaveLength(1)
})

it("keeps the key-bound published rates once with provenance and no inferred base", async () => {
  const user = userEvent.setup()
  const { container } = render(
    <ModelCardSamples samples={["sub2api", "reference-text"]} />,
  )
  await user.click(screen.getByRole("button", { name: "Expand all" }))
  const bound = container.querySelector<HTMLElement>('[data-sample="sub2api"]')!
  expect(bound).not.toHaveTextContent("scenario.baseRates")
  expect(bound).toHaveTextContent("scenario.source")
  expect(bound).toHaveTextContent("$0.2000")
  const raw = container.querySelector<HTMLElement>(
    '[data-sample="reference-text"]',
  )!
  expect(raw).not.toHaveTextContent("scenario.publishedPrices")
  expect(raw).not.toHaveTextContent(
    "unavailablePriceReasons.pricingSourceUnavailable",
  )
  expect(raw).toHaveTextContent("groupQuotes.unpublished")
})

it("explains unconfirmed groups, known denial, and unsupported schedules once per card", async () => {
  const user = userEvent.setup()
  render(
    <ModelCardSamples
      samples={[
        "pm-candidates",
        "pm-empty",
        "pm-unknown",
        "pm-unpriced",
        "cubence",
      ]}
    />,
  )
  await user.click(await screen.findByRole("button", { name: "Expand all" }))
  const cards = screen.getAllByRole("article")
  expect(cards[0]).toHaveTextContent("availability.unknown")
  expect(cards[0]).not.toHaveTextContent("currentUsableGroups")
  expect(cards[1]?.textContent?.match(/noUsableGroupsForModel/g)).toHaveLength(
    1,
  )
  expect(cards[2]).not.toHaveTextContent(
    /groupRatioUnavailable|availability.unavailable/,
  )
  expect(cards[3]).toHaveTextContent("officialPriceMissing")
  for (const card of cards.slice(5, 7)) {
    expect(card).toHaveTextContent("scenario.unsupportedRule")
    expect(card).not.toHaveTextContent(
      /pricingSourceUnavailable|availability.unavailable|\$/,
    )
  }
})

it("shows four quick choices and lets a developer lock a sixth group then reset", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["six-groups"]} />)
  const card = within(screen.getByRole("article"))
  const choices = within(
    card.getByRole("group", { name: /modelGroupQuickSelect/ }),
  )
  expect(choices.getAllByRole("button", { pressed: false })).toHaveLength(3)
  expect(choices.getByRole("button", { pressed: true })).toBeVisible()
  const expand = choices.getByRole("button", {
    name: /directory.expand.*\(6\)/,
  })
  expect(card.queryByText(/^express/)).toBeNull()
  await user.click(expand)
  await user.click(card.getByText(/^express/))
  const currency = screen.getByRole("combobox", { name: "Price currency" })
  await user.selectOptions(currency, "CNY")
  expect(screen.getByRole("article")).toHaveTextContent("¥64.80/M")
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Canvas width" }),
    "390",
  )
  await user.selectOptions(currency, "USD")
  expect(screen.getByRole("article")).toHaveTextContent("$9.00/M")
  await user.selectOptions(currency, "")
  expect(screen.getByRole("article")).toHaveTextContent("¥64.80/M")
  expect(card.getByRole("button", { pressed: true })).toHaveTextContent(
    "express",
  )
  await user.click(screen.getByRole("button", { name: "Reset cards" }))
  expect(screen.queryByText(/^express/)).toBeNull()
  expect(
    within(screen.getByRole("article")).getByRole("button", { pressed: true }),
  ).toHaveTextContent(/vip|optimal/i)
})

it("limits the simulated audit to matching samples during a model search", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["route"]} />)
  const audit = within(
    await screen.findByRole("region", { name: /diagnostics.audit.title/ }),
  )
  const summary = audit.getByRole("button", { name: /diagnostics.audit.title/ })
  await user.click(summary)
  await user.click(
    audit.getByRole("button", { name: /diagnostics.audit.simulate/ }),
  )
  const drift = "groups[].priceCacheWrite24hTokens"
  expect(audit.getByText(drift)).toBeVisible()
  expect(summary).toHaveTextContent("diagnostics.audit.simulated")

  const search = screen.getByRole("searchbox")
  await user.click(search)
  await user.paste("six-group-chat")
  expect(await screen.findByText("six-group-chat")).toBeVisible()
  expect(audit.queryByText(drift)).not.toBeInTheDocument()
  expect(
    audit.queryByRole("button", { name: /diagnostics.audit.restore/ }),
  ).toBeNull()
  expect(summary).toHaveTextContent("diagnostics.audit.fixtures")

  await user.clear(search)
  expect(summary).toHaveTextContent("diagnostics.audit.simulated")
  expect(audit.getByText(drift)).toBeVisible()
  await user.click(
    audit.getByRole("button", { name: /diagnostics.audit.restore/ }),
  )
  expect(summary).toHaveTextContent("diagnostics.audit.fixtures")
  expect(audit.queryByText(drift)).not.toBeInTheDocument()
})

it("filters the full directory by source and finds models and candidate checks across shapes", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["route"]} />)
  await user.click(screen.getByRole("button", { name: "No cards (10)" }))
  expect(screen.queryAllByRole("article")).toHaveLength(0)
  expect(screen.getByText(/No account model source · voapi-v2/)).toBeVisible()
  expect(screen.getByText(/No account model source · nofxone/)).toBeVisible()
  expect(screen.getByText(/No account model source · workbuddy/)).toBeVisible()
  expect(screen.getByText(/Management only · octopus/)).toBeVisible()
  await user.click(
    screen.getByText("IDs and unavailable sources", {
      selector: "summary span",
    }),
  )
  await user.click(screen.getByRole("button", { name: "Show shape 10" }))
  expect(screen.queryAllByRole("article")).toHaveLength(0)
  const search = screen.getByRole("searchbox")
  await user.type(search, "six-group-chat")
  expect(await screen.findByText("six-group-chat")).toBeVisible()
  await user.clear(search)
  await user.type(search, "候选")
  expect(await screen.findAllByRole("article")).toHaveLength(1)
  await user.click(screen.getByRole("checkbox", { name: "Check mode" }))
  const sample = within(screen.getByRole("article"))
  expect(sample.getByText(/Try/)).toBeVisible()
  expect(sample.getByText(/Expect/)).toBeVisible()
  expect(sample.getByText(/Avoid/)).toBeVisible()
  await user.type(search, "xxx")
  expect(screen.getByText(/No matching/)).toBeVisible()
})

it("finds the displayed empty catalog status even without a model name", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["route"]} />)
  await user.click(screen.getByRole("searchbox"))
  await user.paste("Expected empty catalog")
  expect(
    await screen.findByText(/SharedChat.*Expected empty catalog/i),
  ).toBeVisible()
  expect(screen.queryAllByRole("article")).toHaveLength(0)
  await user.click(screen.getByRole("button", { name: "Route cards" }))
  expect(screen.getByRole("searchbox")).toHaveValue("")
  expect(screen.getByText("gpt-image-2")).toBeVisible()
})

it("finds the displayed model title and clears a miss back to the previous selection", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["route"]} />)
  const search = screen.getByRole("searchbox")
  await user.click(search)
  await user.paste("GPT 5.6 Sol")
  expect(
    await screen.findByRole("heading", { name: "GPT 5.6 Sol" }),
  ).toBeVisible()
  expect(screen.getAllByRole("article")).toHaveLength(1)
  await user.type(search, "x")
  await user.click(screen.getByRole("button", { name: "Clear search" }))
  expect(search).toHaveValue("")
  expect(screen.getByText("gpt-image-2")).toBeVisible()
})

it("explains the shared offers disclosure and a valid empty catalog in Check mode", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["reference", "empty"]} />)
  await screen.findByText(/Expected empty catalog/)
  await user.click(screen.getByRole("checkbox", { name: "Check mode" }))
  expect(screen.getByText(/View 2 offers/)).toBeVisible()
  expect(screen.getByText(/independently of model details/)).toBeVisible()
  expect(screen.getByText(/An empty catalog is valid/)).toBeVisible()
  expect(screen.getByText(/Reporting a parser failure/)).toBeVisible()
  expect(screen.getAllByRole("article")).toHaveLength(1)
})

it("only marks All when the directory shows all sites", async () => {
  const user = userEvent.setup()
  render(<ModelCardSamples samples={["route"]} />)
  await screen.findByRole("article")
  await user.click(screen.getByRole("button", { name: /Site directory/ }))
  const siteCount = new Set([...ACCOUNT_SITE_TYPES, ...MANAGED_SITE_TYPES]).size
  const all = screen.getByRole("button", { name: `All (${siteCount})` })
  expect(all).toHaveAttribute("aria-pressed", "false")
  await user.click(all)
  expect(all).toHaveAttribute("aria-pressed", "true")
  const search = screen.getByRole("searchbox")
  await user.click(search)
  await user.paste("gpt-image-2")
  expect(all).toHaveAttribute("aria-pressed", "false")
})
