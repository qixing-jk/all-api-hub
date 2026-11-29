import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { TagPicker } from "~/features/AccountManagement/components/TagPicker"
import type { Tag } from "~/types"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { act, render, screen, waitFor } from "~~/tests/test-utils/render"

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, reject, resolve }
}

describe("TagPicker", () => {
  it("supports ArrowUp/ArrowDown navigation and Enter to toggle a tag", async () => {
    const user = userEvent.setup()

    const onSelectedTagIdsChange = vi.fn()
    const onCreateTag = vi.fn()
    const onRenameTag = vi.fn()
    const onDeleteTag = vi.fn()

    render(
      <TagPicker
        tags={[
          { id: "t1", name: "Work", createdAt: 1, updatedAt: 1 },
          { id: "t2", name: "Personal", createdAt: 1, updatedAt: 1 },
        ]}
        selectedTagIds={[]}
        onSelectedTagIdsChange={onSelectedTagIdsChange}
        onCreateTag={onCreateTag}
        onRenameTag={onRenameTag}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )

    // Focus the search input, move the active option, then activate it via Enter.
    const input = await screen.findByPlaceholderText(
      "ui:tagPicker.searchPlaceholder",
    )
    await user.click(input)
    await user.keyboard("{ArrowDown}{Enter}")

    expect(onSelectedTagIdsChange).toHaveBeenCalledWith(["t1"])
  })

  it("creates a tag via Enter when create is available", async () => {
    const user = userEvent.setup()

    const onSelectedTagIdsChange = vi.fn()
    const onCreateTag = vi.fn().mockResolvedValue({
      id: "t-new",
      name: "NewTag",
      createdAt: 1,
      updatedAt: 1,
    } satisfies Tag)
    const onRenameTag = vi.fn()
    const onDeleteTag = vi.fn()

    render(
      <TagPicker
        tags={[]}
        selectedTagIds={[]}
        onSelectedTagIdsChange={onSelectedTagIdsChange}
        onCreateTag={onCreateTag}
        onRenameTag={onRenameTag}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )
    const input = await screen.findByPlaceholderText(
      "ui:tagPicker.searchPlaceholder",
    )
    await user.type(input, "NewTag")
    await user.keyboard("{Enter}")

    await waitFor(() => {
      expect(onCreateTag).toHaveBeenCalledWith("NewTag")
      expect(onSelectedTagIdsChange).toHaveBeenCalledWith(["t-new"])
    })
  })

  it("clears the tag search from the shared input clear button", async () => {
    const user = userEvent.setup()

    render(
      <TagPicker
        tags={[
          { id: "t1", name: "Work", createdAt: 1, updatedAt: 1 },
          { id: "t2", name: "Personal", createdAt: 1, updatedAt: 1 },
        ]}
        selectedTagIds={[]}
        onSelectedTagIdsChange={vi.fn()}
        onCreateTag={vi.fn()}
        onRenameTag={vi.fn()}
        onDeleteTag={vi.fn()}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )
    const input = await screen.findByPlaceholderText(
      "ui:tagPicker.searchPlaceholder",
    )
    await user.type(input, "work")

    expect(screen.getByText("Work")).toBeInTheDocument()
    expect(screen.queryByText("Personal")).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "common:actions.clear" }),
    )

    expect(input).toHaveValue("")
    expect(screen.getByText("Work")).toBeInTheDocument()
    expect(screen.getByText("Personal")).toBeInTheDocument()
  })

  it("does not offer duplicate creation and ignores Enter without an active option", async () => {
    const user = userEvent.setup()

    const onSelectedTagIdsChange = vi.fn()
    const onCreateTag = vi.fn()
    const onRenameTag = vi.fn()
    const onDeleteTag = vi.fn()

    render(
      <TagPicker
        tags={[{ id: "t1", name: "Work", createdAt: 1, updatedAt: 1 }]}
        selectedTagIds={[]}
        onSelectedTagIdsChange={onSelectedTagIdsChange}
        onCreateTag={onCreateTag}
        onRenameTag={onRenameTag}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )
    const input = await screen.findByPlaceholderText(
      "ui:tagPicker.searchPlaceholder",
    )
    await user.type(input, " work ")
    await user.keyboard("{Enter}")

    expect(
      screen.queryByRole("button", {
        name: "ui:tagPicker.create",
      }),
    ).not.toBeInTheDocument()
    expect(onCreateTag).not.toHaveBeenCalled()
    expect(onSelectedTagIdsChange).not.toHaveBeenCalled()
  })

  it("creates a tag and selects it", async () => {
    const user = userEvent.setup()

    const onSelectedTagIdsChange = vi.fn()
    const onCreateTag = vi.fn().mockResolvedValue({
      id: "t-new",
      name: "NewTag",
      createdAt: 1,
      updatedAt: 1,
    } satisfies Tag)
    const onRenameTag = vi.fn()
    const onDeleteTag = vi.fn()

    render(
      <TagPicker
        tags={[]}
        selectedTagIds={[]}
        onSelectedTagIdsChange={onSelectedTagIdsChange}
        onCreateTag={onCreateTag}
        onRenameTag={onRenameTag}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )
    await user.type(
      await screen.findByPlaceholderText("ui:tagPicker.searchPlaceholder"),
      "NewTag",
    )
    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.create",
      }),
    )

    await waitFor(() => {
      expect(onCreateTag).toHaveBeenCalledWith("NewTag")
      expect(onSelectedTagIdsChange).toHaveBeenCalledWith(["t-new"])
    })
  })

  it("marks only tag creation busy and suppresses duplicate creation", async () => {
    const user = userEvent.setup()
    const deferred = createDeferred<Tag>()
    const onCreateTag = vi.fn(() => deferred.promise)

    render(
      <TagPicker
        tags={[{ id: "t1", name: "Work", createdAt: 1, updatedAt: 1 }]}
        selectedTagIds={[]}
        onSelectedTagIdsChange={vi.fn()}
        onCreateTag={onCreateTag}
        onRenameTag={vi.fn()}
        onDeleteTag={vi.fn()}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )
    await user.type(
      screen.getByPlaceholderText("ui:tagPicker.searchPlaceholder"),
      "Wor",
    )
    await user.click(
      screen.getByRole("button", {
        name: "ui:tagPicker.create",
      }),
    )

    const createButton = screen.getByRole("button", {
      name: "common:status.creating",
    })
    expect(createButton).toBeDisabled()
    expect(createButton).toHaveAttribute("aria-busy", "true")
    await user.click(createButton)
    expect(onCreateTag).toHaveBeenCalledTimes(1)

    const renameButton = screen.getByRole("button", {
      name: "ui:tagPicker.rename",
    })
    expect(renameButton).toBeDisabled()
    expect(renameButton).not.toHaveAttribute("aria-busy")

    deferred.resolve({
      id: "t-new",
      name: "Wor",
      createdAt: 1,
      updatedAt: 1,
    })
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "common:status.creating" }),
      ).not.toBeInTheDocument()
    })
  })

  it("does not duplicate the selection when create resolves to an already-selected tag id", async () => {
    const user = userEvent.setup()

    const onSelectedTagIdsChange = vi.fn()
    const onCreateTag = vi.fn().mockResolvedValue({
      id: "t1",
      name: "Work",
      createdAt: 1,
      updatedAt: 2,
    } satisfies Tag)
    const onRenameTag = vi.fn()
    const onDeleteTag = vi.fn()

    render(
      <TagPicker
        tags={[{ id: "t1", name: "Work", createdAt: 1, updatedAt: 1 }]}
        selectedTagIds={["t1"]}
        onSelectedTagIdsChange={onSelectedTagIdsChange}
        onCreateTag={onCreateTag}
        onRenameTag={onRenameTag}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.selectedCount",
      }),
    )
    await user.type(
      await screen.findByPlaceholderText("ui:tagPicker.searchPlaceholder"),
      "Another tag",
    )
    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.create",
      }),
    )

    await waitFor(() => {
      expect(onCreateTag).toHaveBeenCalledWith("Another tag")
      expect(onSelectedTagIdsChange).toHaveBeenCalledWith(["t1"])
    })
  })

  it("disables selected tag removal while a tag action is pending", async () => {
    const user = userEvent.setup()
    const onCreateTag = vi.fn(() => new Promise<Tag>(() => {}))

    render(
      <TagPicker
        tags={[{ id: "t1", name: "Work", createdAt: 1, updatedAt: 1 }]}
        selectedTagIds={["t1"]}
        onSelectedTagIdsChange={vi.fn()}
        onCreateTag={onCreateTag}
        onRenameTag={vi.fn()}
        onDeleteTag={vi.fn()}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.selectedCount",
      }),
    )
    await user.type(
      await screen.findByPlaceholderText("ui:tagPicker.searchPlaceholder"),
      "NewTag",
    )
    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.create",
      }),
    )

    expect(
      screen.getByRole("button", {
        name: "ui:tagPicker.remove",
      }),
    ).toBeDisabled()
  })

  it("wraps ArrowUp to the last filtered tag when create is available", async () => {
    const user = userEvent.setup()

    const onSelectedTagIdsChange = vi.fn()
    const onCreateTag = vi.fn()
    const onRenameTag = vi.fn()
    const onDeleteTag = vi.fn()

    render(
      <TagPicker
        tags={[
          { id: "t1", name: "Work", createdAt: 1, updatedAt: 1 },
          { id: "t2", name: "Personal", createdAt: 1, updatedAt: 1 },
        ]}
        tagCountsById={{ t2: 3 }}
        selectedTagIds={[]}
        onSelectedTagIdsChange={onSelectedTagIdsChange}
        onCreateTag={onCreateTag}
        onRenameTag={onRenameTag}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )

    const input = await screen.findByPlaceholderText(
      "ui:tagPicker.searchPlaceholder",
    )
    await user.type(input, "o")

    expect(await screen.findByText("3")).toBeInTheDocument()

    await user.click(input)
    await user.keyboard("{ArrowUp}{Enter}")

    expect(onSelectedTagIdsChange).toHaveBeenCalledWith(["t2"])
    expect(onCreateTag).not.toHaveBeenCalled()
  })

  it("renames a tag inline", async () => {
    const user = userEvent.setup()

    const onSelectedTagIdsChange = vi.fn()
    const onCreateTag = vi.fn()
    const onRenameTag = vi.fn().mockResolvedValue({
      id: "t1",
      name: "Renamed",
      createdAt: 1,
      updatedAt: 2,
    } satisfies Tag)
    const onDeleteTag = vi.fn()

    render(
      <TagPicker
        tags={[{ id: "t1", name: "Work", createdAt: 1, updatedAt: 1 }]}
        selectedTagIds={["t1"]}
        onSelectedTagIdsChange={onSelectedTagIdsChange}
        onCreateTag={onCreateTag}
        onRenameTag={onRenameTag}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.selectedCount",
      }),
    )
    await user.click(await screen.findByLabelText("ui:tagPicker.rename"))
    const input = await screen.findByDisplayValue("Work")
    await user.clear(input)
    await user.type(input, "Renamed")
    await user.click(await screen.findByLabelText("common:actions.save"))

    expect(onRenameTag).toHaveBeenCalledWith("t1", "Renamed")
  })

  it("retranslates rename errors while retaining the draft and restoring the action", async () => {
    const user = userEvent.setup()
    const deferred = createDeferred<Tag>()
    const onRenameTag = vi.fn(() => deferred.promise)

    render(
      <TagPicker
        tags={[
          { id: "t1", name: "Work", createdAt: 1, updatedAt: 1 },
          { id: "t2", name: "Personal", createdAt: 1, updatedAt: 1 },
        ]}
        selectedTagIds={[]}
        onSelectedTagIdsChange={vi.fn()}
        onCreateTag={vi.fn()}
        onRenameTag={onRenameTag}
        onDeleteTag={vi.fn()}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )
    await user.click(
      atIndex(screen.getAllByLabelText("ui:tagPicker.rename"), 0),
    )
    const input = screen.getByDisplayValue("Work")
    await user.clear(input)
    await user.type(input, "Renamed")
    await user.click(screen.getByLabelText("common:actions.save"))

    const saveButton = screen.getByRole("button", {
      name: "common:status.saving",
    })
    expect(saveButton).toBeDisabled()
    expect(saveButton).toHaveAttribute("aria-busy", "true")
    const otherRenameButton = screen.getByLabelText("ui:tagPicker.rename")
    expect(otherRenameButton).toBeDisabled()
    expect(otherRenameButton).not.toHaveAttribute("aria-busy")

    deferred.reject(new Error("rename failed"))
    expect(await screen.findByLabelText("common:actions.save")).toBeEnabled()
    testI18n.addResourceBundle(
      "zh-CN",
      "accountDialog",
      (await import("~/locales/zh-CN/accountDialog.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(screen.getByRole("alert")).toHaveTextContent(
        testI18n.t("common:feedback.operationFailed", {
          error: "rename failed",
        }),
      )
      expect(input).toHaveValue("Renamed")
      expect(onRenameTag).toHaveBeenCalledTimes(1)
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "accountDialog")
    }
  })

  it("keeps inline rename pending when the edited name normalizes to empty", async () => {
    const user = userEvent.setup()

    const onSelectedTagIdsChange = vi.fn()
    const onCreateTag = vi.fn()
    const onRenameTag = vi.fn()
    const onDeleteTag = vi.fn()

    render(
      <TagPicker
        tags={[{ id: "t1", name: "Work", createdAt: 1, updatedAt: 1 }]}
        selectedTagIds={["t1"]}
        onSelectedTagIdsChange={onSelectedTagIdsChange}
        onCreateTag={onCreateTag}
        onRenameTag={onRenameTag}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.selectedCount",
      }),
    )
    await user.click(await screen.findByLabelText("ui:tagPicker.rename"))

    const input = await screen.findByDisplayValue("Work")
    await user.clear(input)
    await user.type(input, "   ")
    await user.click(await screen.findByLabelText("common:actions.save"))

    expect(onRenameTag).not.toHaveBeenCalled()
    expect(
      await screen.findByLabelText("common:actions.save"),
    ).toBeInTheDocument()
  })

  it("deletes a tag and removes it from selection", async () => {
    const user = userEvent.setup()

    const onSelectedTagIdsChange = vi.fn()
    const onCreateTag = vi.fn()
    const onRenameTag = vi.fn()
    const onDeleteTag = vi.fn().mockResolvedValue({ updatedAccounts: 2 })

    render(
      <TagPicker
        tags={[{ id: "t1", name: "Work", createdAt: 1, updatedAt: 1 }]}
        selectedTagIds={["t1"]}
        onSelectedTagIdsChange={onSelectedTagIdsChange}
        onCreateTag={onCreateTag}
        onRenameTag={onRenameTag}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.selectedCount",
      }),
    )
    await user.click(await screen.findByLabelText("common:actions.delete"))
    expect(
      await screen.findByText("ui:tagPicker.deleteTitle"),
    ).toBeInTheDocument()
    await user.click(
      await screen.findByRole("button", {
        name: "common:actions.delete",
      }),
    )

    await waitFor(() => {
      expect(onDeleteTag).toHaveBeenCalledWith("t1")
      expect(onSelectedTagIdsChange).toHaveBeenCalledWith([])
    })
  })

  it("marks only the current tag deletion busy and permits retry after failure", async () => {
    const user = userEvent.setup()
    const firstAttempt = createDeferred<{ updatedAccounts: number }>()
    const onDeleteTag = vi
      .fn()
      .mockImplementationOnce(() => firstAttempt.promise)
      .mockResolvedValueOnce({ updatedAccounts: 0 })

    render(
      <TagPicker
        tags={[{ id: "t1", name: "Work", createdAt: 1, updatedAt: 1 }]}
        selectedTagIds={[]}
        onSelectedTagIdsChange={vi.fn()}
        onCreateTag={vi.fn()}
        onRenameTag={vi.fn()}
        onDeleteTag={onDeleteTag}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )
    await user.click(screen.getByLabelText("common:actions.delete"))
    await user.click(
      screen.getByRole("button", {
        name: "common:actions.delete",
      }),
    )

    const deleteButton = screen.getByRole("button", {
      name: "common:status.deleting",
    })
    expect(deleteButton).toBeDisabled()
    expect(deleteButton).toHaveAttribute("aria-busy", "true")
    await user.click(deleteButton)
    expect(onDeleteTag).toHaveBeenCalledTimes(1)

    firstAttempt.reject(new Error("delete failed"))
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "common:status.deleting" }),
      ).not.toBeInTheDocument()
    })

    await user.click(
      screen.getByRole("button", {
        name: "ui:tagPicker.placeholder",
      }),
    )
    await user.click(screen.getByLabelText("common:actions.delete"))
    await user.click(
      screen.getByRole("button", {
        name: "common:actions.delete",
      }),
    )

    await waitFor(() => expect(onDeleteTag).toHaveBeenCalledTimes(2))
  })
})
