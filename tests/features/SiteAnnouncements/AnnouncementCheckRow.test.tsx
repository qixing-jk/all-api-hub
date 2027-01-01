import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it, vi } from "vitest"

import { AnnouncementCheckRow } from "~/features/SiteAnnouncements/components/AnnouncementCheckRow"
import { render, screen } from "~~/tests/test-utils/render"

const mocks = vi.hoisted(() => ({
  getAccountById: vi.fn(),
  openAccountLoginSettings: vi.fn(),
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

beforeEach(() => {
  mocks.getAccountById.mockReset()
  mocks.openAccountLoginSettings.mockReset()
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
