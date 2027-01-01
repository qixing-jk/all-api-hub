import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { SiteAnnouncementsOverviewCard } from "~/features/SiteAnnouncements/components/SiteAnnouncementsOverviewCard"
import {
  ALL_ANNOUNCEMENT_SITES,
  ANNOUNCEMENT_READ_FILTERS,
} from "~/features/SiteAnnouncements/types"
import type { SiteAnnouncementSiteOption } from "~/features/SiteAnnouncements/utils"
import { render, screen, waitFor } from "~~/tests/test-utils/render"

const siteOptions: SiteAnnouncementSiteOption[] = [
  { value: "site-1", label: "Alpha API", announcementCount: 4 },
  { value: "site-2", label: "Beta API", announcementCount: 0 },
]

function renderCard(
  overrides: Partial<
    React.ComponentProps<typeof SiteAnnouncementsOverviewCard>
  > = {},
) {
  const props = {
    siteKey: ALL_ANNOUNCEMENT_SITES,
    unreadFilter: ANNOUNCEMENT_READ_FILTERS.All,
    siteOptions,
    allSitesCount: 4,
    totalCount: 4,
    unreadCount: 2,
    onSiteKeyChange: vi.fn(),
    onUnreadFilterChange: vi.fn(),
    ...overrides,
  }
  render(<SiteAnnouncementsOverviewCard {...props} />)
  return props
}

describe("SiteAnnouncementsOverviewCard", () => {
  // The shared render wrapper defers its children until the app providers
  // settle, so every query has to await the first render.
  it("renders the overview heading and both announcement counters", async () => {
    renderCard()

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "siteAnnouncements:overview.title",
      }),
    ).toBeInTheDocument()
    expect(screen.getByText("siteAnnouncements:summary.total")).toBeVisible()
    expect(screen.getByText("siteAnnouncements:summary.unread")).toBeVisible()
    expect(screen.getByText("4")).toBeVisible()
    expect(screen.getByText("2")).toBeVisible()
  })

  it("marks the active counter and reports the other one on click", async () => {
    const user = userEvent.setup()
    const props = renderCard()

    const totalCounter = await screen.findByRole("button", {
      name: /siteAnnouncements:summary\.total/,
    })
    const unreadCounter = screen.getByRole("button", {
      name: /siteAnnouncements:summary\.unread/,
    })

    expect(totalCounter).toHaveAttribute("aria-pressed", "true")
    expect(unreadCounter).toHaveAttribute("aria-pressed", "false")
    expect(totalCounter).toHaveClass("bg-primary-soft")
    expect(unreadCounter).not.toHaveClass("bg-primary-soft")

    await user.click(unreadCounter)

    expect(props.onUnreadFilterChange).toHaveBeenCalledWith(
      ANNOUNCEMENT_READ_FILTERS.Unread,
    )
  })

  it("shows the selected site name on the site trigger", async () => {
    renderCard({ siteKey: "site-1" })

    expect(
      await screen.findByRole("combobox", {
        name: "siteAnnouncements:filters.site",
      }),
    ).toHaveTextContent("Alpha API")
  })

  it("includes the status in a site option label", async () => {
    renderCard({
      siteOptions: [
        { value: "site-1", label: "Alpha API", announcementCount: 0 },
      ],
      status: [
        {
          siteKey: "site-1",
          siteName: "Alpha API",
          siteType: "new-api",
          baseUrl: "https://alpha.example.com",
          accountId: "account-1",
          sourceScope: "account",
          status: "never",
          records: [],
        } as any,
      ],
    })

    const selector = await screen.findByRole("combobox", {
      name: "siteAnnouncements:filters.site",
    })
    await userEvent.setup().click(selector)
    expect(await screen.findByText(/checkResults.never/)).toBeVisible()
  })

  it("offers every site with its announcement count and reports the selection", async () => {
    const user = userEvent.setup()
    const props = renderCard()

    await user.click(
      await screen.findByRole("combobox", {
        name: "siteAnnouncements:filters.site",
      }),
    )

    expect(screen.getByRole("option", { name: /Alpha API/ })).toHaveTextContent(
      "4",
    )
    expect(screen.getByRole("option", { name: /Beta API/ })).toHaveTextContent(
      "0",
    )

    await user.click(screen.getByRole("option", { name: /Beta API/ }))

    expect(props.onSiteKeyChange).toHaveBeenCalledWith("site-2")
  })

  it("keeps the all-sites option on the unscoped total while a site is selected", async () => {
    const user = userEvent.setup()
    // One site is selected, so the statistics describe that site only. The
    // "All sites" row must still advertise every cached announcement, matching
    // the sum of the per-site counts underneath it.
    renderCard({ siteKey: "site-1", allSitesCount: 4, totalCount: 1 })

    expect(
      await screen.findByRole("button", {
        name: /siteAnnouncements:summary\.total/,
      }),
    ).toHaveTextContent("1")

    await user.click(
      screen.getByRole("combobox", {
        name: "siteAnnouncements:filters.site",
      }),
    )

    expect(
      screen.getByRole("option", {
        name: /siteAnnouncements:filters\.allSites/,
      }),
    ).toHaveTextContent("4")

    // Let the select restore focus before the test's DOM environment is torn down.
    await user.keyboard("{Escape}")
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", {
          name: "siteAnnouncements:filters.site",
        }),
      ).toHaveFocus(),
    )
  })
})
