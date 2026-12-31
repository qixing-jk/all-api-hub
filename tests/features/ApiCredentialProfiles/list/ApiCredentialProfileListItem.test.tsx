import userEvent from "@testing-library/user-event"
import { forwardRef } from "react"
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { CURRENCIES } from "~/constants/money"
import {
  API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY,
  type ApiCredentialProfileAssociatedKeyState,
  type ApiCredentialProfileExportAction,
} from "~/features/ApiCredentialProfiles/contracts"
import { ApiCredentialProfileListItem } from "~/features/ApiCredentialProfiles/list/ApiCredentialProfileListItem"
import {
  API_CREDENTIAL_PROFILES_TEST_IDS,
  getApiCredentialProfileRowTargetId,
  getApiCredentialProfileRowTestId,
} from "~/features/ApiCredentialProfiles/testIds"
import enApiCredentialProfiles from "~/locales/en/apiCredentialProfiles.json"
import zhApiCredentialProfiles from "~/locales/zh-CN/apiCredentialProfiles.json"
import { MEASUREMENT_UNIT_KINDS } from "~/services/amounts/financialConstants"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import * as telemetry from "~/services/apiCredentialProfiles/telemetry"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { SiteHealthStatus } from "~/types"
import {
  API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES,
  API_CREDENTIAL_TELEMETRY_SOURCES,
} from "~/types/apiCredentialProfiles"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { testI18n } from "~~/tests/test-utils/i18n"
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from "~~/tests/test-utils/render"

vi.mock("~/features/Verification/api/VerificationHistorySummary", () => ({
  VerificationHistorySummary: () => <div data-testid="verification-summary" />,
}))

vi.mock("~/components/icons/CCSwitchIcon", () => ({
  CCSwitchIcon: () => <span data-testid="cc-switch-icon" />,
}))

vi.mock("~/components/icons/CherryIcon", () => ({
  CherryIcon: () => <span data-testid="cherry-icon" />,
}))

vi.mock("~/components/icons/ClaudeCodeRouterIcon", () => ({
  ClaudeCodeRouterIcon: () => <span data-testid="claude-code-router-icon" />,
}))

vi.mock("~/components/icons/CliProxyApiIcon", () => ({
  CliProxyApiIcon: () => <span data-testid="cli-proxy-icon" />,
}))

vi.mock("~/components/icons/KiloCodeIcon", () => ({
  KiloCodeIcon: () => <span data-testid="kilo-code-icon" />,
}))

vi.mock("~/components/icons/ManagedSiteIcon", () => ({
  ManagedSiteIcon: () => <span data-testid="managed-site-icon" />,
}))

vi.mock("~/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/components/ui")>()
  const { useProductAnalyticsScope } =
    await import("~/contexts/ProductAnalyticsScopeContext")
  const { resolveProductAnalyticsActionContext } =
    await import("~/services/productAnalytics/actionConfig")

  return {
    ...actual,
    Badge: ({
      children,
      variant: _variant,
      size: _size,
      asChild,
      ...props
    }: any) => (asChild ? children : <span {...props}>{children}</span>),
    Card: forwardRef<HTMLDivElement, any>(({ children, ...props }, ref) => (
      <div ref={ref} {...props}>
        {children}
      </div>
    )),
    CardContent: ({ children }: any) => <div>{children}</div>,
    Heading6: ({ children, ...props }: any) => <h6 {...props}>{children}</h6>,
    IconButton: ({ analyticsAction, children, ...props }: any) => {
      const scope = useProductAnalyticsScope()
      const resolvedAction = resolveProductAnalyticsActionContext(
        analyticsAction,
        scope,
      )

      return (
        <button
          type="button"
          data-analytics-action={
            resolvedAction
              ? `${resolvedAction.featureId}:${resolvedAction.actionId}:${resolvedAction.surfaceId}:${resolvedAction.entrypoint}`
              : undefined
          }
          {...props}
        >
          {children}
        </button>
      )
    },
  }
})

vi.mock("~/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuGroup: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onSelect, ...props }: any) => (
    <button type="button" onClick={(event) => onSelect?.(event)} {...props}>
      {children}
    </button>
  ),
  DropdownMenuLabel: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuTrigger: ({ children }: any) => <>{children}</>,
}))

vi.mock("~/contexts/UserPreferencesContext", () => ({
  useUserPreferencesContext: () => ({ currencyType: CURRENCIES.USD }),
}))

const USD_MONEY_UNIT = {
  kind: MEASUREMENT_UNIT_KINDS.Money,
  currency: CURRENCIES.USD,
  decimalPlaces: 2,
} as const
const PERCENT_UNIT = { kind: MEASUREMENT_UNIT_KINDS.Percent } as const

function buildProfile(
  overrides: Partial<ApiCredentialProfile> = {},
): ApiCredentialProfile {
  return {
    id: "profile-1",
    name: "NewAPI Unlimited",
    apiType: "openai-compatible",
    baseUrl: "https://newapi.example.com",
    apiKey: "sk-newapi",
    tagIds: [],
    notes: "",
    createdAt: 1,
    updatedAt: 1,
    telemetrySnapshot: {
      attempts: [],
      health: { status: SiteHealthStatus.Healthy },
      lastSuccessTime: 1,
      lastSyncTime: 1,
      source: "newApiTokenUsage",
      facts: {
        usage: {
          totalUsed: {
            value: 1.88131,
            unit: {
              kind: MEASUREMENT_UNIT_KINDS.Quota,
              code: "usd-equivalent",
              label: "USD-equivalent budget",
            },
          },
          unlimited: true,
        },
      },
    },
    ...overrides,
  }
}

function renderListItem(
  profile: ApiCredentialProfile,
  overrides: {
    isTelemetryRefreshing?: boolean
    onRefreshTelemetry?: (profile: ApiCredentialProfile) => void
    visibleKeys?: Set<string>
    toggleKeyVisibility?: (profileId: string) => void
    onCopyBundle?: (profile: ApiCredentialProfile) => void
    onEdit?: (profile: ApiCredentialProfile) => void
    onVerify?: (profile: ApiCredentialProfile) => void
    onExport?: (
      profile: ApiCredentialProfile,
      action: ApiCredentialProfileExportAction,
    ) => void
    focusRequest?: number
    guidedImportEntryRequest?: number
    associatedKeyState?: ApiCredentialProfileAssociatedKeyState
    onOpenAssociatedKey?: (associationId: string) => void
    onConfirmAssociatedKey?: (associationId: string) => void
    onUnlinkAssociatedKey?: (associationId: string) => void
  } = {},
) {
  const onRefreshTelemetry = overrides.onRefreshTelemetry ?? vi.fn()
  const buildElement = (requests: {
    profile?: ApiCredentialProfile
    focusRequest?: number
    guidedImportEntryRequest?: number
  }) => (
    <ApiCredentialProfileListItem
      profile={requests.profile ?? profile}
      verificationSummary={null}
      tagNames={[]}
      visibleKeys={overrides.visibleKeys ?? new Set()}
      toggleKeyVisibility={overrides.toggleKeyVisibility ?? vi.fn()}
      onCopyApiKey={vi.fn()}
      onCopyBundle={overrides.onCopyBundle ?? vi.fn()}
      onOpenModelManagement={vi.fn()}
      onVerify={overrides.onVerify ?? vi.fn()}
      onVerifyCliSupport={vi.fn()}
      onRefreshTelemetry={onRefreshTelemetry}
      onEdit={overrides.onEdit ?? vi.fn()}
      onDelete={vi.fn()}
      onExport={overrides.onExport ?? vi.fn()}
      isTelemetryRefreshing={overrides.isTelemetryRefreshing ?? false}
      managedSiteType="new-api"
      managedSiteLabel="New API"
      focusRequest={requests.focusRequest}
      guidedImportEntryRequest={requests.guidedImportEntryRequest}
      associatedKeyState={overrides.associatedKeyState}
      associationAvailability={
        API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY.Known
      }
      onOpenAssociatedKey={overrides.onOpenAssociatedKey}
      onConfirmAssociatedKey={overrides.onConfirmAssociatedKey}
      onUnlinkAssociatedKey={overrides.onUnlinkAssociatedKey}
    />
  )

  const result = render(
    buildElement({
      focusRequest: overrides.focusRequest,
      guidedImportEntryRequest: overrides.guidedImportEntryRequest,
    }),
    {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    },
  )

  return Object.assign(result, {
    rerenderWith: (requests: Parameters<typeof buildElement>[0]) =>
      result.rerender(buildElement(requests)),
  })
}

describe("ApiCredentialProfileListItem", () => {
  it.each([
    { baseUrl: "https://another.example.com" },
    {
      baseUrl: "https://plan.pmcat.top",
      telemetryConfig: { mode: "disabled" as const },
    },
    {
      baseUrl: "https://plan.pmcat.top",
      telemetryConfig: { mode: "customReadOnlyEndpoint" as const },
    },
  ])(
    "omits the PM-Plan automatic usage notice for $baseUrl with $telemetryConfig",
    (overrides) => {
      renderListItem(buildProfile(overrides))
      expect(
        screen.queryByText(
          "apiCredentialProfiles:telemetry.pmplanAccountUsageHint",
        ),
      ).not.toBeInTheDocument()
    },
  )

  it("explains PM-Plan account-only usage while keeping model refresh available", async () => {
    const user = userEvent.setup()
    const profile = buildProfile({
      baseUrl: "https://plan.pmcat.top",
      telemetrySnapshot: {
        schemaVersion: 2,
        health: { status: SiteHealthStatus.Healthy },
        lastSyncTime: 1,
        attempts: [],
        facts: { models: { count: 19, preview: ["gpt-4o"] } },
      },
    })
    const onRefreshTelemetry = vi.fn()
    renderListItem(profile, { onRefreshTelemetry })

    expect(
      screen.getByText(
        "apiCredentialProfiles:telemetry.pmplanAccountUsageHint",
      ),
    ).toBeVisible()
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
    ).toHaveTextContent("apiCredentialProfiles:telemetry.notProvided")
    await user.click(
      screen.getByRole("button", {
        name: "common:actions.refresh",
      }),
    )
    expect(onRefreshTelemetry).toHaveBeenCalledWith(profile)
  })

  beforeAll(() => {
    testI18n.addResourceBundle("en", "apiCredentialProfiles", {
      pace: enApiCredentialProfiles.pace,
      expiry: {
        expiresIn: enApiCredentialProfiles.expiry.expiresIn,
        soonDate: enApiCredentialProfiles.expiry.soonDate,
        expiredAgo: enApiCredentialProfiles.expiry.expiredAgo,
        still: enApiCredentialProfiles.expiry.still,
      },
    })
    testI18n.addResource(
      "en",
      "apiCredentialProfiles",
      "expiry.expired",
      enApiCredentialProfiles.expiry.expired,
    )
    testI18n.addResource(
      "en",
      "apiCredentialProfiles",
      "list.expirationStatus.active",
      enApiCredentialProfiles.list.expirationStatus.active,
    )
    testI18n.addResource(
      "en",
      "apiCredentialProfiles",
      "list.expirationStatus.expired",
      enApiCredentialProfiles.list.expirationStatus.expired,
    )
    testI18n.addResource(
      "en",
      "apiCredentialProfiles",
      "telemetry.modelCount_one",
      enApiCredentialProfiles.telemetry.modelCount_one,
    )
    testI18n.addResource(
      "en",
      "apiCredentialProfiles",
      "telemetry.modelCount_other",
      enApiCredentialProfiles.telemetry.modelCount_other,
    )
  })

  afterAll(() => {
    testI18n.removeResourceBundle("en", "apiCredentialProfiles")
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("leaves the shared Base URL to the endpoint group header", () => {
    const profile = buildProfile()

    renderListItem(profile)

    expect(screen.queryByText(profile.baseUrl)).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "apiCredentialProfiles:actions.copyBaseUrl",
      }),
    ).not.toBeInTheDocument()
  })

  it("shows non-empty notes with their text intact and omits whitespace-only notes", () => {
    const notes = "First line\nSecond line"
    const { unmount } = renderListItem(buildProfile({ notes: `  ${notes}  ` }))

    expect(
      screen.getByText("apiCredentialProfiles:dialog.fields.notes"),
    ).toBeInTheDocument()
    expect(screen.getByText("First line Second line").textContent).toBe(notes)

    unmount()
    renderListItem(buildProfile({ notes: "  \n  " }))
    expect(
      screen.queryByText("apiCredentialProfiles:dialog.fields.notes"),
    ).not.toBeInTheDocument()
  })

  it("shows the source page as a labeled clickable badge and omits empty ones", () => {
    const { unmount } = renderListItem(
      buildProfile({ sourceUrl: "  https://forum.example.com/t/9?p=2  " }),
    )

    const link = screen.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.sourceUrlLink,
    )
    expect(link).toHaveAttribute("href", "https://forum.example.com/t/9?p=2")
    expect(link).toHaveAttribute("target", "_blank")
    expect(link).toHaveAttribute("title", "https://forum.example.com/t/9?p=2")
    expect(link).toHaveTextContent("apiCredentialProfiles:list.sourceUrl")
    expect(link).toHaveAccessibleName("apiCredentialProfiles:list.sourceUrl")

    unmount()
    renderListItem(buildProfile({ sourceUrl: "   " }))
    expect(
      screen.queryByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.sourceUrlLink),
    ).not.toBeInTheDocument()
  })

  it("focuses and scrolls the exact profile card for a deep-link request", () => {
    const focusSpy = vi.spyOn(HTMLElement.prototype, "focus")
    const scrollIntoViewSpy = vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {})
    const profile = buildProfile({ id: "profile / 1" })

    renderListItem(profile, { focusRequest: 1 })

    const row = screen.getByTestId(getApiCredentialProfileRowTestId(profile.id))
    expect(row).toHaveAttribute(
      "id",
      getApiCredentialProfileRowTargetId(profile.id),
    )
    expect(row).toHaveAttribute("tabindex", "-1")
    expect(row).toHaveFocus()
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({
      behavior: "auto",
      block: "center",
      inline: "nearest",
    })
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true })
  })

  it("reveals the guided import action without a second focus scroll or reduced-motion animation", () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus")
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView")
    const mediaDefaults = window.matchMedia("(prefers-reduced-motion: reduce)")
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        ...mediaDefaults,
        media: query,
        matches: query === "(prefers-reduced-motion: reduce)",
      })),
    )

    renderListItem(buildProfile(), { guidedImportEntryRequest: 1 })

    expect(
      screen.getByRole("button", {
        name: "keyManagement:actions.importToManagedSite",
      }),
    ).toHaveFocus()
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(scroll).toHaveBeenCalledWith({
      behavior: "instant",
      block: "center",
      inline: "nearest",
    })
    focus.mockRestore()
    scroll.mockRestore()
  })

  it("drops the card highlight once the focus request is withdrawn", () => {
    const profile = buildProfile()
    const { rerenderWith } = renderListItem(profile, { focusRequest: 1 })
    const rowTestId = getApiCredentialProfileRowTestId(profile.id)

    expect(screen.getByTestId(rowTestId).className).toContain("ring-theme-500")

    rerenderWith({})

    expect(screen.getByTestId(rowTestId).className).not.toContain(
      "ring-theme-500",
    )
  })

  it("drops the import highlight once the guided import request is withdrawn", () => {
    const profile = buildProfile()
    const { rerenderWith } = renderListItem(profile, {
      guidedImportEntryRequest: 1,
    })
    const importButton = screen.getByRole("button", {
      name: "keyManagement:actions.importToManagedSite",
    })

    expect(importButton).toHaveAttribute("data-guidance-highlight", "true")

    rerenderWith({})

    expect(importButton).not.toHaveAttribute("data-guidance-highlight")
  })

  it("opens the single active Account Runtime Key association", async () => {
    const user = userEvent.setup()
    const onOpenAssociatedKey = vi.fn()

    renderListItem(buildProfile(), {
      associatedKeyState: {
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
      onOpenAssociatedKey,
    })

    const viewKeyButton = screen.getByRole("button", {
      name: "apiCredentialProfiles:association.linked",
    })
    await user.click(viewKeyButton)
    await user.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:association.viewKey",
      }),
    )
    expect(onOpenAssociatedKey).toHaveBeenCalledWith("association-1")
  })

  it("keeps an older unlinked credential visually quiet", () => {
    renderListItem(buildProfile())

    expect(
      screen.queryByText("apiCredentialProfiles:association.notLinked"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("apiCredentialProfiles:association.sectionTitle"),
    ).not.toBeInTheDocument()
  })

  it("shows a full API key only when its visibility is enabled", () => {
    const profile = buildProfile()
    const toggleKeyVisibility = vi.fn()
    renderListItem(profile, {
      visibleKeys: new Set([profile.id]),
      toggleKeyVisibility,
    })

    expect(screen.getByText("sk-newapi")).toBeVisible()
    const hideButton = screen.getByRole("button", {
      name: "keyManagement:actions.hideKey",
    })
    fireEvent.click(hideButton)
    expect(toggleKeyVisibility).toHaveBeenCalledWith(profile.id)
  })

  it("declares controlled analytics metadata for profile row actions", () => {
    renderListItem(buildProfile())

    const profileAction = (actionId: string) =>
      `${PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles}:${actionId}:${PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesRowActions}:${PRODUCT_ANALYTICS_ENTRYPOINTS.Options}`

    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.copyApiKey",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      profileAction(PRODUCT_ANALYTICS_ACTION_IDS.CopyApiCredentialProfileKey),
    )
    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.copyBundle",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      profileAction(PRODUCT_ANALYTICS_ACTION_IDS.CopyApiCredentialBundle),
    )
    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.verifyApi",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      profileAction(PRODUCT_ANALYTICS_ACTION_IDS.VerifyApiCredential),
    )
    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.openModelManagement",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      `${PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}:${PRODUCT_ANALYTICS_ACTION_IDS.OpenApiCredentialModelManagement}:${PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesRowActions}:${PRODUCT_ANALYTICS_ENTRYPOINTS.Options}`,
    )
    expect(
      screen.getByRole("button", {
        name: "common:actions.export",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      profileAction(PRODUCT_ANALYTICS_ACTION_IDS.OpenApiCredentialExportMenu),
    )
  })

  it("organizes profile actions into quick, integration, diagnostics, and management groups", () => {
    renderListItem(buildProfile())

    const toolbar = screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.toolbar)
    const quickActionsGroup = within(toolbar).getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.toolbarQuickActionsGroup,
    )
    const integrationsGroup = within(toolbar).getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.toolbarIntegrationsGroup,
    )
    const diagnosticsGroup = within(toolbar).getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.toolbarDiagnosticsGroup,
    )
    const managementGroup = within(toolbar).getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.toolbarManagementGroup,
    )

    expect(toolbar).toHaveRole("toolbar")
    expect(toolbar).toHaveAccessibleName("keyManagement:actionToolbar.label")
    expect(quickActionsGroup).toHaveRole("group")
    expect(quickActionsGroup).toHaveAccessibleName(
      "keyManagement:actionToolbar.quickActions",
    )
    expect(integrationsGroup).toHaveRole("group")
    expect(integrationsGroup).toHaveAccessibleName(
      "keyManagement:actionToolbar.integrationsAndExport",
    )
    expect(diagnosticsGroup).toHaveRole("group")
    expect(diagnosticsGroup).toHaveAccessibleName(
      "keyManagement:actionToolbar.diagnostics",
    )
    expect(managementGroup).toHaveRole("group")
    expect(managementGroup).toHaveAccessibleName(
      "keyManagement:actionToolbar.management",
    )

    expect(
      within(quickActionsGroup).getByRole("button", {
        name: "apiCredentialProfiles:actions.copyBundle",
      }),
    ).toBeVisible()
    expect(
      within(integrationsGroup).getByRole("button", {
        name: "keyManagement:actions.importToManagedSite",
      }),
    ).toBeVisible()
    expect(
      within(integrationsGroup).getByRole("button", {
        name: "common:actions.export",
      }),
    ).toBeVisible()
    expect(
      within(diagnosticsGroup).getByRole("button", {
        name: "apiCredentialProfiles:actions.verifyApi",
      }),
    ).toBeVisible()
    expect(
      within(diagnosticsGroup).getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.verifyCliSupportButton,
      ),
    ).toHaveAccessibleName("apiCredentialProfiles:actions.verifyCliSupport")
    expect(
      within(managementGroup).getByRole("button", {
        name: "common:actions.edit",
      }),
    ).toBeVisible()
    expect(
      within(managementGroup).getByRole("button", {
        name: "common:actions.delete",
      }),
    ).toBeVisible()
  })

  it("offers Kelivo import-code copying from the export menu", async () => {
    const profile = buildProfile()
    const onExport = vi.fn()
    const user = userEvent.setup()
    renderListItem(profile, { onExport })

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:actions.copyKelivoImportCode",
      }),
    )

    expect(onExport).toHaveBeenCalledWith(profile, "kelivo")
  })

  it("offers Cursor++ export from the external-tools menu", async () => {
    const profile = buildProfile()
    const onExport = vi.fn()
    const user = userEvent.setup()
    renderListItem(profile, { onExport })

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:actions.exportToCursorPlus",
      }),
    )

    expect(onExport).toHaveBeenCalledWith(profile, "cursorPlus")
  })

  it("routes bundle, provider export, gateway export, and verification actions", async () => {
    const user = userEvent.setup()
    const profile = buildProfile()
    const onCopyBundle = vi.fn()
    const onExport = vi.fn()
    const onVerify = vi.fn()
    renderListItem(profile, { onCopyBundle, onExport, onVerify })

    await user.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.copyBundle",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:actions.useInCherry",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:actions.importToClaudeCodeRouter",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.verifyApi",
      }),
    )

    expect(onCopyBundle).toHaveBeenCalledWith(profile)
    expect(onExport).toHaveBeenCalledWith(profile, "cherryStudio")
    expect(onExport).toHaveBeenCalledWith(profile, "claudeCodeRouter")
    expect(onVerify).toHaveBeenCalledWith(profile)
  })

  it("keeps managed-site import as a direct prioritized action", async () => {
    const profile = buildProfile()
    const onExport = vi.fn()
    const user = userEvent.setup()
    renderListItem(profile, { onExport })

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:actions.importToManagedSite",
      }),
    )

    expect(onExport).toHaveBeenCalledWith(profile, "managedSite")
  })

  it("delegates telemetry refresh without row-level started-only analytics", () => {
    const onRefreshTelemetry = vi.fn()
    renderListItem(buildProfile(), { onRefreshTelemetry })

    fireEvent.click(
      screen.getByRole("button", {
        name: "common:actions.refresh",
      }),
    )

    expect(onRefreshTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({ id: "profile-1" }),
    )
  })

  it("explicitly marks missing daily telemetry from a successful source as not provided", () => {
    renderListItem(buildProfile())

    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
    ).toHaveTextContent("common:quota.unlimited")
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryTodayUsage),
    ).toHaveTextContent("apiCredentialProfiles:telemetry.notProvided")
    expect(
      screen.getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.telemetryTodayRequests,
      ),
    ).toHaveTextContent("apiCredentialProfiles:telemetry.notProvided")
  })

  it("shows expiration as a status badge and presents compact audit timestamps with full details", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 30, 12).getTime())

    const expiresAt = new Date(2026, 6, 31).getTime()
    const createdAt = new Date(2026, 5, 1, 8, 30).getTime()
    const updatedAt = new Date(2026, 5, 15, 9, 45).getTime()

    renderListItem(
      buildProfile({
        expiresAt,
        createdAt,
        updatedAt,
      }),
    )

    expect(
      screen.getByText(
        testI18n.t("apiCredentialProfiles:list.expirationStatus.active", {
          date: new Date(expiresAt).toLocaleDateString(),
        }),
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/apiCredentialProfiles:list.expiresAt:/),
    ).not.toBeInTheDocument()
    const createdAtFull = new Date(createdAt).toLocaleString()
    const updatedAtFull = new Date(updatedAt).toLocaleString()
    const createdAtBadge = screen.getByLabelText(
      `apiCredentialProfiles:list.createdAt: ${createdAtFull}`,
    )
    const updatedAtBadge = screen.getByLabelText(
      `apiCredentialProfiles:list.updatedAt: ${updatedAtFull}`,
    )
    expect(within(createdAtBadge).getByRole("time")).toHaveTextContent(
      /^06\/01 08:30$/,
    )
    expect(within(updatedAtBadge).getByRole("time")).toHaveTextContent(
      /^06\/15 09:45$/,
    )
    expect(within(createdAtBadge).getByRole("time")).toHaveAttribute(
      "title",
      createdAtFull,
    )
    expect(within(updatedAtBadge).getByRole("time")).toHaveAttribute(
      "title",
      updatedAtFull,
    )
  })

  it("retains the local date when a provider also reports expiry", () => {
    const profile = buildProfile({ expiresAt: Date.now() + 86400000 })
    profile.telemetrySnapshot!.facts!.usage = {
      expiresAt: Date.now() - 3600000,
    }
    renderListItem(profile)
    expect(
      screen.getByText(
        testI18n.t("apiCredentialProfiles:expiry.localDate", {
          date: new Date(profile.expiresAt!).toLocaleDateString(),
        }),
      ),
    ).toBeVisible()
  })

  it("offers both date editing and replacement when only the local date has passed", () => {
    const profile = buildProfile({ expiresAt: Date.now() - 172800000 })
    const onEdit = vi.fn()
    renderListItem(profile, { onEdit })
    fireEvent.click(screen.getByText("apiCredentialProfiles:expiry.updateDate"))
    expect(onEdit).toHaveBeenCalledWith(profile)
    for (const name of ["expiry.updateDate", "expiry.replace"])
      expect(
        screen.getByRole("button", { name: "apiCredentialProfiles:" + name }),
      ).toBeVisible()
  })

  it.each([
    ["newApiTokenUsage", "error", true],
    ["models", "error", false],
    ["newApiTokenUsage", "unsupported", false],
  ] as const)(
    "restores pending expiry only for unresolved usage errors (%s, %s)",
    (source, status, pending) => {
      const profile = buildProfile()
      profile.telemetrySnapshot!.source = undefined
      profile.telemetrySnapshot!.attempts = [
        { source, status, endpoint: "/usage", httpStatus: 503 },
      ]
      renderListItem(profile)
      expect(!!screen.queryByText("apiCredentialProfiles:expiry.pending")).toBe(
        pending,
      )
      expect(
        !!screen.queryByText(
          testI18n.t("apiCredentialProfiles:list.expirationStatus.none"),
        ),
      ).toBe(!pending)
    },
  )

  it("retains the draft on save failure and dismisses the successful replacement check", async () => {
    const user = userEvent.setup()
    const profile = buildProfile({ expiresAt: Date.now() - 172800000 })
    const next = buildProfile({
      apiKey: "new-test-key",
      updatedAt: profile.updatedAt + 1,
    })
    const snapshot = next.telemetrySnapshot!
    snapshot.facts!.usage = { expiresAt: Date.now() + 30 * 86400000 }
    vi.spyOn(apiCredentialProfilesStorage, "updateProfile")
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValueOnce(next)
    const refresh = vi
      .spyOn(telemetry, "refreshApiCredentialProfileTelemetry")
      .mockResolvedValueOnce(snapshot)
    const { rerenderWith } = renderListItem(profile)
    await user.click(screen.getByText("apiCredentialProfiles:expiry.replace"))
    const draft = screen.getByLabelText("apiCredentialProfiles:expiry.replace")
    await user.type(draft, next.apiKey)
    await user.click(screen.getByText("apiCredentialProfiles:expiry.save"))
    expect(
      screen.getByText("apiCredentialProfiles:expiry.failed"),
    ).toBeVisible()
    expect(draft).toHaveValue(next.apiKey)
    expect(refresh).not.toHaveBeenCalled()
    await user.click(screen.getByText("apiCredentialProfiles:expiry.save"))
    rerenderWith({ profile: next })
    expect(
      screen.getByText("apiCredentialProfiles:expiry.success"),
    ).toBeVisible()
    await user.click(screen.getByText(testI18n.t("common:actions.close")))
    expect(
      screen.queryByText("apiCredentialProfiles:expiry.success"),
    ).toBeNull()
  })

  it("reports a successful retry when the provider confirms a later deadline", async () => {
    const profile = buildProfile()
    profile.telemetrySnapshot!.source =
      API_CREDENTIAL_TELEMETRY_SOURCES.CustomReadOnlyEndpoint
    profile.telemetrySnapshot!.facts!.usage = {
      expiresAt: Date.now() - 3600000,
    }
    const snapshot = buildProfile().telemetrySnapshot!
    snapshot.lastSyncTime = profile.telemetrySnapshot!.lastSyncTime + 1
    snapshot.facts!.usage = { expiresAt: Date.now() + 30 * 86400000 }
    vi.spyOn(
      telemetry,
      "refreshApiCredentialProfileTelemetry",
    ).mockResolvedValueOnce(snapshot)
    const { rerenderWith } = renderListItem(profile)
    await userEvent
      .setup()
      .click(screen.getByText("apiCredentialProfiles:expiry.retry"))
    rerenderWith({ profile: { ...profile, telemetrySnapshot: snapshot } })
    expect(
      screen.getByText("apiCredentialProfiles:expiry.retrySuccess"),
    ).toBeVisible()
  })

  it("attributes custom dates without declaring the key expired", () => {
    const profile = buildProfile()
    profile.telemetrySnapshot!.source =
      API_CREDENTIAL_TELEMETRY_SOURCES.CustomReadOnlyEndpoint
    profile.telemetrySnapshot!.facts!.usage = {
      expiresAt: Date.now() - 3600000,
    }
    renderListItem(profile)
    expect(screen.queryByText("apiCredentialProfiles:expiry.badge")).toBeNull()
    expect(
      screen.getByText("apiCredentialProfiles:expiry.pending"),
    ).toBeVisible()
    expect(screen.queryByText("apiCredentialProfiles:expiry.pause")).toBeNull()
    expect(
      screen
        .getByText("apiCredentialProfiles:expiry.custom")
        .closest('[role="status"]'),
    ).toBeTruthy()
    expect(
      screen.getByText("apiCredentialProfiles:expiry.custom"),
    ).toBeVisible()
  })

  it.each([
    ["http", "retryHttp"],
    ["missing", "retryMissing"],
    ["unknown", "retryUnknown"],
    ["unavailable", "retryUnknown"],
  ])(
    "reports the expiry check result (%s) for the action taken",
    async (result, retry) => {
      const user = userEvent.setup()
      const source = API_CREDENTIAL_TELEMETRY_SOURCES.CustomReadOnlyEndpoint
      const profile = buildProfile({
        telemetryConfig: {
          mode: source,
          customEndpoint: {
            endpoint: "/usage",
            bearerToken: "independent",
            jsonPaths: { expiresAt: "expiresAt", todayRequests: "count" },
          },
        },
      })
      profile.telemetrySnapshot!.source = source
      profile.telemetrySnapshot!.facts!.usage = {
        expiresAt: Date.now() - 3600000,
      }
      const replacement = {
        ...profile,
        apiKey: "sk-replacement",
        updatedAt: 2,
        telemetrySnapshot: undefined,
      }
      const update = vi
        .spyOn(apiCredentialProfilesStorage, "updateProfile")
        .mockResolvedValue(replacement)
      const refresh = vi.spyOn(
        telemetry,
        "refreshApiCredentialProfileTelemetry",
      )
      const { rerenderWith } = renderListItem(profile)
      const click = (action: string) =>
        user.click(
          screen.getByRole("button", {
            name: "apiCredentialProfiles:expiry." + action,
          }),
        )

      const check = async (
        action: "save" | "retry",
        current: ApiCredentialProfile,
        expected: string,
      ) => {
        const snapshot = buildProfile().telemetrySnapshot!
        snapshot.lastSyncTime = refresh.mock.calls.length + 2
        snapshot.source = source
        if (result === "unavailable") snapshot.source = undefined
        if (result === "http") {
          snapshot.source = undefined
          snapshot.attempts = [
            {
              source,
              status: API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES.Error,
              endpoint: "/usage",
              httpStatus: 503,
            },
          ]
          snapshot.facts = undefined
        }
        if (result === "unknown")
          refresh.mockRejectedValueOnce(new Error("offline"))
        else refresh.mockResolvedValueOnce(snapshot)
        await click(action)
        expect(refresh).toHaveBeenLastCalledWith(
          profile.id,
          expect.objectContaining({
            apiKey: current.apiKey,
            telemetryConfig: current.telemetryConfig,
          }),
        )
        rerenderWith({
          profile:
            result === "unknown"
              ? current
              : { ...current, telemetrySnapshot: snapshot },
        })
        expect(
          screen.getByText("apiCredentialProfiles:expiry." + expected),
        ).toBeVisible()
      }

      await check("retry", profile, retry)
      expect(update).not.toHaveBeenCalled()

      await click("replace")
      await user.type(
        screen.getByLabelText("apiCredentialProfiles:expiry.replace"),
        replacement.apiKey,
      )
      await check(
        "save",
        replacement,
        result === "unavailable" ? "unknown" : result,
      )
      expect(update).toHaveBeenCalledExactlyOnceWith(
        profile.id,
        { apiKey: replacement.apiKey },
        expect.objectContaining({ id: profile.id, apiKey: profile.apiKey }),
      )

      await check("retry", replacement, retry)
      expect(update).toHaveBeenCalledTimes(1)
      expect(refresh).toHaveBeenCalledTimes(3)
    },
  )

  it.each([
    [0, 0, 0],
    [14, 30, 0],
    [0, 0, 5],
  ])(
    "shows local expiry at %i:%i:%i without redundant time",
    (hour, minute, second) => {
      const expiry = new Date(2025, 11, 25, hour, minute, second)
      const profile = buildProfile()
      profile.telemetrySnapshot!.facts!.usage = { expiresAt: expiry.getTime() }
      renderListItem(profile)
      const notice = screen.getByRole("alert")
      expect(notice).toHaveTextContent(expiry.toLocaleDateString())
      if (!hour && !minute && !second) {
        expect(notice).not.toHaveTextContent(expiry.toLocaleTimeString())
      } else if (!second) {
        expect(notice).toHaveTextContent(
          expiry.toLocaleTimeString(undefined, { timeStyle: "short" }),
        )
        expect(notice).not.toHaveTextContent(expiry.toLocaleTimeString())
      } else {
        expect(notice).toHaveTextContent(expiry.toLocaleTimeString())
      }
    },
  )

  it.each([false, true])(
    "explains the pause scope without joining the resume action to the sentence (before expiry: %s)",
    async (pausedBeforeExpiry) => {
      const expiresAt = Date.now() + (pausedBeforeExpiry ? 3600000 : -3600000)
      const profile = buildProfile({
        pausedExpiry: expiresAt,
        pausedBeforeExpiry,
      })
      profile.telemetrySnapshot!.facts!.usage = { expiresAt }
      testI18n.addResourceBundle(
        "zh-CN",
        "apiCredentialProfiles",
        zhApiCredentialProfiles,
      )
      await testI18n.changeLanguage("zh-CN")
      try {
        renderListItem(profile)
        const note = screen.getByRole("note")
        expect(note).not.toHaveAttribute("aria-live")
        expect(note).toHaveTextContent(
          pausedBeforeExpiry
            ? "已暂停临期提醒，到期时仍会提醒。状态不变"
            : "已暂停本次到期提醒。状态不变",
        )
        expect(note).toHaveTextContent(
          /换钥或到期时间变更后自动提醒。 恢复提醒 更换密钥/,
        )
        expect(
          within(note)
            .getAllByRole("button")
            .map((button) => button.textContent),
        ).toEqual(["恢复提醒", "更换密钥"])
        if (!pausedBeforeExpiry)
          expect(screen.getByText("密钥已过期")).toBeVisible()
      } finally {
        await testI18n.changeLanguage("en")
        testI18n.removeResourceBundle("zh-CN", "apiCredentialProfiles")
      }
    },
  )

  it.each([
    [7 * 86_400_000 - 1, "Expires in 6d"],
    [86_400_000, "Expires in 1d"],
    [86_399_999, "Expires in 23h"],
    [3_600_000, "Expires in 1h"],
    [3_599_999, "Expires in 59m"],
    [60_000, "Expires in 1m"],
    [59_999, "Expires in under 1m"],
    [0, "Just expired"],
    [-59_999, "Just expired"],
    [-60_000, "Expired 1m ago"],
    [-3_600_000, "Expired 1h ago"],
    [-86_400_000, "Expired 1d ago"],
    [-7 * 86_400_000, "Expired 7d ago"],
  ])("shows relative provider expiry at offset %i", (offset, text) => {
    const expiry = new Date(2026, 11, 25, 14, 30, 5)
    vi.useFakeTimers().setSystemTime(expiry.getTime() - offset)
    const profile = buildProfile()
    profile.telemetrySnapshot!.facts!.usage = { expiresAt: expiry.getTime() }
    renderListItem(profile)
    const time = screen.getByText(text)
    const notice = time.closest(
      offset > 0 ? '[role="status"]' : '[role="alert"]',
    )
    expect(notice).toBeVisible()
    expect(time).toHaveAttribute("datetime", expiry.toISOString())
    if (offset > 0) {
      expect(notice).toHaveTextContent(`${text} (${expiry.toLocaleString()})`)
      expect(time).not.toHaveAttribute("tabindex")
      expect(time).not.toHaveAttribute("title")
      expect(time).not.toHaveAttribute("aria-describedby")
      return
    }
    expect(time).toHaveAttribute("title", expiry.toLocaleString())
    expect(time).toHaveAttribute("tabindex", "0")
  })

  it.each([15_000, 0])(
    "only reports a replacement as still expired if expired at check time (remaining ms: %i)",
    async (remaining) => {
      vi.useFakeTimers()
      const profile = buildProfile()
      profile.telemetrySnapshot!.facts!.usage = {
        expiresAt: Date.now() - 3600000,
      }
      const replacement = buildProfile({
        apiKey: "sk-replacement",
        updatedAt: Date.now(),
        telemetrySnapshot: undefined,
      })
      const snapshot = buildProfile().telemetrySnapshot!
      snapshot.lastSyncTime = Date.now()
      snapshot.facts!.usage = { expiresAt: Date.now() + remaining }
      vi.spyOn(apiCredentialProfilesStorage, "updateProfile").mockResolvedValue(
        replacement,
      )
      vi.spyOn(
        telemetry,
        "refreshApiCredentialProfileTelemetry",
      ).mockResolvedValue(snapshot)

      const { rerenderWith } = renderListItem(profile)
      fireEvent.click(screen.getByText("apiCredentialProfiles:expiry.replace"))
      fireEvent.change(
        screen.getByLabelText("apiCredentialProfiles:expiry.replace"),
        {
          target: { value: replacement.apiKey },
        },
      )
      await act(async () => {
        fireEvent.click(screen.getByText("apiCredentialProfiles:expiry.save"))
      })
      rerenderWith({ profile: { ...replacement, telemetrySnapshot: snapshot } })

      if (remaining === 0) {
        expect(screen.getByRole("alert")).toHaveTextContent("Still expired")
        return
      }
      expect(screen.getByText("Expires in under 1m")).toBeVisible()
      act(() => vi.advanceTimersByTime(60_000))
      const alert = screen.getByRole("alert")
      expect(alert).toHaveTextContent("Just expired")
      expect(alert).not.toHaveTextContent("Still expired")
    },
  )

  it("keeps the displayed advance pause scope when the clock crosses expiry before the click", async () => {
    vi.useFakeTimers()
    const expiresAt = Date.now() + 15_000
    const storage = apiCredentialProfilesStorage
    const original = await storage.createProfile(buildProfile())
    const { profile } = await storage.updateTelemetrySnapshot(original.id, {
      ...buildProfile().telemetrySnapshot!,
      lastSyncTime: Date.now(),
      facts: { usage: { expiresAt } },
    })
    const { rerenderWith } = renderListItem(profile)

    // Simulate a suspended timer while the advance warning is still on screen.
    vi.setSystemTime(expiresAt + 5_000)
    expect(screen.getByText("Expires in under 1m")).toBeVisible()
    await act(async () => {
      fireEvent.click(screen.getByText("apiCredentialProfiles:expiry.pause"))
    })
    const saved = await storage.getProfileById(profile.id)
    if (!saved) throw new Error("Missing profile after pause")
    expect(saved.pausedExpiry).toBe(expiresAt)
    expect(saved.pausedBeforeExpiry).toBe(true)
    rerenderWith({ profile: saved })
    expect(screen.getByRole("alert")).toHaveTextContent("Just expired")
  })

  it("switches to expired between minute ticks at the provider deadline", () => {
    vi.useFakeTimers()
    const profile = buildProfile()
    profile.telemetrySnapshot!.facts!.usage = { expiresAt: Date.now() + 15_000 }
    renderListItem(profile)

    act(() => vi.advanceTimersByTime(14_999))
    expect(screen.getByText("Expires in under 1m")).toBeVisible()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText("Expires in under 1m")).toBeNull()
    expect(screen.getByRole("alert")).toHaveTextContent("Just expired")
    expect(screen.getByText("apiCredentialProfiles:expiry.badge")).toBeVisible()
  })

  it("refreshes provider expiry on focus, minute ticks and visibility changes", () => {
    const expiry = new Date(2026, 11, 25)
    const week = 7 * 86_400_000
    vi.useFakeTimers().setSystemTime(expiry.getTime() - week)
    const profile = buildProfile()
    profile.telemetrySnapshot!.facts!.usage = { expiresAt: expiry.getTime() }
    renderListItem(profile)
    expect(screen.queryByText("apiCredentialProfiles:expiry.pause")).toBeNull()

    vi.setSystemTime(expiry.getTime() - 60_000)
    fireEvent.focus(window)
    expect(
      screen.getByText("Expires in 1m").closest('[role="status"]'),
    ).toHaveTextContent(`Expires in 1m (${expiry.toLocaleDateString()})`)
    act(() => vi.advanceTimersByTime(60_000))
    expect(screen.getByRole("alert")).toHaveTextContent("Just expired")

    vi.setSystemTime(expiry.getTime() + week + 1)
    fireEvent(document, new Event("visibilitychange"))
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("Expired " + expiry.toLocaleDateString())
    expect(alert.querySelector("time")).toBeNull()
  })

  it("describes recent expiry with the exact date only while the tooltip is open", async () => {
    const user = userEvent.setup()
    const profile = buildProfile()
    const expiry = new Date(Date.now() - 2 * 86_400_000 - 60_000)
    const expiresAt = expiry.setSeconds(1)
    const exact = new Date(expiresAt).toLocaleString()
    profile.telemetrySnapshot!.facts!.usage = { expiresAt }
    renderListItem(profile)
    const alert = screen.getByRole("alert")
    const time = within(alert).getByText("Expired 2d ago")
    expect(alert).not.toHaveTextContent(exact)
    expect(time).not.toHaveAttribute("aria-describedby")
    act(() => time.focus())
    const tooltip = await screen.findByRole("tooltip")
    expect(tooltip).toHaveTextContent(exact)
    expect(time).toHaveAttribute("aria-describedby", tooltip.id)
    expect(time).toHaveAccessibleDescription(exact)
    await user.keyboard("{Escape}")
    expect(time).toHaveFocus()
    expect(time).not.toHaveAttribute("aria-describedby")
    await user.tab()
    expect(
      within(alert).getByText("apiCredentialProfiles:expiry.replace"),
    ).toHaveFocus()
  })

  it("shows provider expiry actions without contradicting the provider", () => {
    const profile = buildProfile()
    profile.telemetrySnapshot!.facts!.usage = {
      expiresAt: Date.now() - 3600000,
    }
    renderListItem(profile)
    const alert = screen.getByRole("alert")
    expect(alert).toHaveAttribute("aria-live", "assertive")
    expect(within(alert).queryByRole("heading")).not.toBeInTheDocument()
    expect(alert).toHaveTextContent("apiCredentialProfiles:expiry.warning")
    expect(
      screen.queryByText(
        testI18n.t("apiCredentialProfiles:list.expirationStatus.none"),
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: testI18n.t("apiCredentialProfiles:expiry.replace"),
      }),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: testI18n.t("apiCredentialProfiles:expiry.pause"),
      }),
    ).toBeVisible()
  })

  it.each([
    ["fiveHour", 50, 180, "ahead", "2 hr"],
    ["fiveHour", 40, 180, "fast", "1 hr 20 min"],
    ["weekly", 50, 144 * 60, "fast", "1 day"],
    ["weekly", 50, 140 * 60, "fast", "1 day 4 hr"],
    ["fiveHour", 100, undefined, "idle", undefined],
    ["fiveHour", 50, 150, "normal", undefined],
  ] as const)(
    "shows %s pace with %s percent remaining and %s minutes to reset",
    (type, remainingPercent, minutes, label, duration) => {
      vi.useFakeTimers()
      const now = Date.now()
      const profile = buildProfile()
      profile.telemetrySnapshot!.facts = {
        quota: {
          windows: [
            {
              type,
              unit: { kind: "percent" },
              remainingPercent,
              observedAt: now,
              resetTime:
                minutes === undefined ? undefined : now + minutes * 60000,
            },
          ],
        },
      }
      renderListItem(profile)
      const badge = screen.getAllByText(enApiCredentialProfiles.pace[label])[0]!
      expect(badge).toBeVisible()
      if (label === "idle") expect(badge).not.toHaveAttribute("title")
      if (duration)
        expect(screen.getByText("Runs out in about " + duration)).toBeVisible()
      else expect(screen.queryByText(/Runs out in about/)).toBeNull()
    },
  )

  it("shows consumption pace in the summary and a projection in the meter", () => {
    const profile = buildProfile()
    const now = Date.now()
    profile.telemetrySnapshot!.facts = {
      quota: {
        windows: [
          {
            type: "fiveHour",
            unit: { kind: "percent" },
            remainingPercent: 10,
            observedAt: now,
            resetTime: now + 90 * 60000,
          },
        ],
      },
    }
    renderListItem(profile)
    expect(
      screen.getAllByText(testI18n.t("apiCredentialProfiles:pace.fast")),
    ).toHaveLength(2)
  })

  it("distinguishes expired credentials from credentials without an expiration date", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 30, 12).getTime())

    const expiredAt = new Date(2026, 6, 29).getTime()

    const { rerender } = renderListItem(buildProfile({ expiresAt: expiredAt }))

    expect(
      screen.getByText(
        testI18n.t("apiCredentialProfiles:list.expirationStatus.expired", {
          date: new Date(expiredAt).toLocaleDateString(),
        }),
      ),
    ).toBeInTheDocument()

    rerender(
      <ApiCredentialProfileListItem
        profile={buildProfile({ expiresAt: undefined })}
        verificationSummary={null}
        tagNames={[]}
        visibleKeys={new Set()}
        toggleKeyVisibility={vi.fn()}
        onCopyApiKey={vi.fn()}
        onCopyBundle={vi.fn()}
        onOpenModelManagement={vi.fn()}
        onVerify={vi.fn()}
        onVerifyCliSupport={vi.fn()}
        onRefreshTelemetry={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onExport={vi.fn()}
        isTelemetryRefreshing={false}
        managedSiteType="new-api"
        managedSiteLabel="New API"
        associationAvailability={
          API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY.Known
        }
      />,
    )

    expect(
      screen.getByText("apiCredentialProfiles:list.expirationStatus.none"),
    ).toBeInTheDocument()
  })

  it("explicitly marks missing balance from a successful usage source as not provided", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSuccessTime: 1,
          lastSyncTime: 1,
          source: "customReadOnlyEndpoint",
          facts: {
            usage: {
              todayRequests: {
                value: 42,
                unit: { kind: MEASUREMENT_UNIT_KINDS.Count, code: "requests" },
              },
            },
          },
        },
      }),
    )

    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
    ).toHaveTextContent("apiCredentialProfiles:telemetry.notProvided")
  })

  it("shows provider-native currency balances without converting them to USD", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          lastSuccessTime: 1,
          source: "deepSeekBalance",
          facts: {
            balances: [
              {
                amount: 12.34,
                unit: {
                  kind: MEASUREMENT_UNIT_KINDS.Money,
                  currency: CURRENCIES.CNY,
                  decimalPlaces: 2,
                },
                semantics: "cash",
                grantedAmount: 2,
                toppedUpAmount: 10.34,
                isAvailable: true,
              },
            ],
          },
        },
      }),
    )

    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
    ).toHaveTextContent(/12\.34/)
  })

  it("shows provider quota windows as meters in provider order", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          lastSuccessTime: 1,
          source: "kimiQuota",
          facts: {
            quota: {
              membershipLevel: "LEVEL_PRO",
              windows: [
                {
                  type: "fiveHour",
                  used: 25,
                  limit: 100,
                  remaining: 75,
                  remainingPercent: 75,
                  unit: {
                    kind: MEASUREMENT_UNIT_KINDS.Quota,
                    code: "provider-quota",
                    label: "Provider quota",
                  },
                },
                {
                  type: "weekly",
                  used: 200,
                  limit: 1000,
                  remaining: 800,
                  remainingPercent: 80,
                  unit: {
                    kind: MEASUREMENT_UNIT_KINDS.Quota,
                    code: "provider-quota",
                    label: "Provider quota",
                  },
                },
              ],
            },
          },
        },
      }),
    )

    const quota = screen.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.telemetryQuota,
    )
    expect(
      within(quota)
        .getAllByRole("progressbar")
        .map((bar) => bar.getAttribute("aria-valuenow")),
    ).toEqual(["75", "80"])
    expect(quota).toHaveTextContent(
      /quotaWindows\.fiveHour.*quotaWindows\.weekly/,
    )
  })

  it("colors a nearly drained quota window as critical", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          facts: {
            quota: {
              windows: [
                {
                  type: "weekly",
                  remainingPercent: 15,
                  resetTime: Date.now() + 60 * 60_000,
                  unit: { kind: MEASUREMENT_UNIT_KINDS.Percent },
                },
              ],
            },
          },
        },
      }),
    )

    const quota = screen.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.telemetryQuota,
    )
    expect(quota.querySelector('[data-slot="progress-indicator"]')).toHaveClass(
      "bg-destructive-indicator",
    )
  })

  it("shows a reset countdown and keeps the absolute time as a tooltip", () => {
    const resetTime = Date.now() + 2 * 3_600_000 + 30 * 60_000
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          source: "openCodeGoUsage",
          facts: {
            quota: {
              windows: [
                {
                  type: "fiveHour",
                  remainingPercent: 75,
                  resetTime,
                  unit: { kind: MEASUREMENT_UNIT_KINDS.Percent },
                },
              ],
            },
          },
        },
      }),
    )

    const quota = screen.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.telemetryQuota,
    )
    expect(quota).toHaveTextContent(
      "apiCredentialProfiles:telemetry.quotaWindows.countdown.hoursMinutes",
    )
    expect(quota.querySelector("[title]")).toHaveAttribute(
      "title",
      expect.stringContaining(String(new Date(resetTime).getFullYear())),
    )
  })

  it("surfaces the most urgent allowance on the collapsed header", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          facts: {
            quota: {
              windows: [
                { type: "fiveHour", remainingPercent: 90, unit: PERCENT_UNIT },
                { type: "weekly", remainingPercent: 15, unit: PERCENT_UNIT },
              ],
            },
          },
        },
      }),
    )

    const badge = screen.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.allowanceBadge,
    )
    expect(badge).toHaveTextContent(
      "apiCredentialProfiles:telemetry.allowance.quotaRemaining",
    )
    expect(badge.querySelector('span[aria-hidden="true"]')).toHaveClass(
      "bg-destructive-indicator",
    )
    expect(badge).toHaveAttribute(
      "aria-label",
      expect.stringContaining(
        "apiCredentialProfiles:telemetry.allowance.title",
      ),
    )
  })

  it("keeps the allowance badge quiet without monitored facts", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          facts: { models: { count: 2, preview: [] } },
        },
      }),
    )

    expect(
      screen.queryByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.allowanceBadge),
    ).toBeNull()
  })

  it("does not estimate runway from today's spend without scope and interval evidence", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          facts: {
            balances: [{ amount: 30, unit: USD_MONEY_UNIT, semantics: "cash" }],
            usage: { todayCost: { value: 3, unit: USD_MONEY_UNIT } },
          },
        },
      }),
    )

    expect(
      screen.queryByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalanceRunway,
      ),
    ).not.toBeInTheDocument()
  })

  it("omits the balance runway when today's spend is unknown", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          facts: {
            balances: [{ amount: 30, unit: USD_MONEY_UNIT, semantics: "cash" }],
          },
        },
      }),
    )

    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
    ).toHaveTextContent(/30\.00/)
    expect(
      screen.queryByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalanceRunway,
      ),
    ).toBeNull()
  })

  it("keeps a quota with an unavailable percentage neutral instead of claiming remaining allowance", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          facts: {
            quota: {
              windows: [
                {
                  type: "monthly",
                  unit: { kind: MEASUREMENT_UNIT_KINDS.Percent },
                  remainingPercent: NaN,
                },
              ],
            },
          },
        },
      }),
    )
    const quota = screen.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.telemetryQuota,
    )
    expect(quota).toHaveTextContent(
      "apiCredentialProfiles:telemetry.notProvided",
    )
    expect(within(quota).queryByRole("progressbar")).not.toBeInTheDocument()
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.allowanceBadge),
    ).not.toHaveTextContent(
      "apiCredentialProfiles:telemetry.allowance.quotaRemaining",
    )
  })

  it.each([0, -3])(
    "omits runway hints for an exhausted balance of %s",
    (amount) => {
      renderListItem(
        buildProfile({
          telemetrySnapshot: {
            attempts: [],
            health: { status: SiteHealthStatus.Healthy },
            lastSyncTime: 1,
            facts: {
              balances: [{ amount, unit: USD_MONEY_UNIT, semantics: "cash" }],
              usage: { todayCost: { value: 3, unit: USD_MONEY_UNIT } },
            },
          },
        }),
      )
      expect(
        screen.queryByTestId(
          API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalanceRunway,
        ),
      ).toBeNull()
      const badge = screen.getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.allowanceBadge,
      )
      expect(badge).not.toHaveTextContent(
        "apiCredentialProfiles:telemetry.allowance.balanceRunway",
      )
      expect(badge.querySelector('span[aria-hidden="true"]')).toHaveClass(
        "bg-neutral-indicator",
      )
    },
  )

  it("keeps explicit zero telemetry expanded", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          facts: {
            usage: {
              todayRequests: {
                value: 0,
                unit: { kind: MEASUREMENT_UNIT_KINDS.Count, code: "requests" },
              },
            },
          },
        },
      }),
    )

    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:telemetry.title",
      }),
    ).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.telemetryTodayRequests,
      ),
    ).toHaveTextContent("0")
  })

  it("labels TeamoRouter telemetry and explains the different balance and usage scopes", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          source: API_CREDENTIAL_TELEMETRY_SOURCES.TeamorouterUsage,
          health: { status: SiteHealthStatus.Healthy },
          attempts: [],
          lastSyncTime: 1,
          facts: {
            usage: { todayCost: { value: 0, unit: USD_MONEY_UNIT } },
          },
        },
      }),
    )
    expect(
      screen.getByText(
        "apiCredentialProfiles:telemetry.source.teamorouterUsage",
      ),
    ).toBeVisible()
    expect(
      screen.getByText("apiCredentialProfiles:telemetry.teamorouterScopeHint"),
    ).toBeVisible()
  })

  it("shows a provider total token count when split counters are unavailable", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1,
          facts: {
            usage: {
              todayTokens: {
                total: 12_000,
                unit: { kind: MEASUREMENT_UNIT_KINDS.Count, code: "tokens" },
              },
            },
          },
        },
      }),
    )

    expect(
      screen.getByText(/apiCredentialProfiles:telemetry\.todayTokens/),
    ).toBeInTheDocument()
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryPanel),
    ).toHaveTextContent("12.0K")
  })

  it("keeps a telemetry error visible when no metrics were collected", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Error },
          lastSyncTime: 1,
          lastError: "Usage endpoint unavailable",
        },
      }),
    )

    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:telemetry.title",
      }),
    ).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Usage endpoint unavailable",
    )
  })

  it("uses not provided fallbacks for model-only refreshed snapshots", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: { status: SiteHealthStatus.Healthy },
          lastSuccessTime: 1,
          lastSyncTime: 1,
          facts: {
            models: { count: 2, preview: ["gpt-4o", "o3"] },
          },
        },
      }),
    )

    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
    ).toHaveTextContent("apiCredentialProfiles:telemetry.notProvided")
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryTodayUsage),
    ).toHaveTextContent("apiCredentialProfiles:telemetry.notProvided")
    expect(
      screen.getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.telemetryTodayRequests,
      ),
    ).toHaveTextContent("apiCredentialProfiles:telemetry.notProvided")
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryModels),
    ).toHaveTextContent(
      testI18n.t("apiCredentialProfiles:telemetry.modelCount", { count: 2 }),
    )
  })

  it("collapses missing telemetry by default and lets the user reveal fallbacks", async () => {
    const user = userEvent.setup()
    renderListItem(buildProfile({ telemetrySnapshot: undefined }))

    const telemetryToggle = screen.getByRole("button", {
      name: "apiCredentialProfiles:telemetry.title",
    })
    expect(telemetryToggle).toHaveAttribute("aria-expanded", "false")
    expect(
      screen.getByRole("button", {
        name: "common:actions.refresh",
      }),
    ).toBeVisible()
    expect(
      screen.queryByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
    ).not.toBeInTheDocument()

    await user.click(telemetryToggle)

    expect(telemetryToggle).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
    ).toHaveTextContent("-")
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryTodayUsage),
    ).toHaveTextContent("-")
    expect(
      screen.getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.telemetryTodayRequests,
      ),
    ).toHaveTextContent("-")
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryModels),
    ).toHaveTextContent("-")
  })

  it("opens telemetry when a refresh adds the first detail value", () => {
    const { rerender } = renderListItem(
      buildProfile({ telemetrySnapshot: undefined }),
    )

    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:telemetry.title",
      }),
    ).toHaveAttribute("aria-expanded", "false")

    rerender(
      <ApiCredentialProfileListItem
        profile={buildProfile({
          telemetrySnapshot: {
            attempts: [],
            health: { status: SiteHealthStatus.Healthy },
            lastSyncTime: 2,
            facts: {
              balances: [
                {
                  amount: 7.5,
                  unit: {
                    kind: MEASUREMENT_UNIT_KINDS.Quota,
                    code: "usd-equivalent",
                    label: "USD-equivalent budget",
                  },
                  semantics: "budget-equivalent",
                },
              ],
            },
          },
        })}
        verificationSummary={null}
        tagNames={[]}
        visibleKeys={new Set()}
        toggleKeyVisibility={vi.fn()}
        onCopyApiKey={vi.fn()}
        onCopyBundle={vi.fn()}
        onOpenModelManagement={vi.fn()}
        onVerify={vi.fn()}
        onVerifyCliSupport={vi.fn()}
        onRefreshTelemetry={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onExport={vi.fn()}
        isTelemetryRefreshing={false}
        managedSiteType="new-api"
        managedSiteLabel="New API"
        associationAvailability={
          API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY.Known
        }
      />,
    )

    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:telemetry.title",
      }),
    ).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
    ).toBeVisible()
  })

  it("exposes localized health status text accessibly", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: {
            reason: "quota is low",
            status: SiteHealthStatus.Warning,
          },
          lastSyncTime: 1,
        },
      }),
    )

    expect(
      screen.getByLabelText(
        "apiCredentialProfiles:telemetry.health: account:healthStatus.warning: quota is low",
      ),
    ).toHaveAttribute("role", "img")
  })

  it("localizes the known insufficient-balance health reason", () => {
    renderListItem(
      buildProfile({
        telemetrySnapshot: {
          attempts: [],
          health: {
            reason: "insufficient-balance",
            status: SiteHealthStatus.Warning,
          },
          lastSyncTime: 1,
        },
      }),
    )

    expect(
      screen.getByRole("img", {
        name: /apiCredentialProfiles:telemetry\.health: account:healthStatus.warning:/,
      }),
    ).toHaveAttribute(
      "aria-label",
      expect.stringContaining(
        testI18n.t(
          "apiCredentialProfiles:telemetry.healthReasons.insufficientBalance",
        ),
      ),
    )
  })

  it("wires the telemetry refresh button and reflects the refreshing state", () => {
    const onRefreshTelemetry = vi.fn()

    const { rerender } = renderListItem(buildProfile(), { onRefreshTelemetry })

    fireEvent.click(
      screen.getByRole("button", {
        name: "common:actions.refresh",
      }),
    )

    expect(onRefreshTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({ id: "profile-1" }),
    )

    rerender(
      <ApiCredentialProfileListItem
        profile={buildProfile()}
        verificationSummary={null}
        tagNames={[]}
        visibleKeys={new Set()}
        toggleKeyVisibility={vi.fn()}
        onCopyApiKey={vi.fn()}
        onCopyBundle={vi.fn()}
        onOpenModelManagement={vi.fn()}
        onVerify={vi.fn()}
        onVerifyCliSupport={vi.fn()}
        onRefreshTelemetry={onRefreshTelemetry}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onExport={vi.fn()}
        isTelemetryRefreshing
        managedSiteType="new-api"
        managedSiteLabel="New API"
        associationAvailability={
          API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY.Known
        }
      />,
    )

    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:telemetry.refreshing",
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:telemetry.refreshing",
      }),
    ).toHaveAttribute("aria-busy", "true")
    expect(
      screen.getByText("apiCredentialProfiles:telemetry.refreshing"),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.verifyApi",
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.verifyApi",
      }),
    ).not.toHaveAttribute("aria-busy")

    fireEvent.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:telemetry.refreshing",
      }),
    )
    expect(onRefreshTelemetry).toHaveBeenCalledTimes(1)

    rerender(
      <ApiCredentialProfileListItem
        profile={buildProfile()}
        verificationSummary={null}
        tagNames={[]}
        visibleKeys={new Set()}
        toggleKeyVisibility={vi.fn()}
        onCopyApiKey={vi.fn()}
        onCopyBundle={vi.fn()}
        onOpenModelManagement={vi.fn()}
        onVerify={vi.fn()}
        onVerifyCliSupport={vi.fn()}
        onRefreshTelemetry={onRefreshTelemetry}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onExport={vi.fn()}
        isTelemetryRefreshing={false}
        managedSiteType="new-api"
        managedSiteLabel="New API"
        associationAvailability={
          API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY.Known
        }
      />,
    )

    expect(
      screen.getByRole("button", {
        name: "common:actions.refresh",
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole("button", {
        name: "common:actions.refresh",
      }),
    ).not.toHaveAttribute("aria-busy")
  })
  it("keeps the merged key's reminder actionable when the initial check and retry fail", async () => {
    const user = userEvent.setup()
    const storage = apiCredentialProfilesStorage
    const expiresAt = Date.now() + 3600000
    const twin = await storage.createProfile(
      buildProfile({ apiKey: "sk-twin" }),
    )
    const snapshot = {
      ...buildProfile().telemetrySnapshot!,
      facts: { usage: { expiresAt } },
    }
    await storage.updateTelemetrySnapshot(twin.id, snapshot)
    const original = await storage.createProfile(
      buildProfile({ expiresAt: Date.now() - 172800000 }),
    )
    vi.spyOn(telemetry, "refreshApiCredentialProfileTelemetry")
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementationOnce(async (id, expected) => {
        const admitted = await storage.beginTelemetryRefresh(id, expected)
        const { profile } = await storage.updateTelemetrySnapshot(
          id,
          {
            ...snapshot,
            source: undefined,
            facts: {},
            lastSyncTime: Date.now(),
          },
          admitted,
        )
        return profile.telemetrySnapshot!
      })
    const { rerenderWith } = renderListItem(original)
    const click = (action: string) =>
      user.click(screen.getByText("apiCredentialProfiles:expiry." + action))
    await click("replace")
    await user.type(
      screen.getByLabelText("apiCredentialProfiles:expiry.replace"),
      twin.apiKey,
    )
    await click("save")
    const reload = async () => {
      const profile = await storage.getProfileById(original.id)
      expect(profile?.apiKey).toBe(twin.apiKey)
      rerenderWith({ profile: profile! })
      return profile!
    }
    const saved = await reload()
    expect(saved.telemetrySnapshot?.facts?.usage?.expiresAt).toBe(expiresAt)
    expect(
      screen.getByText("apiCredentialProfiles:expiry.unknown"),
    ).toBeVisible()
    expect(screen.getByText(/allowanceAlert.lastConfirmedExpiry/)).toBeVisible()
    await click("pause")
    expect((await reload()).pausedExpiry).toBe(expiresAt)
    await click("retry")
    const retried = await reload()
    expect(retried.telemetrySnapshot?.lastConfirmedExpiry).toBe(expiresAt)
    expect(
      screen.getByText("apiCredentialProfiles:expiry.retryUnknown"),
    ).toBeVisible()
    expect(screen.getByText(/allowanceAlert.lastConfirmedExpiry/)).toBeVisible()
    await click("resume")
    expect((await reload()).pausedExpiry).toBeUndefined()
  })

  it("shows the previous date with pause and resume only while the check fails", async () => {
    const expiresAt = Date.now() - 60000
    const storage = apiCredentialProfilesStorage
    const original = await storage.createProfile(buildProfile())
    const snapshot = {
      ...buildProfile().telemetrySnapshot!,
      lastSyncTime: Date.now(),
      facts: { usage: { expiresAt } },
    }
    await storage.updateTelemetrySnapshot(original.id, snapshot)
    const { profile } = await storage.updateTelemetrySnapshot(original.id, {
      ...snapshot,
      source: undefined,
      facts: {},
    })
    const { rerenderWith } = renderListItem(profile)
    expect(screen.getByText(/allowanceAlert.lastConfirmedExpiry/)).toBeVisible()
    expect(
      screen.queryByText("apiCredentialProfiles:expiry.replace"),
    ).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByText("apiCredentialProfiles:expiry.pause"))
    })
    const saved = await storage.getProfileById(profile.id)
    expect(saved?.pausedExpiry).toBe(expiresAt)
    rerenderWith({ profile: saved! })
    await act(async () => {
      fireEvent.click(screen.getByText("apiCredentialProfiles:expiry.resume"))
    })
    expect(
      (await storage.getProfileById(profile.id))?.pausedExpiry,
    ).toBeUndefined()
    const success = await storage.updateTelemetrySnapshot(original.id, snapshot)
    rerenderWith({ profile: success.profile })
    expect(screen.queryByText(/allowanceAlert.lastConfirmedExpiry/)).toBeNull()
    expect(
      screen.getByText("apiCredentialProfiles:expiry.replace"),
    ).toBeVisible()
  })
})
