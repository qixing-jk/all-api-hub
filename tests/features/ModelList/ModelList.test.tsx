import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { memo, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  ALL_ACCOUNTS_SOURCE_VALUE,
  createProfileSource,
  MODEL_MANAGEMENT_SOURCE_KINDS,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  MODEL_GROUP_ACCESS_STATES,
  type ActiveModelGroupContext,
  type ModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
import ModelList from "~/features/ModelList/ModelList"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import { usePricingScenarioNavigation } from "~/features/ModelList/pricing/pricingScenarioNavigation"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import { MODEL_UNAVAILABLE_PRICE_REASONS } from "~/services/modelList/pricingModel"
import { MODEL_VENDOR_FILTER_VALUES } from "~/services/models/modelVendor"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { screen, within } from "~~/tests/test-utils/render"
import { renderModelList as render } from "~~/tests/test-utils/renderModelList"

const {
  mockUseModelListData,
  openKeysPageMock,
  replaceWithinOptionsPageMock,
  modelDisplayRenderSpy,
  emptyVerificationSummaries,
} = vi.hoisted(() => ({
  mockUseModelListData: vi.fn(),
  openKeysPageMock: vi.fn(),
  replaceWithinOptionsPageMock: vi.fn(),
  modelDisplayRenderSpy: vi.fn(),
  emptyVerificationSummaries: {},
}))

vi.mock("~/features/ModelList/catalog/useModelListData", () => ({
  useModelListData: (...args: unknown[]) => mockUseModelListData(...args),
}))

vi.mock("~/utils/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/navigation")>()

  return { ...actual, openKeysPage: openKeysPageMock }
})
vi.mock("~/utils/navigation/optionsPage", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/navigation/optionsPage")>()

  return { ...actual, replaceWithinOptionsPage: replaceWithinOptionsPageMock }
})

vi.mock(
  "~/hooks/verification/useVerificationResultHistorySummaries",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("~/hooks/verification/useVerificationResultHistorySummaries")
      >()

    return {
      ...original,
      useVerificationResultHistorySummaries: () => ({
        summariesByKey: emptyVerificationSummaries,
      }),
    }
  },
)

vi.mock(
  "~/features/ModelList/catalog/AccountSelector",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/ModelList/catalog/AccountSelector")
      >()
    return {
      AccountSelector: (
        props: Parameters<typeof actual.AccountSelector>[0],
      ) => (
        <>
          <actual.AccountSelector {...props} />
          <button
            type="button"
            onClick={() => props.setSelectedSourceValue("")}
          >
            clear-source
          </button>
        </>
      ),
    }
  },
)

vi.mock("~/features/ModelList/catalog/AccountSummaryBar", () => ({
  AccountSummaryBar: () => <div data-testid="account-summary-bar" />,
}))

vi.mock("~/features/ModelList/verification/BatchVerifyModelsDialog", () => ({
  BatchVerifyModelsDialog: ({
    items,
    onManageKey,
  }: import("react").ComponentProps<
    typeof import("~/features/ModelList/verification/BatchVerifyModelsDialog").BatchVerifyModelsDialog
  >) => (
    <button
      data-testid="batch-verify-dialog"
      onClick={() => onManageKey?.(atIndex(items, 0))}
    >
      manage-batch-key
    </button>
  ),
}))

vi.mock("~/features/ModelList/filtering/ControlPanel", () => ({
  ControlPanel: ({
    scopeChips,
    getFilteredResultCount,
    onBatchVerifyModels,
    onJumpToResults,
    onClearFilters,
  }: {
    scopeChips: Array<{ label: string; clear: () => void }>
    getFilteredResultCount?: (filters: {
      searchTerm?: string
      selectedVerificationResults?: string[]
    }) => number
    onBatchVerifyModels?: () => void
    onJumpToResults?: () => void
    onClearFilters?: () => void
  }) => (
    <div>
      <button onClick={() => onBatchVerifyModels?.()}>open-batch</button>
      {scopeChips.map(({ label, clear }) => (
        <button key={label} onClick={clear}>
          {label}
        </button>
      ))}
      <button onClick={onClearFilters}>clear-source-filters</button>
      <button type="button" onClick={onJumpToResults}>
        jump-to-results
      </button>
      <button
        type="button"
        data-testid="control-panel"
        onClick={() =>
          getFilteredResultCount?.({
            searchTerm: "target",
            selectedVerificationResults: ["pass"],
          })
        }
      >
        control-panel
      </button>
      <button
        type="button"
        data-testid="base-count-control"
        onClick={() =>
          getFilteredResultCount?.({
            searchTerm: "target",
          })
        }
      >
        base-count-control
      </button>
    </div>
  ),
}))

vi.mock("~/features/ModelList/presentation/Footer", () => ({
  Footer: () => <div data-testid="model-list-footer" />,
}))

vi.mock("~/features/ModelList/catalog/ProviderTabs", async () => {
  const { Tabs } = await import("~/components/ui")

  return {
    ProviderTabs: ({
      children,
      effectiveSelectedVendor,
      renderToolbar,
    }: {
      children: ReactNode
      renderToolbar: (tabs: ReactNode) => ReactNode
      effectiveSelectedVendor: string
    }) => (
      <Tabs value={effectiveSelectedVendor}>
        {renderToolbar(null)}
        <div data-testid="provider-tabs">{children}</div>
      </Tabs>
    ),
  }
})

vi.mock("~/features/ModelList/presentation/StatusIndicator", () => ({
  UnsupportedSourceActions: ({
    currentAccount,
  }: {
    currentAccount: { name: string }
  }) => <button>Request support for {currentAccount.name}</button>,
  StatusIndicator: ({ accountFallback }: { accountFallback: unknown }) => (
    <div
      data-testid="status-indicator"
      data-has-account-fallback={accountFallback ? "true" : "false"}
    />
  ),
}))

vi.mock("~/features/ModelList/presentation/ModelDisplay", () => ({
  ModelDisplay: memo(
    ({
      models,
      onVerifyModel,
      onModelGroupChange,
      modelGroupOverrides,
      handleGroupClick,
      duplicateAccountNames,
    }: {
      models?: Array<{ model: { model_name: string } }>
      onVerifyModel?: (...args: any[]) => void
      onModelGroupChange?: (key: string, group: string | undefined) => void
      modelGroupOverrides?: Record<string, string>
      handleGroupClick: (group: string) => void
      duplicateAccountNames?: ReadonlySet<string>
    }) => {
      modelDisplayRenderSpy()
      const navigation = usePricingScenarioNavigation()
      return (
        <div>
          <output data-testid="duplicate-account-names">
            {[...(duplicateAccountNames ?? [])].join(",")}
          </output>
          <button type="button" onClick={() => navigation?.configure()}>
            configure-pricing
          </button>
          <button type="button" onClick={() => handleGroupClick("vip")}>
            select-filter-group
          </button>
          <button
            onClick={() =>
              onModelGroupChange?.("account:account-1:gpt-test", "vip")
            }
          >
            select-model-group
          </button>
          <button
            onClick={() =>
              onModelGroupChange?.("account:account-1:gpt-test", undefined)
            }
          >
            clear-model-group
          </button>
          <output aria-label="model group">
            {modelGroupOverrides?.["account:account-1:gpt-test"] ?? "automatic"}
          </output>
          <button
            type="button"
            onClick={() => onVerifyModel?.(ACCOUNT_SOURCE, "gpt-test", ["vip"])}
          >
            open-api-verification
            {models?.map(({ model }) => (
              <span key={model.model_name}>{model.model_name}</span>
            ))}
          </button>
        </div>
      )
    },
  ),
}))

vi.mock("~/features/Verification/api", () => ({
  VerifyApiDialog: ({
    initialModelId,
    modelEnableGroups,
    onManageModelKey,
  }: {
    initialModelId?: string
    modelEnableGroups?: string[]
    onManageModelKey?: () => void
  }) => (
    <div data-testid="verify-api-dialog">
      <span>{initialModelId}</span>
      <span>{modelEnableGroups?.join(",")}</span>
      <button type="button" onClick={onManageModelKey}>
        manage-model-key
      </button>
    </div>
  ),
}))

vi.mock("~/features/Verification/cli", () => ({
  VerifyCliSupportDialog: () => <div data-testid="verify-cli-dialog" />,
}))

vi.mock(
  "~/features/ApiCredentialProfiles/verification/VerifyApiCredentialProfileDialog",
  () => ({
    VerifyApiCredentialProfileDialog: () => (
      <div data-testid="verify-profile-dialog" />
    ),
  }),
)

vi.mock("~/features/ModelList/keySelection", () => ({
  default: ({
    account,
    modelId,
    modelEnableGroups,
    onClose,
  }: {
    account: { id: string }
    modelId: string
    modelEnableGroups: string[]
    onClose: () => void
  }) => (
    <div data-testid={MODEL_LIST_TEST_IDS.modelKeyDialog}>
      <span data-testid="model-key-account">{account.id}</span>
      <span>{modelId}</span>
      <span>{modelEnableGroups.join(",")}</span>
      <button type="button" onClick={onClose}>
        close-model-key
      </button>
    </div>
  ),
}))

const ACCOUNT = {
  id: "account-1",
  name: "Account One",
  username: "user",
  baseUrl: "https://example.com",
  balance: { USD: 0, CNY: 0 },
  todayConsumption: { USD: 0, CNY: 0 },
  todayIncome: { USD: 0, CNY: 0 },
  todayTokens: { upload: 0, download: 0 },
  health: { status: "healthy" },
  token: "account-token",
  userId: "1",
  authType: "access_token",
  checkIn: buildCheckInConfig(),
} as any

const CAPABILITIES = {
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
  account: ACCOUNT,
  capabilities: CAPABILITIES,
} as any

const PROFILE = {
  id: "profile-1",
  name: "Reusable Key",
  apiType: "openai-compatible",
  baseUrl: "https://profile.example.com",
  apiKey: "sk-example",
  tagIds: [],
  notes: "",
  createdAt: 1,
  updatedAt: 1,
} as any

function withKnownGroupContexts<T extends object>(
  fixture: T,
  groups = ["default"],
): T & Pick<CalculatedModelItem, "groupContext" | "activeGroupContext"> {
  const { effectiveGroup } = fixture as { effectiveGroup?: string }
  const groupContext: ModelGroupContext = {
    accessState: MODEL_GROUP_ACCESS_STATES.KNOWN,
    supportedGroups: groups,
    usableGroups: groups,
    priceableGroups: groups,
  }
  const activeGroupContext: ActiveModelGroupContext = {
    activeUsableGroups: groups,
    activePriceableGroups: groups,
    actionGroups:
      effectiveGroup && groups.includes(effectiveGroup)
        ? [effectiveGroup]
        : groups,
  }

  return { ...fixture, groupContext, activeGroupContext }
}

function createModelListData() {
  return {
    accounts: [ACCOUNT],
    sortedAccounts: [ACCOUNT],
    profiles: [],
    selectedSource: ACCOUNT_SOURCE,
    currentAccount: ACCOUNT,
    sourceCapabilities: CAPABILITIES,
    selectedSourceValue: "account:account-1",
    setSelectedSourceValue: vi.fn(),
    searchTerm: "",
    setSearchTerm: vi.fn(),
    selectedProvider: "filter:all",
    setSelectedProvider: vi.fn(),
    effectiveSelectedVendor: "filter:all",
    shouldRepairSelectedVendor: false,
    vendorCatalog: [],
    sortMode: "default",
    setSortMode: vi.fn(),
    selectedBillingMode: "all",
    setSelectedBillingMode: vi.fn(),
    selectedGroups: ["vip"],
    setSelectedGroups: vi.fn(),
    selectedVerificationResults: ["pass", "fail", "unverified"],
    setSelectedVerificationResults: vi.fn(),
    selectedModelCapabilities: [],
    setSelectedModelCapabilities: vi.fn(),
    allAccountsExcludedGroupsByAccountId: {},
    setAllAccountsExcludedGroupsByAccountId: vi.fn(),
    currencyDisplay: "original",
    setCurrencyDisplay: vi.fn(),
    showFreeModelsOnly: false,
    setShowFreeModelsOnly: vi.fn(),
    showUnavailableModels: false,
    setShowUnavailableModels: vi.fn(),
    showEndpointTypes: false,
    setShowEndpointTypes: vi.fn(),
    totalModels: 1,
    missingPriceCount: 0,
    pricingData: {
      data: [
        {
          model_name: "gpt-test",
          quota_type: 0,
          model_ratio: 1,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["vip"],
          supported_endpoint_types: [],
        },
      ],
      groupRatios: { vip: 1 },
      success: true,
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    },
    pricingContexts: [],
    isLoading: false,
    dataFormatError: null,
    unsupportedSource: false,
    loadErrorMessage: null,
    accountFallback: null,
    personalizedCatalogFallback: null,
    isFallbackCatalogActive: false,
    isProviderCatalogFallbackActive: false,
    filteredModels: [],
    unclassifiedVendorCount: 0,
    accountSummaryCountsByAccountId: new Map(),
    allVendorsFilteredCount: 1,
    getFilteredResultCount: vi.fn(() => 1),
    availableGroups: ["vip"],
    availableAccountGroupsByAccountId: {},
    availableAccountGroupOptionsByAccountId: {},
    loadPricingData: vi.fn(),
    accountQueryStates: [],
    allAccountsFilterAccountIds: [],
    setAllAccountsFilterAccountIds: vi.fn(),
  }
}

describe("ModelList", () => {
  it("offers support in the header when an account cannot provide a catalog", () => {
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      pricingData: null,
      totalModels: 0,
      unsupportedSource: true,
    })
    render(<ModelList />)
    expect(
      within(screen.getByRole("banner")).getByRole("button", {
        name: "Request support for Account One",
      }),
    ).toBeVisible()
    expect(screen.queryByTestId(MODEL_LIST_TEST_IDS.controlPanel)).toBeNull()
  })

  it.each([{ ids: ["account-1"] }, { ids: ["account-1", "account-2"] }])(
    "keeps the active scopes removable during loading for $ids",
    async ({ ids }) => {
      const fixture = createModelListData()
      const capabilities = { ...CAPABILITIES, supportsAccountSummary: true }
      mockUseModelListData.mockReturnValue({
        ...fixture,
        selectedSource: {
          kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
          value: ALL_ACCOUNTS_SOURCE_VALUE,
          capabilities,
        },
        sourceCapabilities: capabilities,
        pricingContexts: [{ account: ACCOUNT, pricing: fixture.pricingData }],
        allAccountsFilterAccountIds: ids,
        allAccountsExcludedGroupsByAccountId: { [ACCOUNT.id]: ["vip"] },
        accountQueryStates: [{ account: ACCOUNT, isLoading: true }],
        effectiveSelectedVendor: MODEL_VENDOR_FILTER_VALUES.Unclassified,
      })
      render(<ModelList />)
      const user = userEvent.setup()
      expect(screen.getByTestId("account-summary-bar")).toBeVisible()
      const label =
        ids.length === 1
          ? testI18n.t("modelList:accountSummary.only", { name: ACCOUNT.name })
          : ACCOUNT.name
      await user.click(screen.getByRole("button", { name: label }))
      expect(
        fixture.setAllAccountsFilterAccountIds.mock.calls[0]?.[0](ids),
      ).toEqual(ids.slice(1))
      await user.click(
        screen.getByRole("button", {
          name: testI18n.t("modelList:accountGroupFilter.title"),
        }),
      )
      expect(
        fixture.setAllAccountsExcludedGroupsByAccountId,
      ).toHaveBeenCalledWith({})
      await user.click(
        screen.getByRole("button", {
          name: testI18n.t("modelList:providerTabs.unclassified"),
        }),
      )
      expect(fixture.setSelectedProvider).toHaveBeenCalledWith(
        MODEL_VENDOR_FILTER_VALUES.All,
      )
      expect(fixture.setSearchTerm).not.toHaveBeenCalled()
    },
  )

  it("offers account-key recovery after a plaza load failure", () => {
    const fixture = createModelListData()
    const plazaAccount = { ...ACCOUNT, siteType: "sub2api" }
    Object.assign(fixture, {
      currentAccount: plazaAccount,
      selectedSource: { ...ACCOUNT_SOURCE, account: plazaAccount },
      loadErrorMessage: "modelList:status.loadFailed",
      pricingData: null,
      totalModels: 0,
      accountFallback: { isAvailable: true },
    })
    mockUseModelListData.mockReturnValue(fixture)

    render(<ModelList />)

    expect(screen.getByTestId("status-indicator")).toHaveAttribute(
      "data-has-account-fallback",
      "true",
    )
  })

  it("keeps one-click comparison on a successfully loaded empty account", async () => {
    const fixture = createModelListData()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      pricingData: { ...fixture.pricingData, data: [] },
      totalModels: 0,
    })
    render(<ModelList />)
    const header = within(screen.getByRole("banner"))
    await userEvent.setup().click(
      header.getByRole("button", {
        name: testI18n.t("modelList:refreshData"),
      }),
    )
    expect(fixture.loadPricingData).toHaveBeenCalledOnce()
    expect(screen.queryByTestId(MODEL_LIST_TEST_IDS.controlPanel)).toBeNull()
    await userEvent
      .setup()
      .click(
        screen.getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton),
      )
    expect(fixture.setSelectedSourceValue).toHaveBeenCalledWith(
      ALL_ACCOUNTS_SOURCE_VALUE,
    )
    expect(fixture.setSortMode).toHaveBeenCalledWith("model-cheapest-first")
  })

  it("offers cross-account comparison when every local model lacks price data", async () => {
    const fixture = createModelListData()
    const model = atIndex(fixture.pricingData.data, 0)
    Object.assign(model, {
      price_metadata: { precision: "unavailable" },
    })
    mockUseModelListData.mockReturnValue({
      ...fixture,
      missingPriceCount: 1,
      filteredModels: [
        withKnownGroupContexts({ model, source: ACCOUNT_SOURCE }),
      ],
    })
    render(<ModelList />)
    const button = screen.getByTestId(
      MODEL_LIST_TEST_IDS.headerPriceComparisonButton,
    )
    expect(button).toBeVisible()
    await userEvent.setup().click(button)
    expect(fixture.setSelectedSourceValue).toHaveBeenCalledWith(
      ALL_ACCOUNTS_SOURCE_VALUE,
    )
  })

  it("omits comparison for an unmatched unpriced plaza with no other account", () => {
    const fixture = createModelListData()
    const account = { ...ACCOUNT, siteType: "sub2api" }
    mockUseModelListData.mockReturnValue({
      ...fixture,
      accounts: [account],
      currentAccount: account,
      selectedSource: { ...ACCOUNT_SOURCE, account },
      searchTerm: "other-model",
      missingPriceCount: fixture.totalModels,
      filteredModels: [],
    })
    render(<ModelList />)
    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton),
    ).not.toBeInTheDocument()
  })

  it("keeps the search when comparing beyond an unpriced account with no local matches", async () => {
    const fixture = createModelListData()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      accounts: [ACCOUNT, { ...ACCOUNT, id: "account-2" }],
      searchTerm: "other-model",
      missingPriceCount: fixture.totalModels,
      filteredModels: [],
    })
    render(<ModelList />)
    await userEvent
      .setup()
      .click(
        screen.getByTestId(MODEL_LIST_TEST_IDS.headerPriceComparisonButton),
      )
    expect(fixture.setSelectedSourceValue).toHaveBeenCalledWith(
      ALL_ACCOUNTS_SOURCE_VALUE,
    )
    expect(fixture.setSearchTerm).not.toHaveBeenCalled()
  })

  it("offers clear-filters recovery for a non-plaza source with filtered-out models", async () => {
    const fixture = createModelListData()
    mockUseModelListData.mockReturnValue(fixture)
    render(<ModelList />)
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "clear-source-filters" }))
    expect(fixture.setSearchTerm).toHaveBeenCalledWith("")
    expect(fixture.setSelectedGroups).toHaveBeenCalledWith([])
    expect(fixture.setAllAccountsFilterAccountIds).toHaveBeenCalledWith([])
  })
  it("reveals the results region and identifies duplicate account names", async () => {
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      accounts: [ACCOUNT, { ...ACCOUNT, id: "account-2" }],
      sortedAccounts: [ACCOUNT, { ...ACCOUNT, id: "account-2" }],
    })

    render(<ModelList />)

    expect(screen.getByTestId("duplicate-account-names")).toHaveTextContent(
      "Account One",
    )
    await user.click(screen.getByRole("button", { name: "jump-to-results" }))
    expect(screen.getByRole("region")).toHaveFocus()
  })

  it.each(["default", "verification-latency-asc"])(
    "configures pricing from %s and preserves the latest price sort",
    async (sortMode) => {
      const fixture = { ...createModelListData(), sortMode }
      mockUseModelListData.mockReturnValue(fixture)
      const user = userEvent.setup()
      const { rerender } = render(<ModelList />)

      await user.click(
        screen.getByRole("button", { name: "configure-pricing" }),
      )
      expect(fixture.setSortMode).toHaveBeenCalledWith("model-cheapest-first")

      for (const priceSort of [
        "price-asc",
        "price-desc",
        "model-cheapest-first",
      ]) {
        fixture.setSortMode.mockClear()
        mockUseModelListData.mockReturnValue({
          ...fixture,
          sortMode: priceSort,
        })
        rerender(<ModelList />)
        await user.click(
          screen.getByRole("button", { name: "configure-pricing" }),
        )
        expect(fixture.setSortMode).not.toHaveBeenCalled()
      }
    },
  )

  it.each([false, true])(
    "reuses the model display across parent and dialog updates (all accounts: %s)",
    async (allAccounts) => {
      const fixture = createModelListData()
      mockUseModelListData.mockReturnValue({
        ...fixture,
        ...(allAccounts
          ? {
              selectedSource: {
                kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
                value: ALL_ACCOUNTS_SOURCE_VALUE,
                capabilities: CAPABILITIES,
              },
              pricingContexts: [
                { account: ACCOUNT, pricing: fixture.pricingData },
              ],
            }
          : {}),
      })
      const user = userEvent.setup()
      const { rerender } = render(<ModelList />)
      modelDisplayRenderSpy.mockClear()

      rerender(<ModelList />)
      expect(modelDisplayRenderSpy).not.toHaveBeenCalled()
      await user.click(
        screen.getByRole("button", { name: "open-api-verification" }),
      )
      expect(screen.getByTestId("verify-api-dialog")).toHaveTextContent(
        "gpt-test",
      )
      expect(modelDisplayRenderSpy).not.toHaveBeenCalled()
      await user.click(
        screen.getByRole("button", { name: "select-filter-group" }),
      )
      expect(fixture.setSelectedGroups).toHaveBeenCalledWith(["vip"])
    },
  )

  it("shows only the reveal action when no search or group can be reset", () => {
    const fixture = createModelListData()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      selectedGroups: [],
      filteredModels: [],
      getFilteredModels: () => fixture.pricingData.data,
    })
    render(<ModelList />)
    expect(
      screen.getByRole("button", {
        name: testI18n.t("modelList:showUnavailableModels"),
      }),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: testI18n.t("modelList:resetFilters"),
      }),
    ).toBeNull()
  })

  it("can reveal hidden models or clear the search and group filters", async () => {
    const user = userEvent.setup()
    const fixture = createModelListData()
    const setShowUnavailableModels = vi.fn()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      searchTerm: "",
      filteredModels: [],
      getFilteredModels: ({
        showUnavailableModels,
      }: { showUnavailableModels?: boolean } = {}) =>
        showUnavailableModels ? fixture.pricingData.data : [],
      setShowUnavailableModels,
    })
    render(<ModelList />)
    await user.click(
      within(screen.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)).getByRole(
        "button",
        { name: testI18n.t("modelList:showUnavailableModels") },
      ),
    )
    expect(setShowUnavailableModels).toHaveBeenCalledWith(true)
    await user.click(
      within(screen.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)).getByRole(
        "button",
        { name: testI18n.t("modelList:resetFilters") },
      ),
    )
    expect(fixture.setSearchTerm).toHaveBeenCalledWith("")
    expect(fixture.setSelectedGroups).toHaveBeenCalledWith([])
  })

  it.each(["loading", "failed", "complete"])(
    "shows an empty all-account catalog only once all sources succeed (%s)",
    (state) => {
      const data = createModelListData()
      mockUseModelListData.mockReturnValue({
        ...data,
        selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
        selectedSource: {
          kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
          value: ALL_ACCOUNTS_SOURCE_VALUE,
          capabilities: CAPABILITIES,
        },
        currentAccount: null,
        pricingData: null,
        totalModels: 0,
        pricingContexts: [
          { account: ACCOUNT, pricing: { ...data.pricingData, data: [] } },
        ],
        isLoading: state === "loading",
        loadErrorMessage: state === "failed" ? "catalog failed" : null,
        filteredModels: [],
      })
      render(<ModelList />)
      expect(Boolean(screen.queryByTestId("status-indicator"))).toBe(
        state !== "complete",
      )
    },
  )

  it("selects and clears a model group in the all-account scope", async () => {
    mockUseModelListData.mockImplementation(() => {
      const [modelGroupOverrides, setModelGroupOverrides] = useState({})
      return {
        ...createModelListData(),
        selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
        selectedSource: {
          kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
          value: ALL_ACCOUNTS_SOURCE_VALUE,
          capabilities: CAPABILITIES,
        },
        currentAccount: null,
        pricingContexts: [
          { account: ACCOUNT, pricing: createModelListData().pricingData },
        ],
        modelGroupOverrides,
        setModelGroupOverrides,
      }
    })
    const user = userEvent.setup()
    render(<ModelList />)
    await user.click(screen.getByText("select-model-group"))
    expect(screen.getByLabelText("model group")).toHaveTextContent("vip")
    await user.click(screen.getByText("clear-model-group"))
    expect(screen.getByLabelText("model group")).toHaveTextContent("automatic")
  })

  const activeFallback = {
    isActive: true,
    statusScope: "account",
    activeRuntimeKeyName: "Recovery key",
    runtimeKeys: [],
    retryPrimary: vi.fn(),
    loadCatalog: vi.fn(),
  }

  it.each([true, false])(
    "shows one notice for local route fallback with catalog-only status %s",
    (catalogOnly) => {
      const fixture = createModelListData()
      mockUseModelListData.mockReturnValue({
        ...fixture,
        isFallbackCatalogActive: catalogOnly,
        accountFallback: catalogOnly ? activeFallback : null,
        sourceCapabilities: { ...CAPABILITIES, supportsPricing: !catalogOnly },
        pricingData: {
          ...fixture.pricingData,
          model_list_source: {
            kind: "catalog-fallback",
            inferenceRouteFallback: true,
          },
        },
      })
      const view = render(<ModelList />)
      expect(
        screen.getByText(
          testI18n.t("modelList:inferenceRouteFallbackNotice.description"),
        ),
      ).toBeVisible()
      expect(screen.getAllByRole("alert")).toHaveLength(1)
      if (catalogOnly) {
        expect(
          screen.getByText(testI18n.t("modelList:status.fallback.discovery")),
        ).toBeVisible()
      }
      mockUseModelListData.mockReturnValue({
        ...fixture,
        isFallbackCatalogActive: catalogOnly,
        accountFallback: catalogOnly ? activeFallback : null,
        sourceCapabilities: { ...CAPABILITIES, supportsPricing: !catalogOnly },
      })
      view.rerender(<ModelList />)
      expect(
        screen.queryByText(
          testI18n.t("modelList:inferenceRouteFallbackNotice.description"),
        ),
      ).not.toBeInTheDocument()
      expect(screen.queryAllByRole("alert")).toHaveLength(0)
    },
  )

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseModelListData.mockReturnValue(createModelListData())
  })

  it("names only accounts with unconfirmed catalog scope in all-account mode", () => {
    const fallbackAccount = {
      ...ACCOUNT,
      id: "fallback",
      name: "Fallback Account",
    }
    const normalAccount = { ...ACCOUNT, id: "normal", name: "Normal Account" }
    const pricing = createModelListData().pricingData
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      accounts: [fallbackAccount, normalAccount],
      selectedSource: {
        kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
        value: ALL_ACCOUNTS_SOURCE_VALUE,
        capabilities: CAPABILITIES,
      },
      currentAccount: null,
      pricingData: null,
      isProviderCatalogFallbackActive: true,
      pricingContexts: [
        {
          account: fallbackAccount,
          pricing: {
            ...pricing,
            model_list_source: {
              kind: "catalog-fallback",
              catalogScope: "provider",
            },
          },
        },
        { account: normalAccount, pricing },
      ],
    })
    render(<ModelList />)
    const notice = screen.getByRole("alert")
    expect(within(notice).getByText("Fallback Account")).toBeInTheDocument()
    expect(within(notice).queryByText("Normal Account")).not.toBeInTheDocument()
    expect(
      within(notice).getByText(
        testI18n.t(
          "modelList:providerCatalogFallbackNotice.allAccountsDescription",
        ),
      ),
    ).toBeInTheDocument()
  })

  it("offers a separate primary retry for a priced key catalog", async () => {
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      isFallbackCatalogActive: true,
      accountFallback: activeFallback,
    })
    render(<ModelList />)
    expect(
      await screen.findByText(testI18n.t("modelList:status.fallback.priced")),
    ).toBeVisible()
    expect(
      screen.queryByText(testI18n.t("modelList:status.fallback.discovery")),
    ).toBeNull()
    await user.click(
      screen.getByRole("button", { name: /status.fallback.account/ }),
    )
    expect(activeFallback.retryPrimary).toHaveBeenCalledOnce()
    expect(activeFallback.loadCatalog).not.toHaveBeenCalled()
  })

  it("explains an unresolved runtime key group and opens key management", async () => {
    const fixture = createModelListData()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      isFallbackCatalogActive: true,
      accountFallback: activeFallback,
      sourceCapabilities: { ...CAPABILITIES, supportsPricing: false },
      pricingData: {
        ...fixture.pricingData,
        data: [
          {
            ...fixture.pricingData.data[0],
            price_metadata: {
              source: "none",
              precision: "unavailable",
              unavailable_reason:
                MODEL_UNAVAILABLE_PRICE_REASONS.KEY_GROUP_UNKNOWN,
            },
          },
        ],
        model_list_source: {
          kind: "sub2api-runtime-key",
          provider: "sub2api",
          supportsRuntimeModelList: true,
          supportsPricing: false,
        },
      },
    })

    const user = userEvent.setup()
    render(<ModelList />)

    const notice = screen.getByRole("alert")
    expect(
      within(notice).getByRole("heading", {
        name: testI18n.t(
          "modelList:unavailablePriceReasons.keyGroupUnknownTitle",
        ),
      }),
    ).toBeVisible()
    expect(
      within(notice).getByText(
        testI18n.t("modelList:unavailablePriceReasons.keyGroupUnknown"),
      ),
    ).toBeVisible()
    expect(within(notice).queryByRole("button")).toBeNull()
    await user.click(
      screen.getByText(
        testI18n.t("modelList:actions.openSelectedAccountKeys"),
        { selector: "button" },
      ),
    )
    expect(openKeysPageMock).toHaveBeenCalledWith(ACCOUNT.id)
  })

  it("renders the personalized catalog fallback notice with model data", () => {
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      personalizedCatalogFallback: {
        affectedAccountCount: 1,
        failureCategory: "auth",
        message: "The saved credential needs attention.",
        retry: vi.fn(),
      },
    })

    render(<ModelList />)

    expect(
      screen.getByText("The saved credential needs attention."),
    ).toBeInTheDocument()
  })

  it("switches to the selected account's keys from the model view without rerouting the active view", async () => {
    const user = userEvent.setup()
    render(<ModelList />)
    const views = screen.getByRole("group", {
      name: testI18n.t("common:accountViews.label"),
    })
    const models = within(views).getByRole("button", {
      name: testI18n.t("common:accountViews.models"),
      pressed: true,
    })
    const keys = within(views).getByRole("button", {
      name: testI18n.t("common:accountViews.keys"),
      pressed: false,
    })
    await user.click(models)
    expect(openKeysPageMock).not.toHaveBeenCalled()
    await user.click(keys)
    expect(openKeysPageMock).toHaveBeenCalledExactlyOnceWith(ACCOUNT.id)
  })

  it.each([
    [ACCOUNT.name, "account:account-1", { accountId: ACCOUNT.id }],
    [
      testI18n.t("modelList:sourceLabels.profileOption", {
        name: PROFILE.name,
        host: "profile.example.com",
      }),
      "profile:profile-1",
      { profileId: PROFILE.id },
    ],
    [
      testI18n.t("modelList:allAccounts"),
      ALL_ACCOUNTS_SOURCE_VALUE,
      { accountId: ALL_ACCOUNTS_SOURCE_VALUE },
    ],
    ["clear-source", "", undefined],
  ])(
    "replaces the model-list route when the user chooses %s",
    async (buttonName, selectedValue, expectedParams) => {
      const user = userEvent.setup()
      const setSelectedSourceValue = vi.fn()
      mockUseModelListData.mockReturnValue({
        ...createModelListData(),
        profiles: [PROFILE],
        setSelectedSourceValue,
      })

      render(<ModelList />)

      if (buttonName === "clear-source") {
        await user.click(screen.getByRole("button", { name: buttonName }))
      } else {
        await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector))
        await user.click(
          await screen.findByRole("option", { name: buttonName }),
        )
      }

      expect(setSelectedSourceValue).toHaveBeenCalledWith(selectedValue)
      expect(replaceWithinOptionsPageMock).toHaveBeenCalledWith(
        "#models",
        expectedParams,
      )
    },
  )

  it("exposes the selected source identity for live model-catalog verification", () => {
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      selectedSourceValue: "account:live-fixture",
    })
    render(<ModelList />)
    expect(screen.getByTestId(MODEL_LIST_TEST_IDS.page)).toHaveAttribute(
      "data-model-source",
      "account:live-fixture",
    )
  })

  it("keeps all accounts selected when switching to keys and keeps group filtering available", async () => {
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      selectedSource: {
        kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
        value: ALL_ACCOUNTS_SOURCE_VALUE,
        capabilities: CAPABILITIES,
      },
      selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
      currentAccount: null,
      pricingContexts: [],
      pricingData: null,
      totalModels: 0,
    })

    render(<ModelList />)

    expect(
      within(
        screen.getByTestId(MODEL_LIST_TEST_IDS.titleActions),
      ).queryByTestId(MODEL_LIST_TEST_IDS.openSelectedAccountKeysButton),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: testI18n.t("modelList:accountGroupFilter.trigger"),
      }),
    ).toBeEnabled()
    expect(
      screen.queryByRole("button", {
        name: testI18n.t("modelList:actions.copySiteUrl"),
      }),
    ).toBeNull()
    await user.click(
      screen.getByRole("button", {
        name: testI18n.t("common:accountViews.keys"),
      }),
    )
    expect(openKeysPageMock).toHaveBeenCalledExactlyOnceWith("all")
  })

  it("explains why site keys are unavailable for a credential profile without using its address", async () => {
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      profiles: [PROFILE],
      currentAccount: null,
      selectedSourceValue: "profile:profile-1",
      selectedSource: {
        kind: MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE,
        value: "profile:profile-1",
        profile: PROFILE,
        capabilities: CAPABILITIES,
      },
    })
    render(<ModelList />)

    const keys = screen.getByRole("button", {
      name: testI18n.t("common:accountViews.keys"),
    })
    expect(keys).toBeDisabled()
    expect(keys).toHaveAccessibleDescription(
      testI18n.t("common:accountViews.profileHint"),
    )
    expect(
      screen.queryByRole("button", {
        name: testI18n.t("modelList:actions.copySiteUrl"),
      }),
    ).toBeNull()
    await user.click(keys)
    expect(openKeysPageMock).not.toHaveBeenCalled()
  })

  it("renders unclassified model content in the effective unclassified tab panel", () => {
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      effectiveSelectedVendor: MODEL_VENDOR_FILTER_VALUES.Unclassified,
      unclassifiedVendorCount: 1,
      filteredModels: [
        withKnownGroupContexts({
          model: { model_name: "unclassified-model" },
          source: ACCOUNT_SOURCE,
        }),
      ],
    })

    render(<ModelList />)

    expect(screen.getByText("unclassified-model")).toBeInTheDocument()
  })

  it("opens the frozen batch key target immediately even when the new catalog failed", async () => {
    const user = userEvent.setup()
    const original = {
      ...createModelListData(),
      filteredModels: [
        withKnownGroupContexts(
          { source: ACCOUNT_SOURCE, model: { model_name: "frozen-model" } },
          ["vip"],
        ),
      ],
    }
    mockUseModelListData.mockReturnValue(original)
    const { rerender } = render(<ModelList />)
    await user.click(screen.getByText("open-batch"))
    const other = { ...ACCOUNT, id: "account-2", name: "Account Two" }
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      selectedSource: { ...ACCOUNT_SOURCE, account: other },
      selectedSourceValue: "account:account-2",
      currentAccount: other,
      pricingData: null,
      totalModels: 0,
      loadErrorMessage: "catalog failed",
    })
    rerender(<ModelList />)
    await user.click(screen.getByText("manage-batch-key"))
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialog),
    ).toHaveTextContent("frozen-modelvip")
    expect(screen.getByTestId("model-key-account")).toHaveTextContent(
      "account-1",
    )
    await user.click(screen.getByText("close-model-key"))
    mockUseModelListData.mockReturnValue(original)
    rerender(<ModelList />)
    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelKeyDialog),
    ).not.toBeInTheDocument()
  })

  it("keeps the batch open if a profile result requests account key recovery", async () => {
    const user = userEvent.setup()
    const source = createProfileSource(PROFILE)
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      selectedSource: source,
      sourceCapabilities: source.capabilities,
      filteredModels: [
        withKnownGroupContexts({
          source,
          model: { model_name: "profile-model" },
        }),
      ],
    })
    render(<ModelList />)
    await user.click(screen.getByText("open-batch"))
    await user.click(screen.getByText("manage-batch-key"))
    expect(screen.getByTestId("batch-verify-dialog")).toBeVisible()
    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelKeyDialog),
    ).not.toBeInTheDocument()
  })

  it("opens the model key dialog from an incompatible API verification token state", async () => {
    const user = userEvent.setup()
    render(<ModelList />)

    await user.click(
      atIndex(
        screen.getAllByRole("button", { name: "open-api-verification" }),
        0,
      ),
    )
    expect(screen.getByTestId("verify-api-dialog")).toHaveTextContent(
      "gpt-test",
    )
    expect(screen.getByTestId("verify-api-dialog")).toHaveTextContent("vip")

    await user.click(screen.getByRole("button", { name: "manage-model-key" }))

    expect(screen.queryByTestId("verify-api-dialog")).not.toBeInTheDocument()
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialog),
    ).toHaveTextContent("gpt-test")
    expect(
      screen.getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialog),
    ).toHaveTextContent("vip")

    await user.click(screen.getByRole("button", { name: "close-model-key" }))

    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelKeyDialog),
    ).not.toBeInTheDocument()
    expect(screen.getByTestId("verify-api-dialog")).toHaveTextContent(
      "gpt-test",
    )
    expect(screen.getByTestId("verify-api-dialog")).toHaveTextContent("vip")
  })

  it("estimates verification result counts from pending base filters", async () => {
    const user = userEvent.setup()
    const getFilteredModels = vi.fn((filters?: { searchTerm?: string }) => {
      const matchingModelName =
        filters?.searchTerm === "target" ? "gpt-target" : "gpt-other"
      return [
        withKnownGroupContexts(
          {
            model: {
              model_name: matchingModelName,
              quota_type: 0,
              model_ratio: 1,
              model_price: 0,
              completion_ratio: 1,
              enable_groups: ["vip"],
              supported_endpoint_types: [],
            },
            source: ACCOUNT_SOURCE,
          },
          ["vip"],
        ),
      ]
    })

    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      filteredModels: getFilteredModels(),
      getFilteredModels,
      getFilteredResultCount: vi.fn(() => 1),
    })

    render(<ModelList />)

    await user.click(screen.getByTestId("control-panel"))

    expect(getFilteredModels).toHaveBeenCalledWith({
      searchTerm: "target",
    })
  })

  it("uses the base count for non-verification result estimates", async () => {
    const user = userEvent.setup()
    const getFilteredModels = vi.fn(() => [])
    const getFilteredResultCount = vi.fn(() => 3)

    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      getFilteredModels,
      getFilteredResultCount,
    })

    render(<ModelList />)

    await user.click(screen.getByTestId("base-count-control"))

    expect(getFilteredResultCount).toHaveBeenCalledWith({
      searchTerm: "target",
    })
    expect(getFilteredModels).toHaveBeenCalledWith({
      showUnavailableModels: true,
    })
  })
})
