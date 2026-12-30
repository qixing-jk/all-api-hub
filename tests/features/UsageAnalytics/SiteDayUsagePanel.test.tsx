import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { I18nextProvider } from "react-i18next"
import { expect, it } from "vitest"

import { Dialog, DialogContent, DialogTitle } from "~/components/ui/dialog"
import { SITE_DAY_MODES } from "~/features/UsageAnalytics/siteDayUsageModel"
import {
  SiteDayUsagePanel,
  type SiteDayUsagePanelReading,
} from "~/features/UsageAnalytics/SiteDayUsagePanel"
import enAccount from "~/locales/en/account.json"
import enOverview from "~/locales/en/optionsOverview.json"
import ruOverview from "~/locales/ru/optionsOverview.json"
import {
  ASSET_KINDS,
  FINANCIAL_COVERAGE,
} from "~/services/amounts/financialConstants"
import { ACCOUNT_TODAY_METRIC_REASONS } from "~/types/accountTodayStats"
import { createResourceTestI18n, testI18n } from "~~/tests/test-utils/i18n"
import { render, screen, waitFor, within } from "~~/tests/test-utils/render"

const asOf = Date.now()

function reading(
  overrides: Partial<SiteDayUsagePanelReading> = {},
): SiteDayUsagePanelReading {
  return {
    id: "default",
    label: "Default site",
    lastKnown: false,
    observedAt: asOf,
    requests: 1,
    ...overrides,
  }
}

it("shows cents and sub-cent limits while preserving exact native costs", async () => {
  const asset = { kind: ASSET_KINDS.Currency, code: "USD" } as const
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Inline}
      focusLimit={3}
      readings={[
        reading({ id: "precise", cost: { asset, value: "48.1756334528" } }),
        reading({ id: "tiny", cost: { asset, value: "0.00619" } }),
      ]}
    />,
  )

  const amount = await screen.findByText(/\$48\.18$/)
  expect(amount).toBeVisible()
  expect(amount).toHaveAttribute("title", "48.1756334528")
  expect(screen.getByText(/^<\$0\.01$/)).toBeVisible()
})

it("shows the leading site and data coverage in one popup hotspot row", async () => {
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({
          id: "leader",
          label: "Leading site",
          cost: {
            asset: { kind: ASSET_KINDS.Currency, code: "USD" },
            value: "48.1756",
          },
          requests: 10,
        }),
        reading({ id: "another", label: "Another site", tokens: 40 }),
        reading({
          id: "failed",
          label: "Failed site",
          requests: 0,
          costUnavailable: true,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
        }),
      ]}
    />,
  )

  const trigger = await screen.findByRole("button", {
    name: /Leading site/,
  })
  expect(trigger).toHaveTextContent("Leading site")
  expect(trigger).toHaveTextContent("$48.18")
  expect(trigger).toHaveTextContent("optionsOverview:usage.siteGroups.active")
  expect(
    screen.getByRole("button", {
      name: /optionsOverview:usage.hotspot.requestFailed/,
    }),
  ).toBeVisible()
  expect(screen.queryByText("Another site")).not.toBeInTheDocument()

  await user.click(trigger)
  const details = screen.getByRole("dialog", {
    name: "optionsOverview:usage.siteDay",
  })
  expect(within(details).getByText("Leading site")).toBeVisible()
  expect(within(details).getByText("Another site")).toBeVisible()
  expect(within(details).getByText("Failed site")).toBeVisible()
})

it("keeps request activity visible when site cost collection fails", async () => {
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({
          id: "active-but-unavailable",
          label: "Active site",
          requests: 12,
          costUnavailable: true,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
        }),
        reading({ id: "zero", label: "Zero site", requests: 0 }),
      ]}
    />,
  )

  const hotspot = await screen.findByRole("button", { name: /Active site/ })
  expect(hotspot).toHaveTextContent("Active site")
  expect(hotspot).toHaveTextContent("12")
  expect(
    screen.getByRole("button", {
      name: "optionsOverview:usage.hotspot.requestFailed",
    }),
  ).toBeVisible()
})

it("uses singular site labels for one site", async () => {
  const i18n = await createResourceTestI18n({
    en: { optionsOverview: enOverview },
  })
  const { rerender } = render(
    <I18nextProvider i18n={i18n}>
      <SiteDayUsagePanel
        mode={SITE_DAY_MODES.Inline}
        focusLimit={0}
        readings={[reading({ id: "zero", requests: 0 })]}
      />
    </I18nextProvider>,
  )
  expect(
    await screen.findByRole("button", {
      name: "One site has no reported usage. View details",
    }),
  ).toBeVisible()

  rerender(
    <I18nextProvider i18n={i18n}>
      <SiteDayUsagePanel
        mode={SITE_DAY_MODES.Inline}
        focusLimit={0}
        readings={[reading({ id: "active", requests: 1 })]}
      />
    </I18nextProvider>,
  )

  expect(
    await screen.findByRole("button", { name: "Show 1 site" }),
  ).toBeVisible()
})

it("shows partial usage coverage in the compact hotspot", async () => {
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({
          id: "partial",
          label: "Partial site",
          costCoverage: FINANCIAL_COVERAGE.Partial,
        }),
      ]}
    />,
  )

  expect(
    await screen.findByText("account:todayMetricAvailability.partial"),
  ).toBeVisible()
})

it("shows token or request activity when the hotspot leader has no cost", async () => {
  const { rerender } = render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({
          id: "tokens",
          label: "Token provider",
          tokens: 100,
          requests: 0,
        }),
      ]}
    />,
  )

  expect(
    await screen.findByRole("button", { name: /Token provider/ }),
  ).toHaveTextContent("100 usageAnalytics:summary.totalTokens")

  rerender(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({
          id: "requests",
          label: "Request provider",
          tokens: 0,
          requests: 4,
        }),
      ]}
    />,
  )
  expect(
    await screen.findByRole("button", { name: /Request provider/ }),
  ).toHaveTextContent("4 usageAnalytics:summary.requests")
})

it("formats crypto usage in the hotspot leader", async () => {
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({
          id: "crypto",
          label: "Crypto provider",
          cost: {
            asset: { kind: ASSET_KINDS.Crypto, id: "XNO" },
            value: "0.5",
          },
        }),
      ]}
    />,
  )

  const leader = await screen.findByRole("button", { name: /Crypto provider/ })
  expect(leader).toHaveTextContent("0.5 XNO")
})

it("shows an empty inline state when no site-day readings are available", async () => {
  render(
    <SiteDayUsagePanel
      readings={[]}
      mode={SITE_DAY_MODES.Inline}
      focusLimit={3}
    />,
  )

  expect(
    await screen.findByText("optionsOverview:usage.noSiteDayUsage"),
  ).toBeVisible()
})

it("uses the numeric count in Russian one-category site plurals", async () => {
  const i18n = await createResourceTestI18n(
    { ru: { optionsOverview: ruOverview } },
    "ru",
  )
  render(
    <I18nextProvider i18n={i18n}>
      <SiteDayUsagePanel
        mode={SITE_DAY_MODES.Inline}
        focusLimit={3}
        readings={Array.from({ length: 21 }, (_, index) =>
          reading({
            id: `zero-${index}`,
            label: `Site ${index + 1}`,
            requests: 0,
          }),
        )}
      />
    </I18nextProvider>,
  )

  expect(
    await screen.findByRole("button", {
      name: "На 21 сайте нет использования. Подробнее",
    }),
  ).toBeVisible()
})

it("returns focus to the hotspot control when details close", async () => {
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[reading({ id: "active", label: "Active site" })]}
    />,
  )

  const opener = await screen.findByRole("button", { name: /Active site/ })
  await user.click(opener)
  await screen.findByRole("dialog", { name: "optionsOverview:usage.siteDay" })
  await user.keyboard("{Escape}")

  expect(opener).toHaveFocus()
})

it("collapses inline details when readings shrink below the focus limit", async () => {
  const user = userEvent.setup()
  const { rerender } = render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Inline}
      focusLimit={1}
      readings={[
        reading({ id: "one", label: "One site" }),
        reading({ id: "two", label: "Two site" }),
      ]}
    />,
  )
  await user.click(
    await screen.findByRole("button", {
      name: /optionsOverview:usage.showAllSites/,
    }),
  )
  expect(screen.getByText("Two site")).toBeVisible()

  rerender(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Inline}
      focusLimit={1}
      readings={[reading({ id: "one", label: "One site" })]}
    />,
  )

  expect(screen.getByText("One site")).toBeVisible()
  expect(
    screen.queryByRole("button", {
      name: "optionsOverview:usage.hideAllSites",
    }),
  ).not.toBeInTheDocument()
})

it("gives the leading-site action a full row in narrow hotspot layouts", async () => {
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({
          id: "leader",
          label: "Leading site",
          cost: {
            asset: { kind: ASSET_KINDS.Currency, code: "EUR" },
            value: "48.18",
          },
        }),
        reading({
          id: "failed",
          label: "Failed site",
          requests: 0,
          costUnavailable: true,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
        }),
      ]}
    />,
  )

  expect(
    await screen.findByRole("button", { name: /Leading site/ }),
  ).toHaveClass("basis-full", "@min-[22rem]:basis-auto")
})

it("uses readable semantic warning colors for pending and failed badges", async () => {
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({
          id: "pending",
          label: "Pending site",
          requests: 0,
          costUnavailable: true,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
        }),
        reading({
          id: "failed",
          label: "Failed site",
          requests: 0,
          costUnavailable: true,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
        }),
      ]}
    />,
  )

  expect(
    await screen.findByRole("button", { name: /pendingRefresh/ }),
  ).toHaveClass("bg-warning-soft", "text-warning-soft-foreground")
  expect(
    await screen.findByRole("button", { name: /requestFailed/ }),
  ).toHaveClass("bg-destructive-soft", "text-destructive-soft-foreground")
})

it("opens pending and other unavailable readings from their hotspot badges", async () => {
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({ id: "zero", label: "Zero site", requests: 0 }),
        reading({
          id: "pending",
          label: "Pending site",
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
        }),
        reading({
          id: "unavailable",
          label: "Unavailable site",
          requests: 0,
          tokens: 0,
          costUnavailable: true,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
        }),
      ]}
    />,
  )

  await user.click(
    await screen.findByRole("button", {
      name: "optionsOverview:usage.hotspot.pendingRefresh",
    }),
  )
  const dialog = screen.getByRole("dialog")
  expect(within(dialog).getByText("Pending site")).toBeVisible()
  expect(within(dialog).getByText("Unavailable site")).toBeVisible()
  await user.click(
    within(dialog).getByRole("button", { name: "common:actions.close" }),
  )
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

  await user.click(
    await screen.findByRole("button", {
      name: "optionsOverview:usage.siteGroups.unknown",
    }),
  )
  expect(screen.getByRole("dialog")).toContainElement(
    screen.getByText("Unavailable site"),
  )
})

it("preserves positive activity with failed costs and opens that reading from its failure badge", async () => {
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({ id: "zero-a", label: "Zero site A", requests: 0 }),
        reading({ id: "zero-b", label: "Zero site B", requests: 0 }),
        reading({
          id: "failed",
          label: "Failed site",
          requests: 12,
          costUnavailable: true,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
        }),
      ]}
    />,
  )

  const failureAction = await screen.findByRole("button", {
    name: "optionsOverview:usage.hotspot.requestFailed",
  })
  await user.click(failureAction)
  const details = screen.getByRole("dialog", {
    name: "optionsOverview:usage.siteDay",
  })
  expect(
    within(details).getByRole("button", {
      name: "optionsOverview:usage.siteGroups.all",
    }),
  ).toHaveAttribute("aria-pressed", "true")
  expect(within(details).getByText("Failed site")).toBeVisible()
  await user.click(
    within(details).getByRole("button", {
      name: "optionsOverview:usage.showZeroSites",
    }),
  )
  expect(within(details).getByText("Zero site A")).toBeVisible()
})

it("closes site details before opening and interacting with the account editor", async () => {
  const user = userEvent.setup()

  function DialogStackFixture() {
    const [accountOpen, setAccountOpen] = useState(false)
    return (
      <>
        <SiteDayUsagePanel
          mode={SITE_DAY_MODES.Hotspot}
          focusLimit={3}
          readings={[
            reading({
              id: "failed-account",
              accountId: "failed-account",
              label: "Failed account",
              requests: 0,
              costUnavailable: true,
              unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
            }),
          ]}
          onAccountAction={() => setAccountOpen(true)}
        />
        <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Account editor</DialogTitle>
            <button type="button">Account editor action</button>
          </DialogContent>
        </Dialog>
      </>
    )
  }

  render(<DialogStackFixture />)
  await user.click(
    await screen.findByRole("button", {
      name: "optionsOverview:usage.hotspot.requestFailed",
    }),
  )
  const details = await screen.findByRole("dialog", {
    name: "optionsOverview:usage.siteDay",
  })
  await user.click(
    within(details).getByRole("button", {
      name: /account:actions.reviewAccount/,
    }),
  )

  expect(
    await screen.findByRole("dialog", { name: "Account editor" }),
  ).toBeVisible()
  await waitFor(() => {
    expect(
      document.querySelectorAll('[data-slot="dialog-content"]'),
    ).toHaveLength(1)
  })
  expect(document.body).toHaveAttribute("data-scroll-locked", "1")
  await user.click(
    screen.getByRole("button", { name: "Account editor action" }),
  )
})

it("keeps provider reporting context visible in popup site details", async () => {
  const user = userEvent.setup()
  const observedAt = new Date("2026-12-03T12:34:56Z").getTime()
  const i18n = testI18n.cloneInstance({ forkResourceStore: true })
  i18n.addResourceBundle("en", "account", { financial: enAccount.financial })
  render(
    <I18nextProvider i18n={i18n}>
      <SiteDayUsagePanel
        mode={SITE_DAY_MODES.Hotspot}
        focusLimit={3}
        readings={[
          reading({
            id: "reported",
            label: "Reported site",
            reportedDay: "2026-12-03",
            observedAt,
            window: {
              start: new Date("2026-12-03T00:00:00Z").getTime(),
              end: new Date("2026-12-04T00:00:00Z").getTime(),
              timeZone: "UTC",
            },
          }),
          reading({
            id: "older-context",
            label: "Older reporting context",
            reportedDay: "2026-12-02",
            observedAt: observedAt + 120_000,
            window: {
              start: new Date("2026-12-02T00:00:00Z").getTime(),
              end: new Date("2026-12-02T01:00:00Z").getTime(),
              timeZone: "UTC",
            },
          }),
        ]}
      />
    </I18nextProvider>,
  )

  await user.click(
    await screen.findByRole("button", { name: /hotspot.details/ }),
  )
  const details = screen.getByRole("dialog", {
    name: "optionsOverview:usage.siteDay",
  })
  expect(details).toHaveTextContent(
    "optionsOverview:usage.providerReportingDay 2026-12-03",
  )
  expect(details).toHaveTextContent("2026-12-02")
  expect(
    within(details).getByRole("button", {
      name: /Reporting period.*Dec 3, 2026/u,
    }),
  ).toBeVisible()
  expect(details.querySelectorAll(".overflow-y-auto")).toHaveLength(1)
  expect(details.querySelectorAll("time")).toHaveLength(2)
})

it("keeps all-zero and unavailable site-day states distinct in the hotspot", async () => {
  const { rerender } = render(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[reading({ id: "zero", label: "Zero site", requests: 0 })]}
    />,
  )
  expect(
    await screen.findByRole("button", { name: /hotspot.noUsage/ }),
  ).toHaveTextContent("optionsOverview:usage.hotspot.noUsage")

  rerender(
    <SiteDayUsagePanel
      mode={SITE_DAY_MODES.Hotspot}
      focusLimit={3}
      readings={[
        reading({ id: "zero", label: "Zero site", requests: 0 }),
        reading({
          id: "pending",
          label: "Pending site",
          costUnavailable: true,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
          requests: undefined,
        }),
      ]}
    />,
  )
  const pending = await screen.findByRole("button", {
    name: /hotspot.noUsageWithExceptions/,
  })
  expect(pending).toBeVisible()
  expect(
    await screen.findByRole("button", { name: /pendingRefresh/ }),
  ).toBeVisible()
  expect(pending).toHaveTextContent(
    "optionsOverview:usage.hotspot.noUsageWithExceptions",
  )
})

it("shows only active rows, orders them by exact reference-currency cost, and shares the time baseline", async () => {
  const user = userEvent.setup()
  const readings = [
    reading({
      id: "cny-low",
      label: "CNY low",
      requests: 400,
      cost: {
        asset: { kind: ASSET_KINDS.Currency, code: "CNY" },
        value: "2.20",
      },
    }),
    reading({
      id: "usd-high",
      label: "USD high",
      requests: 1,
      exchangeRate: 7,
      cost: {
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        value: "1.00",
      },
    }),
    reading({
      id: "crypto-cost",
      label: "Crypto site",
      requests: 1,
      cost: {
        asset: { kind: ASSET_KINDS.Crypto, id: "XNO" },
        value: "0.5",
      },
    }),
    reading({ id: "zero", label: "Zero site", requests: 0 }),
  ]
  render(
    <SiteDayUsagePanel
      readings={readings}
      mode={SITE_DAY_MODES.Inline}
      focusLimit={1}
    />,
  )

  const panel = await screen.findByRole("region", {
    name: "optionsOverview:usage.siteDay",
  })
  expect(within(panel).getByText("USD high")).toBeVisible()
  expect(within(panel).queryByText("CNY low")).not.toBeInTheDocument()
  expect(within(panel).queryByText("Zero site")).not.toBeInTheDocument()
  expect(panel.querySelectorAll("time")).toHaveLength(1)

  await user.click(
    within(panel).getByRole("button", {
      name: "optionsOverview:usage.showAllSites",
    }),
  )
  expect(within(panel).getByText("Crypto site")).toBeVisible()
  expect(within(panel).queryByText("Zero site")).not.toBeInTheDocument()
  await user.click(within(panel).getByRole("button", { name: /showZeroSites/ }))
  expect(within(panel).getByText("Zero site")).toBeVisible()
})

it("orders equal-cost activity by token count, requests, and freshness", async () => {
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      readings={[
        reading({
          id: "last-known",
          label: "Last known",
          requests: 1,
          tokens: 10,
          lastKnown: true,
          observedAt: asOf + 2_000,
        }),
        reading({ id: "older", label: "Older", requests: 1, tokens: 10 }),
        reading({
          id: "more-requests",
          label: "More requests",
          requests: 2,
          tokens: 10,
        }),
        reading({
          id: "more-tokens",
          label: "More tokens",
          requests: 1,
          tokens: 20,
        }),
        reading({
          id: "recent",
          label: "Recent",
          requests: 1,
          tokens: 10,
          observedAt: asOf + 1_000,
        }),
      ]}
      mode={SITE_DAY_MODES.Inline}
      focusLimit={1}
    />,
  )

  const panel = await screen.findByRole("region", {
    name: "optionsOverview:usage.siteDay",
  })
  expect(within(panel).getByText("More tokens")).toBeVisible()
  await user.click(
    within(panel).getByRole("button", {
      name: "optionsOverview:usage.showAllSites",
    }),
  )
  const labels = within(panel)
    .getAllByRole("listitem")
    .map((row) => row.textContent)
  expect(labels[0]).toContain("More tokens")
  expect(labels[1]).toContain("More requests")
  expect(labels[2]).toContain("Recent")
  expect(labels[3]).toContain("Older")
  expect(labels[4]).toContain("Last known")
})

it("supports filtered popover details and Escape-to-clear-then-close", async () => {
  const readings = [
    reading({ id: "active", label: "Active site", requests: 9 }),
    reading({ id: "zero", label: "Zero site", requests: 0 }),
    reading({ id: "unknown", label: "No data site", requests: undefined }),
    ...Array.from({ length: 6 }, (_, index) =>
      reading({ id: `extra-${index}`, label: `Extra ${index}`, requests: 1 }),
    ),
  ]
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      readings={readings}
      mode={SITE_DAY_MODES.Popover}
      focusLimit={2}
    />,
  )
  const trigger = await screen.findByRole("button", {
    name: "optionsOverview:usage.showAllSites",
  })
  await user.click(trigger)

  const details = screen.getByRole("dialog")
  await user.click(
    within(details).getByRole("button", {
      name: "optionsOverview:usage.siteGroups.unknown",
    }),
  )
  expect(within(details).getByText("No data site")).toBeVisible()
  expect(
    within(details).getByText("account:financial.exclusions.noData"),
  ).toBeVisible()

  const search = within(details).getByRole("searchbox", {
    name: "optionsOverview:usage.searchSites",
  })
  await user.type(search, "No data")
  await user.keyboard("{Escape}")
  expect(search).toHaveValue("")
  expect(search).toBeVisible()
  await user.keyboard("{Escape}")
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

  await user.click(trigger)
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "common:actions.close",
    }),
  )
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

  await user.click(trigger)
  const reopened = screen.getByRole("dialog")
  await user.type(
    within(reopened).getByRole("searchbox", {
      name: "optionsOverview:usage.searchSites",
    }),
    "no matching site",
  )
  expect(
    within(reopened).getByText("optionsOverview:usage.noSiteSearchResults"),
  ).toBeVisible()
})

it("keeps unavailable costs with zero counters in the no-data group", async () => {
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      readings={[
        reading({
          id: "unavailable",
          label: "Unavailable site",
          requests: 0,
          tokens: 0,
          costUnavailable: true,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
        }),
      ]}
      mode={SITE_DAY_MODES.Popover}
      focusLimit={3}
    />,
  )

  await user.click(await screen.findByRole("button", { name: /showAllSites/ }))
  const details = screen.getByRole("dialog")
  await user.click(
    within(details).getByRole("button", {
      name: "optionsOverview:usage.siteGroups.unknown",
    }),
  )
  expect(within(details).getByText("Unavailable site")).toBeVisible()
  expect(
    within(details).getByText("account:financial.exclusions.requestFailed"),
  ).toBeVisible()
})

it("explains missing costs when counters exist and falls back without a reason", async () => {
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      readings={[
        reading({
          id: "known-reason",
          label: "Failed cost",
          requests: 2,
          unavailableReason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
        }),
        reading({
          id: "missing-reason",
          label: "Unexplained cost",
          requests: 1,
        }),
      ]}
      mode={SITE_DAY_MODES.Inline}
      focusLimit={0}
    />,
  )

  await user.click(await screen.findByRole("button", { name: /showAllSites/ }))
  expect(
    screen.getByText("account:financial.exclusions.requestFailed"),
  ).toBeVisible()
  expect(screen.getByText("account:financial.unavailable")).toBeVisible()
})

it("keeps non-active rows discoverable when the site count is below the focus limit", async () => {
  const user = userEvent.setup()
  const readings = [
    reading({ id: "active", label: "Active site", requests: 2 }),
    reading({ id: "zero", label: "Zero site", requests: 0 }),
  ]
  render(
    <SiteDayUsagePanel
      readings={readings}
      mode={SITE_DAY_MODES.Inline}
      focusLimit={3}
    />,
  )

  const panel = await screen.findByRole("region", {
    name: "optionsOverview:usage.siteDay",
  })
  expect(within(panel).queryByText("Zero site")).not.toBeInTheDocument()
  await user.click(
    within(panel).getByRole("button", {
      name: "optionsOverview:usage.showAllSites",
    }),
  )
  expect(within(panel).queryByText("Zero site")).not.toBeInTheDocument()
  await user.click(within(panel).getByRole("button", { name: /showZeroSites/ }))
  expect(within(panel).getByText("Zero site")).toBeVisible()
})

it("hides search for short lists and offers a clear button for longer lists", async () => {
  const user = userEvent.setup()
  const { rerender } = render(
    <SiteDayUsagePanel
      readings={[reading({ requests: 2 })]}
      mode={SITE_DAY_MODES.Inline}
      focusLimit={0}
    />,
  )
  await user.click(await screen.findByRole("button", { name: /showAllSites/ }))
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()

  rerender(
    <SiteDayUsagePanel
      readings={Array.from({ length: 9 }, (_, index) =>
        reading({ id: String(index), label: `Site ${index}`, requests: 2 }),
      )}
      mode={SITE_DAY_MODES.Inline}
      focusLimit={0}
    />,
  )
  const search = screen.getByRole("searchbox")
  await user.type(search, "Site")
  await user.click(screen.getByRole("button", { name: /clear/i }))
  expect(search).toHaveValue("")
})

it("shows All groups with headings and keeps zero-use rows collapsed until requested", async () => {
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      readings={[
        reading({ id: "active", label: "Active row", requests: 2 }),
        reading({ id: "zero", label: "Zero row", requests: 0 }),
        reading({ id: "unknown", label: "Unknown row", requests: undefined }),
      ]}
      mode={SITE_DAY_MODES.Inline}
      focusLimit={0}
    />,
  )
  const panel = await screen.findByRole("region", {
    name: "optionsOverview:usage.siteDay",
  })
  await user.click(
    await within(panel).findByRole("button", { name: /showAllSites/ }),
  )
  expect(
    within(panel).getByRole("heading", {
      name: "optionsOverview:usage.siteGroups.activeHeading",
    }),
  ).toBeVisible()
  expect(within(panel).getByText("Active row")).toBeVisible()
  expect(within(panel).getByText("Unknown row")).toBeVisible()
  expect(within(panel).queryByText("Zero row")).not.toBeInTheDocument()
  await user.click(within(panel).getByRole("button", { name: /showZeroSites/ }))
  expect(within(panel).getByText("Zero row")).toBeVisible()
})

it("shows a close-details label when expanding an all-zero list", async () => {
  const user = userEvent.setup()
  render(
    <SiteDayUsagePanel
      readings={[reading({ requests: 0 })]}
      mode={SITE_DAY_MODES.Inline}
      focusLimit={3}
    />,
  )
  const button = await screen.findByRole("button", {
    name: "optionsOverview:usage.allSitesNoUsage",
  })
  await user.click(button)
  expect(
    screen.getByRole("button", { name: "optionsOverview:usage.hideAllSites" }),
  ).toBeVisible()
})
