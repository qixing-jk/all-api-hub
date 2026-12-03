import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { AccountKeyScopeSelector } from "~/features/KeyManagement/resources/AccountKeyScopeSelector"
import type { AccountKeyScope } from "~/services/apiAdapters/contracts/accountKeyResource"
import { fireEvent, render, screen } from "~~/tests/test-utils/render"

const workspace: AccountKeyScope = {
  scopeKey: "workspace-example-id",
  routeKey: "example-team",
  displayName: "Example team",
  secondaryLabel: "Workspace owner",
  isDefault: true,
}

describe("AccountKeyScopeSelector", () => {
  it("keeps the implicit AI/ML API scope free of redundant notices", () => {
    const { container } = render(
      <AccountKeyScopeSelector
        siteType={SITE_TYPES.AIMLAPI}
        scopes={[workspace]}
        selectedScope={workspace}
        onSelectScope={vi.fn()}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(container).toBeEmptyDOMElement()
  })

  it("does not present a scope failure for a provider with account-only scopes", () => {
    render(
      <AccountKeyScopeSelector
        siteType={SITE_TYPES.NEW_API}
        scopes={[]}
        selectedScope={null}
        error="unavailable"
        onRetry={vi.fn()}
        onSelectScope={vi.fn()}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.queryByRole("combobox")).toBeNull()
  })
  it("announces loading without focusing the selector and clears the status when ready", () => {
    const props = {
      siteType: SITE_TYPES.OPENROUTER,
      scopes: [workspace],
      selectedScope: workspace,
      onSelectScope: vi.fn(),
    }
    const { rerender } = render(<AccountKeyScopeSelector {...props} />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const status = screen.getByRole("status")
    expect(status).toBeEmptyDOMElement()
    expect(status).toHaveAttribute("aria-live", "polite")
    expect(status).toHaveClass("sr-only")

    rerender(<AccountKeyScopeSelector {...props} isLoading />)
    expect(status).toHaveTextContent(
      "keyManagement:openRouter.workspace.loading",
    )
    expect(screen.getByRole("combobox")).not.toHaveFocus()

    rerender(<AccountKeyScopeSelector {...props} />)
    expect(status).toBeEmptyDOMElement()
    expect(screen.getByRole("combobox")).toHaveTextContent("Example team")
  })

  it.each([
    SITE_TYPES.NEW_API,
    SITE_TYPES.SUB2API,
    SITE_TYPES.VO_API_V2,
    SITE_TYPES.AIHUBMIX,
  ])(
    "shows loading before hiding the settled implicit account scope for %s",
    (siteType) => {
      const props = { siteType, onSelectScope: vi.fn() }
      const { rerender } = render(
        <AccountKeyScopeSelector
          {...props}
          scopes={[]}
          selectedScope={null}
          isLoading
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      expect(screen.getByRole("combobox")).toHaveAttribute("aria-busy", "true")
      expect(screen.getByRole("combobox")).toHaveAccessibleDescription(
        "keyManagement:native.scope.loading",
      )

      const accountScope: AccountKeyScope = {
        scopeKey: "account",
        routeKey: "account",
        displayName: "Example account",
        isDefault: true,
      }
      rerender(
        <AccountKeyScopeSelector
          {...props}
          scopes={[accountScope]}
          selectedScope={accountScope}
        />,
      )
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
      expect(screen.queryByRole("heading")).not.toBeInTheDocument()
    },
  )

  it("uses neutral scope terminology for another provider", () => {
    render(
      <AccountKeyScopeSelector
        siteType="new-api"
        scopes={[
          workspace,
          {
            scopeKey: "another-scope",
            routeKey: "another",
            displayName: "Another scope",
            isDefault: false,
          },
        ]}
        selectedScope={workspace}
        onSelectScope={vi.fn()}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(
      screen.getByRole("combobox", {
        name: "keyManagement:native.scope.label",
      }),
    ).toHaveTextContent(workspace.displayName)
    expect(
      screen.getByRole("heading", {
        name: "keyManagement:native.scope.heading",
      }),
    ).toBeVisible()
    expect(screen.queryByText(workspace.scopeKey)).toBeNull()
    expect(
      screen.queryByText("keyManagement:openRouter.workspace.heading"),
    ).toBeNull()
  })

  it("uses a searchable name and slug selector and reports only the selected scope key", async () => {
    const onSelectScope = vi.fn()
    render(
      <AccountKeyScopeSelector
        siteType="openrouter"
        scopes={[workspace]}
        selectedScope={workspace}
        onSelectScope={onSelectScope}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const selector = screen.getByRole("combobox", {
      name: "keyManagement:openRouter.workspace.label",
    })
    expect(selector).toHaveTextContent("Example team")
    fireEvent.click(selector)
    expect(
      await screen.findByRole("option", { name: /Example team/ }),
    ).toHaveTextContent("Workspace owner")
    fireEvent.click(screen.getByRole("option", { name: /Example team/ }))
    expect(onSelectScope).toHaveBeenCalledWith(workspace.scopeKey)
  })

  it.each(["openrouter", "new-api"])(
    "shows loading, empty and retryable errors for %s",
    (siteType) => {
      const onRetry = vi.fn()
      const { rerender } = render(
        <AccountKeyScopeSelector
          siteType={siteType}
          scopes={[]}
          selectedScope={null}
          isLoading
          onSelectScope={() => undefined}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )

      expect(screen.getByRole("combobox")).toHaveAttribute("aria-busy", "true")
      expect(screen.getByRole("combobox")).toHaveAccessibleDescription(
        `keyManagement:${siteType === "openrouter" ? "openRouter.workspace" : "native.scope"}.loading`,
      )
      rerender(
        <AccountKeyScopeSelector
          siteType={siteType}
          scopes={[workspace]}
          selectedScope={workspace}
          isPartial
          onRetry={onRetry}
          onSelectScope={() => undefined}
        />,
      )
      expect(
        screen.getByText(
          `keyManagement:${siteType === "openrouter" ? "openRouter.workspace" : "native.scope"}.partial`,
        ),
      ).toBeVisible()
      fireEvent.click(
        screen.getByRole("button", {
          name: `keyManagement:${siteType === "openrouter" ? "openRouter.workspace" : "native.scope"}.retry`,
        }),
      )
      expect(onRetry).toHaveBeenCalledOnce()
      expect(
        screen.getByRole("combobox", {
          name: `keyManagement:${siteType === "openrouter" ? "openRouter.workspace" : "native.scope"}.label`,
        }),
      ).toHaveTextContent("Example team")
      rerender(
        <AccountKeyScopeSelector
          siteType={siteType}
          scopes={[]}
          selectedScope={null}
          onSelectScope={() => undefined}
        />,
      )
      if (siteType === "openrouter") {
        expect(
          screen.getByText("keyManagement:openRouter.workspace.empty"),
        ).toBeVisible()
      } else {
        expect(screen.queryByRole("combobox")).toBeNull()
      }
      rerender(
        <AccountKeyScopeSelector
          siteType={siteType}
          scopes={[]}
          selectedScope={null}
          error="unavailable"
          onRetry={onRetry}
          onSelectScope={() => undefined}
        />,
      )
      if (siteType === "openrouter") {
        expect(screen.getByRole("alert")).toHaveTextContent(
          "keyManagement:openRouter.workspace.error",
        )
        fireEvent.click(
          screen.getByRole("button", {
            name: "keyManagement:openRouter.workspace.retry",
          }),
        )
        expect(onRetry).toHaveBeenCalledTimes(2)
      } else {
        expect(screen.queryByRole("alert")).toBeNull()
      }
      expect(screen.queryByRole("textbox")).toBeNull()
    },
  )
})
