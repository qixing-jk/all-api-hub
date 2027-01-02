import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  createAccountSource,
  createProfileSource,
  MODEL_MANAGEMENT_SOURCE_KINDS,
} from "~/features/ModelList/catalog/modelManagementSources"
import { ControlPanel } from "~/features/ModelList/filtering/ControlPanel"
import { CopyModelNames } from "~/features/ModelList/filtering/CopyModelNames"
import { ModelActions } from "~/features/ModelList/filtering/ModelActions"
import { ModelSelection } from "~/features/ModelList/filtering/ModelSelection"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import {
  DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID,
  DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
  MODEL_PRICE_COMPARISON_PRESET_IDS,
  MODEL_PRICE_COMPARISON_PRESETS,
  type ModelPriceComparisonPresetId,
  type ModelPriceComparisonWeights,
} from "~/features/ModelList/pricing/priceComparison"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import toast from "~/lib/notify"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_MODEL_PRICE_COMPARISON_PRESETS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  PRODUCT_ANALYTICS_TARGET_KINDS,
} from "~/services/productAnalytics/contracts"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { buildModelListItemFixture } from "~~/tests/test-utils/modelListSource"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const {
  toastErrorMock,
  toastSuccessMock,
  trackProductAnalyticsActionStartedMock,
  trackProductAnalyticsActionCompletedMock,
} = vi.hoisted(() => ({
  toastErrorMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  trackProductAnalyticsActionStartedMock: vi.fn(),
  trackProductAnalyticsActionCompletedMock: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    error: toastErrorMock,
    success: toastSuccessMock,
  },
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  trackProductAnalyticsActionStarted: (...args: any[]) =>
    trackProductAnalyticsActionStartedMock(...args),
  trackProductAnalyticsActionCompleted: (...args: any[]) =>
    trackProductAnalyticsActionCompletedMock(...args),
}))

async function openEditor(label: string) {
  fireEvent.click(
    await screen.findByRole("button", {
      name: new RegExp("modelList:" + label),
    }),
  )
}

describe("ControlPanel profile capabilities", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    })
  })

  it("copies checked names in each explicit format and reports clipboard rejection", async () => {
    const rawItems = ["shared", "shared", "second"].map((name, index) => {
      const item = buildModelListItemFixture(`account-${index}`, { default: 1 })
      return { ...item, model: { ...item.model, model_name: name } }
    })
    const models = calculateModelListPrices({
      rawItems,
      expandGroups: false,
      getGroupCandidates: () => undefined,
      comparisonCurrency: "USD",
      priceComparisonWeights: DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
    })
    render(<CopyModelNames models={models} compact />)
    const clipboard = vi.mocked(navigator.clipboard.writeText)
    const copy = await screen.findByRole("button", {
      name: "modelList:copyAllNames",
    })
    fireEvent.click(copy)
    await waitFor(() =>
      expect(clipboard).toHaveBeenLastCalledWith("shared,second"),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "modelList:tools.format" }),
    )
    fireEvent.click(
      await screen.findByRole("button", { name: "modelList:tools.account" }),
    )
    await waitFor(() =>
      expect(clipboard.mock.lastCall?.[0].split("\n")).toHaveLength(3),
    )
    for (const [format, expected] of [
      ["lines", "shared\nsecond"],
      ["json", '["shared","second"]'],
      ["raw", "shared,shared,second"],
    ] as const) {
      fireEvent.click(
        screen.getByRole("button", { name: "modelList:tools.format" }),
      )
      fireEvent.click(
        await screen.findByRole("button", {
          name: `modelList:tools.${format}`,
        }),
      )
      await waitFor(() => expect(clipboard).toHaveBeenLastCalledWith(expected))
    }
    clipboard.mockRejectedValueOnce(new Error("Clipboard permission denied"))
    fireEvent.click(copy)
    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith("common:feedback.copyFailed"),
    )
    expect(toastSuccessMock).toHaveBeenCalledTimes(5)
  })

  it("applies a price workload preset and switches to custom after editing a weight", async () => {
    const user = userEvent.setup()

    function PriceComparisonHarness() {
      const [presetId, setPresetId] = useState<ModelPriceComparisonPresetId>(
        DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID,
      )
      const [weights, setWeights] = useState<ModelPriceComparisonWeights>(
        MODEL_PRICE_COMPARISON_PRESETS[DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID]
          .weights,
      )

      return (
        <ControlPanel
          selectedSource={{ kind: "account" } as any}
          sourceCapabilities={{ supportsPricing: true } as any}
          searchTerm=""
          setSearchTerm={vi.fn()}
          sortMode={MODEL_LIST_SORT_MODES.PRICE_ASC}
          setSortMode={vi.fn()}
          priceComparisonPresetId={presetId}
          setPriceComparisonPresetId={setPresetId}
          priceComparisonWeights={weights}
          setPriceComparisonWeights={setWeights}
          selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
          setSelectedBillingMode={vi.fn()}
          selectedGroups={[]}
          setSelectedGroups={vi.fn()}
          availableGroups={[]}
          singleSourceGroupRatios={{}}
          currencyDisplay="original"
          setCurrencyDisplay={vi.fn()}
          showEndpointTypes={true}
          setShowEndpointTypes={vi.fn()}
          totalModels={2}
          filteredModels={[]}
        />
      )
    }

    render(<PriceComparisonHarness />)

    await openEditor("priceComparison.presets.generalChat")
    expect(
      await screen.findByRole("region", {
        name: "modelList:priceComparison.sectionTitle",
      }),
    ).toBeInTheDocument()
    expect(
      await screen.findByText("modelList:priceComparison.helperNote"),
    ).toBeInTheDocument()

    const presetSelect = await screen.findByRole("combobox", {
      name: "modelList:priceComparison.presetLabel",
    })
    expect(
      screen.getByRole("button", {
        name: "modelList:priceComparison.sourceDetails.azureConversation",
      }),
    ).toBeInTheDocument()
    await user.click(presetSelect)
    await user.click(
      await screen.findByText("modelList:priceComparison.presets.codingAgent"),
    )

    expect(
      screen.getByRole("button", {
        name: "modelList:priceComparison.sourceDetails.tracelabCodingAgent",
      }),
    ).toBeInTheDocument()
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ConfigureModelPriceComparison,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ModelFilter,
        priceComparisonPreset:
          PRODUCT_ANALYTICS_MODEL_PRICE_COMPARISON_PRESETS.TracelabCodingAgent,
        changedMeterCount: 3,
        modeledMeterCount: 3,
      },
    })

    const cacheWriteWeight = screen.getByRole("spinbutton", {
      name: "modelList:priceComparison.weights.cacheWrite",
    })
    expect(cacheWriteWeight).toHaveValue(null)
    expect(cacheWriteWeight).toHaveAttribute(
      "placeholder",
      "modelList:priceComparison.unmodeledPlaceholder",
    )
    expect(
      screen.getByRole("spinbutton", {
        name: "modelList:priceComparison.weights.cacheRead",
      }),
    ).toHaveValue(95.41)

    const inputWeight = screen.getByRole("spinbutton", {
      name: "modelList:priceComparison.weights.input",
    })
    await user.click(
      within(inputWeight.parentElement as HTMLElement).getByRole("button", {
        name: "modelList:priceComparison.clearWeight",
      }),
    )
    expect(inputWeight).toHaveValue(null)
    await user.type(inputWeight, "25")

    expect(inputWeight).toHaveValue(25)
    expect(presetSelect).toHaveTextContent(
      "modelList:priceComparison.presets.custom",
    )
    expect(
      screen.queryByRole("button", {
        name: "modelList:priceComparison.sourceDetails.tracelabCodingAgent",
      }),
    ).not.toBeInTheDocument()
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenLastCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ConfigureModelPriceComparison,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ModelFilter,
        priceComparisonPreset:
          PRODUCT_ANALYTICS_MODEL_PRICE_COMPARISON_PRESETS.Custom,
        changedMeterCount: 1,
        modeledMeterCount: 3,
      },
    })
  })

  it("keeps invalid weight drafts local and restores the last applied values on blur", async () => {
    const user = userEvent.setup()
    const setPresetId = vi.fn()
    const setWeights = vi.fn()
    const weights =
      MODEL_PRICE_COMPARISON_PRESETS[DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID]
        .weights

    render(
      <ControlPanel
        selectedSource={{ kind: "account" } as any}
        sourceCapabilities={{ supportsPricing: true } as any}
        searchTerm=""
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.PRICE_ASC}
        setSortMode={vi.fn()}
        priceComparisonPresetId={DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID}
        setPriceComparisonPresetId={setPresetId}
        priceComparisonWeights={weights}
        setPriceComparisonWeights={setWeights}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={vi.fn()}
        selectedGroups={[]}
        setSelectedGroups={vi.fn()}
        availableGroups={[]}
        singleSourceGroupRatios={{}}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={2}
        filteredModels={[]}
      />,
    )

    await openEditor("priceComparison.presets.generalChat")
    const presetSelect = await screen.findByRole("combobox", {
      name: "modelList:priceComparison.presetLabel",
    })
    await user.click(presetSelect)
    await user.click(
      await screen.findByText("modelList:priceComparison.presets.custom"),
    )
    expect(setPresetId).toHaveBeenLastCalledWith(
      MODEL_PRICE_COMPARISON_PRESET_IDS.CUSTOM,
    )
    expect(setWeights).not.toHaveBeenCalled()

    const inputWeight = screen.getByRole("spinbutton", {
      name: "modelList:priceComparison.weights.input",
    })
    fireEvent.change(inputWeight, { target: { value: "-1" } })
    expect(setWeights).not.toHaveBeenCalled()
    fireEvent.blur(inputWeight)
    await waitFor(() => expect(inputWeight).toHaveValue(84.54))

    const cacheWriteWeight = screen.getByRole("spinbutton", {
      name: "modelList:priceComparison.weights.cacheWrite",
    })
    fireEvent.change(cacheWriteWeight, { target: { value: "-1" } })
    fireEvent.blur(cacheWriteWeight)
    await waitFor(() => expect(cacheWriteWeight).toHaveValue(null))

    fireEvent.change(inputWeight, { target: { value: "25" } })
    fireEvent.blur(inputWeight)
    expect(setWeights).toHaveBeenLastCalledWith({ ...weights, input: 25 })

    fireEvent.change(inputWeight, { target: { value: "" } })
    fireEvent.blur(inputWeight)
    expect(setWeights).toHaveBeenLastCalledWith({ ...weights, input: null })
  })

  it("hides account-only pricing and group controls for profile-backed sources", async () => {
    const profileSource = createProfileSource({
      id: "profile-1",
      name: "Reusable Key",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://profile.example.com",
      apiKey: "sk-secret",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 2,
    })

    render(
      <ControlPanel
        selectedSource={profileSource}
        sourceCapabilities={profileSource.capabilities}
        searchTerm=""
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={vi.fn()}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={vi.fn()}
        selectedGroups={[]}
        setSelectedGroups={vi.fn()}
        availableGroups={["default", "vip"]}
        singleSourceGroupRatios={{ default: 1, vip: 2 }}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={2}
        filteredModels={[
          { model: { model_name: "gpt-4o-mini" } },
          { model: { model_name: "claude-3-5-sonnet" } },
        ]}
      />,
    )

    expect(
      await screen.findByText("modelList:profileSourceNotice.title"),
    ).toBeInTheDocument()
    expect(
      await screen.findByText("modelList:profileSourceNotice.description"),
    ).toBeInTheDocument()
    expect(screen.queryByText("modelList:userGroup")).not.toBeInTheDocument()
    expect(
      screen.queryByText("modelList:showConvertedPrice"),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("modelList:showRatio")).not.toBeInTheDocument()
    expect(screen.queryByText("modelList:billingMode")).not.toBeInTheDocument()
    const sortSelect = atIndex(await screen.findAllByRole("combobox"), 0)
    fireEvent.click(sortSelect)
    expect(
      await screen.findByText("modelList:sortOptions.verificationLatencyAsc"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelList:sortOptions.priceAsc"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("modelList:sortOptions.priceDesc"),
    ).not.toBeInTheDocument()
    await openEditor("view")
    expect(
      await screen.findByText("modelList:endpointTypes"),
    ).toBeInTheDocument()
  })

  it("hides pricing and group controls for catalog-only account capabilities", async () => {
    render(
      <ControlPanel
        selectedSource={
          { kind: "account", account: { name: "AIHubMix" } } as any
        }
        sourceCapabilities={{
          supportsPricing: false,
          supportsGroupFiltering: false,
          supportsAccountSummary: false,
          supportsTokenCompatibility: false,
          supportsCredentialVerification: true,
          supportsBatchCredentialVerification: true,
          supportsCliVerification: true,
        }}
        searchTerm=""
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={vi.fn()}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={vi.fn()}
        selectedGroups={[]}
        setSelectedGroups={vi.fn()}
        availableGroups={["default"]}
        singleSourceGroupRatios={{ default: 1 }}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={1}
        filteredModels={[{ model: { model_name: "gpt-aihubmix" } }]}
      />,
    )

    expect(
      await screen.findByLabelText("modelList:searchModels"),
    ).toBeInTheDocument()
    expect(screen.queryByText("modelList:userGroup")).not.toBeInTheDocument()
    expect(screen.queryByText("modelList:billingMode")).not.toBeInTheDocument()
    expect(
      screen.queryByText("modelList:showConvertedPrice"),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("modelList:showRatio")).not.toBeInTheDocument()
    const sortSelect = atIndex(await screen.findAllByRole("combobox"), 0)
    fireEvent.click(sortSelect)
    expect(
      await screen.findByText("modelList:sortOptions.verificationLatencyAsc"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelList:sortOptions.priceAsc"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("modelList:sortOptions.priceDesc"),
    ).not.toBeInTheDocument()
  })

  it("keeps pricing controls when group filtering is unsupported", async () => {
    const user = userEvent.setup()
    const setShowFreeModelsOnly = vi.fn()
    render(
      <ControlPanel
        selectedSource={
          { kind: "account", account: { name: "AIHubMix" } } as any
        }
        sourceCapabilities={{
          supportsPricing: true,
          supportsGroupFiltering: false,
          supportsAccountSummary: false,
          supportsTokenCompatibility: false,
          supportsCredentialVerification: false,
          supportsBatchCredentialVerification: false,
          supportsCliVerification: false,
        }}
        searchTerm=""
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={vi.fn()}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={vi.fn()}
        showFreeModelsOnly={true}
        setShowFreeModelsOnly={setShowFreeModelsOnly}
        selectedGroups={[]}
        setSelectedGroups={vi.fn()}
        availableGroups={["default"]}
        singleSourceGroupRatios={{}}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={1}
        filteredModels={[{ model: { model_name: "gpt-aihubmix" } }]}
      />,
    )

    await openEditor("controlPanelSections.filters")
    expect(await screen.findByText("modelList:billingMode")).toBeInTheDocument()
    await openEditor("view")
    expect(screen.getByText("modelList:showConvertedPrice")).toBeInTheDocument()
    expect(screen.queryByText("modelList:showRatio")).not.toBeInTheDocument()
    const freeOnlySwitch = screen.getByRole("switch", {
      name: "modelList:freeModelsOnly",
    })
    expect(freeOnlySwitch).toBeChecked()
    await user.click(freeOnlySwitch)
    expect(setShowFreeModelsOnly).toHaveBeenCalledWith(false)
  })

  it("renders group ratio labels, uses the group fallback ratio, and copies visible model names", async () => {
    const setSearchTerm = vi.fn()
    const setSortMode = vi.fn()
    const setSelectedBillingMode = vi.fn()
    const setSelectedGroups = vi.fn()
    const setCurrencyDisplay = vi.fn()
    const setShowEndpointTypes = vi.fn()

    render(
      <ControlPanel
        selectedSource={{ kind: "account" } as any}
        sourceCapabilities={
          {
            supportsGroupFiltering: true,
            supportsPricing: true,
          } as any
        }
        searchTerm="gpt"
        setSearchTerm={setSearchTerm}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={setSortMode}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={setSelectedBillingMode}
        selectedGroups={[]}
        setSelectedGroups={setSelectedGroups}
        availableGroups={["vip", "default"]}
        singleSourceGroupRatios={{ vip: 2 }}
        currencyDisplay="original"
        setCurrencyDisplay={setCurrencyDisplay}
        showEndpointTypes={true}
        setShowEndpointTypes={setShowEndpointTypes}
        totalModels={5}
        filteredModels={[
          { model: { model_name: "gpt-4o-mini" } },
          { model: { model_name: "claude-3-5-sonnet" } },
        ]}
      />,
    )

    const searchInput = await screen.findByPlaceholderText(
      "modelList:searchPlaceholder",
    )
    fireEvent.change(searchInput, { target: { value: "claude" } })
    expect(setSearchTerm).toHaveBeenCalledWith("claude")

    const comboboxes = await screen.findAllByRole("combobox")
    const sortSelect = atIndex(comboboxes, 0)
    expect(sortSelect).toHaveTextContent("modelList:sortOptions.default")
    fireEvent.click(sortSelect)
    fireEvent.click(await screen.findByText("modelList:sortOptions.priceAsc"))
    expect(setSortMode).toHaveBeenCalledWith(MODEL_LIST_SORT_MODES.PRICE_ASC)

    await openEditor("controlPanelSections.filters")
    const controls = await screen.findAllByRole("combobox")
    const billingModeSelect = atIndex(controls, 1)
    const groupSelect = atIndex(controls, 2)
    expect(billingModeSelect).toHaveTextContent("modelList:allBillingModes")

    expect(groupSelect).toHaveTextContent("modelList:allGroups")
    fireEvent.click(groupSelect)

    expect(await screen.findByText("vip (2x)")).toBeInTheDocument()
    expect(screen.getByText("default")).toBeInTheDocument()
    expect(screen.queryByText("default (1x)")).not.toBeInTheDocument()
    fireEvent.click(screen.getByText("vip (2x)"))
    expect(setSelectedGroups).toHaveBeenCalledWith(["vip"])
    expect(
      await screen.findByText("modelList:groupSelectionHint"),
    ).toBeInTheDocument()

    await openEditor("view")
    fireEvent.click(
      screen.getByRole("combobox", { name: "modelList:priceCurrency" }),
    )
    fireEvent.click(
      await screen.findByRole("option", { name: "settings:display.cny" }),
    )
    expect(setCurrencyDisplay).toHaveBeenCalledWith("CNY")
    fireEvent.click(
      screen.getByRole("switch", { name: "modelList:endpointTypes" }),
    )
    expect(setShowEndpointTypes).toHaveBeenCalledWith(false)

    fireEvent.click(
      screen.getByRole("button", { name: "modelList:copyAllNames" }),
    )

    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "gpt-4o-mini,claude-3-5-sonnet",
      ),
    )
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterModelList,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ModelFilter,
        mode: PRODUCT_ANALYTICS_MODE_IDS.SortFilter,
        filterCount: 2,
        resultCount: 2,
      },
    })
    expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CopyVisibleModelNames,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(toast.success).toHaveBeenCalledWith(
      "modelList:messages.modelNamesCopied",
      { id: "model-list-success", position: "top-center" },
    )
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.clear" }),
    )
    expect(setSearchTerm).toHaveBeenCalledWith("")
    expect(await screen.findByText("modelList:totalModels")).toBeInTheDocument()
    expect(await screen.findByText("modelList:showing")).toBeInTheDocument()
  })

  it("shows a toast error instead of copying when no models match the current filters", async () => {
    render(
      <ControlPanel
        selectedSource={{ kind: "account" } as any}
        sourceCapabilities={
          {
            supportsGroupFiltering: false,
            supportsPricing: false,
          } as any
        }
        searchTerm=""
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={vi.fn()}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={vi.fn()}
        selectedGroups={[]}
        setSelectedGroups={vi.fn()}
        availableGroups={[]}
        singleSourceGroupRatios={{}}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={0}
        filteredModels={[]}
      />,
    )

    await openEditor("view")
    fireEvent.click(
      await screen.findByRole("button", { name: "modelList:copyAllNames" }),
    )

    expect(
      screen.getByRole("button", { name: "modelList:copyAllNames" }),
    ).toBeDisabled()
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
    expect(screen.queryByText("modelList:userGroup")).toBeNull()
    expect(screen.queryByText("modelList:showConvertedPrice")).toBeNull()
    expect(screen.queryByText("modelList:showRatio")).toBeNull()
    expect(screen.queryByText("modelList:sortBy")).toBeNull()
    expect(screen.queryByText("modelList:billingMode")).toBeNull()
  })

  it("deduplicates copied names but retains hidden account offers until the source changes", async () => {
    const rows = ["A", "B"].map(
      (id) =>
        ({
          source: {
            kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
            account: { id, name: id },
          },
          model: { model_name: "shared" },
        }) as CalculatedModelItem,
    )
    const list = (scope: string, models: CalculatedModelItem[]) => (
      <ModelSelection
        scope={scope}
        models={models}
        displayedBatchCount={0}
        supported={false}
        openBatch={vi.fn()}
        batchOpen={false}
      >
        <ModelActions models={models} />
      </ModelSelection>
    )
    const { rerender } = render(list("all", rows))
    fireEvent.click(
      await screen.findByRole("button", { name: "modelList:copyAllNames" }),
    )
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("shared")
    fireEvent.click(
      screen.getByRole("button", { name: "modelList:tools.select" }),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "modelList:tools.visible" }),
    )
    rerender(list("all", rows.slice(0, 1)))
    expect(screen.getByText(/modelList:tools.outside/)).toBeVisible()
    const dock = screen.getByRole("group", { name: "modelList:tools.selected" })
    fireEvent.click(
      within(dock).getByRole("button", { name: "modelList:tools.format" }),
    )
    fireEvent.click(
      await screen.findByRole("button", { name: "modelList:tools.account" }),
    )
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(
      "A / shared\nB / shared",
    )
    await waitFor(() =>
      expect(toast.success).toHaveBeenLastCalledWith(
        "modelList:messages.modelNamesCopied",
        { id: "model-list-success", position: "top-center" },
      ),
    )
    rerender(list("A", rows.slice(0, 1)))
    expect(dock).not.toBeInTheDocument()
  })
  it("counts eligible targets and preserves distinct hosts for mixed selections", async () => {
    const rows = [true, false].map((eligible, i) => {
      const source = createAccountSource(
        buildDisplaySiteData({
          id: String(i),
          name: "Same",
          baseUrl: "https://site" + i + ".invalid",
        }),
      )
      return {
        model: {
          model_name: "shared",
          quota_type: 0,
          model_ratio: 1,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: ["chat"],
        },
        calculatedPrice: {
          kind: "token",
          usdPerMillionTokens: { input: 1, output: 2 },
        },
        groupRatios: {},
        resolvedVendor: { state: "unknown" },
        comparableModelIdentity: { key: "exact:shared", displayName: "shared" },
        source: {
          ...source,
          capabilities: {
            ...source.capabilities,
            supportsBatchCredentialVerification: eligible,
          },
        },
        groupContext: {
          accessState: "known",
          supportedGroups: [],
          usableGroups: [],
          priceableGroups: [],
        },
        activeGroupContext: {
          actionGroups: [],
          activeUsableGroups: [],
          activePriceableGroups: [],
        },
      } satisfies CalculatedModelItem
    })
    render(
      <ModelSelection
        models={rows}
        displayedBatchCount={1}
        supported
        openBatch={vi.fn()}
        batchOpen={false}
      >
        <ModelActions models={rows} onBatch={vi.fn()} />
      </ModelSelection>,
    )
    fireEvent.click(
      await screen.findByRole("button", { name: "modelList:tools.select" }),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "modelList:tools.visible" }),
    )
    const dock = screen.getByRole("group")
    expect(within(dock).getByText("modelList:tools.eligible")).toBeVisible()
    const batch = within(dock).getByRole("button", {
      name: "modelList:batchVerify.actions.open",
    })
    expect(batch).toBeEnabled()
    fireEvent.click(
      within(dock).getByRole("button", { name: "modelList:tools.selected" }),
    )
    const first = await screen.findByText("Same · site0.invalid")
    expect(screen.getByText("Same · site1.invalid")).toBeVisible()
    fireEvent.click(within(first.parentElement!).getByRole("checkbox"))
    expect(batch).toBeDisabled()
    expect(
      screen.getAllByText("modelList:tools.unsupported").length,
    ).toBeGreaterThan(0)
  })

  it("distinguishes scoped offers, explains unsupported selection and exits with no matches", async () => {
    const rows = ["Default key", "VIP key"].map(
      (tokenName, i) =>
        ({
          model: { model_name: "shared" },
          source: {
            kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
            account: { id: "1", name: "Demo", baseUrl: "https://demo.invalid" },
            capabilities: {
              supportsBatchCredentialVerification: false,
              supportsCredentialVerification: false,
            },
          },
          sourceIdentity: {
            kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
            id: String(i),
            tokenName,
            tokenId: i,
          },
        }) as CalculatedModelItem,
    )
    const list = (models: CalculatedModelItem[]) => (
      <ModelSelection
        models={models}
        displayedBatchCount={0}
        supported
        openBatch={vi.fn()}
        batchOpen={false}
      >
        <ModelActions models={models} />
      </ModelSelection>
    )
    const { rerender } = render(list(rows))
    fireEvent.click(
      await screen.findByRole("button", { name: "modelList:tools.select" }),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "modelList:tools.visible" }),
    )
    const dock = screen.getByRole("group")
    expect(within(dock).getByText("modelList:tools.switchSource")).toBeVisible()
    fireEvent.click(
      within(dock).getByRole("button", { name: "modelList:tools.format" }),
    )
    fireEvent.click(
      await screen.findByRole("button", { name: "modelList:tools.account" }),
    )
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(
      "Demo / Default key · demo.invalid / shared\nDemo / VIP key · demo.invalid / shared",
    )
    fireEvent.click(
      within(dock).getByRole("button", { name: "modelList:tools.selected" }),
    )
    const group = await screen.findByText("Demo / Default key · demo.invalid")
    fireEvent.click(within(group.parentElement!).getByRole("checkbox"))
    expect(screen.queryByText("Demo / Default key · demo.invalid")).toBeNull()
    if (!screen.queryByText("Demo / VIP key · demo.invalid"))
      fireEvent.click(
        within(dock).getByRole("button", { name: "modelList:tools.selected" }),
      )
    expect(
      await screen.findByText("Demo / VIP key · demo.invalid"),
    ).toBeVisible()
    fireEvent.keyDown(document, { key: "Escape" })
    rerender(list([]))
    fireEvent.click(
      screen.getByRole("button", { name: "modelList:tools.exit" }),
    )
    expect(dock).not.toBeInTheDocument()
  })

  it("renders the batch verification action when a handler is provided", async () => {
    const onBatchVerifyModels = vi.fn()

    render(
      <ControlPanel
        selectedSource={{ kind: "account" } as any}
        sourceCapabilities={
          {
            supportsGroupFiltering: false,
            supportsPricing: false,
          } as any
        }
        searchTerm=""
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={vi.fn()}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={vi.fn()}
        selectedGroups={[]}
        setSelectedGroups={vi.fn()}
        availableGroups={[]}
        singleSourceGroupRatios={{}}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={1}
        filteredModels={[{ model: { model_name: "gpt-4o-mini" } }]}
        onBatchVerifyModels={onBatchVerifyModels}
      />,
    )

    fireEvent.click(
      await screen.findByRole("button", {
        name: "modelList:batchVerify.actions.open",
      }),
    )

    expect(onBatchVerifyModels).toHaveBeenCalledTimes(1)
    expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenBatchModelVerifyDialog,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
  })

  it("disables the batch verification action when no filtered models are visible", async () => {
    const onBatchVerifyModels = vi.fn()

    render(
      <ControlPanel
        selectedSource={{ kind: "account" } as any}
        sourceCapabilities={
          {
            supportsGroupFiltering: false,
            supportsPricing: false,
          } as any
        }
        searchTerm=""
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={vi.fn()}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={vi.fn()}
        selectedGroups={[]}
        setSelectedGroups={vi.fn()}
        availableGroups={[]}
        singleSourceGroupRatios={{}}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={1}
        filteredModels={[]}
        onBatchVerifyModels={onBatchVerifyModels}
      />,
    )

    await openEditor("view")
    const batchVerifyButton = await screen.findByRole("button", {
      name: "modelList:batchVerify.actions.open",
    })

    expect(batchVerifyButton).toBeDisabled()
    fireEvent.click(batchVerifyButton)
    expect(onBatchVerifyModels).not.toHaveBeenCalled()
  })

  it("includes the per-model cheapest sort option in all-accounts mode", async () => {
    const setSortMode = vi.fn()

    render(
      <ControlPanel
        selectedSource={{ kind: "all-accounts" } as any}
        sourceCapabilities={
          {
            supportsGroupFiltering: false,
            supportsPricing: true,
          } as any
        }
        searchTerm=""
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={setSortMode}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={vi.fn()}
        selectedGroups={[]}
        setSelectedGroups={vi.fn()}
        availableGroups={[]}
        singleSourceGroupRatios={{}}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={2}
        filteredModels={[
          { model: { model_name: "gpt-4o-mini" } },
          { model: { model_name: "claude-3-5-sonnet" } },
        ]}
      />,
    )

    const sortSelect = atIndex(await screen.findAllByRole("combobox"), 0)
    fireEvent.click(sortSelect)
    fireEvent.click(
      await screen.findByText("modelList:sortOptions.modelCheapestFirst"),
    )

    expect(setSortMode).toHaveBeenCalledWith(
      MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST,
    )
  })

  it("tracks stable filter and exploration actions without exposing raw terms or model IDs", async () => {
    const setSearchTerm = vi.fn()
    const setSortMode = vi.fn()
    const setSelectedBillingMode = vi.fn()
    const setSelectedGroups = vi.fn()
    const setCurrencyDisplay = vi.fn()
    const setShowEndpointTypes = vi.fn()

    render(
      <ControlPanel
        selectedSource={{ kind: "account" } as any}
        sourceCapabilities={
          {
            supportsGroupFiltering: true,
            supportsPricing: true,
          } as any
        }
        searchTerm="private-search"
        setSearchTerm={setSearchTerm}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={setSortMode}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={setSelectedBillingMode}
        selectedGroups={[]}
        setSelectedGroups={setSelectedGroups}
        availableGroups={["private-group", "default"]}
        singleSourceGroupRatios={{ "private-group": 2 }}
        currencyDisplay="original"
        setCurrencyDisplay={setCurrencyDisplay}
        showEndpointTypes={true}
        setShowEndpointTypes={setShowEndpointTypes}
        totalModels={5}
        filteredModels={[{ model: { model_name: "private-model-id" } }]}
      />,
    )

    fireEvent.click(
      await screen.findByRole("button", { name: "common:actions.clear" }),
    )

    await openEditor("controlPanelSections.filters")
    const comboboxes = await screen.findAllByRole("combobox")
    const billingModeSelect = atIndex(comboboxes, 1)
    const groupSelect = atIndex(comboboxes, 2)

    expect(billingModeSelect).toHaveTextContent("modelList:allBillingModes")

    expect(groupSelect).toHaveTextContent("modelList:allGroups")

    expect(setSearchTerm).toHaveBeenCalledWith("")

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterModelList,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ModelFilter,
        mode: PRODUCT_ANALYTICS_MODE_IDS.SearchFilter,
        filterCount: 0,
        resultCount: 1,
      },
    })
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledTimes(1)

    const analyticsCalls = JSON.stringify(
      trackProductAnalyticsActionCompletedMock.mock.calls,
    )
    expect(analyticsCalls).not.toContain("private-search")
    expect(analyticsCalls).not.toContain("private-group")
    expect(analyticsCalls).not.toContain("private-model-id")
  })

  it("tracks billing and group filters as distinct analytics modes", async () => {
    const setSelectedBillingMode = vi.fn()
    const setSelectedGroups = vi.fn()

    render(
      <ControlPanel
        selectedSource={{ kind: "account" } as any}
        sourceCapabilities={
          {
            supportsGroupFiltering: true,
            supportsPricing: true,
          } as any
        }
        searchTerm=""
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={vi.fn()}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={setSelectedBillingMode}
        selectedGroups={[]}
        setSelectedGroups={setSelectedGroups}
        availableGroups={["vip"]}
        singleSourceGroupRatios={{ vip: 2 }}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={3}
        filteredModels={[{ model: { model_name: "private-model-id" } }]}
      />,
    )

    await openEditor("controlPanelSections.filters")
    const indexedItems = await screen.findAllByRole("combobox")
    const billingModeSelect = atIndex(indexedItems, 1)
    const groupSelect = atIndex(indexedItems, 2)
    fireEvent.click(billingModeSelect)
    fireEvent.click(await screen.findByText("ui:billing.tokenBased"))
    fireEvent.click(groupSelect)
    fireEvent.click(await screen.findByText("vip (2x)"))

    expect(setSelectedBillingMode).toHaveBeenCalledWith(
      MODEL_LIST_BILLING_MODES.TOKEN_BASED,
    )
    expect(setSelectedGroups).toHaveBeenCalledWith(["vip"])
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterModelList,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ModelFilter,
        mode: PRODUCT_ANALYTICS_MODE_IDS.BillingFilter,
        filterCount: 1,
        resultCount: 1,
      },
    })
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterModelList,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ModelFilter,
        mode: PRODUCT_ANALYTICS_MODE_IDS.GroupFilter,
        filterCount: 1,
        resultCount: 1,
      },
    })
  })

  it("tracks pending filter result counts from the shared model-list estimator", async () => {
    const setSelectedBillingMode = vi.fn()
    const getFilteredResultCount = vi.fn(() => 7)

    render(
      <ControlPanel
        selectedSource={{ kind: "account" } as any}
        sourceCapabilities={
          {
            supportsGroupFiltering: false,
            supportsPricing: true,
          } as any
        }
        searchTerm="private-search"
        setSearchTerm={vi.fn()}
        sortMode={MODEL_LIST_SORT_MODES.DEFAULT}
        setSortMode={vi.fn()}
        selectedBillingMode={MODEL_LIST_BILLING_MODES.ALL}
        setSelectedBillingMode={setSelectedBillingMode}
        selectedGroups={[]}
        setSelectedGroups={vi.fn()}
        availableGroups={[]}
        singleSourceGroupRatios={{}}
        currencyDisplay="original"
        setCurrencyDisplay={vi.fn()}
        showEndpointTypes={true}
        setShowEndpointTypes={vi.fn()}
        totalModels={10}
        filteredModels={[{ model: { model_name: "current-visible-model" } }]}
        getFilteredResultCount={getFilteredResultCount}
      />,
    )

    await openEditor("controlPanelSections.filters")
    const billingModeSelect = atIndex(await screen.findAllByRole("combobox"), 1)
    fireEvent.click(billingModeSelect)
    fireEvent.click(await screen.findByText("ui:billing.tokenBased"))

    expect(setSelectedBillingMode).toHaveBeenCalledWith(
      MODEL_LIST_BILLING_MODES.TOKEN_BASED,
    )
    expect(getFilteredResultCount).toHaveBeenCalledWith({
      searchTerm: "private-search",
      sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
      selectedBillingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      selectedModelCapabilities: [],
      selectedGroups: [],
      selectedVerificationResults: ["pass", "fail", "unverified"],
    })
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterModelList,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ModelFilter,
        mode: PRODUCT_ANALYTICS_MODE_IDS.BillingFilter,
        filterCount: 2,
        resultCount: 7,
      },
    })
  })
})
