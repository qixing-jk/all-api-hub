import { fireEvent, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  ALL_ACCOUNTS_SOURCE_VALUE,
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementSourceCapabilities,
} from "~/features/ModelList/catalog/modelManagementSources"
import { ControlPanel } from "~/features/ModelList/filtering/ControlPanel"
import {
  MODEL_CAPABILITY_FILTER_VALUES,
  type ModelCapabilitySelectionValue,
} from "~/features/ModelList/filtering/modelCapabilityFilters"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { createDefaultPricingScenario } from "~/features/ModelList/pricing/pricingScenario"
import {
  DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS,
  MODEL_LIST_VERIFICATION_RESULT_FILTERS,
} from "~/features/ModelList/verification/verificationResultFilters"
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
) {
  const props: React.ComponentProps<typeof ControlPanel> = {
    selectedSource: ACCOUNT_SOURCE,
    sourceCapabilities: CAPABILITIES,
    selectedSourceValue: "account:account-1",
    setSelectedSourceValue: vi.fn(),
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

  render(<ControlPanel {...props} />, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })

  return props
}

describe("ControlPanel", () => {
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
        name: "Showing 1 offer Jump to search results",
      }),
    ).toBeVisible()
  })

  it("keeps the four options together as compact independent switches", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      selectedSource: {
        ...ACCOUNT_SOURCE,
        kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
        groupSemantics: "account-or-runtime-key",
      },
      expandGroups: false,
      setExpandGroups: vi.fn(),
      showUnavailableModels: false,
      setShowUnavailableModels: vi.fn(),
    })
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
    expect(screen.getByText("comparison.currency")).toBeVisible()
  })

  it("omits the USD note when browsing original prices without a lowest price", () => {
    renderControlPanel({
      selectedSource: ALL_ACCOUNTS_SOURCE,
      selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
      sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
      currencyDisplay: "original",
    })
    expect(screen.queryByText("comparison.currency")).toBeNull()
  })

  it("keeps the currency dropdown independent of the reference switch", async () => {
    const setShowConvertedPrice = vi.fn()
    renderControlPanel({
      sourceCapabilities: { ...CAPABILITIES, sourceCurrency: "CNY" },
      showConvertedPrice: true,
      setShowConvertedPrice,
    })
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
  })

  it("keeps quota controls separate from currency conversion and one-click monetary comparison", () => {
    renderControlPanel({
      sourceCapabilities: { ...CAPABILITIES, supportsCurrencyPricing: false },
    })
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
        groupSemantics: "account-or-runtime-key",
      },
      showUnavailableModels: false,
      setShowUnavailableModels: vi.fn(),
      filteredModels: [],
    })
    await user.click(
      screen.getByRole("checkbox", { name: "showUnavailableModels" }),
    )
    expect(props.setShowUnavailableModels).toHaveBeenCalledWith(true)
  })

  it("lets a public catalog filter published groups with account grouping disabled", () => {
    renderControlPanel({
      selectedSource: {
        ...ACCOUNT_SOURCE,
        groupSemantics: "published-catalog",
      },
      sourceCapabilities: { ...CAPABILITIES, supportsGroupFiltering: false },
    })
    expect(screen.getByText("publishedGroupFilter.label")).toBeVisible()
    expect(
      screen.queryByText("publishedGroupFilter.expand"),
    ).not.toBeInTheDocument()
  })

  it("offers published group expansion without implying key access", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      selectedSource: {
        ...ACCOUNT_SOURCE,
        groupSemantics: "published-catalog",
      },
      expandGroups: false,
      setExpandGroups: vi.fn(),
    })
    expect(screen.getByText("publishedGroupFilter.label")).toBeVisible()
    expect(screen.queryByText("showUnavailableModels")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("checkbox", { name: "publishedGroupFilter.expand" }),
    )
    expect(props.setExpandGroups).toHaveBeenCalledWith(true)
  })

  it("omits the unavailable-group toggle for sources without group semantics", () => {
    renderControlPanel({
      selectedSource: { ...ACCOUNT_SOURCE, groupSemantics: "not-applicable" },
      setShowUnavailableModels: vi.fn(),
    })
    expect(screen.queryByText("showUnavailableModels")).not.toBeInTheDocument()
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("omits the internal ratio display control", () => {
    renderControlPanel()

    expect(screen.queryByText("showRatio")).not.toBeInTheDocument()
  })

  it("enables price comparison with one prominent action", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      onBatchVerifyModels: vi.fn(),
    })

    const copyButton = screen.getByRole("button", { name: "copyAllNames" })
    const comparisonButton = screen.getByRole("button", {
      name: "comparison.cta",
    })
    const batchVerifyButton = screen.getByRole("button", {
      name: "batchVerify.actions.open",
    })

    expect(
      copyButton.compareDocumentPosition(batchVerifyButton) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      batchVerifyButton.compareDocumentPosition(comparisonButton) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    await user.click(comparisonButton)

    expect(props.setSelectedSourceValue).toHaveBeenCalledWith(
      ALL_ACCOUNTS_SOURCE_VALUE,
    )
    expect(props.setSortMode).toHaveBeenCalledWith(
      MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    )
    expect(props.setSelectedBillingMode).toHaveBeenCalledWith(
      MODEL_LIST_BILLING_MODES.ALL,
    )
    expect(props.setSelectedGroups).toHaveBeenCalledWith([])
    expect(props.setCurrencyDisplay).not.toHaveBeenCalled()
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.EnableModelPriceComparison,
        result: PRODUCT_ANALYTICS_RESULTS.Success,
        insights: expect.objectContaining({
          filterCount: 1,
        }),
      }),
    )
  })

  it("counts the existing search term when enabling price comparison", async () => {
    const user = userEvent.setup()
    renderControlPanel({
      searchTerm: "gpt",
    })

    await user.click(screen.getByRole("button", { name: "comparison.cta" }))

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.EnableModelPriceComparison,
        result: PRODUCT_ANALYTICS_RESULTS.Success,
        insights: expect.objectContaining({
          filterCount: 2,
        }),
      }),
    )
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
      screen.getByText("modelCapabilityFilter.options.imageInput"),
    ).toHaveTextContent("0")
    expect(
      screen.getByText("modelCapabilityFilter.options.audioOutput"),
    ).toHaveTextContent("0")
    expect(
      screen.getByText("modelCapabilityFilter.options.toolCall"),
    ).toHaveTextContent("2")
    expect(
      screen
        .getByText("modelCapabilityFilter.options.imageInput")
        .compareDocumentPosition(
          screen.getByText("modelCapabilityFilter.options.toolCall"),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      screen
        .getByText("modelCapabilityFilter.options.toolCall")
        .compareDocumentPosition(
          screen.getByText("modelCapabilityFilter.options.audioOutput"),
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

    await user.click(screen.getByLabelText("verificationResults.filters.fail"))

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterModelList,
        result: PRODUCT_ANALYTICS_RESULTS.Success,
      }),
    )
  })

  it("shows normalized and zero group ratios without inventing a missing multiplier", async () => {
    const user = userEvent.setup()
    const props = renderControlPanel({
      selectedGroups: ["default"],
      availableGroups: ["default", "vip", "free"],
      singleSourceGroupRatios: { default: 1, free: 0 },
    })

    expect(screen.getByRole("checkbox", { name: "default (1x)" })).toBeChecked()
    const vipGroup = screen.getByRole("checkbox", { name: "vip" })
    expect(screen.getByRole("checkbox", { name: "free (0x)" })).toBeVisible()
    expect(
      screen.queryByRole("checkbox", { name: "vip (1x)" }),
    ).not.toBeInTheDocument()

    await user.click(vipGroup)

    expect(props.setSelectedGroups).toHaveBeenCalledWith(["default", "vip"])
  })

  it("groups search, filters, display settings, and actions by user task", () => {
    renderControlPanel()

    const searchRegion = screen.getByRole("region", { name: "searchModels" })
    const filterRegion = screen.getByRole("region", {
      name: "controlPanelSections.filters",
    })

    expect(within(searchRegion).getByLabelText("searchModels")).toBeVisible()
    expect(within(searchRegion).getByTestId("field-sortBy")).toBeVisible()
    expect(within(searchRegion).getByText("totalModels")).toBeVisible()
    expect(within(searchRegion).getByText("Showing 1 model")).toBeVisible()
    expect(filterRegion.closest("details")).toBeNull()
    expect(within(filterRegion).queryByTestId("field-sortBy")).toBeNull()
    expect(within(filterRegion).getByTestId("field-billingMode")).toBeVisible()
    expect(within(filterRegion).getByText("userGroup")).toBeVisible()
    expect(
      within(filterRegion).getByText("verificationResults.label"),
    ).toBeVisible()
    const display = screen.getByRole("group", { name: "displayOptions" })
    expect(display.closest("details")).toBeNull()
    expect(display).toBeVisible()
    expect(
      screen.getByRole("group", {
        name: "controlPanelSections.actions",
      }),
    ).toBeInTheDocument()
    expect(screen.getByTestId("allGroups")).toHaveAttribute(
      "data-size",
      "default",
    )
    expect(screen.getByTestId("verificationResults.all")).toHaveAttribute(
      "data-size",
      "default",
    )
  })

  it("keeps price comparison settings inside the filter area", () => {
    renderControlPanel({ sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC })

    const filterRegion = screen.getByRole("region", {
      name: "controlPanelSections.filters",
    })

    expect(
      within(filterRegion).getByRole("region", {
        name: "priceComparison.sectionTitle",
      }),
    ).toBeVisible()
  })

  it("uses an empty plan list for legacy rows without offer pricing plans", () => {
    renderControlPanel({
      sortMode: MODEL_LIST_SORT_MODES.PRICE_ASC,
      pricingScenarioSettings: createDefaultPricingScenario(),
      setPricingScenarioSettings: vi.fn(),
      filteredModels: [{ model: { model_name: "legacy-row" } }],
    })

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

    const priceRegion = screen.getByRole("region", {
      name: "priceComparison.sectionTitle",
    })
    fireEvent.change(within(priceRegion).getByRole("combobox"), {
      target: { value: "tracelab-coding-agent" },
    })
    fireEvent.click(within(priceRegion).getByText("priceComparison.customize"))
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
