import { render as rtlRender } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import DelAccountDialog from "~/features/AccountManagement/components/DelAccountDialog"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import enAccountLocale from "~/locales/en/account.json"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { testI18n } from "~~/tests/test-utils/i18n"
import { screen, waitFor } from "~~/tests/test-utils/render"

const { deleteAccountMock } = vi.hoisted(() => ({
  deleteAccountMock: vi.fn(),
}))

vi.mock(
  "~/features/AccountManagement/components/DelAccountDialog/AccountInfo",
  () => ({
    AccountInfo: () => null,
  }),
)

vi.mock("~/services/accounts/accountStorage/accountMutations", () => ({
  accountMutations: { deleteAccount: deleteAccountMock },
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: () => ({ complete: vi.fn() }),
}))

describe("DelAccountDialog", () => {
  it.each([
    {
      case: "storage rejects the deletion",
      deleteOnce: async () => {
        throw new Error("Storage unavailable")
      },
    },
    { case: "storage reports no deletion", deleteOnce: async () => false },
  ])(
    "keeps confirmation open and allows retry when $case",
    async ({ deleteOnce }) => {
      const user = userEvent.setup()
      const onClose = vi.fn()
      const onDeleted = vi.fn()
      const account = buildDisplaySiteData({ id: "suspected-old" })
      deleteAccountMock
        .mockImplementationOnce(deleteOnce)
        .mockResolvedValueOnce(true)
      rtlRender(
        <I18nextProvider i18n={testI18n}>
          <DelAccountDialog
            isOpen
            account={account}
            onClose={onClose}
            onDeleted={onDeleted}
          />
        </I18nextProvider>,
      )
      const confirm = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.deleteConfirmButton,
      )
      await user.click(confirm)
      await waitFor(() => expect(confirm).toBeEnabled())
      expect(deleteAccountMock).toHaveBeenCalledWith("suspected-old")
      expect(onClose).not.toHaveBeenCalled()
      expect(onDeleted).not.toHaveBeenCalled()
      await user.click(confirm)
      await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(deleteAccountMock).toHaveBeenCalledTimes(2)
    },
  )

  beforeAll(() => {
    testI18n.addResource(
      "en",
      "account",
      "delete.warning",
      enAccountLocale.delete.warning,
    )
  })

  afterAll(() => {
    testI18n.removeResourceBundle("en", "account")
  })

  beforeEach(() => {
    deleteAccountMock.mockReset()
  })

  it("uses the generic local account deletion confirmation for OpenRouter", () => {
    const account = buildDisplaySiteData({
      siteType: "openrouter",
      name: "OpenRouter",
    })

    rtlRender(
      <I18nextProvider i18n={testI18n}>
        <DelAccountDialog
          isOpen
          onClose={vi.fn()}
          account={account}
          onDeleted={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(
      screen.getByText(
        enAccountLocale.delete.warning.replace("{{accountName}}", account.name),
      ),
    ).toBeInTheDocument()
  })

  it("uses the generic deletion confirmation for compatible accounts", () => {
    const account = buildDisplaySiteData({
      siteType: "new-api",
      name: "Compatible",
    })

    rtlRender(
      <I18nextProvider i18n={testI18n}>
        <DelAccountDialog
          isOpen
          onClose={vi.fn()}
          account={account}
          onDeleted={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(
      screen.getByText(
        enAccountLocale.delete.warning.replace("{{accountName}}", account.name),
      ),
    ).toBeInTheDocument()
  })
})
