import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { CorrectFavoriteId } from "~/features/ModelList/workbench/CorrectFavoriteId"
import common from "~/locales/en/common.json"
import modelList from "~/locales/en/modelList.json"
import { testI18n } from "~~/tests/test-utils/i18n"

testI18n.addResourceBundle("en", "common", common, true, true)
testI18n.addResourceBundle("en", "modelList", modelList, true, true)

describe("CorrectFavoriteId", () => {
  it("opens the editor, rejects duplicate IDs, and saves a new ID", async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue(true)
    render(
      <CorrectFavoriteId
        id="old-id"
        isDuplicate={(id) => id === "taken"}
        onSave={onSave}
      />,
    )

    await user.click(screen.getByRole("button", { name: "Check or edit ID" }))
    const input = screen.getByLabelText("Model ID")
    await user.clear(input)
    await user.type(input, "taken")
    expect(screen.getByRole("alert")).toHaveTextContent("Already in favorites")
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled()

    await user.clear(input)
    await user.type(input, "new-id")
    await user.click(screen.getByRole("button", { name: "Save" }))
    expect(onSave).toHaveBeenCalledWith("old-id", "new-id")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("keeps the dialog open after a failed save", async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue(false)
    render(
      <CorrectFavoriteId
        id="old-id"
        isDuplicate={() => false}
        onSave={onSave}
      />,
    )

    await user.click(screen.getByRole("button", { name: "Check or edit ID" }))
    const input = screen.getByLabelText("Model ID")
    await user.clear(input)
    await user.type(input, "new-id")
    await user.click(screen.getByRole("button", { name: "Save" }))
    expect(onSave).toHaveBeenCalledWith("old-id", "new-id")
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not save favorite",
    )
  })
})
