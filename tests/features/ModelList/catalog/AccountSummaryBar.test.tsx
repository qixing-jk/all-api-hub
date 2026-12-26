import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { AccountSummaryBar } from "~/features/ModelList/catalog/AccountSummaryBar"
import { MODEL_LIST_ACCOUNT_ERROR_TYPES } from "~/features/ModelList/catalog/modelDataStates"
import { renderModelList as render } from "~~/tests/test-utils/renderModelList"

describe("AccountSummaryBar", () => {
  it("keeps the full catalog warning visible and opens one source detail at a time", async () => {
    const user = userEvent.setup()
    const select = vi.fn()
    render(
      <AccountSummaryBar
        items={[
          { accountId: "ok", name: "Working", count: 2 },
          {
            accountId: "failed",
            name: "Failed",
            count: 0,
            hasData: false,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
            errorMessage: "Denied",
          },
        ]}
        fallbackAccounts={[{ id: "unknown", name: "Unconfirmed" }]}
        onAccountClick={select}
      />,
    )
    const catalog = screen.getByRole("button", {
      name: /modelList:providerCatalogFallbackNotice.summary/,
    })
    const failed = screen.getByRole("button", {
      name: "modelList:accountSummary.unavailableAccounts",
    })
    expect(catalog).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText("Unconfirmed")).toBeNull()
    await user.click(failed)
    expect(screen.getByText("Denied")).toBeVisible()
    await user.click(catalog)
    expect(screen.queryByText("Denied")).toBeNull()
    expect(
      screen.getByText(
        "modelList:providerCatalogFallbackNotice.allAccountsDescription",
      ),
    ).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Unconfirmed" }))
    expect(select).toHaveBeenCalledWith("unknown")
    await user.click(failed)
    expect(screen.queryByText("Unconfirmed")).toBeNull()
    expect(catalog).toHaveAttribute("aria-expanded", "false")
  })

  it("identifies a selected full catalog without claiming zero usable models", async () => {
    const user = userEvent.setup()
    const select = vi.fn()
    render(
      <AccountSummaryBar
        items={[
          {
            accountId: "unknown",
            name: "Unconfirmed",
            count: 0,
            hasData: true,
          },
        ]}
        fallbackAccounts={[{ id: "unknown", name: "Unconfirmed" }]}
        activeAccountIds={["unknown"]}
        onAccountClick={select}
      />,
    )
    const account = screen.getByRole("button", { pressed: true })
    expect(account).toHaveAccessibleName(
      "Unconfirmed modelList:providerCatalogFallbackNotice.badge",
    )
    expect(account).not.toHaveTextContent("0")
    await user.click(
      screen.getByRole("button", {
        name: "modelList:providerCatalogFallbackNotice.summary",
      }),
    )
    await user.click(
      screen.getByRole("button", { name: "Unconfirmed", pressed: true }),
    )
    expect(select).toHaveBeenCalledWith("unknown")
  })

  it("updates both scroll controls when the account list grows and shrinks", () => {
    const first = { accountId: "first", name: "First", count: 1 }
    const second = { accountId: "second", name: "Second", count: 2 }
    const { rerender } = render(<AccountSummaryBar items={[first]} />)
    const strip = screen.getByRole("button", { name: /^First/ }).parentElement!
    // jsdom does not measure the width of the account badges.
    let contentWidth = 360
    Object.defineProperties(strip, {
      clientWidth: { value: 200 },
      scrollWidth: { get: () => contentWidth },
    })
    rerender(<AccountSummaryBar items={[first, second]} />)
    const left = screen.getByRole("button", {
      name: "modelList:accountSummary.scrollLeft",
    })
    const right = screen.getByRole("button", {
      name: "modelList:accountSummary.scrollRight",
    })
    expect(left).toBeDisabled()
    expect(right).toBeEnabled()

    contentWidth = 180
    rerender(<AccountSummaryBar items={[first]} />)
    expect(left).not.toBeInTheDocument()
    expect(right).not.toBeInTheDocument()
  })

  it("finds a failed account by name or reason without narrowing the retry scope", async () => {
    const user = userEvent.setup()
    const retry = vi.fn()
    const unavailable = {
      count: 0,
      hasData: false,
      errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
    }
    render(
      <AccountSummaryBar
        onRetry={retry}
        items={[
          { accountId: "ok", name: "Working", count: 1 },
          {
            ...unavailable,
            accountId: "a",
            name: "Alpha",
            errorMessage: "Denied",
          },
          {
            ...unavailable,
            accountId: "b",
            name: "Beta",
            errorMessage: "Timeout",
          },
        ]}
      />,
    )
    await user.click(
      screen.getByRole("button", {
        name: "modelList:accountSummary.unavailableAccounts",
      }),
    )
    const search = screen.getByRole("searchbox", {
      name: "modelList:accountSummary.searchErrors",
    })
    await user.type(search, "ALP")
    expect(screen.getByText("Denied")).toBeVisible()
    expect(screen.queryByText("Timeout")).toBeNull()
    await user.clear(search)
    await user.type(search, "time")
    expect(screen.getByText("Beta")).toBeVisible()
    await user.type(search, "xyz")
    expect(screen.getByText("modelList:accountSummary.noMatches")).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "common:actions.retry" }),
    )
    expect(retry).toHaveBeenCalledExactlyOnceWith()
  })

  it("renders multiple active account badges and forwards click ids", async () => {
    const user = userEvent.setup()
    const onAccountClick = vi.fn()

    render(
      <AccountSummaryBar
        items={[
          {
            accountId: "account-1",
            name: "Primary Account",
            count: 2,
          },
          {
            accountId: "account-2",
            name: "Backup Account",
            count: 1,
          },
          {
            accountId: "account-3",
            name: "Dormant Account",
            count: 5,
          },
        ]}
        activeAccountIds={["account-1", "account-2"]}
        onAccountClick={onAccountClick}
      />,
    )

    const primaryBadge = screen.getByRole("button", {
      name: /^Primary Account\s*modelList:accountSummary\.models$/,
      pressed: true,
    })
    expect(
      screen.getByRole("button", {
        name: /^Backup Account\s*modelList:accountSummary\.models$/,
        pressed: true,
      }),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: /^Dormant Account\s*modelList:accountSummary\.models$/,
        pressed: false,
      }),
    ).toBeVisible()

    await user.click(primaryBadge)

    expect(onAccountClick).toHaveBeenCalledWith("account-1")
    expect(onAccountClick).toHaveBeenCalledTimes(1)
  })

  it("shows a loading label instead of a zero-model count while an account is still loading", () => {
    render(
      <AccountSummaryBar
        items={[
          {
            accountId: "account-loading",
            name: "Loading Account",
            count: 0,
            isLoading: true,
          },
        ]}
      />,
    )

    expect(screen.getByText("Loading Account")).toBeInTheDocument()
    expect(screen.getByText("modelList:accountSummary.loading")).toHaveClass(
      "text-warning-text",
    )
    expect(screen.queryByText("modelList:accountSummary.models")).toBeNull()
  })

  it("shows only the error label when an account load fails", () => {
    render(
      <AccountSummaryBar
        items={[
          {
            accountId: "account-error",
            name: "Broken Account",
            count: 0,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
          },
        ]}
      />,
    )

    expect(screen.getByText("Broken Account")).toBeInTheDocument()
    expect(screen.getByText("modelList:accountSummary.loadFailed")).toHaveClass(
      "text-destructive-text",
    )
    expect(screen.queryByText("modelList:accountSummary.models")).toBeNull()
  })

  it("shows a warning summary with the failure reason when an account partially loads", () => {
    render(
      <AccountSummaryBar
        items={[
          {
            accountId: "account-partial",
            name: "Partial Account",
            count: 2,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.PARTIAL_LOAD_FAILED,
            errorMessage: "Some keys failed to load. First failure: denied",
          },
        ]}
      />,
    )

    const partialBadge = screen.getByRole("button", {
      name: /^Partial Account/,
    })

    expect(partialBadge).toHaveAttribute(
      "title",
      "Some keys failed to load. First failure: denied",
    )
    expect(partialBadge).toHaveAccessibleName(
      "Partial Account modelList:accountSummary.partialLoadFailed Some keys failed to load. First failure: denied",
    )
    expect(
      screen.getByText("modelList:accountSummary.partialLoadFailed"),
    ).toHaveClass("text-warning-text")
  })

  it("shows unsupported accounts as informational instead of failed", () => {
    render(
      <AccountSummaryBar
        items={[
          {
            accountId: "account-unsupported",
            name: "Unsupported Account",
            count: 0,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.UNSUPPORTED_SOURCE,
            errorMessage: "Model list is not implemented yet.",
          },
        ]}
      />,
    )

    const unsupportedBadge = screen.getByRole("button", {
      name: /^Unsupported Account/,
    })

    expect(unsupportedBadge).toHaveAttribute(
      "title",
      "Model list is not implemented yet.",
    )
    expect(
      screen.getByText("modelList:accountSummary.unsupported"),
    ).toHaveClass("text-info-text")
    expect(screen.queryByText("modelList:accountSummary.loadFailed")).toBeNull()
  })
  it("folds settled failures while another account is loading and exposes details on demand", async () => {
    const user = userEvent.setup()
    render(
      <AccountSummaryBar
        items={[
          {
            accountId: "slow",
            name: "Slow",
            count: 0,
            hasData: false,
            isLoading: true,
          },
          {
            accountId: "failed",
            name: "Failed",
            count: 0,
            hasData: false,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
            errorMessage: "Denied",
          },
        ]}
      />,
    )
    expect(screen.getByText("Slow")).toBeVisible()
    expect(screen.queryByText("Failed")).not.toBeInTheDocument()
    const toggle = screen.getByRole("button", {
      name: "modelList:accountSummary.unavailableAccounts",
    })
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    await user.click(toggle)
    expect(screen.getByText("Failed")).toBeVisible()
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    await user.click(toggle)
    expect(screen.queryByText("Failed")).not.toBeInTheDocument()
  })

  it.each([false, true])(
    "announces a failed source without reading its raw error and clears the alert on recovery (cached: %s)",
    (cached) => {
      const ready = {
        accountId: "ok",
        name: "Working",
        count: 1,
        hasData: true,
      }
      const failed = {
        accountId: "bad",
        name: "Offline",
        count: cached ? 1 : 0,
        hasData: cached,
        errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
        errorMessage: "Service unavailable",
      }
      const props = {
        activeAccountIds: cached ? ["bad"] : [],
        onRetry: vi.fn(),
      }
      const { rerender } = render(
        <AccountSummaryBar {...props} items={[ready, failed]} />,
      )
      const alert = screen.getByRole("alert")
      expect(alert).toHaveTextContent("modelList:accountSummary.incomplete")
      expect(alert).toHaveTextContent("Offline")
      expect(alert).not.toHaveTextContent(/Working|Service unavailable/)
      rerender(
        <AccountSummaryBar
          {...props}
          items={[ready, { ...failed, errorType: undefined, hasData: true }]}
        />,
      )
      expect(screen.queryByRole("alert")).toBeNull()
    },
  )

  it("explains a failed account without offering an empty filter and keeps retry available", async () => {
    const user = userEvent.setup()
    const retry = vi.fn()
    const select = vi.fn()
    render(
      <AccountSummaryBar
        onAccountClick={select}
        onRetry={retry}
        items={[
          { accountId: "ok", name: "Working", count: 1, hasData: true },
          {
            accountId: "bad",
            name: "Offline",
            count: 0,
            hasData: false,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
            errorMessage: "Service unavailable",
          },
        ]}
      />,
    )
    expect(
      screen.getByText(/Offline.*modelList:accountSummary.loadFailed/),
    ).toBeVisible()
    expect(screen.queryByText("Service unavailable")).toBeNull()
    await user.click(
      screen.getByRole("button", {
        name: "Offline · modelList:accountSummary.loadFailed",
      }),
    )
    expect(screen.queryByRole("button", { name: /Offline/ })).toBeNull()
    expect(screen.getAllByText("Offline")).toHaveLength(1)
    await user.click(screen.getByText("Service unavailable"))
    expect(select).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole("button", { name: "common:actions.retry" }),
    )
    expect(retry).toHaveBeenCalledOnce()
  })

  it("keeps cached, partial, selected and filtered-zero accounts visible", () => {
    render(
      <AccountSummaryBar
        activeAccountIds={["selected"]}
        items={[
          {
            accountId: "cached",
            name: "Cached",
            count: 0,
            hasData: true,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
          },
          {
            accountId: "partial",
            name: "Partial",
            count: 0,
            hasData: true,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.PARTIAL_LOAD_FAILED,
          },
          {
            accountId: "selected",
            name: "Selected",
            count: 0,
            hasData: false,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
          },
          { accountId: "filtered", name: "Filtered", count: 0, hasData: true },
          {
            accountId: "unsupported",
            name: "Unsupported",
            count: 0,
            hasData: false,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.UNSUPPORTED_SOURCE,
          },
          {
            accountId: "invalid",
            name: "Invalid",
            count: 0,
            hasData: false,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.INVALID_FORMAT,
          },
        ]}
      />,
    )
    for (const name of ["Cached", "Partial", "Selected", "Filtered"]) {
      expect(screen.getByText(name)).toBeVisible()
    }
    expect(screen.queryByText("Unsupported")).not.toBeInTheDocument()
    expect(screen.queryByText("Invalid")).not.toBeInTheDocument()
  })

  it("reveals all failures when no account has data or is loading", () => {
    render(
      <AccountSummaryBar
        items={[
          {
            accountId: "a",
            name: "Failed",
            count: 0,
            hasData: false,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
          },
          {
            accountId: "b",
            name: "Unsupported",
            count: 0,
            hasData: false,
            errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.UNSUPPORTED_SOURCE,
          },
        ]}
      />,
    )
    expect(screen.getByText("Failed")).toBeVisible()
    expect(screen.getByText("Unsupported")).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "modelList:accountSummary.unavailableAccounts",
      }),
    ).not.toBeInTheDocument()
  })

  it("returns a retrying and recovered account to its original position", () => {
    const failed = {
      accountId: "a",
      name: "First",
      count: 0,
      hasData: false,
      errorType: MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED,
    }
    const ready = { accountId: "b", name: "Second", count: 2, hasData: true }
    const { rerender } = render(<AccountSummaryBar items={[failed, ready]} />)
    expect(screen.queryByText("First")).not.toBeInTheDocument()
    rerender(
      <AccountSummaryBar items={[{ ...failed, isLoading: true }, ready]} />,
    )
    expect(screen.getByText("First")).toBeVisible()
    rerender(
      <AccountSummaryBar
        items={[
          { ...failed, hasData: true, errorType: undefined, count: 1 },
          ready,
        ]}
      />,
    )
    const accountButtons = screen.getAllByRole("button")
    expect(accountButtons).toHaveLength(2)
    expect(accountButtons[0]).toHaveAccessibleName(
      /^First\s*modelList:accountSummary\.models$/,
    )
    expect(accountButtons[1]).toHaveAccessibleName(
      /^Second\s*modelList:accountSummary\.models$/,
    )
    expect(
      screen.queryByRole("button", {
        name: "modelList:accountSummary.unavailableAccounts",
      }),
    ).not.toBeInTheDocument()
  })
})
