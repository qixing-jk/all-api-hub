import { fireEvent, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { Fragment } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  ALL_ACCOUNTS_SOURCE_VALUE,
  createAccountSource,
  MODEL_LIST_GROUP_SEMANTICS,
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementSourceCapabilities,
} from "~/features/ModelList/catalog/modelManagementSources"
import { ControlPanel } from "~/features/ModelList/filtering/ControlPanel"
import {
  MODEL_CAPABILITY_FILTER_VALUES,
  type ModelCapabilitySelectionValue,
} from "~/features/ModelList/filtering/modelCapabilityFilters"
import { ModelToolbar } from "~/features/ModelList/filtering/ModelToolbar"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { createDefaultPricingScenario } from "~/features/ModelList/pricing/pricingScenario"
import {
  PricingScenarioNavigation,
  usePricingScenarioNavigation,
} from "~/features/ModelList/pricing/pricingScenarioNavigation"
import {
  DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS,
  MODEL_LIST_VERIFICATION_RESULT_FILTERS,
} from "~/features/ModelList/verification/verificationResultFilters"
import * as media from "~/hooks/useMediaQuery"
import {
  MODEL_OFFER_SCOPE_KINDS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_SOURCE_KINDS,
  PRICING_USAGE_MODES,
} from "~/services/modelPricing/pricingConstants"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import { render } from "~~/tests/test-utils/render"

const { trackProductAnalyticsActionCompletedMock } = vi.hoisted(() => ({
  trackProductAnalyticsActionCompletedMock: vi.fn(),
}))

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()

  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, options?: { count?: number }) => {
        if (key === "showing") {
          const count = options?.count ?? 0
          return `Showing ${count} model${count === 1 ? "" : "s"}`
        }
        if (key === "showingGroupQuotes") {
          const count = options?.count ?? 0
          return `Showing ${count} offer${count === 1 ? "" : "s"}`
        }
        if (key === "jumpToSearchResults") return "Jump to search results"
        return key
      },
    }),
  }
})

vi.mock("~/services/productAnalytics/actions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/productAnalytics/actions")>()

  return {
    ...actual,
    trackProductAnalyticsActionCompleted:
      trackProductAnalyticsActionCompletedMock,
  }
})

vi.mock("~/components/ui", () => ({
  Alert: ({
    title,
    description,
    children,
    variant: _variant,
    compact: _compact,
    ...props
  }: React.PropsWithChildren<{
    title?: string
    description?: string
    variant?: string
    compact?: boolean
  }>) => (
    <section role="alert" {...props}>
      <div>{title}</div>
      <div>{description}</div>
      {children}
    </section>
  ),
  Button: ({
    children,
    onClick,
    disabled,
    leftIcon: _leftIcon,
    analyticsAction: _analyticsAction,
    variant: _variant,
    size: _size,
    ...props
  }: React.PropsWithChildren<
    React.ButtonHTMLAttributes<HTMLButtonElement> & {
      leftIcon?: React.ReactNode
      analyticsAction?: unknown
      variant?: string
      size?: string
    }
  >) => (
    <button type="button" onClick={onClick} disabled={disabled} {...props}>
      {children}
    </button>
  ),
  Card: ({ children, ...props }: React.PropsWithChildren<object>) => (
    <div {...props}>{children}</div>
  ),
  CardContent: ({
    children,
    ...props
  }: React.PropsWithChildren<React.HTMLAttributes<HTMLDivElement>>) => (
    <div {...props}>{children}</div>
  ),
  CompactMultiSelect: ({
    options,
    selected,
    onChange,
    placeholder,
    size = "sm",
  }: {
    options: Array<{
      value: string
      label: string
      count?: number
      disabled?: boolean
    }>
    selected: string[]
    onChange: (selected: string[]) => void
    placeholder?: string
    size?: string
  }) => (
    <div data-size={size} data-testid={placeholder}>
      {options.map((option) => (
        <label key={option.value}>
          {option.label}
          {typeof option.count === "number" && <span>{option.count}</span>}
          <input
            type="checkbox"
            aria-label={option.label}
            checked={selected.includes(option.value)}
            disabled={option.disabled}
            onChange={(event) => {
              onChange(
                event.target.checked
                  ? [...selected, option.value]
                  : selected.filter((value) => value !== option.value),
              )
            }}
          />
        </label>
      ))}
    </div>
  ),
  FormField: ({
    label,
    children,
    className,
  }: {
    label: string
    className?: string
    children?: React.ReactNode | ((control: { id: string }) => React.ReactNode)
  }) => (
    <label data-testid={`field-${label}`} className={className}>
      {label}
      {typeof children === "function"
        ? children({ id: `field-${label}` })
        : children}
    </label>
  ),
  Input: ({
    value,
    onChange,
    placeholder,
    leftIcon: _leftIcon,
    onClear: _onClear,
    clearButtonLabel: _clearButtonLabel,
    ...props
  }: React.InputHTMLAttributes<HTMLInputElement> & {
    leftIcon?: React.ReactNode
    onClear?: () => void
    clearButtonLabel?: string
  }) => (
    <input
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      {...props}
    />
  ),
  Label: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
  SearchableSelect: ({
    value,
    onChange,
    options,
    placeholder,
  }: {
    value: string
    onChange: (value: string) => void
    options: Array<{ value: string; label: string }>
    placeholder?: string
  }) => (
    <select
      aria-label={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
  Switch: ({
    checked,
    onChange,
  }: {
    checked: boolean
    onChange: (checked: boolean) => void
  }) => (
    <input
      type="checkbox"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
  ),
}))

const CAPABILITIES: ModelManagementSourceCapabilities = {
  supportsPricing: true,
  supportsGroupFiltering: true,
  supportsAccountSummary: false,
  supportsTokenCompatibility: true,
  supportsCredentialVerification: true,
  supportsBatchCredentialVerification: true,
  supportsCliVerification: true,
}

const ACCOUNT_SOURCE = {
  kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
  value: "account:account-1",
  account: { id: "account-1", name: "Account One" },
  capabilities: CAPABILITIES,
} as any

const ALL_ACCOUNTS_SOURCE = {
  kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
  value: ALL_ACCOUNTS_SOURCE_VALUE,
  capabilities: {
    ...CAPABILITIES,
    supportsAccountSummary: true,
    supportsCredentialVerification: false,
  },
} as any

function renderControlPanel(
  overrides: Partial<React.ComponentProps<typeof ControlPanel>> = {},
  wrapper?: React.ComponentType<React.PropsWithChildren>,
) {
  const props: React.ComponentProps<typeof ControlPanel> = {
    selectedSource: ACCOUNT_SOURCE,
    sourceCapabilities: CAPABILITIES,
    selectedSourceValue: "account:account-1",
    searchTerm: "",
    setSearchTerm: vi.fn(),
    sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
    setSortMode: vi.fn(),
    selectedVerificationResults: DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS,
    setSelectedVerificationResults: vi.fn(),
    selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
    setSelectedBillingMode: vi.fn(),
    selectedGroups: ["vip"],
    setSelectedGroups: vi.fn(),
    availableGroups: ["vip"],
    singleSourceGroupRatios: { vip: 1 },
    currencyDisplay: "original",
    setShowConvertedPrice: vi.fn(),
    setCurrencyDisplay: vi.fn(),
    showEndpointTypes: false,
    setShowEndpointTypes: vi.fn(),
    totalModels: 2,
    filteredModels: [{ model: { model_name: "gpt-test" } }],
    getFilteredResultCount: vi.fn(() => 7),
    ...overrides,
  }

  const Panel = wrapper ?? Fragment
  const { rerender } = render(
    <Panel>
      <ControlPanel {...props} />
    </Panel>,
    {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    },
  )

  return { ...props, rerender }
}

const openView = () =>
  fireEvent.click(screen.getByRole("button", { name: "view" }))
const openFilters = () =>
  fireEvent.click(
    screen.getByRole("button", { name: "controlPanelSections.filters" }),
  )
const openScenario = () =>
  fireEvent.click(
    screen.getByRole("button", { name: /priceComparison.presets.generalChat/ }),
  )

it("updates the jump offset when the toolbar wraps and clears it when controls disappear", () => {
  let measure: () => void
  class ToolbarObserver {
    constructor(callback: () => void) {
      measure = callback
    }
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ToolbarObserver)
  try {
    const { rerender } = render(
      <section>
        <ModelToolbar>Filters</ModelToolbar>
      </section>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const toolbar = screen.getByText("Filters")
    const page = toolbar.parentElement!
    for (const height of [80, 120]) {
      Object.defineProperty(toolbar, "offsetHeight", {
        configurable: true,
        value: height,
      })
      measure!()
      expect(page.style.getPropertyValue("--model-toolbar-height")).toBe(
        height + "px",
      )
    }
    rerender(<section />)
    expect(page.style.getPropertyValue("--model-toolbar-height")).toBe("")
  } finally {
    vi.unstubAllGlobals()
  }
})

describe("ControlPanel", () => {
  it("uses the comparison configuration label for non-token plans", () => {
    renderControlPanel({
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      filteredModels: [
        {
          model: { model_name: "image" },
          offerPricingPlans: [
            {
              usageMode: PRICING_USAGE_MODES.IMAGE,
              rates: {},
              rules: [],
              source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
              groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
              issues: [],
            },
          ],
        },
      ],
    })
    expect(
      screen.getByRole("button", {
        name: /priceComparison.customize.*scenario.configure/,
      }),
    ).toHaveTextContent("scenario.configure")
  })

  it("keeps a selected group removable while the catalog no longer lists it", async () => {
    const props = renderControlPanel({
      selectedGroups: ["legacy"],
      availableGroups: [],
    })
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /clear.*legacy/ }))
    expect(props.setSelectedGroups).toHaveBeenCalledWith([])
  })

  it("opens the scenario editor with focus on the missing cache weight", async () => {
    function MissingPrice() {
      const navigation = usePricingScenarioNavigation()
      return (
        <button onClick={() => navigation?.configure("cacheRead")}>
          Missing rate
        </button>
      )
    }
    renderControlPanel(
      {
        sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
        pricingScenarioSettings: createDefaultPricingScenario(),
        setPricingScenarioSettings: vi.fn(),
      },
      ({ children }) => (
        <PricingScenarioNavigation onConfigure={() => {}}>
          <MissingPrice />
          {children}
        </PricingScenarioNavigation>
      ),
    )
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Missing rate" }))
    expect(screen.getByRole("dialog")).toBeVisible()
    expect(document.activeElement).toHaveAttribute(
      "data-pricing-condition",
      "cacheRead",
    )
  })

  it("removes one group or capability and restores all verification results without clearing search", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      searchTerm: "vision",
      selectedGroups: ["vip", "default"],
      availableGroups: ["vip", "default"],
      supportsModelCapabilityFilter: true,
      selectedModelCapabilities: [
        MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT,
        MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL,
      ],
      setSelectedModelCapabilities: vi.fn(),
      selectedVerificationResults: [],
    })
    await user.click(screen.getByRole("button", { name: /clear.*vip/i }))
    expect(props.setSelectedGroups).toHaveBeenCalledWith(["default"])
    await user.click(screen.getByRole("button", { name: /clear.*imageInput/i }))
    expect(props.setSelectedModelCapabilities).toHaveBeenCalledWith([
      MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL,
    ])
    await user.click(
      screen.getByRole("button", { name: /clear.*verificationResults.none/i }),
    )
    expect(props.setSelectedVerificationResults).toHaveBeenCalledWith(
      DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS,
    )
    expect(props.setSearchTerm).not.toHaveBeenCalled()
  })

  it.each([
    ["original", "USD", "originalCurrency"],
    ["USD", "original", "USD"],
  ] as const)(
    "restores each display option independently from %s",
    async (currencyDisplay, defaultCurrency, label) => {
      const props = renderControlPanel({
        selectedSource: {
          ...ALL_ACCOUNTS_SOURCE,
          groupSemantics: MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
        },
        expandGroups: true,
        setExpandGroups: vi.fn(),
        showUnavailableModels: true,
        setShowUnavailableModels: vi.fn(),
        currencyDisplay,
        defaultCurrency,
        showConvertedPrice: false,
      })
      const user = userEvent.setup()
      for (const name of [
        "expandAccountGroups",
        "showUnavailableModels",
        label,
        "hiddenReference",
        "hiddenEndpoints",
      ]) {
        await user.click(
          screen.getByRole("button", { name: "common:actions.clear " + name }),
        )
      }
      expect(props.setExpandGroups).toHaveBeenCalledWith(false)
      expect(props.setShowUnavailableModels).toHaveBeenCalledWith(false)
      expect(props.setCurrencyDisplay).toHaveBeenCalledWith(defaultCurrency)
      expect(props.setShowConvertedPrice).toHaveBeenCalledWith(true)
      expect(props.setShowEndpointTypes).toHaveBeenCalledWith(true)
    },
  )

  it("keeps an active account removable with no other filters and closes the desktop editor", async () => {
    renderControlPanel({
      hasActiveAccountFilters: true,
      accountFilters: <button>Spruce</button>,
      selectedBillingMode: MODEL_LIST_BILLING_MODES.ALL,
      selectedGroups: [],
      showEndpointTypes: true,
    })
    expect(screen.getByRole("button", { name: "Spruce" })).toBeVisible()
    openView()
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "actions.close" }))
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("opens filters in the narrow layout and returns to search without losing its value", async () => {
    const mobile = vi.spyOn(media, "useIsSmallScreen").mockReturnValue(true)
    try {
      renderControlPanel({ searchTerm: "vision" })
      openFilters()
      expect(
        screen.getByRole("dialog", { name: "controlPanelSections.filters" }),
      ).toBeVisible()
      await userEvent.setup().keyboard("{Escape}")
      expect(screen.queryByRole("dialog")).toBeNull()
      expect(screen.getByPlaceholderText("searchModels")).toHaveValue("vision")
    } finally {
      mobile.mockRestore()
    }
  })

  it("keeps account choices in Filters alongside compact navigation", async () => {
    const user = userEvent.setup()
    renderControlPanel({
      accountFilters: <button>Spruce</button>,
      providerTabs: () => <div role="tablist" />,
    })
    expect(screen.queryByText("Spruce")).toBeNull()
    expect(screen.getByRole("tablist")).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "controlPanelSections.filters" }),
    )
    expect(screen.getByText("Spruce")).toBeVisible()
  })

  it("omits reset when there are no matches and nothing to clear", () => {
    renderControlPanel({
      selectedGroups: [],
      selectedBillingMode: MODEL_LIST_BILLING_MODES.ALL,
      filteredModels: [],
      showEndpointTypes: true,
      onClearFilters: vi.fn(),
    })
    expect(
      screen.queryByRole("button", { name: "emptySource.clearFilters" }),
    ).toBeNull()
    openFilters()
    expect(
      screen.queryByRole("button", { name: "emptySource.clearFilters" }),
    ).toBeNull()
  })

  it("separates removal of one filter from clearing the search on empty matches", async () => {
    const props = renderControlPanel({
      searchTerm: "paid",
      filteredModels: [],
      onClearFilters: vi.fn(),
    })
    expect(screen.queryByText("emptySource.keepSearch")).toBeNull()
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /clear.*billing.tokenBased/i }))
    expect(props.setSelectedBillingMode).toHaveBeenCalledWith(
      MODEL_LIST_BILLING_MODES.ALL,
    )
    expect(props.setSearchTerm).not.toHaveBeenCalled()
    expect(props.onClearFilters).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", { name: "emptySource.clearAll" }),
    ).toBeVisible()
  })

  it("hides the retained group on a profile and restores it on return", () => {
    const { rerender, ...account } = renderControlPanel()
    const chip = () => screen.queryByRole("button", { name: /clear.*vip/i })
    expect(chip()).toBeVisible()
    rerender(
      <ControlPanel
        {...account}
        selectedSource={{
          ...ACCOUNT_SOURCE,
          kind: MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
        }}
        sourceCapabilities={{ ...CAPABILITIES, supportsGroupFiltering: false }}
      />,
    )
    expect(chip()).toBeNull()
    expect(account.setSelectedGroups).not.toHaveBeenCalled()
    rerender(<ControlPanel {...account} />)
    expect(chip()).toBeVisible()
  })

  it("enters route comparison by sorting the current account without resetting its filters", () => {
    const props = renderControlPanel({
      searchTerm: "gpt",
      selectedSource: ACCOUNT_SOURCE,
      selectedSourceValue: ACCOUNT_SOURCE.value,
      sourceCapabilities: CAPABILITIES,
      sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
      filteredModels: [
        {
          model: {
            model_name: "gpt-test",
            publishedOffers: ["a", "b"].map((id) => ({
              scope: { kind: MODEL_OFFER_SCOPE_KINDS.ROUTE, id, label: id },
              billingType: 0 as const,
            })),
          },
        },
      ],
    })
    openView()
    const compare = screen.getByRole("button", {
      name: "comparison.currentAccount",
    })
    expect(compare.closest('[role="dialog"]')).toBeNull()
    fireEvent.click(
      screen.getByRole("button", { name: "comparison.currentAccount" }),
    )
    expect(props.setSortMode).toHaveBeenCalledWith(
      MODEL_LIST_SORT_MODES.PRICE_ASC,
    )
    expect(props.setSearchTerm).not.toHaveBeenCalled()
    expect(props.setSelectedBillingMode).not.toHaveBeenCalled()
    expect(props.setSelectedGroups).not.toHaveBeenCalled()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("keeps secondary controls on demand and removes only the free filter on conflict", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      searchTerm: "gpt",
      showFreeModelsOnly: true,
      setShowFreeModelsOnly: vi.fn(),
      filteredModels: [],
    })
    expect(
      screen.queryByText("verificationResults.label"),
    ).not.toBeInTheDocument()
    expect(screen.getByText("copyAllNames")).toBeVisible()
    await user.click(screen.getByRole("button", { name: /freeModelsOnly/ }))
    expect(props.setShowFreeModelsOnly).toHaveBeenCalledWith(false)
    expect(props.setSearchTerm).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole("button", { name: "controlPanelSections.filters" }),
    )
    expect(screen.getByText("verificationResults.label")).toBeVisible()
  })

  it("counts one model ID and two offers across accounts without a search", () => {
    renderControlPanel({
      selectedSource: ALL_ACCOUNTS_SOURCE,
      selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
      filteredModels: ["a", "b"].map((accountId) => ({
        accountId,
        model: { model_name: "gpt" },
      })),
      onJumpToResults: vi.fn(),
    })
    expect(
      screen.getByRole("button", { name: /Jump to search results/ }),
    ).toHaveTextContent("Showing 1 model · Showing 2 offers")
  })
  it.each([
    [MODEL_LIST_SORT_MODES.PRICE_ASC, "sortOptions.priceAsc"],
    [MODEL_LIST_SORT_MODES.PRICE_DESC, "sortOptions.priceDesc"],
  ] as const)(
    "keeps only the selected price direction labeled while only catalog sources have loaded (%s)",
    (sortMode, label) => {
      renderControlPanel({
        selectedSource: ALL_ACCOUNTS_SOURCE,
        selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
        sourceCapabilities: {
          ...CAPABILITIES,
          supportsPricing: false,
          supportsCurrencyPricing: false,
        },
        sortMode,
        missingPriceCount: 2,
      })
      const sort = screen.getByRole("combobox", { name: "sortBy" })
      expect(sort).toHaveValue(sortMode)
      expect(
        within(sort).getByRole("option", { selected: true }),
      ).toHaveTextContent(label)
      expect(
        within(sort).getAllByRole("option", {
          name: /sortOptions.price|quotaBilling.sort/,
        }),
      ).toHaveLength(1)
    },
  )

  it("does not call native charges missing or offer fiat filters for them", () => {
    renderControlPanel({
      totalModels: 2,
      missingPriceCount: 2,
      nativeOnlyPriceCount: 2,
    })
    expect(
      screen.queryByText("status.missingPriceCount"),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("priceCurrency")).not.toBeInTheDocument()
  })

  it("wraps the model result count when unavailable prices add a status label", () => {
    renderControlPanel({ missingPriceCount: 2 })

    const missingPriceStatus = screen.getByText("status.missingPriceCount")
    expect(missingPriceStatus.parentElement).toHaveClass("flex-wrap")
  })

  it("lets users jump from a search with matches to the results", async () => {
    const onJumpToResults = vi.fn()
    renderControlPanel({ searchTerm: "gpt", onJumpToResults })
    const jump = screen.getByRole("button", {
      name: "Showing 1 model Jump to search results",
    })
    expect(jump).toHaveTextContent("Showing 1 model")
    expect(jump).toHaveAccessibleName(/Showing 1 model/)
    await userEvent.setup().click(jump)
    expect(onJumpToResults).toHaveBeenCalledOnce()
  })

  it("labels expanded all-account results as group quotes", () => {
    renderControlPanel({
      selectedSource: ALL_ACCOUNTS_SOURCE,
      selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
      expandGroups: true,
      searchTerm: "gpt",
      onJumpToResults: vi.fn(),
    })

    expect(
      screen.getByRole("button", {
        name: "Showing 1 model · Showing 1 offer Jump to search results",
      }),
    ).toBeVisible()
  })

  it("keeps the four options together as compact independent switches", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      selectedSource: {
        ...ACCOUNT_SOURCE,
        kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
        groupSemantics: MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
      },
      expandGroups: false,
      setExpandGroups: vi.fn(),
      showUnavailableModels: false,
      setShowUnavailableModels: vi.fn(),
    })
    openView()
    const options = within(
      screen.getByRole("group", { name: "displayOptions" }),
    )
    expect(options.getAllByRole("checkbox")).toHaveLength(4)
    expect(screen.queryByRole("radio")).not.toBeInTheDocument()
    for (const name of [
      "expandAccountGroups",
      "showUnavailableModels",
      "showConvertedPrice",
      "endpointTypes",
    ]) {
      await user.click(options.getByRole("checkbox", { name }))
    }
    expect(props.setExpandGroups).toHaveBeenCalledWith(true)
    expect(props.setShowUnavailableModels).toHaveBeenCalledWith(true)
    expect(props.setShowConvertedPrice).toHaveBeenCalledWith(false)
    expect(props.setShowEndpointTypes).toHaveBeenCalledWith(true)
  })
  it("shows the comparison basis when browsing all accounts in original currencies without references", () => {
    renderControlPanel({
      selectedSource: ALL_ACCOUNTS_SOURCE,
      selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
      sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
      currencyDisplay: "original",
      showConvertedPrice: false,
      filteredModels: [
        { model: { model_name: "shared" }, isLowestPrice: true },
      ],
    })
    openView()
    expect(screen.getByText("comparison.currency")).toBeVisible()
  })

  it("omits the USD note when browsing original prices without a lowest price", () => {
    renderControlPanel({
      selectedSource: ALL_ACCOUNTS_SOURCE,
      selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
      sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
      currencyDisplay: "original",
    })
    openView()
    expect(screen.queryByText("comparison.currency")).toBeNull()
  })

  it("keeps the currency dropdown independent of the reference switch", async () => {
    const setShowConvertedPrice = vi.fn()
    const props = renderControlPanel({
      sourceCapabilities: { ...CAPABILITIES, sourceCurrency: "CNY" },
      showConvertedPrice: true,
      setShowConvertedPrice,
    })
    openView()
    const options = within(
      screen.getByRole("group", { name: "displayOptions" }),
    )
    const converted = options.getByRole("checkbox", {
      name: "showConvertedPrice",
    })
    expect(converted).toBeChecked()
    expect(
      options.getByRole("combobox", { name: "priceCurrency" }),
    ).toBeVisible()
    await userEvent.setup().click(converted)
    expect(setShowConvertedPrice).toHaveBeenCalledWith(false)
    const user = userEvent.setup()
    await user.click(options.getByRole("combobox", { name: "priceCurrency" }))
    await user.click(
      screen.getByRole("option", { name: "settings:display.usd" }),
    )
    expect(props.setCurrencyDisplay).toHaveBeenCalledWith("USD")
    expect(setShowConvertedPrice).toHaveBeenCalledOnce()
  })

  it("keeps quota controls separate from currency conversion and one-click monetary comparison", () => {
    renderControlPanel({
      sourceCapabilities: { ...CAPABILITIES, supportsCurrencyPricing: false },
    })
    openView()
    expect(
      screen.queryByRole("combobox", { name: "priceCurrency" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "comparison.cta" }),
    ).not.toBeInTheDocument()
    expect(screen.getByText("endpointTypes")).toBeInTheDocument()
  })
  it("can reveal unavailable models even when the filtered list is empty", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      selectedSource: {
        ...ACCOUNT_SOURCE,
        groupSemantics: MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
      },
      showUnavailableModels: false,
      setShowUnavailableModels: vi.fn(),
      filteredModels: [],
    })
    openView()
    await user.click(
      screen.getByRole("checkbox", { name: "showUnavailableModels" }),
    )
    expect(props.setShowUnavailableModels).toHaveBeenCalledWith(true)
  })

  it("lets a public catalog filter published groups with account grouping disabled", async () => {
    const user = userEvent.setup()
    renderControlPanel({
      selectedSource: {
        ...ACCOUNT_SOURCE,
        groupSemantics: MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG,
      },
      sourceCapabilities: { ...CAPABILITIES, supportsGroupFiltering: false },
    })
    await user.click(
      screen.getByRole("button", { name: "controlPanelSections.filters" }),
    )
    expect(screen.getByText("publishedGroupFilter.label")).toBeVisible()
    await user.keyboard("{Escape}")
    await user.click(screen.getByRole("button", { name: "view" }))
    expect(
      screen.queryByText("publishedGroupFilter.expand"),
    ).not.toBeInTheDocument()
  })

  it("offers published group expansion without implying key access", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      selectedSource: {
        ...ACCOUNT_SOURCE,
        groupSemantics: MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG,
      },
      expandGroups: false,
      setExpandGroups: vi.fn(),
    })
    await user.click(
      screen.getByRole("button", { name: "controlPanelSections.filters" }),
    )
    expect(screen.getByText("publishedGroupFilter.label")).toBeVisible()
    await user.keyboard("{Escape}")
    await user.click(screen.getByRole("button", { name: "view" }))
    expect(screen.queryByText("showUnavailableModels")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("checkbox", { name: "publishedGroupFilter.expand" }),
    )
    expect(props.setExpandGroups).toHaveBeenCalledWith(true)
  })

  it("omits the unavailable-group toggle for sources without group semantics", () => {
    renderControlPanel({
      selectedSource: {
        ...ACCOUNT_SOURCE,
        groupSemantics: MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      setShowUnavailableModels: vi.fn(),
    })
    openView()
    expect(screen.queryByText("showUnavailableModels")).not.toBeInTheDocument()
  })

  it("keeps APIONE public group filters without an account access toggle or chip", async () => {
    const user = userEvent.setup()
    renderControlPanel({
      selectedSource: createAccountSource({
        ...ACCOUNT_SOURCE.account,
        siteType: SITE_TYPES.APIONE,
      }),
      showUnavailableModels: true,
      setShowUnavailableModels: vi.fn(),
    })
    openFilters()
    expect(screen.getByRole("checkbox", { name: "vip (1x)" })).toBeChecked()
    await user.keyboard("{Escape}")
    openView()
    expect(screen.getByText("endpointTypes")).toBeVisible()
    expect(screen.queryByText("showUnavailableModels")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /clear.*showUnavailableModels/ }),
    ).not.toBeInTheDocument()
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("omits the internal ratio display control", () => {
    renderControlPanel()

    openView()
    expect(screen.queryByText("showRatio")).not.toBeInTheDocument()
  })

  it.each([
    { showFreeModelsOnly: false, expectedFilterCount: 4 },
    { showFreeModelsOnly: true, expectedFilterCount: 5 },
  ])(
    "counts active filters with free-only set to $showFreeModelsOnly",
    async ({ showFreeModelsOnly, expectedFilterCount }) => {
      const user = userEvent.setup()
      const setSelectedModelCapabilities = vi.fn()
      const getFilteredResultCount = vi.fn(() => 3)

      renderControlPanel({
        showFreeModelsOnly,
        supportsModelCapabilityFilter: true,
        selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT],
        setSelectedModelCapabilities,
        getFilteredResultCount,
      })

      openFilters()
      await user.click(
        screen.getByLabelText("modelCapabilityFilter.options.toolCall"),
      )

      expect(setSelectedModelCapabilities).toHaveBeenLastCalledWith(
        expect.arrayContaining([
          MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT,
          MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL,
        ]),
      )
      expect(getFilteredResultCount).toHaveBeenCalledWith(
        expect.objectContaining({
          selectedModelCapabilities: [
            MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT,
            MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL,
          ],
        }),
      )
      expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
        expect.objectContaining({
          actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterModelList,
          result: PRODUCT_ANALYTICS_RESULTS.Success,
          insights: expect.objectContaining({
            mode: PRODUCT_ANALYTICS_MODE_IDS.ModelCapabilityFilter,
            filterCount: expectedFilterCount,
            resultCount: 3,
          }),
        }),
      )
    },
  )

  it("retains active capability and free-only filters when reporting a sort change", async () => {
    const user = userEvent.setup()
    renderControlPanel({
      showFreeModelsOnly: true,
      supportsModelCapabilityFilter: true,
      selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT],
    })

    await user.selectOptions(
      screen.getByRole("combobox", { name: "sortBy" }),
      MODEL_LIST_SORT_MODES.PRICE_ASC,
    )

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterModelList,
        insights: expect.objectContaining({
          mode: PRODUCT_ANALYTICS_MODE_IDS.SortFilter,
          filterCount: 5,
          resultCount: 7,
        }),
      }),
    )
  })

  it("shows capability result counts and disables unavailable unselected capabilities", () => {
    const getFilteredResultCount = vi.fn(
      (filters: {
        selectedModelCapabilities?: ModelCapabilitySelectionValue[]
      }) => {
        const capabilities = filters.selectedModelCapabilities ?? []

        if (capabilities.includes(MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL)) {
          return 2
        }

        return 0
      },
    )

    renderControlPanel({
      supportsModelCapabilityFilter: true,
      searchTerm: "vision",
      selectedVerificationResults: [
        MODEL_LIST_VERIFICATION_RESULT_FILTERS.PASS,
      ],
      selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT],
      getFilteredResultCount,
    })

    openFilters()
    expect(
      screen.getByLabelText("modelCapabilityFilter.options.imageInput"),
    ).not.toBeDisabled()
    expect(
      screen.getByLabelText("modelCapabilityFilter.options.audioOutput"),
    ).toBeDisabled()
    expect(
      screen.getByLabelText("modelCapabilityFilter.options.toolCall"),
    ).not.toBeDisabled()

    expect(
      within(screen.getByRole("dialog")).getByText(
        "modelCapabilityFilter.options.imageInput",
      ),
    ).toHaveTextContent("0")
    expect(
      within(screen.getByRole("dialog")).getByText(
        "modelCapabilityFilter.options.audioOutput",
      ),
    ).toHaveTextContent("0")
    expect(
      within(screen.getByRole("dialog")).getByText(
        "modelCapabilityFilter.options.toolCall",
      ),
    ).toHaveTextContent("2")
    expect(
      within(screen.getByRole("dialog"))
        .getByText("modelCapabilityFilter.options.imageInput")
        .compareDocumentPosition(
          within(screen.getByRole("dialog")).getByText(
            "modelCapabilityFilter.options.toolCall",
          ),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      within(screen.getByRole("dialog"))
        .getByText("modelCapabilityFilter.options.toolCall")
        .compareDocumentPosition(
          within(screen.getByRole("dialog")).getByText(
            "modelCapabilityFilter.options.audioOutput",
          ),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(getFilteredResultCount).toHaveBeenCalledWith(
      expect.objectContaining({
        searchTerm: "vision",
        selectedVerificationResults: [
          MODEL_LIST_VERIFICATION_RESULT_FILTERS.PASS,
        ],
        selectedModelCapabilities: [
          MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT,
          MODEL_CAPABILITY_FILTER_VALUES.TOOL_CALL,
        ],
      }),
    )
  })

  it("explains capability metadata coverage when some models lack capability details", () => {
    renderControlPanel({
      supportsModelCapabilityFilter: true,
      modelCapabilityMetadataCoverage: {
        matched: 2,
        total: 5,
        unmatched: 3,
      },
    })

    openFilters()
    expect(
      screen.getByRole("button", {
        name: "modelCapabilityFilter.selectionHint modelCapabilityFilter.coverageHint",
      }),
    ).toBeVisible()
  })

  it("hides model capability filters until capability metadata is available", () => {
    renderControlPanel({
      supportsModelCapabilityFilter: false,
      selectedModelCapabilities: [MODEL_CAPABILITY_FILTER_VALUES.IMAGE_INPUT],
    })

    openFilters()
    expect(
      screen.queryByLabelText("modelCapabilityFilter.options.all"),
    ).not.toBeInTheDocument()
  })

  it("renders capability options without counts when count lookup is unavailable", async () => {
    const user = userEvent.setup()

    renderControlPanel({
      supportsModelCapabilityFilter: true,
      modelCapabilityMetadataCoverage: {
        matched: 1,
        total: 1,
        unmatched: 0,
      },
      getFilteredResultCount: undefined,
    })

    openFilters()
    const imageInput = screen.getByLabelText(
      "modelCapabilityFilter.options.imageInput",
    )

    expect(imageInput.closest("label")).not.toHaveTextContent("7")
    await user.click(imageInput)
  })

  it("hides the prompt when price comparison is already active", () => {
    renderControlPanel({
      selectedSource: ALL_ACCOUNTS_SOURCE,
      selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
      sortMode: MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
      selectedBillingMode: MODEL_LIST_BILLING_MODES.ALL,
      selectedGroups: [],
      currencyDisplay: "USD",
    })

    expect(
      screen.queryByRole("button", { name: "comparison.cta" }),
    ).not.toBeInTheDocument()
  })

  it("does not show the prompt when pricing is unavailable", () => {
    renderControlPanel({
      sourceCapabilities: {
        ...CAPABILITIES,
        supportsPricing: false,
      },
    })

    expect(
      screen.queryByRole("button", { name: "comparison.cta" }),
    ).not.toBeInTheDocument()
  })

  it("keeps verification latency sorting available when pricing is unavailable", () => {
    renderControlPanel({
      sourceCapabilities: {
        ...CAPABILITIES,
        supportsPricing: false,
      },
    })

    const sortSelect = screen.getByLabelText("sortBy")
    expect(sortSelect).toHaveTextContent("sortOptions.default")
    expect(sortSelect).toHaveTextContent("sortOptions.verificationLatencyAsc")
    expect(sortSelect).not.toHaveTextContent("sortOptions.priceAsc")
    expect(sortSelect).not.toHaveTextContent("sortOptions.priceDesc")
  })

  it("offers latest verification latency sorting and result status filters", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel()

    await user.selectOptions(
      screen.getByLabelText("sortBy"),
      MODEL_LIST_SORT_MODES.VERIFICATION_LATENCY_ASC,
    )
    expect(props.setSortMode).toHaveBeenCalledWith(
      MODEL_LIST_SORT_MODES.VERIFICATION_LATENCY_ASC,
    )

    openFilters()
    await user.click(screen.getByLabelText("verificationResults.filters.fail"))
    expect(props.setSelectedVerificationResults).toHaveBeenCalledWith([
      MODEL_LIST_VERIFICATION_RESULT_FILTERS.PASS,
      MODEL_LIST_VERIFICATION_RESULT_FILTERS.UNVERIFIED,
    ])
  })

  it("keeps verification result filters interactive when the setter is omitted", async () => {
    const user = userEvent.setup()

    renderControlPanel({
      setSelectedVerificationResults: undefined,
    })

    openFilters()
    await user.click(screen.getByLabelText("verificationResults.filters.fail"))

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterModelList,
        result: PRODUCT_ANALYTICS_RESULTS.Success,
      }),
    )
  })

  it("distinguishes colliding single-account filter labels without changing other multipliers", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      selectedGroups: ["default"],
      availableGroups: ["default", "vip", "other"],
      singleSourceGroupRatios: { default: 1, other: 2 },
      singleSourceGroupDisplayNames: {
        default: "Gold",
        vip: "Gold (1x)",
        other: "Gold",
      },
    })
    openFilters()
    expect(
      screen.getByRole("checkbox", { name: "default · Gold (1x)" }),
    ).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Gold (2x)" })).toBeVisible()
    await user.click(screen.getByRole("checkbox", { name: "vip · Gold (1x)" }))
    expect(props.setSelectedGroups).toHaveBeenCalledWith(["default", "vip"])
  })

  it("shows normalized and zero group ratios without inventing a missing multiplier", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      selectedGroups: ["default"],
      availableGroups: ["default", "vip", "free"],
      singleSourceGroupRatios: { default: 1, free: 0 },
    })

    openFilters()
    expect(screen.getByRole("checkbox", { name: "default (1x)" })).toBeChecked()
    const vipGroup = screen.getByRole("checkbox", { name: "vip" })
    expect(screen.getByRole("checkbox", { name: "free (0x)" })).toBeVisible()
    expect(
      screen.queryByRole("checkbox", { name: "vip (1x)" }),
    ).not.toBeInTheDocument()

    await user.click(vipGroup)

    expect(props.setSelectedGroups).toHaveBeenCalledWith(["default", "vip"])
  })

  it("opens separate filter and view editors without hiding the search", () => {
    renderControlPanel()
    openFilters()
    const filterRegion = screen.getByRole("dialog", {
      name: "controlPanelSections.filters",
    })
    expect(screen.getByLabelText("searchModels")).toBeVisible()
    expect(within(filterRegion).getByTestId("field-billingMode")).toBeVisible()
    expect(within(filterRegion).getByText("userGroup")).toBeVisible()
    expect(
      within(filterRegion).getByText("verificationResults.label"),
    ).toBeVisible()
    expect(screen.getByTestId("allGroups")).toHaveAttribute(
      "data-size",
      "default",
    )
    expect(screen.getByTestId("verificationResults.all")).toHaveAttribute(
      "data-size",
      "default",
    )
    openFilters()
    openView()
    expect(screen.getByRole("group", { name: "displayOptions" })).toBeVisible()
  })

  it("uses an empty plan list for legacy rows without offer pricing plans", () => {
    renderControlPanel({
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      pricingScenarioSettings: createDefaultPricingScenario(),
      setPricingScenarioSettings: vi.fn(),
      filteredModels: [{ model: { model_name: "legacy-row" } }],
    })

    openScenario()
    expect(
      screen.getByRole("region", {
        name: "scenario.configure",
      }),
    ).toBeVisible()
  })

  it("keeps standalone price controls usable without optional state callbacks", () => {
    renderControlPanel({
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      setPriceComparisonPresetId: undefined,
      setPriceComparisonWeights: undefined,
    })

    openScenario()
    const priceRegion = screen.getByRole("region", {
      name: "priceComparison.sectionTitle",
    })
    fireEvent.change(within(priceRegion).getByRole("combobox"), {
      target: { value: "tracelab-coding-agent" },
    })
    fireEvent.change(
      within(priceRegion).getByRole("spinbutton", {
        name: "priceComparison.weights.input",
      }),
      { target: { value: "25" } },
    )

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.ConfigureModelPriceComparison,
        result: PRODUCT_ANALYTICS_RESULTS.Success,
      }),
    )
  })
})
