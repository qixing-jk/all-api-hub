import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import {
  FavoriteLocation,
  FavoriteNavigation,
} from "~/features/ModelList/workbench/FavoriteNavigation"
import common from "~/locales/en/common.json"
import modelList from "~/locales/en/modelList.json"
import { testI18n } from "~~/tests/test-utils/i18n"

testI18n.addResourceBundle("en", "common", common, true, true)
testI18n.addResourceBundle("en", "modelList", modelList, true, true)

describe("FavoriteNavigation", () => {
  it("switches between the catalog and workbench", async () => {
    const user = userEvent.setup()
    const handleBrowseCatalog = vi.fn()
    const handleOpenWorkbench = vi.fn()
    render(
      <FavoriteNavigation
        count={3}
        isWorkbenchView={false}
        handleBrowseCatalog={handleBrowseCatalog}
        handleOpenWorkbench={handleOpenWorkbench}
      />,
    )

    const catalog = screen.getByRole("button", { name: "Catalog" })
    const workbench = screen.getByRole("button", {
      name: /favorite models/i,
    })
    expect(catalog).toHaveAttribute("aria-pressed", "true")
    expect(workbench).toHaveAttribute("aria-pressed", "false")
    expect(workbench).toHaveTextContent("3")
    await user.click(workbench)
    await user.click(catalog)
    expect(handleOpenWorkbench).toHaveBeenCalledOnce()
    expect(handleBrowseCatalog).toHaveBeenCalledOnce()
  })
})

describe("FavoriteLocation", () => {
  it.each([
    [true, true, false, "status.loading"],
    [false, false, false, "favorites.catalogRequired"],
    [false, true, true, "favorites.found"],
    [false, true, false, "favorites.miss"],
  ] as const)(
    "explains the current location state",
    (isLoading, hasModelData, found, key) => {
      render(
        <FavoriteLocation
          locatedId="gpt-4o"
          isLoading={isLoading}
          hasModelData={hasModelData}
          found={found}
          onAllAccounts={vi.fn()}
          handleOpenWorkbench={vi.fn()}
          onClear={vi.fn()}
        />,
      )

      expect(screen.getByRole("status")).toHaveTextContent(
        testI18n.t(key, { ns: "modelList", id: "gpt-4o" }),
      )
      expect(
        screen.getByRole("button", { name: "Back to favorites" }),
      ).toBeVisible()
      expect(screen.getByRole("button", { name: "Clear search" })).toBeVisible()
      const allAccounts = screen.queryByRole("button", { name: "All accounts" })
      if (!found && !isLoading) expect(allAccounts).toBeInTheDocument()
      else expect(allAccounts).not.toBeInTheDocument()
    },
  )

  it("offers all accounts only for an unresolved loaded catalog and wires recovery actions", async () => {
    const user = userEvent.setup()
    const onAllAccounts = vi.fn()
    const handleOpenWorkbench = vi.fn()
    const onClear = vi.fn()
    render(
      <FavoriteLocation
        locatedId="gpt-4o"
        isLoading={false}
        hasModelData
        found={false}
        onAllAccounts={onAllAccounts}
        handleOpenWorkbench={handleOpenWorkbench}
        onClear={onClear}
      />,
    )

    await user.click(screen.getByRole("button", { name: "All accounts" }))
    await user.click(screen.getByRole("button", { name: "Back to favorites" }))
    await user.click(screen.getByRole("button", { name: "Clear search" }))
    expect(onAllAccounts).toHaveBeenCalledOnce()
    expect(handleOpenWorkbench).toHaveBeenCalledOnce()
    expect(onClear).toHaveBeenCalledOnce()
  })
})
