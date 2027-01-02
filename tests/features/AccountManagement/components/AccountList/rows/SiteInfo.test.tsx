import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import SiteInfo from "~/features/AccountManagement/components/AccountList/rows/SiteInfo"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { mergeCompatibilityCheckInStatus } from "~/services/checkin/autoCheckin/state"
import type { CheckInConfig, DisplaySiteData } from "~/types"
import {
  AuthTypeEnum,
  SiteHealthStatus,
  TEMP_WINDOW_HEALTH_STATUS_CODES,
} from "~/types"
import type { CheckInMethodStatus } from "~/types/checkIn"
import { formatLocaleDateTime } from "~/utils/core/formatters"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { infistarCheckIn } from "~~/tests/test-utils/infistar"
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

vi.mock("~/features/AccountManagement/dialogs/useDialogStateContext", () => ({
  useDialogStateContext: () => ({ openEditAccount: mockOpenEditAccount }),
  useAccountDialogActions: () => ({ openEditAccount: mockOpenEditAccount }),
}))
vi.mock("~/features/CheckIn/useCheckInRedetection", () => ({
  useCheckInRedetection: () => ({
    redetect: mockRedetect,
    isPending: false,
    selectionDialog: null,
  }),
}))

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, reject, resolve }
}

const createCheckIn = (input?: {
  checked?: boolean
  observedAt?: number
  customCheckIn?: CheckInConfig["customCheckIn"]
  supported?: boolean
}) => {
  const config = createCompatibilityCheckInConfig({
    siteType: SITE_TYPES.NEW_API,
    supported: input?.supported ?? typeof input?.checked === "boolean",
    automaticExecutionEnabled: true,
    customCheckIn: input?.customCheckIn,
  })

  return typeof input?.checked === "boolean"
    ? mergeCompatibilityCheckInStatus({
        config,
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        isCheckedInToday: input.checked,
        observedAt: input.observedAt ?? Date.now(),
      })
    : config
}

const mockGlobalEnabled = vi.hoisted(() => ({ value: true }))

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/UserPreferencesContext")>()
  return {
    ...actual,
    UserPreferencesProvider: ({ children }: { children: ReactNode }) =>
      children,
    useUserPreferencesContext: () => ({
      themeMode: "system",
      preferences: { autoCheckin: { globalEnabled: mockGlobalEnabled.value } },
      updateThemeMode: vi.fn().mockResolvedValue(true),
    }),
  }
})

const {
  accountActionsScenario,
  accountDataScenario,
  toastErrorMock,
  toastSuccessMock,
  mockOpenAccountBaseUrl,
  mockOpenEditAccount,
  mockRedetect,
  mockHandleRefreshAccount,
  mockHandleMarkCustomCheckInAsCheckedIn,
  mockOpenCheckInAndRedeem,
  mockOpenCheckInPage,
  mockOpenCustomCheckInPage,
  mockOpenSettingsTab,
  mockOpenProtectionBypassHistory,
  createTabMock,
  getLdohSearchUrlForAccountUrlMock,
} = vi.hoisted(() => ({
  accountActionsScenario: {
    refreshingAccountId: null as string | null,
  },
  accountDataScenario: {
    detectedSiteAccounts: [] as Array<{ id: string }>,
    getAccountContextBoost: vi.fn<
      () => "current-site" | "active-tab" | "open-tabs" | undefined
    >(() => undefined),
    isPinFeatureEnabled: false,
    isAccountPinned: vi.fn(() => false),
    togglePinAccount: vi.fn(),
  },
  toastErrorMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  mockOpenAccountBaseUrl: vi.fn(),
  mockOpenEditAccount: vi.fn(),
  mockRedetect: vi.fn(),
  mockHandleRefreshAccount: vi.fn(),
  mockHandleMarkCustomCheckInAsCheckedIn: vi.fn(),
  mockOpenCheckInAndRedeem: vi.fn(),
  mockOpenCheckInPage: vi.fn(),
  mockOpenCustomCheckInPage: vi.fn(),
  mockOpenSettingsTab: vi.fn().mockResolvedValue(undefined),
  mockOpenProtectionBypassHistory: vi.fn().mockResolvedValue(undefined),
  createTabMock: vi.fn(),
  getLdohSearchUrlForAccountUrlMock: vi.fn<
    (accountBaseUrl: string) => string | null
  >(() => null),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    error: toastErrorMock,
    success: toastSuccessMock,
  },
}))

vi.mock("~/components/Tooltip", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/components/Tooltip")>()

  return {
    ...actual,
    default: ({
      children,
      content,
      anchorAsChild,
    }: {
      children: ReactNode
      content: ReactNode
      anchorAsChild?: boolean
    }) =>
      anchorAsChild ? (
        <actual.default content={content} anchorAsChild>
          {children as React.ReactElement}
        </actual.default>
      ) : (
        <div
          role={typeof content === "string" ? "img" : undefined}
          aria-label={typeof content === "string" ? content : undefined}
          data-tooltip-content={typeof content === "string" ? content : ""}
        >
          {children}
          {typeof content === "string" ? null : content}
        </div>
      ),
  }
})

vi.mock("~/features/AccountManagement/data/AccountDataContext", () => ({
  useAccountDataContext: () => ({
    detectedAccount: null,
    detectedSiteAccounts: accountDataScenario.detectedSiteAccounts,
    getAccountContextBoost: accountDataScenario.getAccountContextBoost,
    isAccountPinned: accountDataScenario.isAccountPinned,
    togglePinAccount: accountDataScenario.togglePinAccount,
    isPinFeatureEnabled: accountDataScenario.isPinFeatureEnabled,
  }),
}))

vi.mock("~/features/AccountManagement/actions/AccountActionsContext", () => ({
  useAccountActionsContext: () => ({
    handleRefreshAccount: mockHandleRefreshAccount,
    refreshingAccountId: accountActionsScenario.refreshingAccountId,
    handleMarkCustomCheckInAsCheckedIn: mockHandleMarkCustomCheckInAsCheckedIn,
  }),
}))

vi.mock("~/features/LdohSiteLookup/hooks/LdohSiteLookupContext", () => ({
  useLdohSiteLookupContext: () => ({
    getLdohSearchUrlForAccountUrl: getLdohSearchUrlForAccountUrlMock,
  }),
}))

vi.mock("~/utils/browser/tabs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/tabs")>()
  return { ...actual, createTab: createTabMock }
})

vi.mock("~/utils/navigation/sitePages", () => ({
  openAccountBaseUrl: mockOpenAccountBaseUrl,
  openCheckInAndRedeem: mockOpenCheckInAndRedeem,
  openCheckInPage: mockOpenCheckInPage,
  openCustomCheckInPage: mockOpenCustomCheckInPage,
}))
vi.mock("~/utils/navigation", () => ({
  openSettingsTab: mockOpenSettingsTab,
  openProtectionBypassHistory: mockOpenProtectionBypassHistory,
}))

const buildSite = (overrides: Partial<DisplaySiteData> = {}) =>
  buildDisplaySiteData({
    id: "acc-1",
    disabled: false,
    name: "Site",
    username: "user",
    baseUrl: "https://example.com",
    siteType: SITE_TYPES.NEW_API,
    token: "token",
    userId: "1",
    authType: AuthTypeEnum.AccessToken,
    balance: { USD: 0, CNY: 0 },
    todayConsumption: { USD: 0, CNY: 0 },
    todayIncome: { USD: 0, CNY: 0 },
    todayTokens: { upload: 0, download: 0 },
    health: { status: SiteHealthStatus.Healthy },
    checkIn: createCheckIn({ supported: false }),
    ...overrides,
  })

describe("SiteInfo", () => {
  it("distinguishes matching Xiaoen identities without changing their labels", () => {
    const common = {
      siteType: SITE_TYPES.XIAOEN,
      name: "My Xiaoen",
      username: "member",
      userId: "123",
    }
    render(
      <>
        <SiteInfo
          site={buildSite({
            ...common,
            id: "free",
            baseUrl: "https://free.supxh.xin/dashboard",
          })}
        />
        <SiteInfo
          site={buildSite({
            ...common,
            id: "go",
            baseUrl: "https://go.toter.me",
          })}
        />
      </>,
    )
    expect(screen.getAllByText("My Xiaoen")).toHaveLength(2)
    expect(screen.getByTitle(/My Xiaoen.*free\.supxh\.xin/)).toBeVisible()
    expect(screen.queryByText("free.supxh.xin")).toBeNull()
    expect(screen.getByTitle(/My Xiaoen.*go\.toter\.me/)).toBeVisible()
    expect(screen.queryByText("go.toter.me")).toBeNull()
  })

  it("offers a refresh for a stale migrated check-in", async () => {
    const user = userEvent.setup()
    const checkIn = createCheckIn({ checked: true, observedAt: 1 })
    checkIn.methodKnowledge.methods[
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    ]!.status = {
      outcome: "known",
      availability: "enabled",
      today: "checked",
      evidence: { source: "legacy_migration", legacyObservedAt: 1 },
    }
    render(<SiteInfo site={buildSite({ checkIn })} />)
    await user.click(
      screen.getByRole("button", {
        name: "account:list.site.checkInStatusOutdated",
      }),
    )
    expect(mockHandleRefreshAccount).toHaveBeenCalledWith(
      expect.objectContaining({ id: "acc-1" }),
      true,
    )
  })

  it.each(["site", "custom"] as const)(
    "allows retry after %s check-in navigation fails",
    async (source) => {
      const user = userEvent.setup()
      const navigation =
        source === "site" ? mockOpenCheckInPage : mockOpenCheckInAndRedeem
      navigation.mockRejectedValueOnce(new Error("navigation failed"))
      render(
        <SiteInfo
          site={buildSite({
            checkIn: createCheckIn({
              checked: false,
              customCheckIn: {
                url: "https://example.com/checkin",
                isCheckedInToday: false,
              },
            }),
          })}
        />,
      )
      const button = screen.getByTestId(
        source === "site"
          ? ACCOUNT_MANAGEMENT_TEST_IDS.siteCheckInStatusButton
          : ACCOUNT_MANAGEMENT_TEST_IDS.customCheckInStatusButton,
      )
      await user.click(button)
      await waitFor(() => expect(navigation).toHaveBeenCalledTimes(1))
      expect(button).toBeEnabled()
      await user.click(button)
      await waitFor(() => expect(navigation).toHaveBeenCalledTimes(2))
    },
  )

  beforeEach(() => {
    mockGlobalEnabled.value = true
    vi.clearAllMocks()
    accountDataScenario.detectedSiteAccounts = []
    accountDataScenario.getAccountContextBoost.mockReturnValue(undefined)
    accountDataScenario.isPinFeatureEnabled = false
    accountDataScenario.isAccountPinned.mockReset()
    accountDataScenario.isAccountPinned.mockReturnValue(false)
    accountDataScenario.togglePinAccount.mockReset()
    accountActionsScenario.refreshingAccountId = null
    getLdohSearchUrlForAccountUrlMock.mockReturnValue(null)
    mockHandleRefreshAccount.mockReset()
    mockHandleRefreshAccount.mockResolvedValue(undefined)
  })

  it("shows an accessible open-tab boost hint and hides it outside sorted browsing", () => {
    accountDataScenario.getAccountContextBoost.mockReturnValue("open-tabs")
    const site = buildDisplaySiteData({ id: "open" })
    const { rerender } = render(<SiteInfo site={site} />)
    const badge = screen.getByText("account:list.site.openTabsBoost")
    expect(badge).toHaveAttribute("tabindex", "0")
    expect(badge).toHaveAccessibleDescription(
      "account:list.site.openTabsBoostHint",
    )
    rerender(<SiteInfo site={site} showContextBoost={false} />)
    expect(
      screen.queryByText("account:list.site.openTabsBoost"),
    ).not.toBeInTheDocument()
  })

  it("shares the related-page badge with accounts matched by the viewed tab", () => {
    accountDataScenario.getAccountContextBoost.mockReturnValue("active-tab")
    render(<SiteInfo site={buildDisplaySiteData({ id: "viewed" })} />)

    expect(
      screen.getByText("account:list.site.openTabsBoost"),
    ).toHaveAccessibleDescription("account:list.site.openTabsBoostHint")
    expect(
      screen.queryByText("account:list.site.currentSite"),
    ).not.toBeInTheDocument()
  })

  it("shows only the current-site hint when it is the winning boost", () => {
    accountDataScenario.getAccountContextBoost.mockReturnValue("current-site")
    render(<SiteInfo site={buildDisplaySiteData()} />)
    expect(
      screen.getByText("account:list.site.currentSite"),
    ).toHaveAccessibleDescription("account:list.site.currentSiteBoostHint")
    expect(
      screen.queryByText("account:list.site.openTabsBoost"),
    ).not.toBeInTheDocument()
  })

  it("shows a disabled badge and still opens the site URL", async () => {
    const user = userEvent.setup()

    render(<SiteInfo site={buildSite({ disabled: true })} />)

    expect(
      await screen.findByText("account:list.site.disabled"),
    ).toBeInTheDocument()

    const siteLinkButton = await screen.findByRole("button", { name: "Site" })

    // Regression: The link button must be able to shrink/truncate so it doesn't overlap the row action buttons.
    expect(siteLinkButton).toHaveClass("flex-1")
    expect(siteLinkButton).toHaveClass("shrink")
    expect(siteLinkButton).not.toHaveClass("w-full")

    await user.click(siteLinkButton)
    expect(mockOpenAccountBaseUrl).toHaveBeenCalledTimes(1)
    expect(mockOpenAccountBaseUrl).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "https://example.com" }),
    )
  })

  it("renders an external link indicator and open-site tooltip description on the site button", async () => {
    const user = userEvent.setup()

    render(
      <SiteInfo
        site={buildSite({
          name: "My Provider",
          baseUrl: "https://provider.example.com",
        })}
      />,
    )

    const siteLinkButton = await screen.findByRole("button", {
      name: "My Provider",
    })
    expect(siteLinkButton).toHaveAccessibleDescription(
      "account:actions.openSite: My Provider (https://provider.example.com)",
    )

    const icon = siteLinkButton.querySelector("svg")
    expect(icon).toBeInTheDocument()
    expect(icon).toHaveAttribute("aria-hidden", "true")

    await user.click(siteLinkButton)
    expect(mockOpenAccountBaseUrl).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "https://provider.example.com" }),
    )
  })

  it("falls back to only the URL in the open-site tooltip description when name matches URL", async () => {
    render(
      <SiteInfo
        site={buildSite({
          name: "https://provider.example.com",
          baseUrl: "https://provider.example.com",
        })}
      />,
    )

    const siteLinkButton = await screen.findByRole("button", {
      name: "https://provider.example.com",
    })
    expect(siteLinkButton).toHaveAccessibleDescription(
      "account:actions.openSite: https://provider.example.com",
    )
  })

  it.each([
    [false, "warning"],
    [true, "secondary"],
  ] as const)(
    "opens the type field from an unrecognized badge (disabled %s)",
    async (disabled, variant) => {
      const site = buildSite({ siteType: SITE_TYPES.UNKNOWN, disabled })
      render(<SiteInfo site={site} />)
      const badge = screen.getByRole("button", { name: /unrecognized/i })
      expect(badge).toHaveAttribute("data-variant", variant)
      await userEvent.setup().click(badge)
      expect(mockOpenEditAccount).toHaveBeenCalledWith(site, {
        focusSection: "site-info",
      })
    },
  )

  it("shows the raw site type in the account row", () => {
    render(<SiteInfo site={buildSite({ siteType: SITE_TYPES.SUB2API })} />)

    const siteTypeBadge = screen.getByText(SITE_TYPES.SUB2API)

    expect(siteTypeBadge).toBeVisible()
    expect(siteTypeBadge.parentElement).toHaveAttribute(
      "data-tooltip-content",
      `account:list.site.siteType: ${SITE_TYPES.SUB2API}`,
    )
  })

  it("renders plain tags without search highlights", () => {
    render(<SiteInfo site={buildSite({ tags: ["team", "backup"] })} />)

    const tags = screen.getByTitle("team, backup")

    expect(tags).toHaveTextContent("team, backup")
    expect(tags.querySelector("mark")).toBeNull()
  })

  it("renders the neutral health indicator for an unknown health status", () => {
    render(
      <SiteInfo
        site={buildSite({
          health: { status: "unexpected-status" as SiteHealthStatus },
        })}
      />,
    )

    const healthButton = screen.getByRole("button", {
      name: "account:list.site.refreshHealthStatus",
    })

    expect(healthButton.querySelector('[aria-hidden="true"]')).toHaveClass(
      "bg-neutral-indicator",
    )
  })

  it("renders a formatted created-time row", () => {
    const createdAt = Date.now() - 300_000
    const expected = formatLocaleDateTime(
      createdAt,
      "common:labels.notAvailable",
    )

    render(
      <SiteInfo site={buildSite({ created_at: createdAt })} showCreatedAt />,
    )

    expect(screen.getByRole("time")).toHaveTextContent("5 minutes ago")
    expect(
      screen.getByTitle(`account:list.header.createdAt: ${expected}`),
    ).toBeInTheDocument()
  })

  it("falls back when created time is unavailable", () => {
    render(<SiteInfo site={buildSite({ created_at: 0 })} showCreatedAt />)

    expect(
      screen.getByTitle(
        "account:list.header.createdAt: common:labels.notAvailable",
      ),
    ).toHaveTextContent(
      "account:list.header.createdAt: common:labels.notAvailable",
    )
  })

  it("hides created time when created-time sorting is not active", () => {
    render(<SiteInfo site={buildSite({ created_at: 123 })} />)

    expect(
      screen.queryByText(/account:list.header.createdAt:/),
    ).not.toBeInTheDocument()
  })

  it("shows a neutral pending check-in indicator when the last check-in status detection is not today", async () => {
    const user = userEvent.setup()
    const dateNowSpy = vi
      .spyOn(Date, "now")
      .mockReturnValue(new Date(2026, 0, 2, 10, 0, 0).getTime())

    try {
      mockHandleRefreshAccount.mockClear()

      render(
        <SiteInfo
          site={buildSite({
            checkIn: createCheckIn({
              checked: true,
              observedAt: new Date(2026, 0, 1, 12, 0, 0).getTime(),
            }),
          })}
        />,
      )

      const staleStatusButton = await screen.findByRole("button", {
        name: "account:list.site.checkInStatusOutdated",
      })
      expect(staleStatusButton.querySelector("svg")).toHaveClass(
        "text-neutral-indicator",
      )
      expect(
        screen.queryByRole("button", {
          name: "account:list.site.checkedInToday",
        }),
      ).not.toBeInTheDocument()

      await user.click(staleStatusButton)

      expect(mockHandleRefreshAccount).toHaveBeenCalledTimes(1)
      expect(mockHandleRefreshAccount).toHaveBeenCalledWith(
        expect.objectContaining({ id: "acc-1" }),
        true,
      )
    } finally {
      dateNowSpy.mockRestore()
    }
  })

  it.each<{
    scenario: string
    supported: boolean
    status?: CheckInMethodStatus
    expectedLabel: string
  }>([
    {
      scenario: "unsupported site with automatic intent",
      supported: false,
      expectedLabel: "account:list.site.checkInNeedsConfiguration",
    },
    {
      scenario: "disabled check-in without today's status",
      expectedLabel: "account:list.site.checkInSiteDisabled",
      supported: true,
      status: {
        outcome: "known",
        availability: "disabled",
        evidence: { source: "probe", observedAt: Date.now() },
      },
    },
    {
      scenario: "disabled check-in with a not-checked status",
      expectedLabel: "account:list.site.checkInSiteDisabled",
      supported: true,
      status: {
        outcome: "known",
        availability: "disabled",
        today: "not_checked",
        evidence: { source: "probe", observedAt: Date.now() },
      },
    },
    {
      scenario: "disabled check-in after checking in today",
      expectedLabel: "account:list.site.checkedInToday",
      supported: true,
      status: {
        outcome: "known",
        availability: "disabled",
        today: "checked",
        evidence: { source: "probe", observedAt: Date.now() },
      },
    },
    {
      scenario: "disabled check-in with an outdated status",
      expectedLabel: "account:list.site.checkInSiteDisabled",
      supported: true,
      status: {
        outcome: "known",
        availability: "disabled",
        today: "checked",
        evidence: { source: "probe", observedAt: 1 },
      },
    },
  ])(
    "explains site check-in state for $scenario",
    ({ supported, status, expectedLabel }) => {
      const checkIn = createCheckIn({ supported })
      if (status) {
        checkIn.methodKnowledge.methods[
          AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
        ]!.status = status
      }
      render(
        <SiteInfo
          site={buildSite({
            checkIn,
          })}
        />,
      )

      expect(screen.getByRole("button", { name: expectedLabel })).toBeVisible()
    },
  )

  it.each([
    ["autoCheckin:methods.infistar.blocked", false],
    ["autoCheckin:methods.infistar.paymentRequired", true],
  ] as const)("explains %s in the account row", (message, custom) => {
    const checkIn = infistarCheckIn(message)
    if (custom) checkIn.nativePagePath = "/custom"
    render(
      <SiteInfo
        site={buildSite({ baseUrl: "https://infistar.cc", checkIn })}
      />,
    )
    const hint = custom ? "openCustomCheckInPage" : "openCheckInPage"
    expect(
      screen.getByRole("button", {
        name: message + " · account:list.site." + hint,
      }),
    ).toBeVisible()
  })

  it("shows a concise restriction reason and opens the confirmed details by keyboard focus", async () => {
    const checkIn = infistarCheckIn(
      "autoCheckin:methods.infistar.paymentRequired",
    )
    const status =
      checkIn.methodKnowledge.methods[
        AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
      ]?.status
    if (status?.outcome !== "known") throw new Error("Missing status")
    status.evidence = { source: "probe", observedAt: Date.now() }
    render(
      <SiteInfo
        site={buildSite({ baseUrl: "https://infistar.cc", checkIn })}
      />,
    )

    expect(
      screen.queryByText("account:filter.checkIn.reason.paymentRequired"),
    ).not.toBeInTheDocument()
    const details = screen.getByRole("button", {
      name: "account:list.site.checkInDetails",
    })
    act(() => details.focus())
    expect(
      screen.getByRole("dialog", {
        name: "account:list.site.checkInDetails",
      }),
    ).toBeVisible()
    expect(
      screen.getByText("autoCheckin:methods.infistar.paymentRequired"),
    ).toBeVisible()
    expect(
      within(
        screen.getByRole("dialog", {
          name: "account:list.site.checkInDetails",
        }),
      ).getByText("account:filter.checkIn.reason.paymentRequired"),
    ).toBeVisible()
    expect(
      screen.getByText(/account:list.site.checkInRestrictionConfirmed/),
    ).toBeVisible()
    await userEvent.setup().click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "account:list.site.openCheckInPage",
      }),
    )
    expect(mockOpenCheckInPage).toHaveBeenCalledOnce()
  })

  it("labels manual-only sites separately and distinguishes details from the status action", () => {
    render(<SiteInfo site={buildSite({ siteType: SITE_TYPES.NOFXONE })} />)

    expect(
      screen.queryByText("account:filter.checkIn.manual-only"),
    ).not.toBeInTheDocument()
    const statusAction = screen.getByRole("button", {
      name: "accountDialog:form.checkIn.status.manualOnly",
    })
    const details = screen.getByRole("button", {
      name: "account:list.site.checkInDetails",
    })
    expect(details).toBeVisible()
    expect(statusAction.querySelector("svg")?.innerHTML).not.toEqual(
      details.querySelector("svg")?.innerHTML,
    )
    act(() => details.focus())
    expect(
      screen.getByRole("dialog", {
        name: "account:list.site.checkInDetails",
      }),
    ).toBeVisible()
    expect(
      within(
        screen.getByRole("dialog", {
          name: "account:list.site.checkInDetails",
        }),
      ).getByText("account:filter.checkIn.manual-only"),
    ).toBeVisible()
  })

  it("uses the reward fallback when Infistar supplies no eligibility explanation", () => {
    const checkIn = infistarCheckIn()
    const status =
      checkIn.methodKnowledge.methods[
        AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
      ]?.status
    if (status?.outcome === "known") delete status.availabilityMessage
    render(
      <SiteInfo
        site={buildSite({ baseUrl: "https://infistar.cc", checkIn })}
      />,
    )
    expect(
      screen.getByRole("button", {
        name: /account:filter.checkIn.reward-unavailable/,
      }),
    ).toBeVisible()
  })

  it.each(["checked", "not_checked"] as const)(
    "explains a failed query with a last confirmed %s result",
    (today) => {
      const checkIn = createCheckIn({ supported: true })
      checkIn.methodKnowledge.methods[
        AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      ]!.status = {
        outcome: "unknown",
        reason: "network",
        attemptedAt: Date.now(),
        lastKnown: {
          outcome: "known",
          today,
          evidence: { source: "probe", observedAt: 1 },
        },
      }
      render(<SiteInfo site={buildSite({ checkIn })} />)
      expect(
        screen.getByRole("button", {
          name: new RegExp(
            today === "checked"
              ? "checkInLastKnownChecked"
              : "checkInLastKnownNotChecked",
          ),
        }),
      ).toHaveAccessibleName(/checkInStatusFailed/)
    },
  )

  it("shows a retry action for a failed query even when automatic check-in is off", async () => {
    const checkIn = createCheckIn({ supported: true })
    checkIn.automaticExecutionEnabled = false
    checkIn.methodKnowledge.methods[
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    ]!.status = {
      outcome: "unknown",
      reason: "permission_denied",
      attemptedAt: Date.now(),
    }
    render(<SiteInfo site={buildSite({ checkIn })} />)
    const retry = screen.getByRole("button", {
      name: "account:list.site.checkInStatusFailed",
    })
    expect(retry.querySelector("svg")).toHaveClass("text-warning-indicator")
    await userEvent.setup().click(retry)
    expect(mockHandleRefreshAccount).toHaveBeenCalledWith(
      expect.objectContaining({ id: "acc-1" }),
      true,
    )
  })

  it("offers the manual task page for an enabled NofxOne account", () => {
    render(<SiteInfo site={buildSite({ siteType: SITE_TYPES.NOFXONE })} />)
    expect(
      screen.getByRole("button", {
        name: "accountDialog:form.checkIn.status.manualOnly",
      }),
    ).toBeEnabled()
  })

  it("explains how to reach the manual task page after enabling a disabled NofxOne account", () => {
    render(
      <SiteInfo
        site={buildSite({ siteType: SITE_TYPES.NOFXONE, disabled: true })}
      />,
    )
    const action = screen.getByRole("button", {
      name: "account:list.site.checkInManualOnlyDisabled",
    })
    expect(action).toBeDisabled()
    expect(action).not.toHaveAttribute("aria-description")
  })

  it("opens the site instead of offering a futile refresh for methods without status readback", async () => {
    const checkIn = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.ANYROUTER,
      supported: true,
      automaticExecutionEnabled: false,
    })
    render(
      <SiteInfo
        site={buildSite({ siteType: SITE_TYPES.ANYROUTER, checkIn })}
      />,
    )
    const action = screen.getByRole("button", {
      name: "account:list.site.checkInStatusManual",
    })
    expect(action.querySelector("svg")).toHaveClass("text-neutral-indicator")
    mockHandleRefreshAccount.mockClear()
    await userEvent.setup().click(action)
    expect(mockHandleRefreshAccount).not.toHaveBeenCalled()
  })

  it("opens configuration instead of refreshing an account with automation enabled but no selected method", async () => {
    render(
      <SiteInfo
        site={buildSite({ checkIn: createCheckIn({ supported: false }) })}
      />,
    )
    const action = screen.getByRole("button", {
      name: "account:list.site.checkInNeedsConfiguration",
    })
    expect(action.querySelector("svg")).toHaveClass("text-warning-indicator")
    await userEvent.setup().click(action)
    expect(mockOpenEditAccount).toHaveBeenCalledWith(
      expect.objectContaining({ id: "acc-1" }),
      { focusSection: "check-in" },
    )
    expect(mockHandleRefreshAccount).not.toHaveBeenCalled()
  })
  it("redetects an invalid selected method instead of refreshing balance data", async () => {
    const checkIn = createCheckIn({ supported: true })
    checkIn.methodKnowledge.methods[
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    ]!.detection = {
      outcome: "unsupported",
      evidence: { source: "probe", observedAt: Date.now() },
    }
    render(<SiteInfo site={buildSite({ checkIn })} />)
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: "account:list.site.checkInNeedsRedetection",
      }),
    )
    expect(mockRedetect).toHaveBeenCalledOnce()
    expect(mockHandleRefreshAccount).not.toHaveBeenCalled()
  })
  it("keeps today's result primary and exposes the independent automation detail", () => {
    const checkIn = createCheckIn({ checked: true })
    checkIn.automaticExecutionEnabled = false
    render(<SiteInfo site={buildSite({ checkIn })} />)
    expect(
      screen.getByRole("button", { name: "account:list.site.checkedInToday" }),
    ).toHaveAttribute(
      "aria-description",
      "account:list.site.checkInAutomationDisabled",
    )
  })

  it("shows globally paused automation as neutral configuration rather than an active execution failure", () => {
    mockGlobalEnabled.value = false
    render(
      <SiteInfo
        site={buildSite({ checkIn: createCheckIn({ supported: false }) })}
      />,
    )
    const action = screen.getByRole("button", {
      name: "account:list.site.checkInNeedsConfiguration",
    })
    expect(action.querySelector("svg")).toHaveClass("text-neutral-indicator")
    expect(action).toHaveAttribute(
      "aria-description",
      "account:list.site.checkInAutomationGloballyDisabled",
    )
  })

  it("keeps custom check-in visible when the selected site method has no status", () => {
    render(
      <SiteInfo
        site={buildSite({
          checkIn: createCheckIn({
            supported: true,
            customCheckIn: {
              url: "https://example.com/checkin",
              isCheckedInToday: false,
            },
          }),
        })}
      />,
    )

    expect(
      screen.getByRole("button", {
        name: "account:list.site.notCheckedInToday",
      }),
    ).toBeVisible()
    expect(
      screen
        .getByRole("button", {
          name: "account:list.site.notCheckedInToday",
        })
        .querySelector("svg"),
    ).toHaveClass("text-neutral-indicator")
    expect(
      screen.getByRole("button", {
        name: "account:list.site.checkInStatusPending",
      }),
    ).toBeVisible()
  })

  it("labels a device limit without claiming the account checked in", () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn
    const evidence = { source: "probe" as const, observedAt: Date.now() }
    render(
      <SiteInfo
        site={buildSite({
          siteType: SITE_TYPES.SUB2API,
          baseUrl: "https://kakouai.com",
          checkIn: {
            automaticExecutionEnabled: true,
            selection: { mode: "automatic", methodId },
            methodKnowledge: {
              methods: {
                [methodId]: {
                  detection: { outcome: "matched", evidence },
                  status: {
                    outcome: "known",
                    today: "not_checked",
                    availability: "enabled",
                    deviceClaimedToday: true,
                    evidence,
                  },
                },
              },
            },
          },
        })}
      />,
    )
    expect(
      screen.getByRole("button", {
        name: "autoCheckin:skipReasons.device_claimed_today",
      }),
    ).toBeVisible()
  })

  it("shows the normal check-in indicator when status was detected today", async () => {
    const dateNowSpy = vi
      .spyOn(Date, "now")
      .mockReturnValue(new Date(2026, 0, 2, 10, 0, 0).getTime())

    try {
      render(
        <SiteInfo
          site={buildSite({
            checkIn: createCheckIn({
              checked: false,
              observedAt: new Date(2026, 0, 2, 9, 0, 0).getTime(),
            }),
          })}
        />,
      )

      expect(
        await screen.findByRole("button", {
          name: "account:list.site.notCheckedInToday",
        }),
      ).toBeInTheDocument()
      expect(
        screen.queryByRole("button", {
          name: "account:list.site.checkInStatusOutdated",
        }),
      ).not.toBeInTheDocument()
    } finally {
      dateNowSpy.mockRestore()
    }
  })

  it("keeps provider and custom check-in actions independently actionable", async () => {
    const user = userEvent.setup()
    const dateNowSpy = vi
      .spyOn(Date, "now")
      .mockReturnValue(new Date(2026, 0, 2, 10, 0, 0).getTime())

    try {
      render(
        <SiteInfo
          site={buildSite({
            checkIn: createCheckIn({
              checked: true,
              observedAt: new Date(2026, 0, 2, 9, 0, 0).getTime(),
              customCheckIn: {
                url: "https://check-in.example.invalid",
                isCheckedInToday: true,
                openRedeemWithCheckIn: false,
              },
            }),
          })}
        />,
      )

      const siteCheckInAction = await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.siteCheckInStatusButton,
      )
      const customCheckInAction = await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.customCheckInStatusButton,
      )

      await user.click(siteCheckInAction)
      expect(mockOpenCheckInPage).toHaveBeenCalledWith(
        expect.objectContaining({ id: "acc-1" }),
      )
      expect(mockHandleMarkCustomCheckInAsCheckedIn).not.toHaveBeenCalled()

      await user.click(customCheckInAction)
      expect(mockHandleMarkCustomCheckInAsCheckedIn).toHaveBeenCalledWith(
        expect.objectContaining({ id: "acc-1" }),
      )
      expect(mockOpenCustomCheckInPage).toHaveBeenCalledWith(
        expect.objectContaining({ id: "acc-1" }),
      )
    } finally {
      dateNowSpy.mockRestore()
    }
  })

  it("hides View on LDOH when no match is available", async () => {
    getLdohSearchUrlForAccountUrlMock.mockReturnValue(null)

    render(<SiteInfo site={buildSite({ id: "acc-ldoh-1" })} />)

    expect(screen.queryByRole("button", { name: /viewOnLdoh/ })).toBeNull()
  })

  it("shows View on LDOH when match is available", async () => {
    const user = userEvent.setup()
    createTabMock.mockClear()

    const ldohUrl = "https://ldoh.105117.xyz/?q=example.com"
    getLdohSearchUrlForAccountUrlMock.mockReturnValue(ldohUrl)

    render(<SiteInfo site={buildSite({ id: "acc-ldoh-2" })} />)

    const ldohButton = await screen.findByRole("button", {
      name: /viewOnLdoh/,
    })
    await user.click(ldohButton)

    expect(createTabMock).toHaveBeenCalledWith(ldohUrl, true)
  })

  it("opens the related settings tab from the health reason tooltip while preserving return history", async () => {
    const user = userEvent.setup()

    render(
      <SiteInfo
        site={buildSite({
          health: {
            status: SiteHealthStatus.Warning,
            code: TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED,
            reason: "Permission required",
          },
        })}
      />,
    )

    await user.hover(
      screen.getByRole("button", {
        name: "account:list.site.refreshHealthStatus",
      }),
    )

    await user.click(
      await screen.findByRole("button", {
        name: "Permission required",
      }),
    )

    expect(mockOpenSettingsTab).toHaveBeenCalledWith("permissions", {
      preserveHistory: true,
    })
  })

  it("opens the shield settings anchor from the disabled temp-window health reason", async () => {
    const user = userEvent.setup()

    render(
      <SiteInfo
        site={buildSite({
          health: {
            status: SiteHealthStatus.Warning,
            code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
            reason: "Temp window fallback disabled",
          },
        })}
      />,
    )

    await user.hover(
      screen.getByRole("button", {
        name: "account:list.site.refreshHealthStatus",
      }),
    )

    await user.click(
      await screen.findByRole("button", {
        name: "Temp window fallback disabled",
      }),
    )

    expect(mockOpenSettingsTab).toHaveBeenCalledWith("refresh", {
      anchor: "shield-settings",
      preserveHistory: true,
    })
  })

  it.each(Object.values(TEMP_WINDOW_HEALTH_STATUS_CODES))(
    "opens history from the %s health warning without refreshing the account",
    async (code) => {
      const user = userEvent.setup()
      render(
        <SiteInfo
          site={buildSite({
            health: {
              status: SiteHealthStatus.Warning,
              code,
              reason: "Temporary browser context could not be used",
            },
          })}
        />,
      )

      await user.click(
        screen.getByRole("button", { name: "shieldBypass:history.open" }),
      )

      expect(mockOpenProtectionBypassHistory).toHaveBeenCalledTimes(1)
      expect(mockHandleRefreshAccount).not.toHaveBeenCalled()
      expect(mockOpenSettingsTab).not.toHaveBeenCalled()
    },
  )

  it("does not suggest shield history for an unrelated health warning", () => {
    render(
      <SiteInfo
        site={buildSite({
          health: { status: SiteHealthStatus.Warning, reason: "HTTP 500" },
        })}
      />,
    )

    expect(
      screen.queryByRole("button", { name: "shieldBypass:history.open" }),
    ).not.toBeInTheDocument()
  })

  it("shows a toast when opening the related settings tab fails", async () => {
    const user = userEvent.setup()
    mockOpenSettingsTab.mockRejectedValueOnce(new Error("settings page failed"))

    render(
      <SiteInfo
        site={buildSite({
          health: {
            status: SiteHealthStatus.Warning,
            code: TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED,
            reason: "Permission required",
          },
        })}
      />,
    )

    await user.hover(
      screen.getByRole("button", {
        name: "account:list.site.refreshHealthStatus",
      }),
    )

    await user.click(
      await screen.findByRole("button", {
        name: "Permission required",
      }),
    )

    await vi.waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith("settings page failed")
    })
  })

  it("renders current-site metadata, highlighted fragments, and supports unpinning", async () => {
    const user = userEvent.setup()

    accountDataScenario.detectedSiteAccounts = [{ id: "acc-current" }]
    accountDataScenario.isPinFeatureEnabled = true
    accountDataScenario.isAccountPinned.mockReturnValue(true)
    accountDataScenario.togglePinAccount.mockResolvedValue(true)

    render(
      <SiteInfo
        site={buildSite({
          id: "acc-current",
          name: "Example Site",
          username: "alice",
          notes: "Remember this account",
          tags: ["vip", "ops"],
          checkIn: createCheckIn({
            supported: false,
            customCheckIn: {
              url: "https://example.com/checkin",
              redeemUrl: "https://example.com/redeem",
            },
          }),
        })}
        highlights={{
          name: [
            { text: "Example", highlighted: true },
            { text: " Site", highlighted: false },
          ],
          username: [{ text: "alice", highlighted: true }],
          baseUrl: [{ text: "https://example.com", highlighted: true }],
          customCheckInUrl: [
            { text: "https://example.com/checkin", highlighted: true },
          ],
          customRedeemUrl: [
            { text: "https://example.com/redeem", highlighted: true },
          ],
          tags: [{ text: "vip, ops", highlighted: true }],
        }}
      />,
    )

    expect(
      await screen.findByText("account:list.site.currentSite"),
    ).toBeInTheDocument()
    expect(screen.getByTitle("Remember this account")).toBeInTheDocument()
    expect(screen.getByTitle("vip, ops")).toBeInTheDocument()
    expect(screen.getByTitle("https://example.com")).toBeInTheDocument()
    expect(screen.getByTitle("https://example.com/checkin")).toBeInTheDocument()
    expect(screen.getByTitle("https://example.com/redeem")).toBeInTheDocument()
    expect(document.querySelectorAll("mark")).toHaveLength(6)

    await user.click(
      screen.getByRole("button", { name: "account:actions.unpin" }),
    )

    expect(accountDataScenario.togglePinAccount).toHaveBeenCalledWith(
      "acc-current",
    )
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "messages:toast.success.accountUnpinned",
    )
  })

  it("opens the site check-in page when the provider reports a successful check-in today", async () => {
    const user = userEvent.setup()
    const dateNowSpy = vi
      .spyOn(Date, "now")
      .mockReturnValue(new Date(2026, 0, 2, 10, 0, 0).getTime())

    try {
      render(
        <SiteInfo
          site={buildSite({
            checkIn: createCheckIn({
              checked: true,
              observedAt: new Date(2026, 0, 2, 8, 0, 0).getTime(),
            }),
          })}
        />,
      )

      await user.click(
        await screen.findByRole("button", {
          name: "account:list.site.checkedInToday",
        }),
      )

      expect(mockOpenCheckInPage).toHaveBeenCalledWith(
        expect.objectContaining({ id: "acc-1" }),
      )
    } finally {
      dateNowSpy.mockRestore()
    }
  })

  it("opens the combined redeem flow for custom check-ins by default", async () => {
    const user = userEvent.setup()

    render(
      <SiteInfo
        site={buildSite({
          checkIn: createCheckIn({
            supported: false,
            customCheckIn: {
              url: "https://example.com/checkin",
              isCheckedInToday: true,
            },
          }),
        })}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "account:list.site.checkedInToday",
      }),
    )

    expect(mockHandleMarkCustomCheckInAsCheckedIn).toHaveBeenCalledWith(
      expect.objectContaining({ id: "acc-1" }),
    )
    expect(mockOpenCheckInAndRedeem).toHaveBeenCalledWith(
      expect.objectContaining({ id: "acc-1" }),
    )
    expect(mockOpenCustomCheckInPage).not.toHaveBeenCalled()
  })

  it("opens only the custom check-in page when redeem pairing is disabled", async () => {
    const user = userEvent.setup()

    render(
      <SiteInfo
        site={buildSite({
          checkIn: createCheckIn({
            supported: false,
            customCheckIn: {
              url: "https://example.com/checkin",
              isCheckedInToday: false,
              openRedeemWithCheckIn: false,
            },
          }),
        })}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "account:list.site.notCheckedInToday",
      }),
    )

    expect(mockHandleMarkCustomCheckInAsCheckedIn).toHaveBeenCalledWith(
      expect.objectContaining({ id: "acc-1" }),
    )
    expect(mockOpenCustomCheckInPage).toHaveBeenCalledWith(
      expect.objectContaining({ id: "acc-1" }),
    )
    expect(mockOpenCheckInAndRedeem).not.toHaveBeenCalled()
  })

  it("suppresses check-in actions and health refresh when the account is disabled", async () => {
    const user = userEvent.setup()

    render(
      <SiteInfo
        site={buildSite({
          disabled: true,
          checkIn: createCheckIn({
            checked: true,
            observedAt: new Date(2026, 0, 2, 8, 0, 0).getTime(),
            customCheckIn: {
              url: "https://example.com/checkin",
              isCheckedInToday: true,
            },
          }),
        })}
      />,
    )

    expect(
      screen.queryByRole("button", {
        name: "account:list.site.checkedInToday",
      }),
    ).toBeDisabled()

    const healthButton = screen.getByRole("button", {
      name: "account:list.site.refreshHealthStatus",
    })
    expect(healthButton).toHaveClass("cursor-not-allowed")

    await user.click(healthButton)

    expect(mockHandleRefreshAccount).not.toHaveBeenCalled()
  })

  it("marks only stale check-in refresh busy and restores both refresh controls after rejection", async () => {
    const user = userEvent.setup()
    const deferredRefresh = createDeferred<void>()
    mockHandleRefreshAccount.mockReturnValueOnce(deferredRefresh.promise)

    render(
      <SiteInfo
        site={buildSite({
          checkIn: createCheckIn({ checked: true, observedAt: 1 }),
        })}
      />,
    )

    const staleCheckInButton = screen.getByRole("button", {
      name: "account:list.site.checkInStatusOutdated",
    })
    const healthButton = screen.getByRole("button", {
      name: "account:list.site.refreshHealthStatus",
    })

    await user.click(staleCheckInButton)

    expect(staleCheckInButton).toHaveAttribute("aria-busy", "true")
    expect(staleCheckInButton).toBeDisabled()
    expect(healthButton).toBeDisabled()
    expect(healthButton).not.toHaveAttribute("aria-busy")

    await user.click(staleCheckInButton)
    await user.click(healthButton)
    expect(mockHandleRefreshAccount).toHaveBeenCalledTimes(1)

    deferredRefresh.reject(new Error("refresh failed"))

    await waitFor(() => {
      expect(staleCheckInButton).toBeEnabled()
    })
    expect(staleCheckInButton).not.toHaveAttribute("aria-busy")
    expect(healthButton).toBeEnabled()
  })

  it("marks only health refresh busy and restores both refresh controls after rejection", async () => {
    const user = userEvent.setup()
    const deferredRefresh = createDeferred<void>()
    mockHandleRefreshAccount.mockReturnValueOnce(deferredRefresh.promise)

    render(
      <SiteInfo
        site={buildSite({
          checkIn: createCheckIn({ checked: true, observedAt: 1 }),
        })}
      />,
    )

    const staleCheckInButton = screen.getByRole("button", {
      name: "account:list.site.checkInStatusOutdated",
    })
    const healthButton = screen.getByRole("button", {
      name: "account:list.site.refreshHealthStatus",
    })

    await user.click(healthButton)

    expect(healthButton).toHaveAttribute("aria-busy", "true")
    expect(healthButton).toBeDisabled()
    expect(staleCheckInButton).toBeDisabled()
    expect(staleCheckInButton).not.toHaveAttribute("aria-busy")

    await user.click(healthButton)
    await user.click(staleCheckInButton)
    expect(mockHandleRefreshAccount).toHaveBeenCalledTimes(1)

    deferredRefresh.reject(new Error("refresh failed"))

    await waitFor(() => {
      expect(healthButton).toBeEnabled()
    })
    expect(healthButton).not.toHaveAttribute("aria-busy")
    expect(staleCheckInButton).toBeEnabled()
  })

  it("does not re-trigger health refresh while the current row is already refreshing", async () => {
    const user = userEvent.setup()

    accountActionsScenario.refreshingAccountId = "acc-refreshing"

    render(
      <SiteInfo
        site={buildSite({
          id: "acc-refreshing",
          checkIn: createCheckIn({ checked: true, observedAt: 1 }),
        })}
      />,
    )

    const healthButton = screen.getByRole("button", {
      name: "account:list.site.refreshHealthStatus",
    })

    expect(healthButton).toHaveClass("animate-pulse")
    expect(healthButton).toBeDisabled()
    expect(healthButton).not.toHaveAttribute("aria-busy")
    const staleCheckInButton = screen.getByRole("button", {
      name: "account:list.site.checkInStatusOutdated",
    })
    expect(staleCheckInButton).toBeDisabled()
    expect(staleCheckInButton).not.toHaveAttribute("aria-busy")
    await user.click(healthButton)

    expect(mockHandleRefreshAccount).not.toHaveBeenCalled()
  })
})
