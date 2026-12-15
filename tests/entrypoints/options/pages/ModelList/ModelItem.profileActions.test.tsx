import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import {
  createAccountSource,
  createProfileSource,
  deriveModelListSourceCapabilities,
  toCatalogOnlyCapabilities,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  MODEL_GROUP_ACCESS_STATES,
  type ActiveModelGroupContext,
  type ModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
import ModelItem from "~/features/ModelList/presentation/ModelItem"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import {
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import { CALCULATED_PRICE_KINDS } from "~/services/modelPricing/pricingConstants"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import {
  createProfileModelVerificationHistoryTarget,
  createVerificationHistorySummary,
} from "~/services/verification/verificationResultHistory"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { buildCompleteTodayStatsAvailability } from "~~/tests/test-utils/accountTodayStats"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { buildAIHubMixModelListSource } from "~~/tests/test-utils/modelListSource"
import { render, screen } from "~~/tests/test-utils/render"

const mockCreateTab = vi.hoisted(() => vi.fn())

const NOT_APPLICABLE_GROUP_CONTEXT: ModelGroupContext = {
  accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
  supportedGroups: [],
  usableGroups: [],
  priceableGroups: [],
}

const EMPTY_ACTIVE_GROUP_CONTEXT: ActiveModelGroupContext = {
  activeUsableGroups: [],
  activePriceableGroups: [],
  actionGroups: [],
}

vi.mock("~/utils/browser/tabs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/tabs")>()

  return { ...actual, createTab: mockCreateTab }
})

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/UserPreferencesContext")>()

  return {
    ...actual,
    UserPreferencesProvider: ({ children }: { children: ReactNode }) =>
      children,
    useUserPreferencesContext: () => ({
      themeMode: "light",
      updateThemeMode: vi.fn().mockResolvedValue(undefined),
    }),
  }
})

describe("ModelItem profile actions", () => {
  beforeEach(() => {
    mockCreateTab.mockReset()
  })

  it("exposes credential-based API and CLI verification for profile-backed rows", async () => {
    const user = userEvent.setup()
    const onVerifyModel = vi.fn()
    const onVerifyCliSupport = vi.fn()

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
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{}}
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={profileSource}
        onVerifyModel={onVerifyModel}
        onVerifyCliSupport={onVerifyCliSupport}
      />,
    )

    expect(
      await screen.findByRole("button", {
        name: "modelList:actions.verifyApi",
      }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "modelList:actions.keyForModel",
      }),
    ).not.toBeInTheDocument()
    expect(
      await screen.findByRole("button", {
        name: "modelList:actions.verifyCliSupport",
      }),
    ).toBeInTheDocument()
    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).not.toBeInTheDocument()

    await user.click(
      await screen.findByRole("button", {
        name: "modelList:actions.verifyApi",
      }),
    )

    expect(onVerifyModel).toHaveBeenCalledWith(
      profileSource,
      "gpt-4o-mini",
      undefined,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "modelList:actions.verifyCliSupport",
      }),
    )

    expect(onVerifyCliSupport).toHaveBeenCalledWith(
      profileSource,
      "gpt-4o-mini",
      undefined,
    )
  })

  it("passes supported_endpoint_types to onVerifyModel when present", async () => {
    const user = userEvent.setup()
    const onVerifyModel = vi.fn()

    const profileSource = createProfileSource({
      id: "profile-endpoint-types",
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
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "custom-embed-model",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [":embedContent"],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{}}
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={profileSource}
        onVerifyModel={onVerifyModel}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "modelList:actions.verifyApi",
      }),
    )

    expect(onVerifyModel).toHaveBeenCalledWith(
      profileSource,
      "custom-embed-model",
      undefined,
      [":embedContent"],
    )
  })

  it("shows persisted verification status for a profile-backed row", async () => {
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

    const target = createProfileModelVerificationHistoryTarget(
      "profile-1",
      "gpt-4o-mini",
    )
    if (!target) {
      throw new Error("Expected history target")
    }

    const verificationSummary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      results: [
        {
          id: "models",
          status: "pass",
          latencyMs: 12,
          summary: "Stored model history",
        },
      ],
    })

    if (!verificationSummary) {
      throw new Error("Expected verification summary")
    }

    render(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{}}
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={profileSource}
        verificationSummary={verificationSummary}
        onVerifyModel={() => {}}
        onVerifyCliSupport={() => {}}
      />,
    )

    expect(
      await screen.findByText(
        "aiApiVerification:verifyDialog.history.lastVerified",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText("aiApiVerification:verifyDialog.status.pass"),
    ).toBeInTheDocument()
  })

  it("avoids rendering duplicate unverified helper copy for rows without verification history", async () => {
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
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{}}
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={profileSource}
        onVerifyModel={() => {}}
        onVerifyCliSupport={() => {}}
      />,
    )

    expect(
      await screen.findByText(
        "aiApiVerification:verifyDialog.status.unverified",
      ),
    ).toBeInTheDocument()
  })

  it("falls back to the raw profile baseUrl when the URL is malformed", async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })

    const profileSource = createProfileSource({
      id: "profile-legacy",
      name: "Legacy Key",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "not-a-valid-url",
      apiKey: "sk-secret",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 2,
    })

    render(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{}}
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={profileSource}
      />,
    )

    const profileBadge = await screen.findByText(
      "modelList:sourceLabels.profileBadge",
    )
    expect(profileBadge).toBeInTheDocument()

    await user.hover(profileBadge)

    expect(
      await screen.findByRole("button", {
        name: "modelList:actions.copySiteUrl",
      }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "modelList:actions.openSite",
      }),
    ).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "modelList:actions.copySiteUrl",
      }),
    )

    expect(writeText).toHaveBeenCalledWith("not-a-valid-url")
    expect(mockCreateTab).not.toHaveBeenCalled()
  })

  it("shows the owning account name as the source badge for account-backed rows", async () => {
    const accountSource = createAccountSource({
      id: "account-1",
      name: "Example Account",
      username: "tester",
      balance: { USD: 0, CNY: 0 },
      todayConsumption: { USD: 0, CNY: 0 },
      todayIncome: { USD: 0, CNY: 0 },
      todayTokens: { upload: 0, download: 0 },
      todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      health: { status: SiteHealthStatus.Healthy },
      siteType: "new-api",
      baseUrl: "https://example.com",
      token: "token",
      userId: "1",
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
    })

    render(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{ default: 1 }}
        effectiveGroup="default"
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={accountSource}
      />,
    )

    const sourceBadge = await screen.findByText("Example Account")
    expect(sourceBadge).toBeInTheDocument()
    expect(sourceBadge.closest("[data-slot]")).toHaveAttribute(
      "title",
      "https://example.com",
    )
    expect(
      screen.getByRole("button", { name: "Example Account" }),
    ).toHaveAttribute("aria-haspopup", "dialog")
  })

  it("shows the compact source capsule and toolbar for selected single-account rows", async () => {
    const user = userEvent.setup()
    const accountSource = createAccountSource({
      id: "account-1",
      name: "Example Account",
      username: "tester",
      balance: { USD: 0, CNY: 0 },
      todayConsumption: { USD: 0, CNY: 0 },
      todayIncome: { USD: 0, CNY: 0 },
      todayTokens: { upload: 0, download: 0 },
      todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      health: { status: SiteHealthStatus.Healthy },
      siteType: "new-api",
      baseUrl: "https://example.com",
      token: "token",
      userId: "1",
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
    })

    render(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{ default: 1 }}
        effectiveGroup="default"
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={accountSource}
      />,
    )

    const sourceBadge = await screen.findByText("Example Account")
    expect(sourceBadge).toBeInTheDocument()

    await user.hover(sourceBadge)
    expect(
      await screen.findByRole("button", {
        name: "modelList:actions.copySiteUrl",
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "modelList:actions.openSite" }),
    ).toBeInTheDocument()
  })

  it("lets callers reuse the source badge as an account-filter shortcut", async () => {
    const user = userEvent.setup()
    const onFilterAccount = vi.fn()

    const accountSource = createAccountSource({
      id: "account-1",
      name: "Example Account",
      username: "tester",
      balance: { USD: 0, CNY: 0 },
      todayConsumption: { USD: 0, CNY: 0 },
      todayIncome: { USD: 0, CNY: 0 },
      todayTokens: { upload: 0, download: 0 },
      todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      health: { status: SiteHealthStatus.Healthy },
      siteType: "new-api",
      baseUrl: "https://example.com",
      token: "token",
      userId: "1",
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
    })

    const { rerender } = render(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{ default: 1 }}
        effectiveGroup="default"
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={accountSource}
        onFilterAccount={onFilterAccount}
      />,
    )

    const sourceBadgeButton = (
      await screen.findByText("Example Account")
    ).closest("button")
    expect(sourceBadgeButton).not.toBeNull()
    expect(sourceBadgeButton).toHaveAttribute("title", "https://example.com")
    expect(sourceBadgeButton).toHaveAttribute("aria-pressed", "false")
    expect(
      screen.queryByRole("button", { name: "modelList:actions.copySiteUrl" }),
    ).not.toBeInTheDocument()

    await user.hover(sourceBadgeButton!)
    expect(
      await screen.findByRole("button", {
        name: "modelList:actions.copySiteUrl",
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "modelList:actions.openSite" }),
    ).toBeInTheDocument()

    await user.click(sourceBadgeButton!)

    expect(onFilterAccount).toHaveBeenCalledWith(accountSource.account.id)

    rerender(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{ default: 1 }}
        effectiveGroup="default"
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={accountSource}
        isAccountFilterActive={true}
        onFilterAccount={onFilterAccount}
      />,
    )

    expect(
      screen.getByText("Example Account").closest("button"),
    ).toHaveAttribute("aria-pressed", "true")
  })

  it("uses a divider-separated popover toolbar and direct clear chip on touch devices", async () => {
    const user = userEvent.setup()
    const onFilterAccount = vi.fn()
    const previousMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("hover: none") || query.includes("coarse"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))

    try {
      const accountSource = createAccountSource({
        id: "account-1",
        name: "Example Account",
        username: "tester",
        balance: { USD: 0, CNY: 0 },
        todayConsumption: { USD: 0, CNY: 0 },
        todayIncome: { USD: 0, CNY: 0 },
        todayTokens: { upload: 0, download: 0 },
        todayStatsAvailability: buildCompleteTodayStatsAvailability(),
        health: { status: SiteHealthStatus.Healthy },
        siteType: "new-api",
        baseUrl: "https://example.com",
        token: "token",
        userId: "1",
        authType: AuthTypeEnum.AccessToken,
        checkIn: buildCheckInConfig(),
      })

      const { rerender } = render(
        <ModelItem
          resolvedVendor={{ state: "unknown" }}
          model={{
            model_name: "gpt-4o-mini",
            quota_type: 0,
            model_ratio: 0,
            model_price: 0,
            completion_ratio: 1,
            enable_groups: ["default"],
            supported_endpoint_types: [],
          }}
          calculatedPrice={{
            kind: CALCULATED_PRICE_KINDS.TOKEN,
            usdPerMillionTokens: { input: 0, output: 0 },
          }}
          exchangeRate={1}
          priceDisplay={{ target: CURRENCIES.USD }}
          showEndpointTypes={true}
          groupRatios={{ default: 1 }}
          effectiveGroup="default"
          groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
          activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
          source={accountSource}
          onFilterAccount={onFilterAccount}
        />,
      )

      const trigger = (await screen.findByText("Example Account")).closest(
        "button",
      )
      expect(trigger).not.toBeNull()
      expect(
        screen.queryByRole("button", { name: "modelList:actions.copySiteUrl" }),
      ).not.toBeInTheDocument()

      await user.click(trigger!)

      expect(await screen.findByText("https://example.com")).toBeInTheDocument()
      expect(
        screen.getByRole("button", { name: "modelList:actions.copySiteUrl" }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole("button", { name: "modelList:actions.openSite" }),
      ).toBeInTheDocument()

      const filterButtons = screen.getAllByRole("button", {
        name: "Example Account",
      })
      await user.click(filterButtons[filterButtons.length - 1]!)
      expect(onFilterAccount).toHaveBeenCalledWith(accountSource.account.id)

      rerender(
        <ModelItem
          resolvedVendor={{ state: "unknown" }}
          model={{
            model_name: "gpt-4o-mini",
            quota_type: 0,
            model_ratio: 0,
            model_price: 0,
            completion_ratio: 1,
            enable_groups: ["default"],
            supported_endpoint_types: [],
          }}
          calculatedPrice={{
            kind: CALCULATED_PRICE_KINDS.TOKEN,
            usdPerMillionTokens: { input: 0, output: 0 },
          }}
          exchangeRate={1}
          priceDisplay={{ target: CURRENCIES.USD }}
          showEndpointTypes={true}
          groupRatios={{ default: 1 }}
          effectiveGroup="default"
          groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
          activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
          source={accountSource}
          isAccountFilterActive={true}
          onFilterAccount={onFilterAccount}
        />,
      )

      const clearButton = screen.getByRole("button", {
        name: "common:actions.clear",
      })
      await user.click(clearButton)
      expect(onFilterAccount).toHaveBeenCalledTimes(2)
    } finally {
      window.matchMedia = previousMatchMedia
    }
  })

  it("renders account-key fallback rows as catalog-only cards", async () => {
    const accountSource = createAccountSource({
      id: "account-1",
      name: "Example Account",
      username: "tester",
      balance: { USD: 0, CNY: 0 },
      todayConsumption: { USD: 0, CNY: 0 },
      todayIncome: { USD: 0, CNY: 0 },
      todayTokens: { upload: 0, download: 0 },
      todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      health: { status: SiteHealthStatus.Healthy },
      siteType: "new-api",
      baseUrl: "https://example.com",
      token: "token",
      userId: "1",
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
    })

    render(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "claude-haiku-4-5-20251001",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{ default: 1 }}
        effectiveGroup="default"
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={accountSource}
        displayCapabilities={toCatalogOnlyCapabilities(
          accountSource.capabilities,
        )}
        onVerifyModel={() => {}}
        onVerifyCliSupport={() => {}}
        onOpenModelKeyDialog={() => {}}
      />,
    )

    expect(
      await screen.findByRole("button", {
        name: "modelList:actions.keyForModel",
      }),
    ).toBeInTheDocument()
    expect(screen.queryByText("ui:tokenBased")).not.toBeInTheDocument()
    expect(screen.queryByText("modelList:ratio")).not.toBeInTheDocument()
    expect(screen.queryByText("modelList:unavailable")).not.toBeInTheDocument()
    expect(
      screen.queryByText(/modelList:(currentUsableGroups|siteSupportedGroups)/),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).not.toBeInTheDocument()
  })

  it("keeps model-list-only rows visually available while showing unavailable pricing copy", async () => {
    const accountSource = createAccountSource({
      id: "account-model-list-only",
      name: "Example Account",
      username: "tester",
      balance: { USD: 0, CNY: 0 },
      todayConsumption: { USD: 0, CNY: 0 },
      todayIncome: { USD: 0, CNY: 0 },
      todayTokens: { upload: 0, download: 0 },
      todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      health: { status: SiteHealthStatus.Healthy },
      siteType: "new-api",
      baseUrl: "https://example.com",
      token: "token",
      userId: "1",
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
    })

    render(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "example-runtime-model",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 0,
          enable_groups: [],
          supported_endpoint_types: [],
          price_metadata: {
            source: MODEL_PRICE_SOURCE_KINDS.NONE,
            precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
            unavailable_reason: MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
          },
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          billingMode: "token",
          reason: MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{ default: 1 }}
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={accountSource}
      />,
    )

    expect(
      await screen.findByText(
        "modelList:unavailablePriceReasons.modelListOnly",
      ),
    ).toBeInTheDocument()

    expect(screen.queryByText("modelList:available")).not.toBeInTheDocument()
    expect(screen.queryByText("modelList:unavailable")).not.toBeInTheDocument()
    expect(
      screen.queryByText(/modelList:clickSwitchGroup/),
    ).not.toBeInTheDocument()

    expect(
      screen.getByRole("heading", { name: "example-runtime-model" }),
    ).toHaveClass("text-foreground")
    expect(
      screen.getByRole("heading", { name: "example-runtime-model" }),
    ).not.toHaveClass("text-muted-foreground")
  })

  it("hides the model-key action for account catalog fallback rows without token compatibility", async () => {
    const accountSource = createAccountSource({
      id: "account-1",
      name: "Example Account",
      username: "tester",
      balance: { USD: 0, CNY: 0 },
      todayConsumption: { USD: 0, CNY: 0 },
      todayIncome: { USD: 0, CNY: 0 },
      todayTokens: { upload: 0, download: 0 },
      todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      health: { status: SiteHealthStatus.Healthy },
      siteType: "AIHubMix",
      baseUrl: "https://aihubmix.com",
      token: "token",
      userId: "1",
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
    })
    const catalogFallbackSource = {
      ...accountSource,
      capabilities: deriveModelListSourceCapabilities({
        capabilities: accountSource.capabilities,
        modelListSource: buildAIHubMixModelListSource("catalog-fallback"),
      }),
    }

    render(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 0, output: 0 },
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showEndpointTypes={true}
        groupRatios={{ default: 1 }}
        effectiveGroup="default"
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        source={catalogFallbackSource}
        displayCapabilities={catalogFallbackSource.capabilities}
        onVerifyModel={() => {}}
        onVerifyCliSupport={() => {}}
        onOpenModelKeyDialog={() => {}}
      />,
    )

    expect(
      screen.queryByRole("button", {
        name: "modelList:actions.keyForModel",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "modelList:actions.verifyApi",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "modelList:actions.verifyCliSupport",
      }),
    ).not.toBeInTheDocument()
  })

  it("shows a lowest-price badge when the row is marked as the cheapest option", async () => {
    const accountSource = createAccountSource({
      id: "account-lowest",
      name: "Cheapest Account",
      username: "tester",
      balance: { USD: 10, CNY: 70 },
      todayConsumption: { USD: 0, CNY: 0 },
      todayIncome: { USD: 0, CNY: 0 },
      todayTokens: { upload: 0, download: 0 },
      todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      health: { status: SiteHealthStatus.Healthy },
      siteType: "new-api",
      baseUrl: "https://example.com",
      token: "token",
      userId: "1",
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
    })

    render(
      <ModelItem
        resolvedVendor={{ state: "unknown" }}
        model={{
          model_name: "gpt-4o-mini",
          quota_type: 0,
          model_ratio: 1,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["default"],
          supported_endpoint_types: [],
        }}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.TOKEN,
          usdPerMillionTokens: { input: 2, output: 2 },
        }}
        exchangeRate={7}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showEndpointTypes={true}
        groupRatios={{ default: 1 }}
        effectiveGroup="default"
        groupContext={NOT_APPLICABLE_GROUP_CONTEXT}
        activeGroupContext={EMPTY_ACTIVE_GROUP_CONTEXT}
        showsOptimalGroup={true}
        source={accountSource}
        isLowestPrice={true}
      />,
    )

    expect(
      await screen.findByText("modelList:optimalGroup"),
    ).toBeInTheDocument()
    expect(screen.getByText("modelList:optimalGroup")).toHaveAttribute(
      "title",
      "modelList:optimalGroupLowestPriceWithinBillingMode",
    )
    expect(screen.queryByText("modelList:lowestPrice")).toBeNull()
  })
})
