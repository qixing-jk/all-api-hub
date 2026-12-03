import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import AccountLinkButton from "~/components/AccountLinkButton"
import { openAccountManagerWithSearch } from "~/utils/navigation"

vi.mock("~/utils/navigation", () => ({
  openAccountManagerWithSearch: vi.fn(),
}))

describe("AccountLinkButton", () => {
  it("preserves the account name for callers that do not provide an action label", () => {
    const accountName =
      "A very long production account name that should not expand the results table"

    render(
      <AccountLinkButton
        accountId="account-1"
        accountName={accountName}
        className="w-full overflow-hidden"
      />,
    )

    const linkButton = screen.getByRole("button", {
      name: `account:actions.reviewAccountNamed`,
    })

    expect(linkButton).toHaveAttribute("title", accountName)
    expect(linkButton).toHaveClass("max-w-full", "min-w-0", "w-full")
    expect(linkButton).toHaveAttribute("data-size", "xs")
    expect(screen.getByText(accountName)).toBeVisible()
  })

  it("shows the caller's action label without repeating the account name", () => {
    render(
      <AccountLinkButton
        accountId="account-1"
        accountName="Production account"
        label="View account"
      />,
    )

    expect(screen.getByText("View account")).toBeVisible()
    expect(screen.queryByText("Production account")).not.toBeInTheDocument()
  })

  it("uses an in-place action when the caller supplies one", () => {
    const onClick = vi.fn()
    render(
      <AccountLinkButton
        accountId="account-1"
        accountName="Production account"
        onClick={onClick}
      />,
    )

    fireEvent.click(screen.getByRole("button"))
    expect(onClick).toHaveBeenCalledOnce()
    expect(openAccountManagerWithSearch).not.toHaveBeenCalled()
  })

  it("retains account-manager navigation when no in-place action is provided", () => {
    render(<AccountLinkButton accountId="account-1" accountName="Account" />)

    fireEvent.click(screen.getByRole("button"))
    expect(openAccountManagerWithSearch).toHaveBeenCalledWith("account-1")
  })
})
