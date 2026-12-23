import userEvent from "@testing-library/user-event"
import { expect, it, onTestFinished, vi } from "vitest"

import { AccountBulkToolbar } from "~/features/AccountManagement/components/AccountList/bulk/AccountBulkToolbar"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { render, screen } from "~~/tests/test-utils/render"

it("selects visible accounts from the compact menu without enabling empty actions", async () => {
  const onSelectVisible = vi.fn()
  const onCopySiteUrls = vi.fn()
  const user = userEvent.setup()
  render(
    <AccountBulkToolbar
      selectedAccounts={[]}
      visibleAccountIds={new Set(["alpha"])}
      isBusy={false}
      isDisabling={false}
      isCopying={false}
      onSelectVisible={onSelectVisible}
      onClearVisible={vi.fn()}
      onClearAll={vi.fn()}
      onDeselect={vi.fn()}
      onDisable={vi.fn()}
      onCopy={vi.fn()}
      onCopySiteUrls={onCopySiteUrls}
      onDelete={vi.fn()}
      onExit={vi.fn()}
    />,
  )
  expect(
    await screen.findByRole("button", { name: "account:bulk.clearAll" }),
  ).toBeDisabled()
  expect(
    screen.getByRole("button", { name: "account:bulk.exit" }),
  ).toBeEnabled()
  await user.click(
    screen.getByRole("button", { name: "account:bulk.selectionScope" }),
  )
  expect(
    screen.getByRole("menuitem", { name: "account:bulk.clearVisible" }),
  ).toHaveAttribute("aria-disabled", "true")
  await user.click(
    screen.getByRole("menuitem", { name: "account:bulk.selectVisible" }),
  )
  expect(onSelectVisible).toHaveBeenCalledTimes(1)
})

function renderSelectedAccount() {
  const onCopySiteUrls = vi.fn()
  render(
    <AccountBulkToolbar
      selectedAccounts={[buildDisplaySiteData({ id: "alpha" })]}
      visibleAccountIds={new Set(["alpha"])}
      isBusy={false}
      isDisabling={false}
      isCopying={false}
      onSelectVisible={vi.fn()}
      onClearVisible={vi.fn()}
      onClearAll={vi.fn()}
      onDeselect={vi.fn()}
      onDisable={vi.fn()}
      onCopy={vi.fn()}
      onCopySiteUrls={onCopySiteUrls}
      onDelete={vi.fn()}
      onExit={vi.fn()}
    />,
  )

  return { onCopySiteUrls }
}

it.each([
  { width: 719, compact: true, labels: false },
  { width: 720, compact: false, labels: false },
  { width: 1159, compact: false, labels: false },
  { width: 1160, compact: false, labels: true },
])(
  "adapts the selection summary and action labels to a $width px list at 20px per rem",
  async ({ width, compact, labels }) => {
    const root = document.documentElement
    const originalFontSize = root.style.fontSize
    const bounds = vi
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, width, 0))
    onTestFinished(() => {
      bounds.mockRestore()
      root.style.fontSize = originalFontSize
    })
    root.style.fontSize = "20px"
    renderSelectedAccount()

    const status = await screen.findByRole("status")
    const summary = screen.getByText("account:bulk.selectedSummary")
    if (compact) {
      expect(summary).toHaveClass("sr-only")
      expect(status).toHaveTextContent("1")
    } else {
      expect(summary).not.toHaveClass("sr-only")
      expect(status).toHaveTextContent(/^account:bulk.selectedSummary$/)
    }
    for (const name of [
      "account:bulk.clearAll",
      "account:bulk.copyInviteLinks",
      "account:bulk.copySiteUrls",
    ]) {
      const button = screen.getByRole("button", { name })
      expect(button.textContent).toBe(labels ? name : "")
    }
  },
)

it("copies site addresses from the action group without leaving bulk mode", async () => {
  const user = userEvent.setup()
  const { onCopySiteUrls } = renderSelectedAccount()
  const copySiteUrlsButton = await screen.findByRole("button", {
    name: "account:bulk.copySiteUrls",
  })
  expect(copySiteUrlsButton).toBeEnabled()

  await user.click(copySiteUrlsButton)

  expect(onCopySiteUrls).toHaveBeenCalledTimes(1)
})
