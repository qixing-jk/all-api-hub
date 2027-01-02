import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import type { useModelListWorkbench } from "~/features/ModelList/useModelListWorkbench"
import { AddFavoriteDialog } from "~/features/ModelList/workbench/AddFavoriteDialog"
import common from "~/locales/en/common.json"
import modelList from "~/locales/en/modelList.json"
import { testI18n } from "~~/tests/test-utils/i18n"
import { render, screen } from "~~/tests/test-utils/render"

testI18n.addResourceBundle("en", "common", common, true, true)
testI18n.addResourceBundle("en", "modelList", modelList, true, true)

function setup(models: CalculatedModelItem[] = [], saved: string[] = []) {
  const addFavorites = vi.fn().mockResolvedValue(true)
  const onClose = vi.fn()
  const onSelect = vi.fn()
  render(
    <AddFavoriteDialog
      models={models}
      workbench={
        {
          identity: (id: string) => id.toLowerCase(),
          favoriteIds: new Set(saved),
          addFavorites,
        } as unknown as ReturnType<typeof useModelListWorkbench>
      }
      onClose={onClose}
      onSelect={onSelect}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  return { user: userEvent.setup(), addFavorites, onClose, onSelect }
}

function model(id: string): CalculatedModelItem {
  return {
    model: { model_name: id },
    resolvedVendor: { state: "unknown" },
    modelMetadata: { type: "text" },
  } as CalculatedModelItem
}

describe("AddFavoriteDialog", () => {
  it("retains manual metadata after a rejected save and retries the same draft", async () => {
    const { user, addFavorites, onClose, onSelect } = setup()
    addFavorites.mockResolvedValueOnce(false)
    await user.type(screen.getByLabelText("Model ID"), "custom-id")
    await user.type(screen.getByLabelText("Display name"), "My model")
    await user.type(screen.getByLabelText("Vendor"), "My vendor")
    await user.click(screen.getByRole("button", { name: "Add to favorites" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save favorites",
    )
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByLabelText("Vendor")).toHaveValue("My vendor")
    await user.click(screen.getByRole("button", { name: "Add to favorites" }))
    expect(addFavorites).toHaveBeenNthCalledWith(2, [
      { id: "custom-id", name: "My model", vendor: "My vendor" },
    ])
    expect(onSelect).toHaveBeenCalledWith("custom-id")
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("filters loaded choices, preserves saved entries, and excludes deselected models", async () => {
    const { user, addFavorites } = setup(
      [model("saved"), model("alpha"), model("beta")],
      ["saved"],
    )
    await user.click(
      screen.getByRole("tab", { name: "Choose from Model List" }),
    )
    expect(screen.getByRole("checkbox", { name: /saved/ })).toBeDisabled()
    await user.click(screen.getByRole("checkbox", { name: /alpha/ }))
    await user.click(screen.getByRole("checkbox", { name: /alpha/ }))
    expect(
      screen.getByRole("button", { name: "Add to favorites (0)" }),
    ).toBeDisabled()
    await user.type(screen.getByRole("searchbox"), "beta")
    expect(
      screen.queryByRole("checkbox", { name: /alpha/ }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole("checkbox", { name: /beta/ }))
    await user.click(
      screen.getByRole("button", { name: "Add to favorites (1)" }),
    )
    expect(addFavorites).toHaveBeenCalledWith([
      expect.objectContaining({ id: "beta", type: "text" }),
    ])
  })

  it("explains a duplicate ID and a search with no loaded match", async () => {
    const { user, addFavorites } = setup([model("saved")], ["saved"])
    await user.type(screen.getByLabelText("Model ID"), "saved")
    expect(screen.getByRole("status")).toHaveTextContent("Already in favorites")
    expect(
      screen.getByRole("button", { name: "Add to favorites" }),
    ).toBeDisabled()
    await user.click(
      screen.getByRole("tab", { name: "Choose from Model List" }),
    )
    await user.type(screen.getByRole("searchbox"), "missing")
    expect(screen.getByText(modelList.noMatchingModels)).toBeVisible()
    expect(addFavorites).not.toHaveBeenCalled()
  })
})
