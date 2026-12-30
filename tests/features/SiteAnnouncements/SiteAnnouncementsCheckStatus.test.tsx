import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { SiteAnnouncementsCheckStatus } from "~/features/SiteAnnouncements/components/SiteAnnouncementsCheckStatus"
import type { SiteAnnouncementSiteState } from "~/types/siteAnnouncements"
import { render, screen } from "~~/tests/test-utils/render"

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
      screen.queryByRole("button", { name: /checkResults.failed/ }),
    ).toBeNull()
    expect(
      await screen.findByRole("button", { name: /checkResults.healthy/ }),
    ).toHaveTextContent("1")
    await user.click(screen.getByRole("button", { name: /checkResults.never/ }))
    expect(
      screen.getByRole("button", { name: /actions.checkNow/ }),
    ).toBeEnabled()
  })

  it("opens the three-tab drawer, keeps unsupported calm, and retries only recoverable rows", async () => {
    const user = userEvent.setup()
    const onRetryAccounts = vi.fn(async () => {})
    render(
      <SiteAnnouncementsCheckStatus
        status={sites}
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
    expect(
      screen.getByRole("tab", { name: /checkResults.failed/ }),
    ).toHaveTextContent("2")
    expect(
      screen.getByRole("tab", { name: /checkResults.unsupported/ }),
    ).toHaveTextContent("1")
    expect(
      screen.getByRole("tab", { name: /checkResults.healthy/ }),
    ).toHaveTextContent("1")
    expect(
      screen.getByTestId("site-announcements-check-drawer"),
    ).toHaveTextContent("api666.zzzcoding.org")
    expect(
      screen.getByTestId("site-announcements-check-drawer"),
    ).toHaveTextContent("api.zzzcoding.org")

    expect(
      screen.getAllByRole("button", { name: /checkResults.retry$/ }),
    ).toHaveLength(2)
    await user.type(screen.getByRole("searchbox"), "api.zzz")
    expect(screen.queryByText(/api666/)).toBeNull()
    await user.click(
      screen.getByRole("button", { name: /checkResults.retryVisible/ }),
    )
    expect(onRetryAccounts).toHaveBeenCalledWith([sites[1]])
    await user.click(
      screen.getByRole("button", { name: /checkResults.retryAll/ }),
    )
    expect(onRetryAccounts).toHaveBeenCalledWith(sites.slice(0, 2))

    await user.click(
      screen.getByRole("tab", { name: /checkResults.unsupported/ }),
    )
    expect(screen.getByText("OpenRouter")).toBeVisible()
    expect(
      screen
        .getByTestId("site-announcements-check-drawer")
        .querySelectorAll("button").length,
    ).toBeGreaterThan(0)
    expect(
      screen.queryByRole("button", { name: /checkResults.retry/ }),
    ).toBeNull()
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      expect.stringContaining("openrouter.ai"),
    )
  })
})
