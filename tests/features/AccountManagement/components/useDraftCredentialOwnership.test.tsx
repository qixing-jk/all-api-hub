import { renderHook as renderIsolatedHook } from "@testing-library/react"
import { startTransition, Suspense } from "react"
import { describe, expect, it, vi } from "vitest"

import { useDraftCredentialOwnership } from "~/features/AccountManagement/components/AccountDialog/form/useDraftCredentialOwnership"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

describe("draft credential persistence ownership", () => {
  it("rejects both forms of a discarded credential after retaining only its bearer", async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined)
    const { result, rerender } = renderIsolatedHook(
      (snapshotKey: string) =>
        useDraftCredentialOwnership({
          isOpen: true,
          snapshotKey,
          invalidSnapshot: () => new Error("Draft changed"),
          onCleanupError: vi.fn(),
        }),
      { initialProps: "pair" },
    )
    result.current.adopt("pair", cleanup)
    expect(result.current.retainForSnapshot("other", "bearer")).toBe(false)
    expect(result.current.retainForSnapshot("pair", "bearer")).toBe(true)
    rerender("bearer")
    const lease = result.current.beginPersistence("bearer")
    await result.current.discard()
    expect(cleanup).not.toHaveBeenCalled()
    await lease.settle(false)
    expect(cleanup).toHaveBeenCalledOnce()
    expect(() => result.current.beginPersistence("bearer")).toThrow(
      "Draft changed",
    )
    rerender("pair")
    expect(() => result.current.beginPersistence("pair")).toThrow(
      "Draft changed",
    )
  })
  it.each([false, true])(
    "allows the same saved credential after closing during persistence (other save failed first: %s)",
    async (failedFirst) => {
      const cleanup = vi.fn().mockResolvedValue(undefined)
      const { result, rerender } = renderIsolatedHook(
        ({ isOpen }) =>
          useDraftCredentialOwnership({
            isOpen,
            snapshotKey: "A",
            invalidSnapshot: () => new Error("Draft changed"),
            onCleanupError: vi.fn(),
          }),
        { initialProps: { isOpen: true } },
      )
      act(() => result.current.adopt("A", cleanup))
      const lease = result.current.beginPersistence("A")
      const failed = result.current.beginPersistence("A")
      rerender({ isOpen: false })
      await act(async () => {
        if (failedFirst) await failed.settle(false)
        await lease.settle(true)
        if (!failedFirst) await failed.settle(false)
      })
      rerender({ isOpen: true })
      expect(() => result.current.beginPersistence("A")).not.toThrow()
      expect(cleanup).not.toHaveBeenCalled()
    },
  )
  it("reports failed disposal once and makes lease settlement idempotent", async () => {
    const cleanup = vi.fn().mockRejectedValue(new Error("Logout failed"))
    const onCleanupError = vi.fn()
    const { result } = renderHook(() =>
      useDraftCredentialOwnership({
        isOpen: true,
        snapshotKey: "A",
        invalidSnapshot: () => new Error("Draft changed"),
        onCleanupError,
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => result.current.adopt("A", cleanup))
    const lease = result.current.beginPersistence("A")
    await act(async () => {
      await result.current.discard()
      await lease.settle(false)
      await lease.settle(false)
      await result.current.discard()
    })
    expect(cleanup).toHaveBeenCalledOnce()
    expect(onCleanupError).toHaveBeenCalledOnce()
    expect(() => result.current.beginPersistence("A")).toThrow("Draft changed")
  })
  it("settles a prior save without losing ownership of its replacement", async () => {
    const oldCleanup = vi.fn()
    const nextCleanup = vi.fn().mockResolvedValue(undefined)
    const { result, rerender } = renderHook(
      ({ snapshotKey }) =>
        useDraftCredentialOwnership({
          isOpen: true,
          snapshotKey,
          invalidSnapshot: () => new Error("Draft changed"),
          onCleanupError: vi.fn(),
        }),
      { initialProps: { snapshotKey: "A" } },
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => result.current.adopt("A", oldCleanup))
    const failed = result.current.beginPersistence("A")
    await failed.settle(false)
    const saved = result.current.beginPersistence("A")
    act(() => result.current.adopt("B", nextCleanup))
    rerender({ snapshotKey: "B" })
    await saved.settle(true)
    await act(async () => {
      await result.current.discard()
    })
    expect(oldCleanup).not.toHaveBeenCalled()
    expect(nextCleanup).toHaveBeenCalledOnce()
  })
  it("rejects a discarded snapshot after another credential is adopted", async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined)
    const { result, rerender } = renderHook(
      ({ snapshotKey }) =>
        useDraftCredentialOwnership({
          isOpen: true,
          snapshotKey,
          invalidSnapshot: () => new Error("Draft changed"),
          onCleanupError: vi.fn(),
        }),
      { initialProps: { snapshotKey: "A" } },
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => result.current.adopt("A", cleanup))
    await act(async () => {
      await result.current.discard()
    })
    act(() => result.current.adopt("B", cleanup))
    rerender({ snapshotKey: "B" })
    expect(() => result.current.beginPersistence("B")).not.toThrow()
    rerender({ snapshotKey: "A" })
    expect(() => result.current.beginPersistence("A")).toThrow("Draft changed")
  })
  it("keeps the committed draft eligible while a replacement render is suspended", () => {
    const pending = new Promise<never>(() => {})
    const { result, rerender } = renderIsolatedHook(
      ({ snapshotKey, suspended }) => {
        const ownership = useDraftCredentialOwnership({
          isOpen: true,
          snapshotKey,
          invalidSnapshot: () => new Error("Draft changed"),
          onCleanupError: vi.fn(),
        })
        if (suspended) throw pending
        return ownership
      },
      {
        initialProps: { snapshotKey: "A", suspended: false },
        wrapper: ({ children }) => (
          <Suspense fallback={null}>{children}</Suspense>
        ),
      },
    )
    act(() => {
      startTransition(() => rerender({ snapshotKey: "B", suspended: true }))
    })
    expect(() => result.current.beginPersistence("A")).not.toThrow()
    rerender({ snapshotKey: "B", suspended: false })
    expect(() => result.current.beginPersistence("A")).toThrow("Draft changed")
  })
})
