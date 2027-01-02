import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import ModelList from "~/entrypoints/options/pages/ModelList"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS } from "~/features/ModelList/verification/verificationResultFilters"
import { pushWithinOptionsPage } from "~/utils/navigation/optionsPage"
import { render, screen, within } from "~~/tests/test-utils/render"

const mockUseModelListData = vi.fn()

vi.mock("~/features/ModelList/catalog/useModelListData", () => ({
  useModelListData: (...args: unknown[]) => mockUseModelListData(...args),
}))

vi.mock("~/services/verification/verificationResultHistory", () => ({
  createAccountModelVerificationHistoryTarget: vi.fn(() => "account-target"),
  createProfileModelVerificationHistoryTarget: vi.fn(() => "profile-target"),
  serializeVerificationHistoryTarget: vi.fn((target) => String(target)),
  getVerificationSummaryLatencyMs: vi.fn(() => null),
}))

vi.mock("~/hooks/verification/useVerificationResultHistorySummaries", () => ({
  useVerificationResultHistorySummaries: vi.fn(() => ({
    summariesByKey: {},
  })),
}))

vi.mock("~/utils/navigation/optionsPage", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/navigation/optionsPage")>()

  return { ...actual, pushWithinOptionsPage: vi.fn() }
})

vi.mock("~/features/ModelList/presentation/StatusIndicator", () => ({
  StatusIndicator: () => <div>Status Indicator</div>,
}))

vi.mock("~/features/ModelList/catalog/AccountSummaryBar", () => ({
  AccountSummaryBar: () => <div>Account Summary Bar</div>,
}))

vi.mock("~/features/ModelList/verification/BatchVerifyModelsDialog", () => ({
  BatchVerifyModelsDialog: () => null,
}))

vi.mock("~/features/ModelList/filtering/ControlPanel", () => ({
  ControlPanel: () => <div>Control Panel</div>,
}))

vi.mock("~/features/ModelList/presentation/Footer", () => ({
  Footer: () => <div>Footer</div>,
}))

vi.mock("~/features/ModelList/catalog/ProviderTabs", () => {
  function MockProviderTabs(props: { children?: ReactNode }) {
    return <div>{props.children}</div>
  }

  return {
    ProviderTabs: MockProviderTabs,
  }
})

vi.mock("~/features/ModelList/presentation/ModelDisplay", () => ({
  ModelDisplay: () => <div>Model Display</div>,
}))

vi.mock("~/features/Verification/api", () => ({
  VerifyApiDialog: () => null,
}))

vi.mock("~/features/Verification/cli", () => ({
  VerifyCliSupportDialog: () => null,
}))

vi.mock(
  "~/features/ApiCredentialProfiles/verification/VerifyApiCredentialProfileDialog",
  () => ({
    VerifyApiCredentialProfileDialog: () => null,
  }),
)

vi.mock("~/features/ModelList/keySelection", () => ({
  default: () => null,
}))

function buildState(overrides: Record<string, unknown> = {}) {
  return {
    accounts: [],
    profiles: [],
    selectedSource: null,
    currentAccount: null,
    sourceCapabilities: {
      supportsPricing: false,
      supportsAccountSummary: false,
    },
    selectedSourceValue: "",
    setSelectedSourceValue: vi.fn(),
    searchTerm: "",
    selectedVerificationResults: DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS,
    setSearchTerm: vi.fn(),
    selectedProvider: "filter:all",
    setSelectedProvider: vi.fn(),
    effectiveSelectedVendor: "filter:all",
    shouldRepairSelectedVendor: false,
    vendorCatalog: [],
    selectedBillingMode: MODEL_LIST_BILLING_MODES.ALL,
    setSelectedBillingMode: vi.fn(),
    selectedGroups: [],
    setSelectedGroups: vi.fn(),
    sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
    setSortMode: vi.fn(),
    currencyDisplay: "original",
    setCurrencyDisplay: vi.fn(),
    showEndpointTypes: false,
    setShowEndpointTypes: vi.fn(),
    pricingData: null,
    pricingContexts: [],
    isLoading: false,
    dataFormatError: false,
    loadErrorMessage: null,
    accountFallback: null,
    isFallbackCatalogActive: false,
    filteredModels: [],
    accountSummaryCountsByAccountId: new Map(),
    baseFilteredModels: [],
    availableGroups: [],
    loadPricingData: vi.fn(),
    allVendorsFilteredCount: 0,
    accountQueryStates: [],
    allAccountsFilterAccountIds: [],
    setAllAccountsFilterAccountIds: vi.fn(),
    ...overrides,
  }
}

describe("ModelList empty-state actions", () => {
  beforeEach(() => {
    mockUseModelListData.mockReset()
    vi.mocked(pushWithinOptionsPage).mockReset()
  })

  it("routes the no-source CTAs to account and API credential setup", async () => {
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(buildState())

    render(<ModelList />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    expect(screen.queryByRole("combobox")).toBeNull()
    const header = within(screen.getByRole("banner"))
    await user.click(
      await header.findByRole("button", {
        name: "account:title",
      }),
    )
    expect(pushWithinOptionsPage).toHaveBeenCalledWith("#account")

    await user.click(
      header.getByRole("button", {
        name: "apiCredentialProfiles:title",
      }),
    )
    expect(pushWithinOptionsPage).toHaveBeenCalledWith("#apiCredentialProfiles")
  })

  it("puts comparison before the labelled source picker when nothing is selected", async () => {
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(
      buildState({
        accounts: [{ id: "acc-1", name: "Primary Account" }],
      }),
    )

    render(<ModelList />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const header = within(screen.getByRole("banner"))
    const selector = screen.getByRole("combobox", {
      name: "modelList:selectSource",
    })
    const label = screen.getByText("modelList:selectSource")
    expect(label).toBeVisible()
    await user.tab()
    expect(
      header.getByRole("button", { name: "modelList:favorites.catalog" }),
    ).toHaveFocus()
    await user.tab()
    expect(
      header.getByRole("button", { name: "modelList:favorites.title 0" }),
    ).toHaveFocus()
    await user.tab()
    expect(
      header.getByRole("button", { name: "modelList:comparison.cta" }),
    ).toHaveFocus()
    await user.tab()
    expect(selector).toHaveFocus()
    expect(
      screen.queryByRole("button", { name: "modelList:selectSource" }),
    ).toBeNull()
    await user.click(label)
    expect(
      await screen.findByRole("option", { name: "Primary Account" }),
    ).toBeVisible()
  })

  it("labels the first selection without offering comparison for credentials alone", () => {
    mockUseModelListData.mockReturnValue(
      buildState({
        profiles: [
          { id: "profile", name: "Key", baseUrl: "https://example.com" },
        ],
      }),
    )
    render(<ModelList />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    expect(screen.getByText("modelList:selectSource")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "modelList:favorites.catalog" }),
    ).toHaveAttribute("aria-pressed", "true")
    expect(
      screen.getByRole("button", { name: "modelList:favorites.title 0" }),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "modelList:comparison.cta" }),
    ).toBeNull()
  })
})
