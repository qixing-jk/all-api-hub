import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { SiteAnnouncementsStatusAlert } from "~/features/SiteAnnouncements/components/SiteAnnouncementsStatusAlert"
import { testI18n } from "~~/tests/test-utils/i18n"
import { render, screen } from "~~/tests/test-utils/render"

const baseStatus = {
  siteKey: "site-1",
  siteName: "Example",
  siteType: SITE_TYPES.NEW_API,
  baseUrl: "https://example.com",
  accountId: "account-1",
  sourceScope: "site" as const,
  records: [],
}

describe("SiteAnnouncementsStatusAlert", () => {
  testI18n.addResource(
    "en",
    "siteAnnouncements",
    "status.failed",
    "Failure: {{error}}",
  )
  testI18n.addResource(
    "en",
    "siteAnnouncements",
    "status.lastChecked",
    "Last checked: {{time}}",
  )

  it("renders nothing for successful checks", () => {
    const { container } = render(
      <SiteAnnouncementsStatusAlert
        status={{ ...baseStatus, status: "success", lastCheckedAt: 1 }}
      />,
    )

    expect(container).toBeEmptyDOMElement()
  })
  it("does not report a failed check for a source that has never been checked", async () => {
    render(
      <>
        <span>Announcement view ready</span>
        <SiteAnnouncementsStatusAlert
          status={{ ...baseStatus, status: "never" }}
        />
      </>,
    )
    await screen.findByText("Announcement view ready")
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })

  it("renders the unsupported message when no announcement endpoint is available", async () => {
    render(
      <SiteAnnouncementsStatusAlert
        status={{ ...baseStatus, status: "unsupported", lastCheckedAt: 1 }}
      />,
    )

    expect(
      await screen.findByText(/siteAnnouncements:status\.unsupportedTitle/),
    ).toBeInTheDocument()
    expect(
      screen.getByText("siteAnnouncements:status.unsupported"),
    ).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveClass("bg-info-soft")
  })

  it("renders the failure message and timestamp for errored checks", async () => {
    render(
      <SiteAnnouncementsStatusAlert
        status={{
          ...baseStatus,
          status: "error",
          lastCheckedAt: Date.UTC(2026, 4, 8, 0, 0, 0),
          lastError: "timeout",
        }}
      />,
    )

    expect(
      await screen.findByText(/siteAnnouncements:status\.failedTitle/),
    ).toBeInTheDocument()
    expect(screen.getByText("Failure: timeout")).toBeInTheDocument()
    expect(screen.getByRole("alert")).toHaveClass("bg-destructive-soft")
    expect(screen.getByText(/^Last checked: /)).toBeInTheDocument()
  })

  it("shows fallback details when the failure reason and check time are missing", async () => {
    render(
      <SiteAnnouncementsStatusAlert
        status={{
          ...baseStatus,
          status: "error",
        }}
      />,
    )

    expect(
      await screen.findByText(/siteAnnouncements:status\.failedTitle/),
    ).toBeInTheDocument()
    expect(screen.getByText("Failure: -")).toBeInTheDocument()
    expect(screen.getByText("Last checked: -")).toBeVisible()
    expect(screen.queryByRole("time")).not.toBeInTheDocument()
  })
})
