import { act, renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useModelListWorkbench } from "~/features/ModelList/useModelListWorkbench"

const { workbench } = vi.hoisted(() => ({
  workbench: {
    read: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
    saveFavorite: vi.fn(),
    removeFavorite: vi.fn(),
    saveSnapshot: vi.fn(),
    saveTestSummary: vi.fn(),
    applyRefresh: vi.fn(),
    correctFavoriteId: vi.fn(),
    renameFavorite: vi.fn(),
    addFavorites: vi.fn(),
  },
}))

vi.mock("~/services/modelList/workbench", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/modelList/workbench")>()),
  modelListWorkbench: workbench,
}))

describe("useModelListWorkbench", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    workbench.read.mockResolvedValue({
      favorites: [{ id: "gpt-4o", name: "gpt-4o" }],
      snapshots: [],
    })
    workbench.saveFavorite.mockResolvedValue({
      favorites: [{ id: "gpt-4o", name: "GPT-4o", type: "chat" }],
      snapshots: [],
    })
  })

  it("hydrates metadata names and updates after a mutation", async () => {
    const { result } = renderHook(() =>
      useModelListWorkbench([
        { id: "gpt-4o", name: "GPT-4o", type: "chat" } as never,
      ]),
    )
    await waitFor(() =>
      expect(result.current.favorites[0]?.name).toBe("GPT-4o"),
    )
    await act(async () => {
      expect(
        await result.current.saveFavorite({ id: "gpt-4o", name: "GPT-4o" }),
      ).toBe(true)
    })
    expect(workbench.saveFavorite).toHaveBeenCalledWith(
      { id: "gpt-4o", name: "GPT-4o" },
      expect.any(Function),
    )
  })

  it("sets an error for failed reads and mutations, then retries", async () => {
    workbench.read.mockRejectedValueOnce(new Error("offline"))
    const { result } = renderHook(() => useModelListWorkbench())
    await waitFor(() => expect(result.current.hasError).toBe(true))
    workbench.read.mockResolvedValue({ favorites: [], snapshots: [] })
    await act(async () => result.current.retry())
    expect(result.current.hasError).toBe(false)
    workbench.renameFavorite.mockRejectedValue(new Error("locked"))
    await act(async () => {
      expect(await result.current.renameFavorite("gpt-4o", "New")).toBe(false)
    })
    expect(result.current.hasError).toBe(true)
  })
})
