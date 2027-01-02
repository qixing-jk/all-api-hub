import { act } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { memo, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import { ThemeAwareToaster } from "~/components/ThemeAwareToaster"
import { NotificationMessage } from "~/components/toast/NotificationMessage"
import { MODEL_LIST_ACCOUNT_ERROR_TYPES } from "~/features/ModelList/catalog/modelDataStates"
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
import { BATCH_VERIFY_ROW_STATUSES } from "~/features/ModelList/verification/batchVerificationState"
import commonResource from "~/locales/en/common.json"
import modelListResource from "~/locales/en/modelList.json"
import uiResource from "~/locales/en/ui.json"
import zhCnModelListResource from "~/locales/zh-CN/modelList.json"
import {
  MODEL_LIST_PREFERENCES_STORAGE_KEY,
  MODEL_LIST_WORKBENCH_STORAGE_KEY,
} from "~/services/core/storageKeys"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import { readFavoriteModelIds } from "~/services/modelList/preferences"
import { MODEL_UNAVAILABLE_PRICE_REASONS } from "~/services/modelList/pricingModel"
import { modelListWorkbench } from "~/services/modelList/workbench"
import { QUOTE_STATUSES } from "~/services/modelPricing/pricingConstants"
import {
  createModelIdentityIndex,
  resolveComparableModelIdentity,
} from "~/services/models/modelMetadata/modelIdentityIndex"
import { MODEL_VENDOR_FILTER_VALUES } from "~/services/models/modelVendor"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { screen, waitFor, within } from "~~/tests/test-utils/render"
import { renderModelList as render } from "~~/tests/test-utils/renderModelList"

testI18n.addResourceBundle("en", "common", commonResource, true, true)
testI18n.addResourceBundle("en", "ui", uiResource, true, true)
testI18n.addResourceBundle("en", "modelList", modelListResource, true, true)
testI18n.addResourceBundle(
  "zh-CN",
  "modelList",
  zhCnModelListResource,
  true,
  true,
)
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((next) => {
    resolve = next
  })
  return { promise, resolve }
}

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

const { toastInfoMock, toastErrorMock } = vi.hoisted(() => ({
  toastInfoMock: vi.fn(),
  toastErrorMock: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    info: (...args: unknown[]) => toastInfoMock(...args),
    error: (...args: unknown[]) => toastErrorMock(...args),
    success: vi.fn(),
    warning: vi.fn(),
  },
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
    onComplete,
    onManageKey,
  }: import("react").ComponentProps<
    typeof import("~/features/ModelList/verification/BatchVerifyModelsDialog").BatchVerifyModelsDialog
  >) => (
    <>
      <button
        data-testid="batch-verify-dialog"
        onClick={() => onManageKey?.(atIndex(items, 0))}
      >
        manage-batch-key
      </button>
      <button
        type="button"
        data-testid="complete-batch-verification"
        onClick={() =>
          onComplete?.([
            { modelId: "favorite-a", status: BATCH_VERIFY_ROW_STATUSES.PASS },
            { modelId: "favorite-a", status: BATCH_VERIFY_ROW_STATUSES.FAIL },
            {
              modelId: "favorite-a",
              status: BATCH_VERIFY_ROW_STATUSES.SKIPPED,
            },
          ])
        }
      >
        Complete test batch
      </button>
    </>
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
      favoriteModelIds,
      onVerifyModel,
      onToggleFavorite,
      onModelGroupChange,
      modelGroupOverrides,
      handleGroupClick,
      duplicateAccountNames,
    }: {
      models?: CalculatedModelItem[]
      favoriteModelIds?: ReadonlySet<string>
      onVerifyModel?: (...args: any[]) => void
      onToggleFavorite?: (item: CalculatedModelItem) => Promise<void>
      onModelGroupChange?: (key: string, group: string | undefined) => void
      modelGroupOverrides?: Record<string, string>
      handleGroupClick: (group: string) => void
      duplicateAccountNames?: ReadonlySet<string>
    }) => {
      const firstModel = models?.[0]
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
          <button
            type="button"
            aria-pressed={Boolean(
              firstModel?.comparableModelIdentity &&
              favoriteModelIds?.has(firstModel.comparableModelIdentity.key),
            )}
            onClick={() => {
              if (firstModel) void onToggleFavorite?.(firstModel)
            }}
          >
            toggle-model-favorite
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
    favoritePricing: { modelMetadata: [] },
    favoriteModels: [],
    favoriteRefreshModels: [],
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
    canLoadAllAccounts: true,
    refreshAllAccountsPricingData: vi.fn(),
    refreshModelPricingData: vi.fn().mockResolvedValue({
      successfulSourceIds: [],
      failedSourceIds: [],
    }),
    accountQueryStates: [],
    allAccountsFilterAccountIds: [],
    setAllAccountsFilterAccountIds: vi.fn(),
  }
}

describe("ModelList", () => {
  it.each([true, false])(
    "retries expired authentication from favorites in all-account scope=%s",
    async (allAccounts) => {
      const user = userEvent.setup()
      const fixture = createModelListData()
      const retryAfterLogin = vi.fn()
      mockUseModelListData.mockReturnValue({
        ...fixture,
        pricingData: null,
        totalModels: 0,
        authenticationExpired: true,
        retryAfterLogin,
        ...(allAccounts
          ? {
              selectedSource: {
                kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
                value: ALL_ACCOUNTS_SOURCE_VALUE,
                capabilities: CAPABILITIES,
              },
              selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
              currentAccount: undefined,
              accountQueryStates: [
                { account: ACCOUNT, authenticationExpired: true },
              ],
            }
          : {}),
      })
      await modelListWorkbench.saveFavorite({
        id: "retained",
        name: "Retained",
      })
      const { unmount } = render(<ModelList />)
      try {
        await user.click(
          await screen.findByRole("button", { name: /Favorite models/ }),
        )
        expect(
          await screen.findByRole("link", { name: /Sign in to the site/ }),
        ).toHaveAttribute("href", "https://example.com/login")
        await user.click(screen.getByRole("button", { name: "Retry" }))
        expect(retryAfterLogin).toHaveBeenCalledOnce()
        expect(fixture.loadPricingData).not.toHaveBeenCalled()
      } finally {
        unmount()
        await modelListWorkbench.removeFavorite("retained")
      }
    },
  )

  it.each(["online", "offline"])(
    "retries an unavailable favorite catalog while %s without losing the favorite",
    async (connection) => {
      const user = userEvent.setup()
      await modelListWorkbench.saveFavorite({
        id: "retained",
        name: "Retained",
      })
      const fixture = createModelListData()
      mockUseModelListData.mockReturnValue({
        ...fixture,
        pricingData: null,
        totalModels: 0,
      })
      const online = vi
        .spyOn(navigator, "onLine", "get")
        .mockReturnValue(connection === "online")
      const { unmount } = render(<ModelList />)
      try {
        await user.click(
          await screen.findByRole("button", { name: /Favorite models/ }),
        )
        await user.click(
          await screen.findByRole("button", {
            name: connection === "online" ? "Retry" : "Retry online",
          }),
        )
        if (connection === "online")
          expect(fixture.loadPricingData).toHaveBeenCalledOnce()
        else {
          expect(fixture.refreshAllAccountsPricingData).toHaveBeenCalledOnce()
          expect(fixture.setSelectedSourceValue).toHaveBeenCalledWith(
            ALL_ACCOUNTS_SOURCE_VALUE,
          )
        }
        expect(screen.getByRole("heading", { name: "Retained" })).toBeVisible()
      } finally {
        unmount()
        online.mockRestore()
        await modelListWorkbench.removeFavorite("retained")
      }
    },
  )

  it("keeps a newly selected source when an offline favorite retry completes", async () => {
    const user = userEvent.setup()
    await modelListWorkbench.saveFavorite({ id: "retained", name: "Retained" })
    const fixture = createModelListData()
    const refresh = deferred<void>()
    const refreshAllAccountsPricingData = vi.fn(() => refresh.promise)
    mockUseModelListData.mockReturnValue({
      ...fixture,
      profiles: [PROFILE],
      pricingData: null,
      totalModels: 0,
      refreshAllAccountsPricingData,
    })
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    const { unmount } = render(<ModelList />)
    try {
      await user.click(
        await screen.findByRole("button", { name: /Favorite models/ }),
      )
      await user.click(
        await screen.findByRole("button", { name: "Retry online" }),
      )
      await waitFor(() =>
        expect(refreshAllAccountsPricingData).toHaveBeenCalledOnce(),
      )

      await user.click(screen.getByRole("button", { name: "Catalog" }))
      await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector))
      await user.click(
        await screen.findByRole("option", {
          name: testI18n.t("modelList:sourceLabels.profileOption", {
            name: PROFILE.name,
            host: "profile.example.com",
          }),
        }),
      )
      expect(fixture.setSelectedSourceValue).toHaveBeenCalledExactlyOnceWith(
        "profile:profile-1",
      )

      await act(async () => refresh.resolve())
      expect(fixture.setSelectedSourceValue).toHaveBeenCalledExactlyOnceWith(
        "profile:profile-1",
      )
    } finally {
      refresh.resolve()
      unmount()
      online.mockRestore()
      await modelListWorkbench.removeFavorite("retained")
    }
  })

  it("retries the chosen key catalog when its inventory is already available", async () => {
    const user = userEvent.setup()
    const fixture = createModelListData()
    const loadCatalog = vi.fn()
    const loadRuntimeKeys = vi.fn()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      pricingData: null,
      totalModels: 0,
      accountFallback: {
        isAvailable: true,
        isActive: false,
        statusScope: "runtime-key",
        hasLoadedRuntimeKeys: true,
        runtimeKeys: [{ id: "chosen", label: "Chosen" }],
        selectedRuntimeKeyId: "chosen",
        loadCatalog,
        loadRuntimeKeys,
      },
    })
    await modelListWorkbench.saveFavorite({ id: "retained", name: "Retained" })
    const { unmount } = render(<ModelList />)
    try {
      await user.click(
        await screen.findByRole("button", { name: /Favorite models/ }),
      )
      await user.click(await screen.findByRole("button", { name: "Retry" }))
      expect(loadCatalog).toHaveBeenCalledExactlyOnceWith()
      expect(loadRuntimeKeys).not.toHaveBeenCalled()
      expect(fixture.loadPricingData).not.toHaveBeenCalled()
    } finally {
      unmount()
      await modelListWorkbench.removeFavorite("retained")
    }
  })

  it("offers all-account recovery after locating a missing favorite", async () => {
    const user = userEvent.setup()
    const fixture = {
      ...createModelListData(),
      searchTerm: "missing",
      filteredModels: [],
    }
    mockUseModelListData.mockReturnValue(fixture)
    await modelListWorkbench.saveFavorite({ id: "missing", name: "Missing" })
    const { unmount } = render(<ModelList />)
    try {
      await user.click(
        await screen.findByRole("button", { name: /Favorite models/ }),
      )
      await user.click(
        screen.getByRole("button", { name: "View in Model List" }),
      )
      await user.click(screen.getByRole("button", { name: "All accounts" }))
      expect(fixture.setSelectedSourceValue).toHaveBeenCalledWith(
        ALL_ACCOUNTS_SOURCE_VALUE,
      )
    } finally {
      unmount()
      await modelListWorkbench.removeFavorite("missing")
    }
  })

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

  it.each([true, false])(
    "opens a favorite test independently of the catalog results (loaded=%s)",
    async (loaded) => {
      const user = userEvent.setup()
      await modelListWorkbench.saveFavorite({
        id: "favorite-a",
        name: "Favorite A",
      })
      const item = (model_name: string) =>
        withKnownGroupContexts({
          model: { model_name },
          source: ACCOUNT_SOURCE,
          calculatedPrice: {},
        })
      mockUseModelListData.mockReturnValue({
        ...createModelListData(),
        filteredModels: [item("other-b")],
        favoriteModels: [item("favorite-a"), item("other-b")],
        favoriteRefreshModels: [item("favorite-a"), item("other-b")],
        ...(!loaded ? { pricingData: null, totalModels: 0 } : {}),
      })
      try {
        render(<ModelList />)
        await user.click(
          await screen.findByRole("button", { name: /Favorite models/ }),
        )
        await user.click(
          await screen.findByRole("button", { name: "Test model" }),
        )
        expect(await screen.findByTestId("batch-verify-dialog")).toBeVisible()
      } finally {
        await modelListWorkbench.removeFavorite("favorite-a")
      }
    },
  )

  it.each([
    ["en", "add", modelListResource.favorites.saveFailed],
    ["en", "remove", modelListResource.favorites.saveFailed],
    ["zh-CN", "add", zhCnModelListResource.favorites.saveFailed],
    ["zh-CN", "remove", zhCnModelListResource.favorites.saveFailed],
  ] as const)(
    "shows localized feedback in %s when favorite %s fails and permits retry",
    async (language, operation, errorMessage) => {
      const { default: notify } =
        await vi.importActual<typeof import("~/lib/notify")>("~/lib/notify")
      const languageBefore = testI18n.language
      const user = userEvent.setup()
      const initiallyFavorite = operation === "remove"
      const model = withKnownGroupContexts({
        model: { model_name: "gpt-test" },
        comparableModelIdentity: resolveComparableModelIdentity(
          createModelIdentityIndex([]),
          "gpt-test",
        ),
        source: ACCOUNT_SOURCE,
        calculatedPrice: {},
      })
      mockUseModelListData.mockReturnValue({
        ...createModelListData(),
        filteredModels: [model],
      })
      const write = vi.spyOn(
        modelListWorkbench,
        initiallyFavorite ? "removeFavorite" : "saveFavorite",
      )
      const toggle = () =>
        screen.getByRole("button", { name: "toggle-model-favorite" })
      const favoriteIds = async () =>
        (await modelListWorkbench.read()).favorites.map(({ id }) => id)
      const expectFavorite = async (isFavorite: boolean) => {
        await waitFor(() =>
          expect(toggle()).toHaveAttribute("aria-pressed", String(isFavorite)),
        )
        expect(await favoriteIds()).toEqual(isFavorite ? ["gpt-test"] : [])
      }
      const measureToast = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockReturnValue(new DOMRect(0, 0, 320, 48))
      let unmount: (() => void) | undefined

      try {
        await testI18n.changeLanguage(language)
        if (initiallyFavorite) {
          await modelListWorkbench.saveFavorite({
            id: "gpt-test",
            name: "GPT Test",
          })
        }
        toastErrorMock.mockImplementation(notify.error)
        unmount = render(
          <>
            <ModelList />
            <ThemeAwareToaster />
          </>,
        ).unmount
        await expectFavorite(initiallyFavorite)

        write.mockRejectedValueOnce(new Error("storage unavailable"))
        await user.click(toggle())
        expect(await screen.findByText(errorMessage)).toBeVisible()
        await expectFavorite(initiallyFavorite)
        act(() => notify.remove())

        await user.click(toggle())
        await expectFavorite(!initiallyFavorite)
        expect(toastErrorMock).toHaveBeenCalledTimes(1)
        expect(screen.queryByText(errorMessage)).not.toBeInTheDocument()
      } finally {
        unmount?.()
        notify.remove()
        toastErrorMock.mockReset()
        measureToast.mockRestore()
        write.mockRestore()
        await modelListWorkbench.removeFavorite("gpt-test")
        await testI18n.changeLanguage(languageBefore)
      }
    },
  )

  it("locates a saved favorite in the catalog and clears the location", async () => {
    const user = userEvent.setup()
    await modelListWorkbench.saveFavorite({ id: "gpt-test", name: "GPT Test" })
    const model = withKnownGroupContexts({
      model: { model_name: "gpt-test" },
      source: ACCOUNT_SOURCE,
      calculatedPrice: {},
    })
    const fixture = {
      ...createModelListData(),
      searchTerm: "gpt-test",
      filteredModels: [model],
    }
    mockUseModelListData.mockReturnValue(fixture)
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 1" }),
      )
      await user.click(
        screen.getByRole("button", { name: "View in Model List" }),
      )

      expect(screen.getByText("Showing matches for gpt-test")).toBeVisible()
      await user.click(screen.getByRole("button", { name: "Clear search" }))
      expect(fixture.setSearchTerm).toHaveBeenCalledWith("")
    } finally {
      await modelListWorkbench.removeFavorite("gpt-test")
    }
  })

  it("starts a related catalog search when a saved favorite has no current match", async () => {
    const user = userEvent.setup()
    const fixture = createModelListData()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      filteredModels: [],
      favoriteModels: [],
      favoriteRefreshModels: [],
    })
    await modelListWorkbench.saveFavorite({
      id: "vendor:model/legacy",
      name: "Legacy",
    })
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 1" }),
      )
      await user.click(
        screen.getByRole("button", {
          name: "Find similar models in catalog",
        }),
      )
      expect(fixture.setSearchTerm).toHaveBeenCalledWith("vendor:model")
      expect(fixture.setSelectedProvider).toHaveBeenCalledWith(
        MODEL_VENDOR_FILTER_VALUES.All,
      )
    } finally {
      await modelListWorkbench.removeFavorite("vendor:model/legacy")
    }
  })

  it("restores a removed favorite with undo", async () => {
    const user = userEvent.setup()
    await modelListWorkbench.saveFavorite({
      id: "gpt-test",
      name: "GPT Test",
    })
    const model = withKnownGroupContexts({
      model: { model_name: "gpt-test" },
      source: ACCOUNT_SOURCE,
      calculatedPrice: {},
    })
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      favoriteModels: [model],
      favoriteRefreshModels: [model],
    })
    const addFavorites = vi.spyOn(modelListWorkbench, "addFavorites")
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: /Favorite models/ }),
      )
      await user.click(screen.getByRole("button", { name: "More" }))
      await user.click(
        screen.getByRole("menuitem", { name: "Remove from favorites" }),
      )
      await waitFor(async () =>
        expect((await modelListWorkbench.read()).favorites).toEqual([]),
      )
      const notificationOptions = toastInfoMock.mock.calls.at(-1)?.[1] as
        { action?: { onClick?: () => void | Promise<void> } } | undefined
      await act(async () => {
        await notificationOptions?.action?.onClick?.()
      })
      await waitFor(async () =>
        expect((await modelListWorkbench.read()).favorites).toEqual([
          { id: "gpt-test", name: "GPT Test" },
        ]),
      )
    } finally {
      addFavorites.mockRestore()
      await modelListWorkbench.removeFavorite("gpt-test")
    }
  })

  it("preserves a newer favorite selection and filter after a delayed undo", async () => {
    await modelListWorkbench.saveFavorite({ id: "old", name: "Old" })
    await modelListWorkbench.saveFavorite({ id: "other", name: "Other" })
    const user = userEvent.setup()
    const fixture = createModelListData()
    mockUseModelListData.mockReturnValue(fixture)
    const addFavorites = vi.spyOn(modelListWorkbench, "addFavorites")
    const gate = deferred<void>()
    addFavorites.mockImplementation(async () => {
      await gate.promise
      return {
        favorites: [
          { id: "old", name: "Old" },
          { id: "other", name: "Other" },
        ],
        snapshots: [],
        schemaVersion: 1,
      }
    })
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 2" }),
      )
      await user.click(screen.getByRole("button", { name: "More" }))
      await user.click(
        screen.getByRole("menuitem", { name: "Remove from favorites" }),
      )
      await waitFor(async () =>
        expect((await modelListWorkbench.read()).favorites).toEqual([
          { id: "other", name: "Other" },
        ]),
      )

      const notificationOptions = toastInfoMock.mock.calls.at(-1)?.[1] as
        | {
            action?: {
              label: string
              onClick: () => void | Promise<void>
            }
          }
        | undefined
      const action = notificationOptions?.action
      if (!action) throw new Error("Favorite removal did not include undo")
      let undo: Promise<void> = Promise.resolve()
      act(() => {
        undo = Promise.resolve(action.onClick())
      })

      const filter = screen.getByRole("searchbox", { name: "Filter favorites" })
      await user.type(filter, "Other")
      await user.click(screen.getByRole("button", { name: /Other/ }))
      await act(async () => gate.resolve())
      await undo

      expect(screen.getByRole("heading", { name: "Other" })).toBeVisible()
      expect(filter).toHaveValue("Other")
      expect((await modelListWorkbench.read()).favorites).toEqual([
        { id: "other", name: "Other" },
      ])
    } finally {
      gate.resolve()
      addFavorites.mockRestore()
      await modelListWorkbench.removeFavorite("old")
      await modelListWorkbench.removeFavorite("other")
    }
  })

  it("keeps the undo toast available after restore failure and dismisses after retry", async () => {
    const user = userEvent.setup()
    await modelListWorkbench.saveFavorite({
      id: "gpt-test",
      name: "GPT Test",
    })
    const model = withKnownGroupContexts({
      model: { model_name: "gpt-test" },
      source: ACCOUNT_SOURCE,
      calculatedPrice: {},
    })
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      favoriteModels: [model],
      favoriteRefreshModels: [model],
    })
    const addFavorites = vi.spyOn(modelListWorkbench, "addFavorites")
    const onDismiss = vi.fn()
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: /Favorite models/ }),
      )
      await user.click(screen.getByRole("button", { name: "More" }))
      await user.click(
        screen.getByRole("menuitem", { name: "Remove from favorites" }),
      )
      await waitFor(async () =>
        expect((await modelListWorkbench.read()).favorites).toEqual([]),
      )

      const notificationOptions = toastInfoMock.mock.calls.at(-1)?.[1] as
        | {
            action?: {
              label: string
              onClick: () => void | Promise<void>
            }
          }
        | undefined
      const action = notificationOptions?.action
      if (!action) throw new Error("Favorite removal did not include undo")
      render(
        <NotificationMessage
          message="Favorite removed"
          action={action}
          onDismiss={onDismiss}
        />,
      )

      addFavorites.mockRejectedValueOnce(new Error("storage unavailable"))
      await user.click(screen.getByRole("button", { name: action.label }))
      await waitFor(() =>
        expect(toastErrorMock).toHaveBeenCalledWith(
          modelListResource.favorites.saveFailed,
        ),
      )
      expect((await modelListWorkbench.read()).favorites).toEqual([])
      expect(onDismiss).not.toHaveBeenCalled()
      expect(screen.getByRole("button", { name: action.label })).toBeEnabled()

      await user.click(screen.getByRole("button", { name: action.label }))
      await waitFor(async () =>
        expect((await modelListWorkbench.read()).favorites).toEqual([
          { id: "gpt-test", name: "GPT Test" },
        ]),
      )
      await waitFor(() => expect(onDismiss).toHaveBeenCalledOnce())
    } finally {
      addFavorites.mockRestore()
      await modelListWorkbench.removeFavorite("gpt-test")
    }
  })

  it("saves a summary from completed favorite test outcomes", async () => {
    const user = userEvent.setup()
    await modelListWorkbench.saveFavorite({
      id: "favorite-a",
      name: "Favorite A",
    })
    const item = withKnownGroupContexts({
      model: { model_name: "favorite-a" },
      source: ACCOUNT_SOURCE,
      calculatedPrice: {},
    })
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      favoriteModels: [item],
      favoriteRefreshModels: [item],
    })
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: /Favorite models/ }),
      )
      await user.click(
        await screen.findByRole("button", { name: "Test model" }),
      )
      await user.click(await screen.findByTestId("complete-batch-verification"))
      await waitFor(async () =>
        expect((await modelListWorkbench.read()).snapshots[0]).toMatchObject({
          modelId: "favorite-a",
          testSummary: "1 passed, 1 failed",
        }),
      )
    } finally {
      await modelListWorkbench.removeFavorite("favorite-a")
    }
  })

  it("counts only confirmed successful sources when an old catalog still contains a disabled account", async () => {
    const user = userEvent.setup()
    const storage = new Storage({ area: "local" })
    const price = (amount: number) => ({
      amount,
      currency: "USD",
      unit: "request",
    })
    const item = (id: string, amount: number) =>
      withKnownGroupContexts({
        model: { model_name: "gpt-4o" },
        source: {
          ...ACCOUNT_SOURCE,
          value: "account:" + id,
          account: { ...ACCOUNT, id, name: "Source " + id },
        },
        sourceIdentity: { kind: "account", id },
        calculatedPrice: {
          quote: { ...price(amount), status: QUOTE_STATUSES.COMPLETE },
        },
      })
    await modelListWorkbench.saveFavorite({ id: "gpt-4o", name: "GPT-4o" })
    await modelListWorkbench.saveSnapshot({
      modelId: "gpt-4o",
      capturedAt: 100,
      lowestPrice: price(0.1),
      sources: ["A", "B", "C"].map((id) => ({
        id: id + ":",
        name: "Source " + id,
        accountId: id,
        price: price(id === "C" ? 0.1 : 1),
        stale: false,
      })),
    })
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      hasModelData: true,
      filteredModels: [],
      favoriteModels: [item("A", 0.5), item("B", 1), item("C", 0.1)],
      favoriteRefreshModels: [item("A", 0.5), item("B", 1), item("C", 0.1)],
      refreshModelPricingData: vi.fn().mockResolvedValue({
        successfulSourceIds: ["A"],
        failedSourceIds: ["B"],
      }),
    })
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: /Favorite models/ }),
      )
      await user.click(screen.getByRole("button", { name: "Refresh prices" }))
      await user.click(screen.getByRole("button", { name: "Start comparison" }))
      await screen.findByText(/Some quotes could not be updated/)
      expect(
        screen.getByText("Comparable sources").parentElement,
      ).toHaveTextContent("Comparable sources1")
      expect(screen.getByText("Lowest price").parentElement).toHaveTextContent(
        "USD 0.5000 / call",
      )
      expect(screen.getByText("Source B").parentElement).toHaveTextContent(
        "Refresh failed",
      )
      expect(screen.getByText("Source C").parentElement).toHaveTextContent(
        "Skipped this refresh",
      )
      expect(
        (await modelListWorkbench.read()).snapshots[0]?.lowestPrice,
      ).toEqual(price(0.5))
    } finally {
      await storage.remove(MODEL_LIST_WORKBENCH_STORAGE_KEY)
      await storage.remove(MODEL_LIST_PREFERENCES_STORAGE_KEY)
    }
  })

  it("marks only the failed plaza group and skips the same account's unqueried key", async () => {
    const user = userEvent.setup()
    const storage = new Storage({ area: "local" })
    await modelListWorkbench.saveFavorite({ id: "gpt-4o", name: "GPT-4o" })
    await modelListWorkbench.saveSnapshot({
      modelId: "gpt-4o",
      capturedAt: 100,
      lowestPrice: { amount: 0.38, currency: "USD", unit: "per-million" },
      sources: [
        {
          id: "account-1:default",
          name: ACCOUNT.name,
          accountId: ACCOUNT.id,
          group: "default",
          price: { amount: 0.38, currency: "USD", unit: "per-million" },
          stale: false,
        },
        {
          id: "account-1:runtime-key:alpha:",
          name: "Alpha",
          accountId: ACCOUNT.id,
          stale: false,
        },
      ],
    })
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      hasModelData: true,
      refreshModelPricingData: vi.fn().mockResolvedValue({
        successfulSourceIds: [],
        failedSourceIds: [ACCOUNT.id],
      }),
      accountQueryStates: [
        {
          account: ACCOUNT,
          isLoading: false,
          hasData: false,
          hasError: true,
          errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
        },
      ],
    })

    try {
      render(<ModelList />)
      await user.click(screen.getByRole("button", { name: /Favorite models/ }))
      await user.click(screen.getByRole("button", { name: "Refresh prices" }))
      await user.click(screen.getByRole("button", { name: "Start comparison" }))

      expect(await screen.findByText("Skipped this refresh")).toBeVisible()
      expect(screen.getByText("Refresh failed")).toBeVisible()
      await waitFor(async () =>
        expect((await modelListWorkbench.read()).snapshots[0]).toMatchObject({
          modelId: "gpt-4o",
          capturedAt: 100,
          refreshFailedAt: expect.any(Number),
          sources: [
            expect.objectContaining({
              id: "account-1:default",
              price: { amount: 0.38, currency: "USD", unit: "per-million" },
              stale: true,
              staleReason: "failed",
            }),
            expect.objectContaining({
              id: "account-1:runtime-key:alpha:",
              staleReason: "skipped",
            }),
          ],
        }),
      )
    } finally {
      await storage.remove(MODEL_LIST_WORKBENCH_STORAGE_KEY)
      await storage.remove(MODEL_LIST_PREFERENCES_STORAGE_KEY)
    }
  })

  it("leaves the saved quote untouched when no source participated in a refresh", async () => {
    const user = userEvent.setup()
    await modelListWorkbench.saveFavorite({ id: "terra", name: "Terra" })
    await modelListWorkbench.saveSnapshot({
      modelId: "terra",
      capturedAt: 50,
      sources: [
        {
          id: "account:other",
          name: "Other source",
          price: { amount: 1, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ],
    })
    const before = await modelListWorkbench.read()
    const applyRefresh = vi.spyOn(modelListWorkbench, "applyRefresh")
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      hasModelData: true,
    })
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: /Favorite models/ }),
      )
      await user.click(screen.getByRole("button", { name: "Refresh prices" }))
      await user.click(screen.getByRole("button", { name: "Start comparison" }))
      expect(
        await screen.findByRole("button", { name: "Refresh prices" }),
      ).toBeEnabled()
      expect(applyRefresh).not.toHaveBeenCalled()
      expect((await modelListWorkbench.read()).snapshots).toEqual(
        before.snapshots,
      )
    } finally {
      applyRefresh.mockRestore()
      await modelListWorkbench.removeFavorite("terra")
    }
  })

  it("applies a completed refresh to only the selected favorite snapshot", async () => {
    const user = userEvent.setup()
    const refreshModelPricingData = vi.fn().mockResolvedValue({
      successfulSourceIds: ["account-1"],
      failedSourceIds: [],
    })
    const applyRefresh = vi.spyOn(modelListWorkbench, "applyRefresh")
    await modelListWorkbench.saveFavorite({ id: "gpt-4o", name: "GPT-4o" })
    await modelListWorkbench.saveFavorite({ id: "claude-3-7", name: "Claude" })
    await modelListWorkbench.saveSnapshot({
      modelId: "claude-3-7",
      capturedAt: 50,
      sources: [
        {
          id: "account:other",
          name: "Other source",
          price: { amount: 1, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ],
    })
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      hasModelData: true,
      filteredModels: [],
      refreshModelPricingData,
    })

    try {
      render(<ModelList />)
      await user.click(screen.getByRole("button", { name: /Favorite models/ }))
      await user.click(screen.getByRole("button", { name: "Refresh prices" }))
      await user.click(screen.getByRole("button", { name: "Start comparison" }))

      expect(refreshModelPricingData).toHaveBeenCalledWith(
        "gpt-4o",
        expect.any(Function),
      )
      await waitFor(() =>
        expect(applyRefresh).toHaveBeenCalledWith(
          "gpt-4o",
          expect.objectContaining({
            successfulSources: [],
            failedSourceIds: [],
          }),
        ),
      )
      expect((await modelListWorkbench.read()).snapshots).toContainEqual(
        expect.objectContaining({
          modelId: "claude-3-7",
          capturedAt: 50,
          sources: [expect.objectContaining({ id: "account:other" })],
        }),
      )
    } finally {
      applyRefresh.mockRestore()
      await modelListWorkbench.removeFavorite("gpt-4o")
      await modelListWorkbench.removeFavorite("claude-3-7")
    }
  })

  it("keeps the favorite workbench available when no catalog source is selected", async () => {
    const user = userEvent.setup()
    await modelListWorkbench.saveFavorite({
      id: "gpt-4o",
      name: "GPT-4o",
    })
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      accounts: [],
      sortedAccounts: [],
      selectedSource: null,
      selectedSourceValue: "",
      pricingData: null,
      filteredModels: [],
      hasModelData: false,
      shouldShowSourceSetupEmptyState: true,
      shouldShowSourceSelectionEmptyState: false,
    })

    render(<ModelList />)
    await user.click(screen.getByRole("button", { name: /Favorite models/ }))

    expect(await screen.findByRole("heading", { name: "GPT-4o" })).toBeVisible()
    expect(
      screen.queryByRole("heading", { name: modelListResource.noSourcesTitle }),
    ).not.toBeInTheDocument()

    await modelListWorkbench.removeFavorite("gpt-4o")
  })

  it("keeps both views in keyboard order and adds a custom model without a catalog", async () => {
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(createModelListData())
    render(<ModelList />)
    const title = within(screen.getByTestId(MODEL_LIST_TEST_IDS.titleActions))
    const back = title.getByRole("button", { name: "Catalog" })
    const entry = title.getByRole("button", { name: "Favorite models 0" })
    expect(back).toHaveAttribute("aria-pressed", "true")
    entry.focus()
    await user.keyboard("{Enter}")
    expect(entry).toHaveFocus()
    expect(entry).toHaveAttribute("aria-pressed", "true")
    expect(
      screen.getByRole("button", { name: "Browse model catalog" }),
    ).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Add model manually" }))
    const dialog = within(screen.getByRole("dialog"))
    await user.type(dialog.getByLabelText("Model ID"), "custom/chat")
    await user.type(dialog.getByLabelText("Display name"), "Primary")
    await user.click(dialog.getByRole("button", { name: "Add to favorites" }))
    expect(
      await screen.findByRole("heading", { name: "Primary" }),
    ).toBeVisible()
    expect(
      screen.getByRole("navigation", { name: "Favorite models" }),
    ).toHaveTextContent("custom/chat")
    expect((await modelListWorkbench.read()).favorites).toEqual([
      { id: "custom/chat", name: "Primary" },
    ])
    back.focus()
    await user.keyboard(" ")
    expect(back).toHaveFocus()
    expect(screen.queryByRole("region", { name: "Favorite models" })).toBeNull()
    await modelListWorkbench.removeFavorite("custom/chat")
  })

  it("keeps the directory search intact when switching back through Catalog", async () => {
    const user = userEvent.setup()
    const data = createModelListData()
    mockUseModelListData.mockReturnValue(data)
    render(<ModelList />)
    await user.click(screen.getByRole("button", { name: "Favorite models 0" }))
    await user.click(screen.getByRole("button", { name: "Catalog" }))
    expect(data.setSearchTerm).not.toHaveBeenCalled()
  })

  it("opens the catalog or adds a filtered ID directly and reveals the saved favorite", async () => {
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(createModelListData())
    render(<ModelList />)
    try {
      await user.click(
        screen.getByRole("button", { name: "Favorite models 0" }),
      )
      await user.click(
        screen.getByRole("button", { name: "Browse model catalog" }),
      )
      expect(
        screen.queryByRole("region", { name: "Favorite models" }),
      ).toBeNull()
      await modelListWorkbench.saveFavorite({ id: "one", name: "First" })
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 1" }),
      )
      const filter = screen.getByRole("searchbox", { name: "Filter favorites" })
      await user.type(filter, "mini")
      await user.click(screen.getByRole("button", { name: "Clear filter" }))
      expect(filter).toHaveValue("")
      await user.type(filter, "new/model")
      await user.click(
        screen.getByRole("button", { name: "Favorite “new/model”" }),
      )
      expect(
        await screen.findByRole("heading", { name: "new/model" }),
      ).toBeVisible()
      expect(filter).toHaveValue("")
      expect(await readFavoriteModelIds()).toEqual(["one", "new/model"])
    } finally {
      for (const id of ["one", "new/model"])
        await modelListWorkbench.removeFavorite(id)
    }
  })

  it.each(["save first", "selection first"])(
    "preserves filter and selection when a delayed direct favorite save resolves (%s)",
    async (order) => {
      await modelListWorkbench.saveFavorite({ id: "one", name: "First" })
      const user = userEvent.setup()
      mockUseModelListData.mockReturnValue(createModelListData())
      const gate = deferred<void>()
      const original = modelListWorkbench.addFavorites.bind(modelListWorkbench)
      const save = vi
        .spyOn(modelListWorkbench, "addFavorites")
        .mockImplementation(async (...args) => {
          await gate.promise
          return original(...args)
        })
      try {
        render(<ModelList />)
        await user.click(
          await screen.findByRole("button", { name: "Favorite models 1" }),
        )
        const filter = screen.getByRole("searchbox", {
          name: "Filter favorites",
        })
        await user.type(filter, "delayed")
        await user.click(
          screen.getByRole("button", { name: "Favorite “delayed”" }),
        )
        expect(save.mock.calls[0]?.slice(0, 1)).toEqual([
          [{ id: "delayed", name: "delayed" }],
        ])
        if (order === "selection first") {
          await user.clear(filter)
          await user.type(filter, "First")
          await user.click(screen.getByRole("button", { name: /First/ }))
          await act(async () => gate.resolve())
        } else {
          await act(async () => gate.resolve())
          await user.type(filter, "First")
          await user.click(screen.getByRole("button", { name: /First/ }))
        }
        await waitFor(() =>
          expect(screen.getByRole("heading", { name: "First" })).toBeVisible(),
        )
        expect(screen.queryByRole("heading", { name: "delayed" })).toBeNull()
        expect(filter).toHaveValue("First")
        expect(
          (await modelListWorkbench.read()).favorites.map(({ id }) => id),
        ).toEqual(["one", "delayed"])
      } finally {
        save.mockRestore()
        await modelListWorkbench.removeFavorite("one")
        await modelListWorkbench.removeFavorite("delayed")
      }
    },
  )

  it("keeps a failed direct favorite searchable and retryable", async () => {
    await modelListWorkbench.saveFavorite({ id: "one", name: "First" })
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(createModelListData())
    const add = vi
      .spyOn(modelListWorkbench, "addFavorites")
      .mockRejectedValue(new Error("Injected write failure"))
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 1" }),
      )
      const filter = screen.getByRole("searchbox", {
        name: "Filter favorites",
      })
      await user.type(filter, "missing")
      await user.click(
        screen.getByRole("button", { name: "Favorite “missing”" }),
      )

      expect(filter).toHaveValue("missing")
      expect(
        screen.getByRole("button", { name: "Favorite “missing”" }),
      ).toBeVisible()
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Local favorites could not be loaded.",
      )
    } finally {
      add.mockRestore()
      await modelListWorkbench.removeFavorite("one")
    }
  })

  it("keeps a failed ID correction open with the active favorite filter", async () => {
    await modelListWorkbench.saveFavorite({ id: "old", name: "Old" })
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(createModelListData())
    const correct = vi
      .spyOn(modelListWorkbench, "correctFavoriteId")
      .mockRejectedValue(new Error("Injected write failure"))
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 1" }),
      )
      const filter = screen.getByRole("searchbox", {
        name: "Filter favorites",
      })
      await user.type(filter, "Old")
      await user.click(screen.getByRole("button", { name: "Check or edit ID" }))
      const dialog = within(screen.getByRole("dialog"))
      const field = dialog.getByRole("textbox")
      await user.clear(field)
      await user.type(field, "new-id")
      await user.click(dialog.getByRole("button", { name: "Save" }))

      expect(filter).toHaveValue("Old")
      expect(field).toHaveValue("new-id")
      expect(dialog.getByRole("alert")).toHaveTextContent(
        "Could not save favorite",
      )
    } finally {
      correct.mockRestore()
      await modelListWorkbench.removeFavorite("old")
      await modelListWorkbench.removeFavorite("new-id")
    }
  })

  it.each(["save first", "selection first"])(
    "preserves filter and selection when a delayed ID correction resolves (%s)",
    async (order) => {
      await modelListWorkbench.saveFavorite({ id: "old", name: "Old" })
      await modelListWorkbench.saveFavorite({ id: "other", name: "Other" })
      const user = userEvent.setup()
      mockUseModelListData.mockReturnValue(createModelListData())
      const gate = deferred<void>()
      const original =
        modelListWorkbench.correctFavoriteId.bind(modelListWorkbench)
      const save = vi
        .spyOn(modelListWorkbench, "correctFavoriteId")
        .mockImplementation(async (...args) => {
          await gate.promise
          return original(...args)
        })
      try {
        render(<ModelList />)
        await user.click(
          await screen.findByRole("button", { name: "Favorite models 2" }),
        )
        await user.click(
          screen.getByRole("button", { name: "Check or edit ID" }),
        )
        const dialog = within(screen.getByRole("dialog"))
        const field = dialog.getByRole("textbox")
        await user.clear(field)
        await user.type(field, "new-id")
        await user.click(dialog.getByRole("button", { name: "Save" }))
        expect(save.mock.calls[0]?.slice(0, 2)).toEqual(["old", "new-id"])
        await user.click(
          dialog.getByRole("button", { name: /^(common:actions\.)?close$/i }),
        )
        const filter = screen.getByRole("searchbox", {
          name: "Filter favorites",
        })
        if (order === "selection first") {
          await user.type(filter, "Other")
          await user.click(screen.getByRole("button", { name: /Other/ }))
          await act(async () => gate.resolve())
        } else {
          await act(async () => gate.resolve())
          await user.type(filter, "Other")
          await user.click(screen.getByRole("button", { name: /Other/ }))
        }
        await waitFor(() =>
          expect(screen.getByRole("heading", { name: "Other" })).toBeVisible(),
        )
        expect(screen.queryByRole("heading", { name: "new-id" })).toBeNull()
        expect(filter).toHaveValue("Other")
        expect(
          (await modelListWorkbench.read()).favorites.map(({ id }) => id),
        ).toEqual(["new-id", "other"])
      } finally {
        save.mockRestore()
        await modelListWorkbench.removeFavorite("old")
        await modelListWorkbench.removeFavorite("new-id")
        await modelListWorkbench.removeFavorite("other")
      }
    },
  )
  it("reveals a manually added favorite even when a filter has no matches", async () => {
    await modelListWorkbench.saveFavorite({ id: "one", name: "First" })
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(createModelListData())
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 1" }),
      )
      const filter = screen.getByRole("searchbox", { name: "Filter favorites" })
      await user.type(filter, "missing")
      expect(screen.getByText("No favorite matches “missing”")).toBeVisible()
      expect(
        screen.getByRole("button", { name: "Find in catalog" }),
      ).toBeVisible()
      await user.click(
        screen.getByRole("button", { name: "Add model manually" }),
      )
      const dialog = within(screen.getByRole("dialog"))
      await user.type(dialog.getByLabelText("Model ID"), "another")
      await user.click(dialog.getByRole("button", { name: "Add to favorites" }))
      expect(
        await screen.findByRole("heading", { name: "another" }),
      ).toBeVisible()
      expect(filter).toHaveValue("")
    } finally {
      for (const id of ["one", "another"])
        await modelListWorkbench.removeFavorite(id)
    }
  })

  it("keeps a reopened manual favorite dialog intact when an earlier save resolves", async () => {
    await modelListWorkbench.saveFavorite({ id: "retained", name: "Retained" })
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(createModelListData())
    const gate = deferred<void>()
    const original = modelListWorkbench.addFavorites.bind(modelListWorkbench)
    const addFavorites = vi
      .spyOn(modelListWorkbench, "addFavorites")
      .mockImplementation(async (...args) => {
        await gate.promise
        return original(...args)
      })
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 1" }),
      )
      await user.click(screen.getByRole("button", { name: /Retained/ }))
      await user.click(
        screen.getByRole("button", { name: "Add model manually" }),
      )
      const firstDialog = within(screen.getByRole("dialog"))
      await user.type(firstDialog.getByLabelText("Model ID"), "earlier-session")
      await user.click(
        firstDialog.getByRole("button", { name: "Add to favorites" }),
      )
      await waitFor(() => expect(addFavorites).toHaveBeenCalledOnce())
      await user.click(
        firstDialog.getByRole("button", {
          name: /^(common:actions\.)?close$/i,
        }),
      )

      await user.click(
        screen.getByRole("button", { name: "Add model manually" }),
      )
      const reopenedDialog = within(screen.getByRole("dialog"))
      await user.type(
        reopenedDialog.getByLabelText("Model ID"),
        "current-session",
      )

      await act(async () => gate.resolve())

      expect(screen.getByRole("dialog")).toBeVisible()
      expect(reopenedDialog.getByLabelText("Model ID")).toHaveValue(
        "current-session",
      )
      await user.click(
        reopenedDialog.getByRole("button", {
          name: /^(common:actions\.)?close$/i,
        }),
      )
      expect(screen.getByRole("heading", { name: "Retained" })).toBeVisible()
      expect((await modelListWorkbench.read()).favorites).toEqual([
        { id: "retained", name: "Retained" },
        { id: "earlier-session", name: "earlier-session" },
      ])
    } finally {
      gate.resolve()
      addFavorites.mockRestore()
      await modelListWorkbench.removeFavorite("retained")
      await modelListWorkbench.removeFavorite("earlier-session")
      await modelListWorkbench.removeFavorite("current-session")
    }
  })

  it("previews pasted IDs and skips existing and repeated favorites without overwriting their names", async () => {
    const user = userEvent.setup()
    await modelListWorkbench.saveFavorite({ id: "saved", name: "Keep" })
    mockUseModelListData.mockReturnValue(createModelListData())
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 1" }),
      )
      await user.click(
        screen.getByRole("button", { name: "Add model manually" }),
      )
      const dialog = within(screen.getByRole("dialog"))
      await user.click(dialog.getByLabelText("Model ID"))
      await user.paste("saved, provider/a\nprovider/b，provider/a")
      expect(dialog.getByRole("status")).toHaveTextContent("2")
      await user.click(
        dialog.getByRole("button", { name: "Add to favorites (2)" }),
      )
      expect(
        await screen.findByRole("heading", { name: "provider/a" }),
      ).toBeVisible()
      expect((await modelListWorkbench.read()).favorites).toEqual([
        { id: "saved", name: "Keep" },
        { id: "provider/a", name: "provider/a" },
        { id: "provider/b", name: "provider/b" },
      ])
    } finally {
      for (const id of ["saved", "provider/a", "provider/b"])
        await modelListWorkbench.removeFavorite(id)
    }
  })

  it("suggests and selects loaded models once per ID and locates a selection by request ID", async () => {
    const user = userEvent.setup()
    const item = (model_name: string) =>
      withKnownGroupContexts({
        model: { model_name, display_name: "Alias " + model_name },
        resolvedVendor: { state: "resolved", label: "Example" },
        source: ACCOUNT_SOURCE,
        calculatedPrice: {},
      })
    const data = createModelListData()
    mockUseModelListData.mockReturnValue({
      ...data,
      favoriteModels: [item("alpha"), item("alpha"), item("beta")],
      favoriteRefreshModels: [item("alpha"), item("alpha"), item("beta")],
    })
    try {
      render(<ModelList />)
      await user.click(
        screen.getByRole("button", { name: "Favorite models 0" }),
      )
      await user.click(
        screen.getByRole("button", { name: "Add model manually" }),
      )
      const dialog = within(screen.getByRole("dialog"))
      await user.type(dialog.getByLabelText("Model ID"), "alp")
      await user.click(dialog.getByRole("button", { name: /alpha/ }))
      expect(dialog.getByLabelText("Model ID")).toHaveValue("alpha")
      await user.type(dialog.getByLabelText("Vendor"), "Example")
      await user.click(
        dialog.getByRole("tab", { name: "Choose from Model List" }),
      )
      await user.type(dialog.getByRole("searchbox"), "alpha")
      expect(dialog.getAllByRole("checkbox")).toHaveLength(1)
      await user.click(dialog.getByRole("checkbox", { name: /alpha/ }))
      await user.clear(dialog.getByRole("searchbox"))
      await user.click(dialog.getByRole("checkbox", { name: /beta/ }))
      await user.click(dialog.getByRole("checkbox", { name: /beta/ }))
      await user.click(dialog.getByRole("checkbox", { name: /beta/ }))
      await user.click(
        dialog.getByRole("button", { name: "Add to favorites (2)" }),
      )
      expect(
        await screen.findByRole("heading", { name: "Alias alpha" }),
      ).toBeVisible()
      await user.click(screen.getByRole("button", { name: /Alias beta/ }))
      await user.click(
        screen.getByRole("button", { name: "View in Model List" }),
      )
      expect(data.setSearchTerm).toHaveBeenCalledWith("beta")
      expect(data.setSelectedProvider).toHaveBeenCalledWith(
        MODEL_VENDOR_FILTER_VALUES.All,
      )
      await user.click(
        screen.getByRole("button", { name: "Favorite models 2" }),
      )
      expect(screen.getByRole("heading", { name: "Alias beta" })).toBeVisible()
    } finally {
      for (const id of ["alpha", "beta"])
        await modelListWorkbench.removeFavorite(id)
    }
  })

  it("renames a filtered favorite without changing its position or request ID", async () => {
    await modelListWorkbench.saveFavorite({ id: "one", name: "First" })
    await modelListWorkbench.saveFavorite({ id: "two", name: "Second" })
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(createModelListData())
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 2" }),
      )
      await user.type(
        screen.getByRole("searchbox", { name: "Filter favorites" }),
        "one",
      )
      expect(screen.queryByRole("button", { name: /Second/ })).toBeNull()
      expect(
        screen.getByRole("button", { name: "Remove from favorites" }),
      ).toBeEnabled()
      const edit = () =>
        screen.getByRole("button", { name: "Edit display name" })
      await user.click(edit())
      await user.type(screen.getByLabelText("Display name"), " draft{Escape}")
      expect(edit()).toHaveFocus()
      await user.click(edit())
      const field = screen.getByLabelText("Display name")
      await user.clear(field)
      await user.type(field, "Main{Enter}")
      expect(await screen.findByRole("heading", { name: "Main" })).toBeVisible()
      expect(edit()).toHaveFocus()
      await user.click(screen.getByRole("button", { name: "More" }))
      expect(
        screen.queryByRole("menuitem", { name: "Edit display name" }),
      ).toBeNull()
      expect(
        screen.getByRole("menuitem", { name: "Remove from favorites" }),
      ).toBeVisible()
      expect((await modelListWorkbench.read()).favorites).toEqual([
        { id: "one", name: "Main" },
        { id: "two", name: "Second" },
      ])
    } finally {
      for (const id of ["one", "two"])
        await modelListWorkbench.removeFavorite(id)
    }
  })

  it("preserves a newer favorite selection and filter after a delayed rename", async () => {
    await modelListWorkbench.saveFavorite({ id: "old", name: "Old" })
    await modelListWorkbench.saveFavorite({ id: "other", name: "Other" })
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(createModelListData())
    const gate = deferred<void>()
    const original = modelListWorkbench.renameFavorite.bind(modelListWorkbench)
    const rename = vi
      .spyOn(modelListWorkbench, "renameFavorite")
      .mockImplementation(async (...args) => {
        await gate.promise
        return original(...args)
      })
    try {
      render(<ModelList />)
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 2" }),
      )
      await user.click(
        screen.getByRole("button", { name: "Edit display name" }),
      )
      const field = screen.getByLabelText("Display name")
      await user.clear(field)
      await user.type(field, "Renamed")
      await user.click(screen.getByRole("button", { name: "Save" }))
      await waitFor(() => expect(rename).toHaveBeenCalledOnce())

      const filter = screen.getByRole("searchbox", { name: "Filter favorites" })
      await user.type(filter, "Other")
      await user.click(screen.getByRole("button", { name: /Other/ }))
      await act(async () => gate.resolve())

      expect(screen.getByRole("heading", { name: "Other" })).toBeVisible()
      expect(screen.queryByRole("heading", { name: "Renamed" })).toBeNull()
      expect(filter).toHaveValue("Other")
      expect((await modelListWorkbench.read()).favorites).toEqual([
        { id: "old", name: "Renamed" },
        { id: "other", name: "Other" },
      ])
    } finally {
      rename.mockRestore()
      await modelListWorkbench.removeFavorite("old")
      await modelListWorkbench.removeFavorite("other")
    }
  })

  it("explains that selecting a source does not filter the favorites list", async () => {
    const user = userEvent.setup()
    mockUseModelListData.mockReturnValue(createModelListData())
    render(<ModelList />)
    const title = within(screen.getByTestId(MODEL_LIST_TEST_IDS.titleActions))
    await user.hover(title.getByText("Model List"))
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      modelListResource.description,
    )
    await user.click(title.getByRole("button", { name: /Favorite models/ }))
    await user.hover(title.getByText("Model List"))
    await waitFor(() =>
      expect(screen.getByRole("tooltip")).toHaveTextContent(
        "does not filter your favorites",
      ),
    )
  })

  it("shows favorites saved by the existing model-list preferences in the workbench", async () => {
    const user = userEvent.setup()
    const storage = new Storage({ area: "local" })
    await storage.set(MODEL_LIST_PREFERENCES_STORAGE_KEY, {
      favoriteModelIds: ["gpt-4o"],
    })
    expect(await readFavoriteModelIds()).toEqual(["gpt-4o"])
    mockUseModelListData.mockReturnValue({
      ...createModelListData(),
      modelMetadata: [
        {
          id: "gpt-4o",
          name: "GPT-4o",
          provider_id: "openai",
        },
      ],
      selectedSource: null,
      selectedSourceValue: "",
      pricingData: null,
      filteredModels: [],
      hasModelData: false,
      shouldShowSourceSetupEmptyState: false,
      shouldShowSourceSelectionEmptyState: false,
    })

    try {
      const view = render(<ModelList />)
      const workbenchButton = screen.getByRole("button", {
        name: /Favorite models/,
      })
      await waitFor(() =>
        expect(workbenchButton).toHaveAccessibleName("Favorite models 1"),
      )
      await user.click(workbenchButton)
      expect(
        screen.getByRole("button", { name: "Favorite models 1" }),
      ).toBeVisible()
      expect(
        await screen.findByRole("heading", { name: "GPT-4o" }),
      ).toBeVisible()
      view.unmount()
    } finally {
      await storage.remove(MODEL_LIST_WORKBENCH_STORAGE_KEY)
      await storage.remove(MODEL_LIST_PREFERENCES_STORAGE_KEY)
    }
  })

  it("loads all accounts from a saved favorite without leaving the workbench", async () => {
    const user = userEvent.setup()
    await modelListWorkbench.saveFavorite({
      id: "gpt-4o",
      name: "GPT-4o",
      vendor: "OpenAI",
    })
    const fixture = createModelListData()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      selectedSource: null,
      selectedSourceValue: "",
      pricingData: null,
      filteredModels: [],
      hasModelData: false,
      shouldShowSourceSetupEmptyState: false,
      shouldShowSourceSelectionEmptyState: false,
    })

    render(<ModelList />)

    await user.click(screen.getByRole("button", { name: /Favorite models/ }))
    expect(await screen.findByRole("heading", { name: "GPT-4o" })).toBeVisible()
    const unavailableReason = within(screen.getByRole("note")).getByText(
      "No prices yet for this model.",
      { exact: true },
    )
    expect(
      screen.getAllByText("No prices yet for this model.", { exact: true }),
    ).toHaveLength(1)
    expect(screen.getByRole("button", { name: "Catalog" })).toBeVisible()
    const testModel = screen.getByRole("button", { name: "Test model" })
    expect(testModel).toBeDisabled()
    expect(testModel).toHaveAttribute("aria-describedby", unavailableReason.id)
    await user.click(screen.getByRole("button", { name: "More" }))
    await user.click(screen.getByRole("menuitem", { name: "View by source" }))
    await user.click(screen.getByRole("button", { name: "Load all accounts" }))
    expect(fixture.setSelectedSourceValue).toHaveBeenCalledWith(
      ALL_ACCOUNTS_SOURCE_VALUE,
    )
    expect(screen.getByRole("heading", { name: "GPT-4o" })).toBeVisible()

    await user.click(screen.getByRole("button", { name: "Catalog" }))
    expect(
      screen.queryByRole("heading", { name: "GPT-4o" }),
    ).not.toBeInTheDocument()
    await modelListWorkbench.removeFavorite("gpt-4o")
  })

  it.each(["runtime-key", "account"])(
    "retries the failed key switch while retaining the previous %s catalog",
    async (statusScope) => {
      const user = userEvent.setup()
      const fixture = createModelListData()
      const loadCatalog = vi.fn()
      const retryPrimary = vi.fn()
      mockUseModelListData.mockReturnValue({
        ...fixture,
        isFallbackCatalogActive: true,
        accountFallback: {
          isActive: true,
          isAvailable: true,
          statusScope,
          activeRuntimeKeyName: "first",
          retryPrimary,
          hasLoadedRuntimeKeys: true,
          runtimeKeys: ["first", "second"].map((id) => ({
            id,
            label: id,
            secret: "",
            modelAccess: {},
          })),
          selectedRuntimeKeyId: "first",
          failedRuntimeKeyId: "second",
          catalogLoadErrorMessage: "Offline",
          loadCatalog,
        },
      })
      await modelListWorkbench.saveFavorite({ id: "terra", name: "Terra" })
      const { unmount } = render(<ModelList />)
      try {
        await user.click(
          await screen.findByRole("button", { name: /Favorite models/ }),
        )
        const wb = within(
          screen.getByRole("region", { name: "Favorite models" }),
        )
        const account = statusScope === "account"
        if (account) {
          expect(await wb.findByRole("alert")).toHaveTextContent("first")
          expect(wb.getByRole("alert")).toHaveTextContent("second")
        }
        await user.click(
          await wb.findByRole("button", {
            name: account ? "Retry second" : "Retry",
          }),
        )
        expect(loadCatalog).toHaveBeenCalledWith("second")
        expect(retryPrimary).not.toHaveBeenCalled()
        if (account) {
          await user.click(
            wb.getByRole("button", { name: "Retry Account catalog" }),
          )
          expect(retryPrimary).toHaveBeenCalledOnce()
          expect(loadCatalog).toHaveBeenCalledOnce()
        }
        expect(fixture.loadPricingData).not.toHaveBeenCalled()
      } finally {
        unmount()
        await modelListWorkbench.removeFavorite("terra")
      }
    },
  )

  it("discloses the public catalog and retries the selected personalized source in favorites", async () => {
    const user = userEvent.setup()
    const fixture = createModelListData()
    const retry = vi.fn()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      retryAfterLogin: retry,
      personalizedCatalogFallback: {
        failureCategory: "permission",
        retry: vi.fn(),
      },
    })
    await modelListWorkbench.saveFavorite({ id: "terra", name: "Terra" })
    const { unmount } = render(<ModelList />)
    try {
      await user.click(
        await screen.findByRole("button", { name: /Favorite models/ }),
      )
      const wb = within(screen.getByRole("region", { name: "Favorite models" }))
      const alert = await wb.findByRole("alert")
      expect(alert).toHaveTextContent("Using the provider-wide catalog")
      expect(alert).toHaveTextContent(
        testI18n.t("modelList:personalizedCatalogFallback.failures.permission"),
      )
      await user.click(
        wb.getByRole("button", { name: "Retry personalized catalog" }),
      )
      expect(retry).toHaveBeenCalledOnce()
      expect(fixture.loadPricingData).not.toHaveBeenCalled()
    } finally {
      unmount()
      await modelListWorkbench.removeFavorite("terra")
    }
  })

  it.each([0, 2])(
    "offers an actionable key-only catalog with %i available keys",
    async (count) => {
      const user = userEvent.setup()
      const fixture = createModelListData()
      const loadRuntimeKeys = vi.fn()
      const loadCatalog = vi.fn()
      mockUseModelListData.mockReturnValue({
        ...fixture,
        pricingData: null,
        totalModels: 0,
        accountFallback: {
          isAvailable: true,
          statusScope: "runtime-key",
          hasLoadedRuntimeKeys: true,
          runtimeKeys: [{ id: "first" }, { id: "second" }].slice(0, count),
          loadRuntimeKeys,
          loadCatalog,
        },
      })
      await modelListWorkbench.saveFavorite({ id: "terra", name: "Terra" })
      const { unmount } = render(<ModelList />)
      try {
        await user.click(
          await screen.findByRole("button", { name: /Favorite models/ }),
        )
        const wb = within(
          screen.getByRole("region", { name: "Favorite models" }),
        )
        if (count) {
          expect(await wb.findByRole("alert")).toHaveTextContent("Choose a key")
          await user.click(wb.getByRole("button", { name: "Catalog" }))
          expect(screen.getByTestId("status-indicator")).toHaveAttribute(
            "data-has-account-fallback",
            "true",
          )
          expect(loadRuntimeKeys).not.toHaveBeenCalled()
        } else {
          expect(await wb.findByRole("alert")).toHaveTextContent(
            "No available keys",
          )
          await user.click(wb.getByRole("button", { name: "Retry" }))
          expect(loadRuntimeKeys).toHaveBeenCalledOnce()
        }
        expect(loadCatalog).not.toHaveBeenCalled()
        expect(fixture.loadPricingData).not.toHaveBeenCalled()
      } finally {
        unmount()
        await modelListWorkbench.removeFavorite("terra")
      }
    },
  )

  it("retries only the failed account when the other catalog is empty in favorites", async () => {
    const user = userEvent.setup()
    const fixture = createModelListData()
    const missing = { ...ACCOUNT, id: "missing", name: "Northstar" }
    const retryFailedAccounts = vi.fn()
    mockUseModelListData.mockReturnValue({
      ...fixture,
      accounts: [ACCOUNT, missing],
      selectedSource: {
        kind: MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
        value: ALL_ACCOUNTS_SOURCE_VALUE,
        capabilities: { ...CAPABILITIES, supportsAccountSummary: true },
      },
      selectedSourceValue: ALL_ACCOUNTS_SOURCE_VALUE,
      currentAccount: undefined,
      totalModels: 0,
      pricingData: null,
      pricingContexts: [
        { account: ACCOUNT, pricing: { ...fixture.pricingData, data: [] } },
      ],
      loadErrorMessage: "Catalog unavailable",
      accountQueryStates: [
        { account: ACCOUNT, hasData: true, isLoading: false, hasError: false },
        {
          account: missing,
          hasData: false,
          isLoading: false,
          hasError: true,
          errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
        },
      ],
      retryFailedAccounts,
    })
    await modelListWorkbench.saveFavorite({ id: "terra", name: "Terra" })
    const { unmount } = render(<ModelList />)
    try {
      await user.click(
        await screen.findByRole("button", { name: "Favorite models 1" }),
      )
      const wb = within(screen.getByRole("region", { name: "Favorite models" }))
      expect(await wb.findByRole("alert")).toHaveTextContent(
        "Incomplete model catalog · Northstar",
      )
      await user.click(wb.getByRole("button", { name: "Retry" }))
      expect(retryFailedAccounts).toHaveBeenCalledOnce()
      expect(fixture.loadPricingData).not.toHaveBeenCalled()
    } finally {
      unmount()
      await modelListWorkbench.removeFavorite("terra")
    }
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
    await user.click(screen.getByRole("button", { name: /Account catalog/ }))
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
