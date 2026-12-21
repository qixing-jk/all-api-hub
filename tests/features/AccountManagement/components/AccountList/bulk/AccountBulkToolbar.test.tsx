import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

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

it("copies site addresses from the action group without leaving bulk mode", async () => {
  const onCopySiteUrls = vi.fn()
  const user = userEvent.setup()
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

  const copySiteUrlsButton = await screen.findByRole("button", {
    name: "account:bulk.copySiteUrls",
  })
  expect(copySiteUrlsButton).toBeEnabled()

  await user.click(copySiteUrlsButton)

  expect(onCopySiteUrls).toHaveBeenCalledTimes(1)
})
