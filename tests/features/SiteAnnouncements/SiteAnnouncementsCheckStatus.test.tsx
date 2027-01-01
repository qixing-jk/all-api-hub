import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { SiteAnnouncementsCheckStatus } from "~/features/SiteAnnouncements/components/SiteAnnouncementsCheckStatus"
import type {
  SiteAnnouncementRecord,
  SiteAnnouncementSiteState,
} from "~/types/siteAnnouncements"
import { render, screen, within } from "~~/tests/test-utils/render"

vi.mock(
  "~/features/AccountManagement/credentialRecovery/accountLoginSettings",
  () => ({
    openAccountLoginSettings: vi.fn(),
  }),
)

const sites: SiteAnnouncementSiteState[] = [
  {
    siteKey: "auth",
    siteName: "Zzzcoding",
    siteType: "sub2api",
    baseUrl: "https://api666.zzzcoding.org",
    accountId: "a1",
    sourceScope: "account",
    status: "error",
    lastError: "refresh token expired",
    records: [],
  },
  {
    siteKey: "gateway",
    siteName: "Zzzcoding",
    siteType: "sub2api",
    baseUrl: "https://api.zzzcoding.org",
    accountId: "a2",
    sourceScope: "account",
    status: "error",
    lastError: "request failed: 521",
    records: [],
  },
  {
    siteKey: "unsupported",
    siteName: "OpenRouter",
    siteType: "openrouter",
    baseUrl: "https://openrouter.ai",
    accountId: "a3",
    sourceScope: "site",
    status: "unsupported",
    records: [],
  },
  {
    siteKey: "healthy",
    siteName: "Healthy",
    siteType: "new-api",
    baseUrl: "https://healthy.example",
    accountId: "a4",
    sourceScope: "site",
    status: "success",
    records: [],
  },
]

describe("SiteAnnouncementsCheckStatus", () => {
  it("keeps never checked separate and leaves healthy results accessible after recovery", async () => {
    const user = userEvent.setup()
    render(
      <SiteAnnouncementsCheckStatus
        status={[sites[3]!, { ...sites[0]!, status: "never" }]}
        records={[]}
        isChecking={false}
        onRetryAccounts={vi.fn()}
        onViewHistory={vi.fn()}
      />,
    )
    expect(
      await screen.findByRole("button", { name: /checkResults.healthy/ }),
    ).toHaveTextContent("1")
    expect(
      screen.queryByRole("button", { name: /checkResults.failed/ }),
    ).toBeNull()
    await user.click(screen.getByRole("button", { name: /checkResults.never/ }))
    expect(
      screen.getByRole("button", { name: /actions.checkNow/ }),
    ).toBeEnabled()
  })

  it("restores focus to the button that opened the drawer", async () => {
    const user = userEvent.setup()
    render(
      <SiteAnnouncementsCheckStatus
        status={[sites[3]!]}
        records={[]}
        isChecking={false}
        onRetryAccounts={vi.fn()}
        onViewHistory={vi.fn()}
      />,
    )
    const opener = await screen.findByRole("button", {
      name: /checkResults.viewResults/,
    })
    await user.click(opener)
    expect(
      await screen.findByTestId("site-announcements-check-drawer"),
    ).toBeVisible()
    await user.keyboard("{Escape}")
    expect(opener).toHaveFocus()
  })

  it("clears an auth filter when a status-only group replaces failed", async () => {
    const user = userEvent.setup()
    render(
      <SiteAnnouncementsCheckStatus
        status={sites}
        records={[]}
        isChecking={false}
        onRetryAccounts={vi.fn()}
        onViewHistory={vi.fn()}
      />,
    )
    await user.click(
      await screen.findByRole("button", { name: /checkResults.viewResults/ }),
    )
    const drawer = within(screen.getByTestId("site-announcements-check-drawer"))
    const reason = drawer.getByRole("combobox", { name: /filters.reason/ })
    const statusRail = drawer.getByRole("group", {
      name: /checkResults.railLabel/,
    })
    await user.selectOptions(reason, "auth")
    const staleFilter = drawer.getByRole("button", { name: /filters.stale/ })
    await user.click(staleFilter)
    expect(staleFilter).toHaveAttribute("aria-pressed", "true")
    await user.click(drawer.getByRole("button", { name: /checkResults.all/ }))
    expect(reason).toHaveValue("")
    expect(staleFilter).toHaveAttribute("aria-pressed", "true")
    await user.click(
      within(statusRail).getByRole("button", { name: /checkResults.failed/ }),
    )
    await user.selectOptions(reason, "auth")
    expect(reason).toHaveValue("auth")
    await user.click(
      within(statusRail).getByRole("button", { name: /checkResults.healthy/ }),
    )
    await user.click(
      within(statusRail).getByRole("button", { name: /checkResults.failed/ }),
    )
    expect(reason).toHaveValue("")
    await user.click(staleFilter)
    expect(staleFilter).toHaveAttribute("aria-pressed", "false")

    await user.type(drawer.getByRole("searchbox"), "no match")
    expect(drawer.getByText(/checkResults.noMatches/)).toBeVisible()
    await user.click(drawer.getByRole("button", { name: /search.clear/ }))
    expect(drawer.getByRole("searchbox")).toHaveValue("")
    const advanced = drawer.getByRole("button", {
      name: /checkResults.filters.title/,
    })
    await user.click(advanced)
    expect(reason).not.toBeVisible()
    await user.click(advanced)
    expect(reason).toBeVisible()
  })

  it("keeps a selected site type visible after its source disappears", async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <SiteAnnouncementsCheckStatus
        status={sites}
        records={[]}
        isChecking={false}
        onRetryAccounts={vi.fn()}
        onViewHistory={vi.fn()}
      />,
    )
    await user.click(
      await screen.findByRole("button", { name: /checkResults.viewResults/ }),
    )
    const drawer = within(screen.getByTestId("site-announcements-check-drawer"))
    const type = drawer.getByRole("combobox", { name: /filters.type/ })
    await user.selectOptions(type, "sub2api")
    rerender(
      <SiteAnnouncementsCheckStatus
        status={[sites[3]!]}
        records={[]}
        isChecking={false}
        onRetryAccounts={vi.fn()}
        onViewHistory={vi.fn()}
      />,
    )
    expect(type).toHaveValue("sub2api")
    expect(
      within(type).getByRole("option", { name: "sub2api (0)" }),
    ).toBeInTheDocument()
  })

  it("orders the collapsible groups and retains the two manual batch scopes", async () => {
    const user = userEvent.setup()
    const onRetryAccounts = vi.fn(async () => {})
    render(
      <SiteAnnouncementsCheckStatus
        status={[
          ...sites,
          { ...sites[0]!, siteKey: "never", status: "never" },
          {
            ...sites[0]!,
            siteKey: "other",
            siteName: "Other",
            lastError: "service rejected request",
          },
        ]}
        records={[]}
        isChecking={false}
        onRetryAccounts={onRetryAccounts}
        onViewHistory={vi.fn()}
      />,
    )

    expect(await screen.findByRole("status")).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: /checkResults.viewResults/ }),
    )
    expect(
      await screen.findByTestId("site-announcements-check-drawer"),
    ).toBeVisible()
    const drawer = within(screen.getByTestId("site-announcements-check-drawer"))
    const headings = drawer.getAllByRole("heading", { level: 3 })
    expect(headings.map((heading) => heading.textContent)).toEqual([
      expect.stringContaining("checkResults.healthy 1"),
      expect.stringContaining("checkResults.failed 3"),
      expect.stringContaining("checkResults.unsupported 1"),
      expect.stringContaining("checkResults.never 1"),
    ])
    expect(within(headings[0]!).getByRole("button")).toHaveAttribute(
      "aria-expanded",
      "false",
    )
    expect(drawer.queryByRole("article", { name: /^Healthy ·/ })).toBeNull()
    expect(
      drawer
        .getAllByRole("heading", { level: 4 })
        .map((heading) => heading.textContent),
    ).toEqual([
      expect.stringContaining("checkResults.categories.auth 1"),
      expect.stringContaining("checkResults.categories.retry 1"),
      expect.stringContaining("checkResults.categories.unknown 1"),
    ])
    await user.click(within(headings[0]!).getByRole("button"))
    expect(drawer.getByRole("article", { name: /^Healthy ·/ })).toBeVisible()
    expect(
      screen.getAllByRole("button", { name: /checkResults.retry$/ }),
    ).toHaveLength(3)
    await user.type(screen.getByRole("searchbox"), "api.zzz")
    expect(screen.queryByText(/api666/)).toBeNull()
    await user.click(
      screen.getByRole("button", { name: /checkResults.retryVisible/ }),
    )
    expect(onRetryAccounts).toHaveBeenCalledWith([sites[1]])
    await user.click(
      screen.getByRole("button", { name: /checkResults.retryAll/ }),
    )
    expect(onRetryAccounts).toHaveBeenNthCalledWith(2, [
      sites[0],
      sites[1],
      expect.objectContaining({ siteKey: "other" }),
    ])

    await user.clear(screen.getByRole("searchbox"))
    await user.click(
      drawer.getByRole("button", {
        name: /checkResults.unsupported/,
        pressed: false,
      }),
    )
    expect(screen.getByText("OpenRouter")).toBeVisible()
    expect(
      screen
        .getByTestId("site-announcements-check-drawer")
        .querySelectorAll("button").length,
    ).toBeGreaterThan(0)
    expect(
      screen.queryByRole("button", { name: /checkResults.retry$/ }),
    ).toBeNull()
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      expect.stringContaining("openrouter.ai"),
    )
  })
  it("shows all matching subgroups after filtering, including ones collapsed before the search", async () => {
    const user = userEvent.setup()
    const onRetryAccounts = vi.fn()
    render(
      <SiteAnnouncementsCheckStatus
        status={sites}
        records={[]}
        isChecking={false}
        onRetryAccounts={onRetryAccounts}
        onViewHistory={vi.fn()}
      />,
    )
    await screen.findByRole("status")
    await user.click(
      screen.getByRole("button", { name: /checkResults.viewResults/ }),
    )
    const drawer = within(screen.getByTestId("site-announcements-check-drawer"))
    await user.click(
      within(
        drawer.getByRole("heading", { level: 4, name: /categories.retry/ }),
      ).getByRole("button"),
    )
    expect(drawer.queryByText(/api\.zzzcoding/)).toBeNull()
    await user.type(drawer.getByRole("searchbox"), "521")
    expect(drawer.getByText(/api\.zzzcoding/)).toBeVisible()
    expect(drawer.queryByText(/api666/)).toBeNull()
    await user.click(drawer.getByRole("button", { name: /retryGroup/ }))
    expect(onRetryAccounts).toHaveBeenCalledWith([sites[1]])
    await user.click(drawer.getByRole("button", { name: /filters.cached/ }))
    expect(drawer.getByText(/checkResults.noMatches/)).toBeVisible()
    await user.click(drawer.getByRole("button", { name: /filters.reset/ }))
    expect(drawer.getByRole("searchbox")).toHaveValue("")
    expect(drawer.getAllByRole("article")).toHaveLength(2)
  })
  it("filters cached history and scopes visible retries per source sharing an origin", async () => {
    const user = userEvent.setup()
    const sharedOrigin = "https://same.example"
    const multiSourceSites = [
      {
        ...sites[0]!,
        siteKey: "source-a",
        siteName: "Source A",
        baseUrl: sharedOrigin,
      },
      {
        ...sites[0]!,
        siteKey: "source-b",
        siteName: "Source B",
        baseUrl: sharedOrigin,
      },
      {
        ...sites[0]!,
        siteKey: "source-c",
        siteName: "Source C",
        baseUrl: sharedOrigin,
      },
    ]
    const makeRecord = (
      siteKey: string,
      id: string,
    ): SiteAnnouncementRecord => ({
      id,
      siteKey,
      siteName: siteKey,
      siteType: "sub2api",
      baseUrl: sharedOrigin,
      accountId: siteKey,
      sourceScope: "account",
      title: id,
      content: id,
      fingerprint: id,
      firstSeenAt: 1,
      lastSeenAt: 1,
      createdAt: 1,
      read: false,
    })
    const records = [
      makeRecord("source-a", "a-1"),
      makeRecord("source-c", "c-1"),
      makeRecord("source-c", "c-2"),
    ]
    const onRetryAccounts = vi.fn(async () => {})
    const onViewHistory = vi.fn()
    render(
      <SiteAnnouncementsCheckStatus
        status={multiSourceSites}
        records={records}
        isChecking={false}
        onRetryAccounts={onRetryAccounts}
        onViewHistory={onViewHistory}
      />,
    )
    await user.click(
      await screen.findByRole("button", { name: /checkResults.viewResults/ }),
    )
    const drawer = within(screen.getByTestId("site-announcements-check-drawer"))
    const resultsList = screen
      .getByTestId("site-announcements-check-drawer")
      .querySelectorAll(".overflow-y-auto")
      .item(1) as HTMLDivElement
    let scrollTop = 80
    const setScrollTop = vi.fn((value: number) => {
      scrollTop = value
    })
    Object.defineProperty(resultsList, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: setScrollTop,
    })
    await user.selectOptions(
      drawer.getByRole("combobox", { name: /filters.sort/ }),
      "cached",
    )
    expect(setScrollTop).toHaveBeenCalledWith(0)
    expect(
      drawer
        .getAllByRole("article")
        .map((article) => article.getAttribute("aria-label")),
    ).toEqual([
      "Source C · siteAnnouncements:checkResults.accountSource",
      "Source A · siteAnnouncements:checkResults.accountSource",
      "Source B · siteAnnouncements:checkResults.accountSource",
    ])
    await user.click(drawer.getByRole("button", { name: /filters.cached/ }))

    expect(drawer.getByRole("article", { name: /^Source A ·/ })).toBeVisible()
    expect(drawer.queryByRole("article", { name: /^Source B ·/ })).toBeNull()
    expect(drawer.getByRole("article", { name: /^Source C ·/ })).toBeVisible()
    await user.click(
      drawer.getByRole("button", { name: /checkResults.retryVisible/ }),
    )
    expect(onRetryAccounts).toHaveBeenCalledWith([
      multiSourceSites[2],
      multiSourceSites[0],
    ])
    await user.click(drawer.getAllByRole("button", { name: /viewHistory/ })[0]!)
    expect(onViewHistory).toHaveBeenCalledWith("source-a")
  })
  it("keeps the healthy preview bounded until expanded and exposes every type in the summary", async () => {
    const user = userEvent.setup()
    const types = ["new-api", "sub2api", "laozhang", "cubence"] as const
    const healthy = Array.from({ length: 10 }, (_, index) => ({
      ...sites[3]!,
      siteKey: String(index),
      siteName: "Source " + index,
      baseUrl: "https://host" + index + ".example",
      siteType: types[index % types.length]!,
      unavailable: index === 9,
    }))
    render(
      <SiteAnnouncementsCheckStatus
        status={healthy}
        records={[]}
        isChecking={false}
        onRetryAccounts={vi.fn()}
        onViewHistory={vi.fn()}
      />,
    )
    await user.click(
      await screen.findByRole("button", { name: /checkResults.viewResults/ }),
    )
    const drawer = within(screen.getByTestId("site-announcements-check-drawer"))
    expect(drawer.getByText(/checkResults.otherTypes/)).toBeVisible()
    await user.click(
      drawer.getByRole("button", { name: /checkResults.expandHealthy/ }),
    )
    expect(drawer.getAllByRole("article")).toHaveLength(8)
    await user.click(
      drawer.getByRole("button", { name: /checkResults.showMore/ }),
    )
    expect(drawer.getAllByRole("article")).toHaveLength(10)
    await user.click(
      drawer.getByRole("button", { name: /checkResults.showFewer/ }),
    )
    expect(drawer.getAllByRole("article")).toHaveLength(8)
    await user.click(
      drawer.getByRole("button", { name: /filters.unavailable/ }),
    )
    expect(drawer.getByRole("article", { name: /^Source 9 ·/ })).toBeVisible()
    expect(drawer.getAllByRole("article")).toHaveLength(1)
  })

  it("retries one failed source from its result row", async () => {
    const user = userEvent.setup()
    const onRetryAccounts = vi.fn()
    render(
      <SiteAnnouncementsCheckStatus
        status={sites}
        records={[]}
        isChecking={false}
        onRetryAccounts={onRetryAccounts}
        onViewHistory={vi.fn()}
      />,
    )
    await user.click(
      await screen.findByRole("button", { name: /checkResults.viewResults/ }),
    )
    const drawer = within(screen.getByTestId("site-announcements-check-drawer"))
    await user.click(
      drawer.getAllByRole("button", { name: /checkResults.retry$/ })[0]!,
    )
    expect(onRetryAccounts).toHaveBeenCalledWith([sites[0]])
  })
})
