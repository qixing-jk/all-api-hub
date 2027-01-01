import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it, vi } from "vitest"

import { AnnouncementCheckRow } from "~/features/SiteAnnouncements/components/AnnouncementCheckRow"
import { render, screen } from "~~/tests/test-utils/render"

const mocks = vi.hoisted(() => ({
  getAccountById: vi.fn(),
  openAccountLoginSettings: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}))

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAccountById: mocks.getAccountById },
}))
vi.mock("~/services/siteAnnouncements/sources", () => ({
  resolveAnnouncementSource: vi.fn(() => ({})),
}))
vi.mock(
  "~/features/AccountManagement/credentialRecovery/accountLoginSettings",
  () => ({
    openAccountLoginSettings: mocks.openAccountLoginSettings,
  }),
)
vi.mock("~/lib/notify", () => ({
  default: { warning: mocks.warning, error: mocks.error },
}))

beforeEach(() => {
  mocks.getAccountById.mockReset()
  mocks.openAccountLoginSettings.mockReset()
  mocks.warning.mockReset()
  mocks.error.mockReset()
})

it("keeps the re-login action available for a stored translated auth failure", async () => {
  const user = userEvent.setup()
  mocks.getAccountById.mockResolvedValue({ id: "account-1", disabled: false })
  const onCheck = vi.fn()
  render(
    <AnnouncementCheckRow
      categoryLabel="Authentication"
      grouped={false}
      site={{
        siteKey: "source-1",
        siteName: "Source",
        siteType: "sub2api",
        baseUrl: "https://example.com",
        accountId: "account-1",
        sourceScope: "account",
        status: "error",
        lastError:
          "Dieses Sub2API-Aktualisierungstoken kann die Sitzung nicht mehr erneuern.",
        records: [],
      }}
      disabled={false}
      checking={false}
      cached={0}
      onCheck={onCheck}
    />,
  )

  await user.click(
    await screen.findByRole("button", { name: /checkResults.relogin/ }),
  )

  expect(mocks.getAccountById).toHaveBeenCalledWith("account-1")
  expect(mocks.openAccountLoginSettings).toHaveBeenCalledWith("account-1")
  expect(onCheck).not.toHaveBeenCalled()
})

it("warns when the account for a saved authentication failure is unavailable", async () => {
  const user = userEvent.setup()
  mocks.getAccountById.mockResolvedValue(null)
  render(
    <AnnouncementCheckRow
      categoryLabel="Authentication"
      grouped={false}
      site={{
        siteKey: "source-1",
        siteName: "Source",
        siteType: "sub2api",
        baseUrl: "https://example.com",
        accountId: "missing",
        sourceScope: "account",
        status: "error",
        lastError: "not logged in",
        records: [],
      }}
      disabled={false}
      checking={false}
      cached={0}
      onCheck={vi.fn()}
    />,
  )

  await user.click(
    await screen.findByRole("button", { name: /checkResults.relogin/ }),
  )

  expect(mocks.warning).toHaveBeenCalledWith(
    "siteAnnouncements:checkResults.unavailable",
  )
  expect(mocks.openAccountLoginSettings).not.toHaveBeenCalled()
})

it("reports when opening login settings fails", async () => {
  const user = userEvent.setup()
  mocks.getAccountById.mockResolvedValue({
    id: "account-1",
    site_type: "sub2api",
    site_url: "https://example.com",
  })
  mocks.openAccountLoginSettings.mockRejectedValue(new Error("window failed"))
  render(
    <AnnouncementCheckRow
      categoryLabel="Authentication"
      grouped={false}
      site={{
        siteKey: "source-1",
        siteName: "Source",
        siteType: "sub2api",
        baseUrl: "https://example.com",
        accountId: "account-1",
        sourceScope: "account",
        status: "error",
        lastError: "not logged in",
        records: [],
      }}
      disabled={false}
      checking={false}
      cached={0}
      onCheck={vi.fn()}
    />,
  )

  await user.click(
    await screen.findByRole("button", { name: /checkResults.relogin/ }),
  )

  expect(mocks.error).toHaveBeenCalledWith(
    "siteAnnouncements:messages.loadFailed",
  )
})
