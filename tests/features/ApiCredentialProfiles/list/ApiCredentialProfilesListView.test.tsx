import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import ApiCredentialProfiles from "~/features/ApiCredentialProfiles/ApiCredentialProfiles"
import { API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY } from "~/features/ApiCredentialProfiles/contracts"
import { ApiCredentialProfilesListView } from "~/features/ApiCredentialProfiles/list/ApiCredentialProfilesListView"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import { MEASUREMENT_UNIT_KINDS } from "~/services/amounts/financialConstants"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { act, fireEvent, render, screen } from "~~/tests/test-utils/render"

vi.mock("~/contexts/FeatureGuidanceContext", () => ({
  useFeatureGuidanceContext: () => ({
    state: {
      schemaVersion: 1,
      productTour: {},
      gatewayGuidance: { onboardingStartedAt: 1, dismissedAtBySurface: {} },
    },
    dismissGatewayGuidanceSurface: vi.fn(),
  }),
}))

const {
  openKeysPageMock,
  trackProductAnalyticsActionCompletedMock,
  useApiCredentialProfilesControllerMock,
} = vi.hoisted(() => ({
  openKeysPageMock: vi.fn(),
  trackProductAnalyticsActionCompletedMock: vi.fn(),
  useApiCredentialProfilesControllerMock: vi.fn(),
}))

vi.mock("~/utils/navigation", () => ({
  openKeysPage: (...args: unknown[]) => openKeysPageMock(...args),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  trackProductAnalyticsActionCompleted: (...args: any[]) =>
    trackProductAnalyticsActionCompletedMock(...args),
}))

vi.mock("~/hooks/useMediaQuery", () => ({
  useIsDesktop: () => true,
  useIsSmallScreen: () => false,
}))

vi.mock(
  "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfilesController",
  () => ({
    useApiCredentialProfilesController: () =>
      useApiCredentialProfilesControllerMock(),
  }),
)

vi.mock(
  "~/features/ApiCredentialProfiles/components/ApiCredentialProfilesSponsorRecommendationsSection",
  () => ({
    ApiCredentialProfilesSponsorRecommendationsSection: () => (
      <div data-testid="api-credential-profiles-sponsor-recommendations" />
    ),
  }),
)

vi.mock("~/components/PageHeader", () => ({
  PageHeader: ({ actions, description, title }: any) => (
    <header>
      <h1>{title}</h1>
      {description ? <div>{description}</div> : null}
      {actions}
    </header>
  ),
}))

vi.mock("~/components/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/ui")>()),
  Badge: ({ children, size: _size, variant: _variant, ...props }: any) => (
    <span {...props}>{children}</span>
  ),
  Button: ({
    analyticsAction,
    children,
    leftIcon: _leftIcon,
    rightIcon: _rightIcon,
    ...props
  }: any) => (
    <button
      type="button"
      data-analytics-action={
        analyticsAction
          ? `${analyticsAction.featureId}:${analyticsAction.actionId}:${analyticsAction.surfaceId}:${analyticsAction.entrypoint}`
          : undefined
      }
      {...props}
    >
      {children}
    </button>
  ),
  IconButton: ({
    analyticsAction: _analyticsAction,
    children,
    icon: _icon,
    label,
    ...props
  }: any) => (
    <button type="button" aria-label={label} {...props}>
      {children ?? label}
    </button>
  ),
  Card: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  Input: ({
    clearButtonLabel,
    leftIcon: _leftIcon,
    onClear,
    rightIcon: _rightIcon,
    value,
    ...props
  }: any) => (
    <div>
      <input value={value} {...props} />
      {value && onClear ? (
        <button type="button" aria-label={clearButtonLabel} onClick={onClear} />
      ) : null}
    </div>
  ),
  SearchableSelect: ({ value, onChange }: any) => (
    <select
      aria-label="api-type-filter"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
  TagFilter: ({ options, onChange }: any) => (
    <div data-testid="tag-filter">
      {options.map((option: any) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange([option.value])}
        >
          {option.label}
        </button>
      ))}
    </div>
  ),
  EmptyState: ({ title, description, action }: any) => (
    <div>
      <div>{title}</div>
      <div>{description}</div>
      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          data-analytics-action={
            action.analyticsAction
              ? `${action.analyticsAction.featureId}:${action.analyticsAction.actionId}:${action.analyticsAction.surfaceId}:${action.analyticsAction.entrypoint}`
              : undefined
          }
        >
          {action.label}
        </button>
      ) : null}
    </div>
  ),
  Notice: ({ description, icon, tone }: any) => (
    <div role="status" data-tone={tone}>
      {icon ? <span data-testid="notice-icon">{icon}</span> : null}
      <div>{description}</div>
    </div>
  ),
  NoticeActionButton: ({ children, ...props }: any) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Spinner: () => <div data-testid="spinner" />,
}))

vi.mock(
  "~/features/ApiCredentialProfiles/workspace/ApiCredentialProfilesDialogs",
  () => ({
    ApiCredentialProfilesDialogs: () => <div data-testid="dialogs" />,
  }),
)

vi.mock(
  "~/features/ApiCredentialProfiles/list/ApiCredentialProfilesList",
  () => ({
    ApiCredentialProfilesList: ({
      profiles,
      targetProfile,
      associatedKeyStateByProfileId,
      onOpenAssociatedKey,
    }: any) => (
      <div
        data-testid="profiles-list"
        data-target-profile-id={targetProfile?.profileId}
        data-target-request={targetProfile?.request}
      >
        {profiles.map((profile: any) => (
          <div key={profile.id}>
            {profile.name}
            {associatedKeyStateByProfileId?.[profile.id]?.status ===
            "linked" ? (
              <button
                type="button"
                onClick={() =>
                  onOpenAssociatedKey(
                    associatedKeyStateByProfileId[profile.id].items[0]
                      .associationId,
                  )
                }
              >
                Open {profile.name} key
              </button>
            ) : null}
          </div>
        ))}
      </div>
    ),
  }),
)

describe("ApiCredentialProfilesListView", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    openKeysPageMock.mockReset()
    trackProductAnalyticsActionCompletedMock.mockReset()
    useApiCredentialProfilesControllerMock.mockReset()
  })

  it("renders the API credential source-path guidance on the page", async () => {
    useApiCredentialProfilesControllerMock.mockReturnValue({
      profiles: [],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    })

    render(<ApiCredentialProfiles />)

    expect(
      await screen.findByText(
        "apiCredentialProfiles:unifiedApiGuidance.description.needs_sources",
      ),
    ).toBeVisible()
    expect(
      screen.getByText("apiCredentialProfiles:unifiedApiGuidance.boundaryNote"),
    ).toBeVisible()
  })

  it("declares options empty-state add action analytics metadata", async () => {
    const controller = {
      profiles: [],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    expect(
      await screen.findByRole("button", {
        name: "apiCredentialProfiles:actions.add",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      [
        PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
        PRODUCT_ANALYTICS_ACTION_IDS.OpenCreateApiCredentialProfileDialog,
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesEmptyState,
        PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      ].join(":"),
    )
    const importHint = screen.getByRole("status")
    expect(importHint).toHaveAttribute("data-tone", "neutral")
    expect(importHint).toHaveTextContent(
      "apiCredentialProfiles:empty.keyManagementImportHint",
    )
    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:empty.keyManagementLink",
      }),
    ).toBeInTheDocument()
    expect(
      screen.queryByPlaceholderText(
        "apiCredentialProfiles:controls.searchPlaceholder",
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText(
        "apiCredentialProfiles:controls.apiTypePlaceholder",
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("apiCredentialProfiles:filter.tagsAllLabel"),
    ).not.toBeInTheDocument()
  })

  it("opens Key Management from the empty-state import hint", async () => {
    const user = userEvent.setup()
    const controller = {
      profiles: [],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    await user.click(
      await screen.findByRole("button", {
        name: "apiCredentialProfiles:empty.keyManagementLink",
      }),
    )

    expect(openKeysPageMock).toHaveBeenCalledTimes(1)
  })

  it("hides key management import hint when showKeyManagementImportHint is false", async () => {
    const controller = {
      profiles: [],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(
      <ApiCredentialProfilesListView
        controller={controller}
        showKeyManagementImportHint={false}
      />,
    )

    expect(
      screen.queryByText("apiCredentialProfiles:empty.keyManagementImportHint"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "apiCredentialProfiles:empty.keyManagementLink",
      }),
    ).not.toBeInTheDocument()
  })

  it("declares popup empty-state add action analytics metadata", async () => {
    const controller = {
      profiles: [],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(
      <ApiCredentialProfilesListView controller={controller} variant="popup" />,
    )

    expect(
      await screen.findByRole("button", {
        name: "apiCredentialProfiles:actions.add",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      [
        PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
        PRODUCT_ANALYTICS_ACTION_IDS.OpenCreateApiCredentialProfileDialog,
        PRODUCT_ANALYTICS_SURFACE_IDS.PopupApiCredentialProfilesEmptyState,
        PRODUCT_ANALYTICS_ENTRYPOINTS.Popup,
      ].join(":"),
    )
  })

  it("keeps the current profile list visible while reloading", async () => {
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "Existing Profile",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-test",
          tagIds: [],
          notes: "",
        },
      ],
      isLoading: true,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    expect(await screen.findByText("Existing Profile")).toBeInTheDocument()
    expect(screen.getByText("common:status.refreshing")).toBeInTheDocument()
    expect(screen.queryByText("common:status.loading")).not.toBeInTheDocument()
  })

  it("clears the profile search from the shared input clear button", async () => {
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "OpenAI Profile",
          apiType: "openai",
          baseUrl: "https://openai.example.com",
          apiKey: "sk-test",
          tagIds: [],
          notes: "",
        },
        {
          id: "profile-2",
          name: "Anthropic Profile",
          apiType: "anthropic",
          baseUrl: "https://anthropic.example.com",
          apiKey: "sk-test",
          tagIds: [],
          notes: "",
        },
      ],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    fireEvent.change(
      await screen.findByPlaceholderText(
        "apiCredentialProfiles:controls.searchPlaceholder",
      ),
      { target: { value: "openai" } },
    )

    expect(screen.getByText("OpenAI Profile")).toBeInTheDocument()
    expect(screen.queryByText("Anthropic Profile")).not.toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.clear" }),
    )

    expect(screen.getByText("OpenAI Profile")).toBeInTheDocument()
    expect(screen.getByText("Anthropic Profile")).toBeInTheDocument()
  })

  it("clears every list filter before locating a target profile", async () => {
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "First Profile",
          apiType: "openai",
          baseUrl: "https://first.example.invalid",
          apiKey: "sk-first",
          tagIds: ["team-1"],
          notes: "",
        },
        {
          id: "profile-2",
          name: "Target Profile",
          apiType: "anthropic",
          baseUrl: "https://target.example.invalid",
          apiKey: "sk-target",
          tagIds: [],
          notes: "",
        },
      ],
      isLoading: false,
      tags: [{ id: "team-1", name: "Team One" }],
      tagNameById: new Map<string, string>([["team-1", "Team One"]]),
      openAddDialog: vi.fn(),
    } as any
    const { rerender } = render(
      <ApiCredentialProfilesListView controller={controller} />,
    )

    fireEvent.change(
      await screen.findByPlaceholderText(
        "apiCredentialProfiles:controls.searchPlaceholder",
      ),
      { target: { value: "First" } },
    )
    fireEvent.change(screen.getByLabelText("api-type-filter"), {
      target: { value: "openai" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Team One" }))
    expect(screen.queryByText("Target Profile")).not.toBeInTheDocument()

    rerender(
      <ApiCredentialProfilesListView
        controller={controller}
        targetProfileId="profile-2"
        targetProfileRequest={1}
      />,
    )

    expect(await screen.findByText("Target Profile")).toBeVisible()
    const list = screen.getByTestId("profiles-list")
    expect(list).toHaveAttribute("data-target-profile-id", "profile-2")
    expect(list).toHaveAttribute("data-target-request", "1")

    fireEvent.change(
      screen.getByPlaceholderText(
        "apiCredentialProfiles:controls.searchPlaceholder",
      ),
      { target: { value: "Target" } },
    )
    rerender(
      <ApiCredentialProfilesListView
        controller={{
          ...controller,
          profiles: controller.profiles.map((profile: any) => ({ ...profile })),
        }}
        targetProfileId="profile-2"
        targetProfileRequest={1}
      />,
    )

    expect(
      screen.getByPlaceholderText(
        "apiCredentialProfiles:controls.searchPlaceholder",
      ),
    ).toHaveValue("Target")
  })

  it.each([true, false])(
    "shows association load failures with retry availability %s",
    async (canRetry) => {
      const user = userEvent.setup()
      const retry = vi.fn()
      const controller = {
        profiles: [],
        isLoading: false,
        tags: [],
        tagNameById: new Map<string, string>(),
        openAddDialog: vi.fn(),
      } as any
      render(
        <ApiCredentialProfilesListView
          controller={controller}
          associationAvailability={
            API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY.Error
          }
          onRetryAssociatedKeys={canRetry ? retry : undefined}
        />,
      )
      expect(
        await screen.findByText("apiCredentialProfiles:association.loadFailed"),
      ).toBeVisible()
      if (canRetry) {
        await user.click(
          screen.getByRole("button", { name: "common:actions.retry" }),
        )
        expect(retry).toHaveBeenCalledOnce()
      } else {
        expect(
          screen.queryByRole("button", { name: "common:actions.retry" }),
        ).not.toBeInTheDocument()
      }
    },
  )

  it("shows a missing target without a clear action when its caller provides none", async () => {
    const controller = {
      profiles: [],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any
    render(
      <ApiCredentialProfilesListView
        controller={controller}
        targetProfileId="missing-profile"
      />,
    )
    expect(
      await screen.findByText(
        "apiCredentialProfiles:target.missingDescription",
      ),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "apiCredentialProfiles:target.clear",
      }),
    ).not.toBeInTheDocument()
  })

  it("waits for loading to finish before reporting a missing target", async () => {
    const onClearTargetProfile = vi.fn()
    const loadingController = {
      profiles: [],
      isLoading: true,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any
    const { rerender } = render(
      <ApiCredentialProfilesListView
        controller={loadingController}
        targetProfileId="missing-profile"
        targetProfileRequest={1}
        onClearTargetProfile={onClearTargetProfile}
      />,
    )

    expect(
      await screen.findByText("apiCredentialProfiles:target.loading"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("apiCredentialProfiles:target.missingDescription"),
    ).not.toBeInTheDocument()

    rerender(
      <ApiCredentialProfilesListView
        controller={{ ...loadingController, isLoading: false }}
        targetProfileId="missing-profile"
        targetProfileRequest={1}
        onClearTargetProfile={onClearTargetProfile}
      />,
    )

    expect(
      await screen.findByText(
        "apiCredentialProfiles:target.missingDescription",
      ),
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:target.clear",
      }),
    )
    expect(onClearTargetProfile).toHaveBeenCalledTimes(1)
  })

  it("opens the exact associated Account Runtime Key from a profile", async () => {
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "Linked Profile",
          apiType: "openai",
          baseUrl: "https://linked.example.invalid",
          apiKey: "sk-linked",
          tagIds: [],
          notes: "",
        },
      ],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(
      <ApiCredentialProfilesListView
        controller={controller}
        associatedKeyStateByProfileId={{
          "profile-1": {
            status: "linked",
            items: [
              {
                associationId: "association-1",
                locator: {
                  source: "account_token",
                  accountId: "account-example",
                  siteType: "new-api",
                  tokenId: 1,
                },
                state: "active",
              },
            ],
          },
        }}
      />,
    )

    fireEvent.click(
      await screen.findByRole("button", { name: "Open Linked Profile key" }),
    )
    expect(openKeysPageMock).toHaveBeenCalledWith({
      associationId: "association-1",
    })
  })

  it.each([
    [
      "options",
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesPage,
      PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    ],
    [
      "popup",
      PRODUCT_ANALYTICS_SURFACE_IDS.PopupViewTabs,
      PRODUCT_ANALYTICS_ENTRYPOINTS.Popup,
    ],
  ] as const)(
    "debounces %s search analytics with coarse filter and result counts only",
    async (variant, surfaceId, entrypoint) => {
      const controller = {
        profiles: [
          {
            id: "profile-1",
            name: "Private Production Profile",
            apiType: "openai",
            baseUrl: "https://private.example.com",
            apiKey: "sk-test",
            tagIds: ["secret-tag"],
            notes: "sensitive notes",
          },
          {
            id: "profile-2",
            name: "Other Profile",
            apiType: "anthropic",
            baseUrl: "https://other.example.com",
            apiKey: "sk-test",
            tagIds: [],
            notes: "",
          },
        ],
        isLoading: false,
        tags: [{ id: "secret-tag", name: "Confidential Team" }],
        tagNameById: new Map<string, string>([
          ["secret-tag", "Confidential Team"],
        ]),
        openAddDialog: vi.fn(),
      } as any

      render(
        <ApiCredentialProfilesListView
          controller={controller}
          variant={variant}
        />,
      )

      const searchInput = await screen.findByPlaceholderText(
        "apiCredentialProfiles:controls.searchPlaceholder",
      )

      vi.useFakeTimers()
      fireEvent.change(searchInput, {
        target: { value: "private.example.com" },
      })

      expect(trackProductAnalyticsActionCompletedMock).not.toHaveBeenCalled()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(600)
      })

      expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterApiCredentialProfiles,
        surfaceId,
        entrypoint,
        result: PRODUCT_ANALYTICS_RESULTS.Success,
        insights: {
          mode: PRODUCT_ANALYTICS_MODE_IDS.SearchFilter,
          itemCount: 1,
          selectedCount: 1,
          usageDataPresent: true,
        },
      })

      const payloadText = JSON.stringify(
        trackProductAnalyticsActionCompletedMock.mock.calls,
      )
      expect(payloadText).not.toContain("private.example.com")
      expect(payloadText).not.toContain("Confidential Team")
      expect(payloadText).not.toContain("Private Production Profile")
    },
  )

  it("tracks filtered-empty impressions without raw filter values", async () => {
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "Private Production Profile",
          apiType: "openai",
          baseUrl: "https://private.example.com",
          apiKey: "sk-test",
          tagIds: ["secret-tag"],
          notes: "",
        },
      ],
      isLoading: false,
      tags: [{ id: "secret-tag", name: "Confidential Team" }],
      tagNameById: new Map<string, string>([
        ["secret-tag", "Confidential Team"],
      ]),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    const searchInput = await screen.findByPlaceholderText(
      "apiCredentialProfiles:controls.searchPlaceholder",
    )

    vi.useFakeTimers()
    fireEvent.change(searchInput, {
      target: { value: "missing-private-profile" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Confidential Team" }))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.FilterApiCredentialProfiles,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesPage,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        mode: PRODUCT_ANALYTICS_MODE_IDS.GroupFilter,
        itemCount: 0,
        selectedCount: 2,
        usageDataPresent: false,
      },
    })

    const payloadText = JSON.stringify(
      trackProductAnalyticsActionCompletedMock.mock.calls,
    )
    expect(payloadText).not.toContain("missing-private-profile")
    expect(payloadText).not.toContain("secret-tag")
    expect(payloadText).not.toContain("Confidential Team")
    expect(payloadText).not.toContain("private.example.com")
  })

  it("summarizes the library allowance above the list", async () => {
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "Draining Plan",
          apiType: "anthropic",
          baseUrl: "https://plan.example.com",
          apiKey: "sk-plan",
          tagIds: [],
          notes: "",
          telemetrySnapshot: {
            attempts: [],
            health: { status: "healthy" },
            lastSyncTime: 1,
            facts: {
              quota: {
                windows: [
                  { type: "weekly", remainingPercent: 12, unit: "percent" },
                ],
              },
            },
          },
        },
        {
          id: "profile-2",
          name: "No Telemetry",
          apiType: "openai",
          baseUrl: "https://plain.example.com",
          apiKey: "sk-plain",
          tagIds: [],
          notes: "",
        },
      ],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    const overview = await screen.findByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.allowanceOverview,
    )
    expect(overview).toHaveTextContent(
      "apiCredentialProfiles:telemetry.allowance.overview.monitored",
    )
    expect(overview).toHaveTextContent(
      "apiCredentialProfiles:telemetry.allowance.overview.critical",
    )
    expect(
      screen.getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.allowanceOverviewFocus,
      ),
    ).toHaveTextContent(
      "apiCredentialProfiles:telemetry.allowance.quotaRemaining",
    )
  })

  it("drops the coverage prefix once every credential reports allowance", async () => {
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "Comfortable Plan",
          apiType: "anthropic",
          baseUrl: "https://plan.example.com",
          apiKey: "sk-plan",
          tagIds: [],
          notes: "",
          telemetrySnapshot: {
            attempts: [],
            health: { status: "healthy" },
            lastSyncTime: 1,
            facts: {
              quota: {
                windows: [
                  {
                    type: "fiveHour",
                    remainingPercent: 80,
                    unit: { kind: MEASUREMENT_UNIT_KINDS.Percent },
                  },
                ],
              },
            },
          },
        },
        {
          id: "profile-2",
          name: "Draining Plan",
          apiType: "anthropic",
          baseUrl: "https://draining.example.com",
          apiKey: "sk-draining",
          tagIds: [],
          notes: "",
          telemetrySnapshot: {
            attempts: [],
            health: { status: "healthy" },
            lastSyncTime: 1,
            facts: {
              quota: {
                windows: [
                  { type: "weekly", remainingPercent: 12, unit: "percent" },
                ],
              },
            },
          },
        },
      ],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    const overview = await screen.findByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.allowanceOverview,
    )
    expect(overview).not.toHaveTextContent(
      "apiCredentialProfiles:telemetry.allowance.overview.monitored",
    )
    expect(overview).toHaveTextContent(
      "apiCredentialProfiles:telemetry.allowance.overview.critical",
    )
  })

  it("focuses the most urgent credential from the allowance summary", async () => {
    const user = userEvent.setup()
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "Healthy Plan",
          apiType: "anthropic",
          baseUrl: "https://plan.example.com",
          apiKey: "sk-plan",
          tagIds: [],
          notes: "",
          telemetrySnapshot: {
            attempts: [],
            health: { status: "healthy" },
            lastSyncTime: 1,
            facts: {
              quota: {
                windows: [
                  { type: "fiveHour", remainingPercent: 80, unit: "percent" },
                ],
              },
            },
          },
        },
        {
          id: "profile-2",
          name: "Low Plan",
          apiType: "openai",
          baseUrl: "https://wallet.example.com",
          apiKey: "sk-wallet",
          tagIds: [],
          notes: "",
          telemetrySnapshot: {
            attempts: [],
            health: { status: "healthy" },
            lastSyncTime: 1,
            facts: {
              quota: {
                windows: [
                  {
                    type: "fiveHour",
                    remainingPercent: 2,
                    unit: { kind: MEASUREMENT_UNIT_KINDS.Percent },
                  },
                ],
              },
            },
          },
        },
      ],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    await user.click(
      await screen.findByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.allowanceOverviewFocus,
      ),
    )

    const list = screen.getByTestId("profiles-list")
    expect(list).toHaveAttribute("data-target-profile-id", "profile-2")
    expect(list).toHaveAttribute("data-target-request", "1")
  })

  it("names the most urgent signal on the allowance focus button", async () => {
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "Draining Plan",
          apiType: "anthropic",
          baseUrl: "https://plan.example.com",
          apiKey: "sk-plan",
          tagIds: [],
          notes: "",
          telemetrySnapshot: {
            attempts: [],
            health: { status: "healthy" },
            lastSyncTime: 1,
            facts: {
              quota: {
                windows: [
                  { type: "fiveHour", remainingPercent: 80, unit: "percent" },
                  { type: "weekly", remainingPercent: 12, unit: "percent" },
                ],
              },
            },
          },
        },
      ],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    const focusButton = await screen.findByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.allowanceOverviewFocus,
    )

    // The visible text is truncated, so the accessible name has to carry both
    // which credential the jump lands on and the signal that made it urgent.
    expect(focusButton).toHaveAccessibleName(
      expect.stringContaining(
        "apiCredentialProfiles:telemetry.allowance.overview.focus",
      ),
    )
    expect(focusButton).toHaveAccessibleName(
      expect.stringContaining(
        "apiCredentialProfiles:telemetry.allowance.quotaRemaining",
      ),
    )
  })

  it("keeps the allowance summary out of the way without telemetry", async () => {
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "No Telemetry",
          apiType: "openai",
          baseUrl: "https://plain.example.com",
          apiKey: "sk-plain",
          tagIds: [],
          notes: "",
        },
      ],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    render(<ApiCredentialProfilesListView controller={controller} />)

    expect(await screen.findByTestId("profiles-list")).toBeInTheDocument()
    expect(
      screen.queryByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.allowanceOverview),
    ).toBeNull()
  })

  it("replaces a deep-linked target with the picked credential", async () => {
    const user = userEvent.setup()
    const controller = {
      profiles: [
        {
          id: "profile-1",
          name: "Healthy Plan",
          apiType: "anthropic",
          baseUrl: "https://plan.example.com",
          apiKey: "sk-plan",
          tagIds: [],
          notes: "",
          telemetrySnapshot: {
            attempts: [],
            health: { status: "healthy" },
            lastSyncTime: 1,
            facts: {
              quota: {
                windows: [
                  { type: "fiveHour", remainingPercent: 80, unit: "percent" },
                ],
              },
            },
          },
        },
        {
          id: "profile-2",
          name: "Draining Plan",
          apiType: "anthropic",
          baseUrl: "https://plan.example.com",
          apiKey: "sk-draining",
          tagIds: [],
          notes: "",
          telemetrySnapshot: {
            attempts: [],
            health: { status: "healthy" },
            lastSyncTime: 1,
            facts: {
              quota: {
                windows: [
                  { type: "weekly", remainingPercent: 10, unit: "percent" },
                ],
              },
            },
          },
        },
      ],
      isLoading: false,
      tags: [],
      tagNameById: new Map<string, string>(),
      openAddDialog: vi.fn(),
    } as any

    function Harness() {
      const [targetProfileId, setTargetProfileId] = useState<
        string | undefined
      >("profile-1")
      return (
        <ApiCredentialProfilesListView
          controller={controller}
          targetProfileId={targetProfileId}
          onClearTargetProfile={() => setTargetProfileId(undefined)}
        />
      )
    }

    render(<Harness />)

    expect(await screen.findByTestId("profiles-list")).toHaveAttribute(
      "data-target-profile-id",
      "profile-1",
    )

    await user.click(
      screen.getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.allowanceOverviewFocus,
      ),
    )

    expect(screen.getByTestId("profiles-list")).toHaveAttribute(
      "data-target-profile-id",
      "profile-2",
    )
  })
})
