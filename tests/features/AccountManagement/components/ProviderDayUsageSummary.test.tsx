import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"

import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { ProviderDayUsageSummary } from "~/features/AccountManagement/components/ProviderDayUsageSummary"
import { DialogActionsContext } from "~/features/AccountManagement/dialogs/useDialogStateContext"
import { SITE_DAY_MODES } from "~/features/UsageAnalytics/siteDayUsageModel"
import enAccount from "~/locales/en/account.json"
import enOverview from "~/locales/en/optionsOverview.json"
import enUsage from "~/locales/en/usageAnalytics.json"
import {
  ASSET_KINDS,
  EVIDENCE_KINDS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import { ACCOUNT_TODAY_METRIC_REASONS } from "~/types/accountTodayStats"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { render, screen, within } from "~~/tests/test-utils/render"

// Hoisted fixtures load dependency-free runtime values before component imports.
const { CURRENCIES, CURRENCY_DISPLAY_MODES } = await vi.hoisted(
  () => import("~/constants/money"),
)

const displayPreference = vi.hoisted(() => ({
  mode: CURRENCY_DISPLAY_MODES.Original as "original" | "USD" | "CNY",
}))
vi.mock("~/contexts/UserPreferencesContext", () => ({
  UserPreferencesProvider: ({ children }: { children: React.ReactNode }) =>
    children,
  useUserPreferencesContext: () => ({
    currencyType: CURRENCIES.USD,
    currencyDisplay: displayPreference.mode,
  }),
}))
afterEach(() => {
  displayPreference.mode = CURRENCY_DISPLAY_MODES.Original
})

it.each([
  CURRENCY_DISPLAY_MODES.Original,
  CURRENCIES.USD,
  CURRENCIES.CNY,
] as const)(
  "preserves native Token precision in %s provider-day display",
  (mode) => {
    displayPreference.mode = mode
    const site = buildDisplaySiteData({
      usage: {
        scope: ACCOUNT_USAGE_SCOPES.SiteToday,
        cost: {
          asset: {
            kind: ASSET_KINDS.Quota,
            id: "fixture:tokens",
            label: "Token",
            displayScale: 1000000,
            displayLabel: "M Token",
          },
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value: "3123456.789",
            observedAt: Date.now(),
            source: {
              adapter: "fixture",
              operation: "daily",
              contractVersion: "1",
              kind: EVIDENCE_KINDS.Reported,
            },
          },
        },
      },
    })
    render(<ProviderDayUsageSummary sites={[site]} />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    expect(screen.getByText("3.123456789 M Token")).toBeVisible()
    expect(screen.getByTitle("3123456.789")).toBeVisible()
  },
)

it("keeps exact original currency cost available in the provider-day summary", () => {
  const site = buildDisplaySiteData({
    usage: {
      scope: ACCOUNT_USAGE_SCOPES.SiteToday,
      cost: {
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
        amount: {
          status: OBSERVATION_STATUSES.Known,
          value: "140.123456789",
          observedAt: Date.now(),
          source: {
            adapter: "fixture",
            operation: "daily",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
        },
      },
    },
  })
  render(<ProviderDayUsageSummary sites={[site]} />, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
  expect(screen.getByText(/140\.12/)).toBeVisible()
  expect(screen.getByTitle("140.123456789")).toBeVisible()
})

it("shows an unavailable provider-day amount as unavailable instead of zero", async () => {
  const i18n = await createResourceTestI18n({
    en: {
      account: enAccount,
      optionsOverview: enOverview,
      usageAnalytics: enUsage,
    },
  })
  const site = buildDisplaySiteData({
    name: "Provider A",
    usage: {
      scope: ACCOUNT_USAGE_SCOPES.SiteToday,
      totalRequests: 4,
      cost: {
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        amount: {
          status: OBSERVATION_STATUSES.Unavailable,
          reason: "invalid-or-missing-amount",
          source: {
            adapter: "fixture",
            operation: "daily",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
        },
      },
    },
  })
  render(
    <I18nextProvider i18n={i18n}>
      <ProviderDayUsageSummary sites={[site]} />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  const summary = screen.getByRole("region", {
    name: "Usage by site day",
  })
  const provider = within(summary).getByRole("listitem")
  expect(within(provider).getByText("Unavailable")).toBeVisible()
  expect(
    within(provider).queryByText(/USD\s*0(?:\.00)?$/),
  ).not.toBeInTheDocument()
})

it("uses the same normalized unavailable reason and opens account editing in place", async () => {
  const i18n = await createResourceTestI18n({
    en: {
      account: enAccount,
      optionsOverview: enOverview,
      usageAnalytics: enUsage,
    },
  })
  const site = buildDisplaySiteData({
    name: "Provider A",
    todayStatsAvailability: {
      consumption: {
        status: "unavailable",
        reason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
      },
      requests: { status: "complete" },
      tokens: { status: "complete" },
      income: { status: "complete" },
    },
    usage: {
      scope: ACCOUNT_USAGE_SCOPES.SiteToday,
      totalRequests: 4,
      cost: {
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        amount: {
          status: OBSERVATION_STATUSES.Unavailable,
          reason: "invalid-or-missing-amount",
          source: {
            adapter: "fixture",
            operation: "daily",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
        },
      },
    },
  })
  const openEditAccount = vi.fn()
  const dialogActions = {
    openAccountDialog: vi.fn(),
    openAddAccount: vi.fn(),
    closeAddAccount: vi.fn(),
    openEditAccount,
    closeEditAccount: vi.fn(),
  }
  render(
    <I18nextProvider i18n={i18n}>
      <DialogActionsContext.Provider value={dialogActions}>
        <ProviderDayUsageSummary sites={[site]} />
      </DialogActionsContext.Provider>
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  const summary = screen.getByRole("region", { name: "Usage by site day" })
  const provider = within(summary).getByRole("listitem")
  expect(within(provider).getByText("The data request failed")).toBeVisible()
  await userEvent.click(
    within(provider).getByRole("button", { name: "View and edit Provider A" }),
  )
  expect(openEditAccount).toHaveBeenCalledWith(site)
})

it("keeps sites without site-day readings available in the popup hotspot", async () => {
  const i18n = await createResourceTestI18n({
    en: {
      account: enAccount,
      optionsOverview: enOverview,
      usageAnalytics: enUsage,
    },
  })
  const site = buildDisplaySiteData({
    id: "no-history-provider",
    name: "No history provider",
    todayStatsAvailability: {
      consumption: {
        status: "unavailable",
        reason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
      },
      requests: { status: "unavailable" },
      tokens: { status: "unavailable" },
      income: { status: "unavailable" },
    },
  })
  const activeSite = buildDisplaySiteData({
    id: "active-provider",
    name: "Active provider",
    usage: {
      scope: ACCOUNT_USAGE_SCOPES.SiteToday,
      totalRequests: 4,
    },
  })
  const openEditAccount = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <DialogActionsContext.Provider
        value={{
          openAccountDialog: vi.fn(),
          openAddAccount: vi.fn(),
          closeAddAccount: vi.fn(),
          openEditAccount,
          closeEditAccount: vi.fn(),
        }}
      >
        <ProviderDayUsageSummary
          sites={[activeSite, site]}
          mode={SITE_DAY_MODES.Hotspot}
        />
      </DialogActionsContext.Provider>
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  await userEvent.click(await screen.findByRole("button", { name: "Failed 1" }))
  const details = screen.getByRole("dialog")
  expect(within(details).getByText("No history provider")).toBeVisible()
  await userEvent.click(
    within(details).getByRole("button", {
      name: "View and edit No history provider",
    }),
  )
  expect(openEditAccount).toHaveBeenCalledWith(site)
})

it("uses the normalized unavailable reason when counters exist without a cost", async () => {
  const i18n = await createResourceTestI18n({
    en: {
      account: enAccount,
      optionsOverview: enOverview,
      usageAnalytics: enUsage,
    },
  })
  const site = buildDisplaySiteData({
    name: "Provider without cost",
    todayStatsAvailability: {
      consumption: {
        status: "unavailable",
        reason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
      },
      requests: { status: "complete" },
      tokens: { status: "complete" },
      income: { status: "complete" },
    },
    usage: {
      scope: ACCOUNT_USAGE_SCOPES.SiteToday,
      totalRequests: 4,
    },
  })
  render(
    <I18nextProvider i18n={i18n}>
      <ProviderDayUsageSummary sites={[site]} />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  expect(screen.getByText("The data request failed")).toBeVisible()
  expect(
    screen.getByRole("button", {
      name: "View and edit Provider without cost",
    }),
  ).toBeVisible()
})

it("preserves an explicitly reported zero provider-day amount in the zero group", async () => {
  const site = buildDisplaySiteData({
    name: "No-spend provider",
    usage: {
      scope: ACCOUNT_USAGE_SCOPES.SiteToday,
      cost: {
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        amount: {
          status: OBSERVATION_STATUSES.Known,
          value: "0",
          observedAt: Date.now(),
          source: {
            adapter: "fixture",
            operation: "daily",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
        },
      },
    },
  })
  render(<ProviderDayUsageSummary sites={[site]} />, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })

  await userEvent.click(
    screen.getByRole("button", {
      name: "optionsOverview:usage.allSitesNoUsage",
    }),
  )
  await userEvent.click(screen.getByRole("button", { name: /showZeroSites/ }))
  expect(screen.getByText(/0\.00/)).toBeVisible()
  expect(screen.getByTitle("0")).toBeVisible()
})

it.each([
  [CURRENCIES.USD, CURRENCIES.CNY, "140"],
  [CURRENCIES.CNY, CURRENCIES.USD, "10"],
  [CURRENCY_DISPLAY_MODES.Original, CURRENCIES.CNY, "140"],
] as const)(
  "shows provider-day %s amounts with the account's nondefault rate and preserves Original",
  (mode, code, value) => {
    displayPreference.mode = mode
    const site = buildDisplaySiteData({
      name: "Rate fourteen account",
      exchangeRate: 14,
      usage: {
        scope: ACCOUNT_USAGE_SCOPES.SiteToday,
        reportedDay: "2026-11-17",
        cost: {
          asset: { kind: ASSET_KINDS.Currency, code },
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value,
            observedAt: Date.now(),
            source: {
              adapter: "fixture",
              operation: "daily",
              contractVersion: "1",
              kind: EVIDENCE_KINDS.Reported,
            },
          },
        },
      },
    })
    const { rerender } = render(<ProviderDayUsageSummary sites={[site]} />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    expect(screen.getByText(/(?:\$|¥|CN¥)\s*\d+\.\d{2}/)).toBeVisible()
    expect(
      screen.getByRole("region", {
        name: "optionsOverview:usage.siteDay",
      }),
    ).toHaveTextContent("optionsOverview:usage.providerReportingDay 2026-11-17")
    displayPreference.mode = CURRENCY_DISPLAY_MODES.Original
    rerender(<ProviderDayUsageSummary sites={[site]} />)
    expect(screen.getByTitle(value)).toBeVisible()
  },
)

it("labels provider-day request counts in the selected application language", async () => {
  const i18n = await createResourceTestI18n({
    en: {
      account: enAccount,
      optionsOverview: enOverview,
      usageAnalytics: enUsage,
    },
  })
  const site = buildDisplaySiteData({
    name: "Provider A",
    usage: {
      scope: ACCOUNT_USAGE_SCOPES.SiteToday,
      totalRequests: 4,
      observedAt: Date.now(),
    },
  })
  render(
    <I18nextProvider i18n={i18n}>
      <ProviderDayUsageSummary sites={[site]} />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(screen.getByText(/4\s+.*Requests/)).toBeVisible()
})

it("keeps a selected account's provider-day cost visible without counting disabled accounts", () => {
  const site = buildDisplaySiteData({
    name: "Provider A",
    usage: {
      scope: ACCOUNT_USAGE_SCOPES.SiteToday,
      totalRequests: 4,
      cost: {
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        amount: {
          status: OBSERVATION_STATUSES.Known,
          value: "3.5",
          observedAt: Date.now(),
          source: {
            adapter: "fixture",
            operation: "daily",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
        },
      },
    },
  })
  const disabled = {
    ...site,
    id: "disabled",
    name: "Disabled provider",
    disabled: true,
  }
  render(<ProviderDayUsageSummary sites={[site, disabled]} />, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
  expect(screen.getByText("Provider A")).toBeVisible()
  expect(screen.getByText(/3\.5/)).toBeVisible()
  expect(screen.queryByText("Disabled provider")).not.toBeInTheDocument()
})

it.each(["complete", "partial"] as const)(
  "keeps %s provider cost coverage visible without changing the amount",
  (coverage) => {
    const site = buildDisplaySiteData({
      name: "Provider A",
      usage: {
        scope: ACCOUNT_USAGE_SCOPES.SiteToday,
        cost: {
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          coverage,
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value: "3.5",
            observedAt: Date.now(),
            source: {
              adapter: "fixture",
              operation: "daily",
              contractVersion: "1",
              kind: EVIDENCE_KINDS.Reported,
            },
          },
        },
      },
    })
    render(<ProviderDayUsageSummary sites={[site]} />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    expect(screen.getByText(/3\.50/)).toBeVisible()
    if (coverage === "partial")
      expect(
        screen.getByText("account:todayMetricAvailability.partial"),
      ).toBeVisible()
    else
      expect(
        screen.queryByText("account:todayMetricAvailability.partial"),
      ).not.toBeInTheDocument()
  },
)
