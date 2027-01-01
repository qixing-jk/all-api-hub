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
    const metadata = [{ id: "gpt-4o", name: "GPT-4o", type: "chat" } as never]
    const { result } = renderHook(() => useModelListWorkbench(metadata))
    await waitFor(() =>
      expect(result.current.favorites[0]?.name).toBe("GPT-4o"),
    )
    workbench.saveFavorite.mockResolvedValueOnce({
      favorites: [{ id: "gpt-4o", name: "Updated GPT", type: "chat" }],
      snapshots: [],
    })
    await act(async () => {
      expect(
        await result.current.saveFavorite({ id: "gpt-4o", name: "GPT-4o" }),
      ).toBe(true)
    })
    await waitFor(() =>
      expect(result.current.favorites).toContainEqual({
        id: "gpt-4o",
        name: "Updated GPT",
        type: "chat",
      }),
    )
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

  it("ignores a rejected older read after a newer read succeeds", async () => {
    let reject!: (error: Error) => void
    workbench.read.mockReturnValueOnce(
      new Promise((_resolve, fail) => {
        reject = fail
      }),
    )
    const { result } = renderHook(() => useModelListWorkbench())
    await waitFor(() => expect(workbench.read).toHaveBeenCalledOnce())
    workbench.read.mockResolvedValueOnce({
      favorites: [{ id: "new", name: "New" }],
      snapshots: [],
    })
    await act(async () => result.current.retry())
    await act(async () => reject(new Error("late failure")))
    expect(result.current.hasError).toBe(false)
    expect(result.current.favorites).toEqual([{ id: "new", name: "New" }])
  })

  it("applies a saved snapshot mutation to hook state", async () => {
    const { result } = renderHook(() => useModelListWorkbench())
    await waitFor(() => expect(result.current.favorites).toEqual([]))
    workbench.saveSnapshot.mockResolvedValueOnce({
      favorites: [],
      snapshots: [{ modelId: "gpt-4o", sources: [], testSummary: "Saved" }],
    })

    await act(async () => {
      expect(
        await result.current.saveSnapshot({ modelId: "gpt-4o", sources: [] }),
      ).toBe(true)
    })

    await waitFor(() =>
      expect(result.current.snapshots).toContainEqual({
        modelId: "gpt-4o",
        sources: [],
        testSummary: "Saved",
      }),
    )
    expect(workbench.saveSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: "gpt-4o",
        sharedCatalogs: expect.any(Map),
      }),
    )
  })
})
