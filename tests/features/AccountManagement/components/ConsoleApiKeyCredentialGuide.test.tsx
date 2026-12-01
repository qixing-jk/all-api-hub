import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { ConsoleApiKeyCredentialGuide } from "~/features/AccountManagement/components/AccountDialog/form/ConsoleApiKeyCredentialGuide"
import { ACCOUNT_CREDENTIAL_OPERATIONS } from "~/features/AccountManagement/components/AccountDialog/models"
import { createTab } from "~/utils/browser/tabs"
import { render } from "~~/tests/test-utils/render"

vi.mock("~/utils/browser/tabs", () => ({ createTab: vi.fn() }))

describe("TeamoRouter credential controls", () => {
  it.each([undefined, "https://another.example"])(
    "reports that the credential page is unavailable for %s without opening a tab",
    async (siteUrl) => {
      const user = userEvent.setup()
      vi.mocked(createTab).mockClear()
      render(
        <ConsoleApiKeyCredentialGuide
          siteType={SITE_TYPES.TEAMO_ROUTER}
          siteUrl={siteUrl}
          credential=""
          onCredentialChange={vi.fn()}
          onPrepareInput={vi.fn()}
        >
          {(openKeys) => openKeys}
        </ConsoleApiKeyCredentialGuide>,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      await user.click(
        screen.getByRole("button", {
          name: "accountDialog:teamoRouterCredentials.openKeys",
        }),
      )
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "accountDialog:accessTokenVerification.teamorouter.openPageFailed",
      )
      expect(createTab).not.toHaveBeenCalled()
    },
  )

  it.each(["https://teamorouter.com", "https://teamorouter.cn"])(
    "acquires the console credential and retries key navigation on the saved origin %s",
    async (siteUrl) => {
      const user = userEvent.setup()
      const onAcquireConsole = vi.fn()
      const onCredentialChange = vi.fn()
      const actions = { onAcquireConsole, isVerifying: false }
      const props = {
        siteType: SITE_TYPES.TEAMO_ROUTER,
        siteUrl,
        credential: "sk-teamo-daily",
        onCredentialChange,
        onPrepareInput: vi.fn(),
        children: (link: React.ReactNode) => link,
      }
      vi.mocked(createTab)
        .mockRejectedValueOnce(new Error("unavailable"))
        .mockResolvedValueOnce({} as never)
      const { rerender } = render(
        <ConsoleApiKeyCredentialGuide {...props} actions={actions} />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      const acquire = screen.getByRole("button", {
        name: "accountDialog:teamoRouterCredentials.detectSession",
      })
      await user.click(acquire)
      expect(onAcquireConsole).toHaveBeenCalledOnce()
      expect(onCredentialChange).not.toHaveBeenCalled()

      const open = screen.getByRole("button", {
        name: "accountDialog:teamoRouterCredentials.openKeys",
      })
      await user.click(open)
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "accountDialog:accessTokenVerification.teamorouter.openPageFailed",
      )
      await user.click(open)
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()
      expect(createTab).toHaveBeenLastCalledWith(
        `${siteUrl}/dashboard?tab=api-keys`,
        true,
      )
      rerender(
        <ConsoleApiKeyCredentialGuide
          {...props}
          actions={{
            ...actions,
            operation: ACCOUNT_CREDENTIAL_OPERATIONS.Console,
            isVerifying: true,
          }}
        />,
      )
      expect(acquire).toBeDisabled()
      expect(
        screen.getByLabelText("accountDialog:teamoRouterCredentials.console"),
      ).toHaveAttribute("aria-busy", "true")
    },
  )
})
