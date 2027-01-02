import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { createAccountSource } from "~/features/ModelList/catalog/modelManagementSources"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import type { useModelListWorkbench } from "~/features/ModelList/useModelListWorkbench"
import { useFavoriteSnapshots } from "~/features/ModelList/workbench/useFavoriteSnapshots"
import type { FavoriteModelSnapshot } from "~/services/modelList/workbench"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

function favoriteItem(): CalculatedModelItem {
  const account = buildDisplaySiteData({
    id: "north",
    name: "Northstar",
    siteType: SITE_TYPES.NEW_API,
  })
  return {
    model: { model_name: "gpt-4o" },
    source: createAccountSource(account),
    calculatedPrice: {},
    refreshedAt: 123,
  } as CalculatedModelItem
}

function workbench(
  overrides: Partial<ReturnType<typeof useModelListWorkbench>> = {},
) {
  return {
    favorites: [{ id: "gpt-4o", name: "GPT-4o" }],
    snapshotsById: new Map<string, FavoriteModelSnapshot>(),
    identity: (id: string) => id.toLowerCase(),
    applyRefresh: vi.fn().mockResolvedValue(undefined),
    saveSnapshot: vi.fn().mockResolvedValue(true),
    sharedCatalogs: new Map(),
    ...overrides,
  } as unknown as ReturnType<typeof useModelListWorkbench>
}

describe("useFavoriteSnapshots", () => {
  it("captures an online quote once and avoids rewriting the same snapshot", async () => {
    const model = favoriteItem()
    const state = workbench()
    const props = {
      workbench: state,
      favoriteRefreshModels: [model],
      catalogTimes: new Map([[model.source.value, 456]]),
      refreshModelPricingData: undefined,
      isLoading: false,
      isOnline: true,
    }
    const { rerender } = renderHook(
      (current) => useFavoriteSnapshots(current),
      {
        initialProps: props,
      },
    )

    await waitFor(() => expect(state.saveSnapshot).toHaveBeenCalledOnce())
    rerender({
      ...props,
      favoriteRefreshModels: [...props.favoriteRefreshModels],
    })
    await waitFor(() => expect(state.saveSnapshot).toHaveBeenCalledOnce())
    expect(state.saveSnapshot).toHaveBeenCalledWith({
      modelId: "gpt-4o",
      sources: [
        expect.objectContaining({
          accountId: "north",
          catalogUpdatedAt: 123,
          id: "account:north:",
        }),
      ],
    })
  })

  it("retries a failed snapshot after storage recovers with the same quote", async () => {
    const model = favoriteItem()
    const saveSnapshot = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
    const state = workbench({ saveSnapshot, hasError: false })
    const props = {
      workbench: state,
      favoriteRefreshModels: [model],
      catalogTimes: new Map([[model.source.value, 456]]),
      refreshModelPricingData: undefined,
      isLoading: false,
      isOnline: true,
    }
    const { rerender } = renderHook(
      (current) => useFavoriteSnapshots(current),
      { initialProps: props },
    )

    await waitFor(() => expect(saveSnapshot).toHaveBeenCalledOnce())
    rerender({ ...props, workbench: { ...state, hasError: true } })
    expect(saveSnapshot).toHaveBeenCalledOnce()

    rerender({ ...props, workbench: { ...state, hasError: false } })
    await waitFor(() => expect(saveSnapshot).toHaveBeenCalledTimes(2))
    expect(saveSnapshot).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ modelId: "gpt-4o" }),
    )
  })

  it.each([
    { isOnline: false, isLoading: false },
    { isOnline: true, isLoading: true },
  ])(
    "does not save passive observations while unavailable",
    ({ isOnline, isLoading }) => {
      const state = workbench()
      renderHook(() =>
        useFavoriteSnapshots({
          workbench: state,
          favoriteRefreshModels: [favoriteItem()],
          catalogTimes: new Map(),
          refreshModelPricingData: undefined,
          isLoading,
          isOnline,
        }),
      )

      expect(state.saveSnapshot).not.toHaveBeenCalled()
    },
  )

  it("applies a confirmed refresh and clears its pending state", async () => {
    const model = favoriteItem()
    const identity = (id: string) => id.toLowerCase()
    const refreshModelPricingData = vi.fn().mockResolvedValue({
      refreshedAt: 789,
      successfulSourceIds: ["north"],
      failedSourceIds: [],
    })
    const state = workbench({
      identity,
      saveSnapshot: vi.fn().mockResolvedValue(true),
    })
    const { result } = renderHook(() =>
      useFavoriteSnapshots({
        workbench: state,
        favoriteRefreshModels: [model],
        catalogTimes: new Map(),
        refreshModelPricingData,
        isLoading: false,
        isOnline: true,
      }),
    )

    await act(async () => {
      await result.current.handleRefreshFavorite?.("gpt-4o")
    })
    await waitFor(() => expect(state.applyRefresh).toHaveBeenCalledOnce())
    expect(refreshModelPricingData).toHaveBeenCalledWith("gpt-4o", identity)
    expect(state.applyRefresh).toHaveBeenCalledWith(
      "gpt-4o",
      expect.objectContaining({
        capturedAt: 789,
        successfulSources: [expect.objectContaining({ id: "account:north:" })],
        failedSourceIds: [],
      }),
    )
    await waitFor(() => expect(result.current.isRefreshing).toBe(false))
  })

  it("passes confirmed missing sources through without a failure timestamp", async () => {
    const refreshModelPricingData = vi.fn().mockResolvedValue({
      refreshedAt: 789,
      successfulSourceIds: [],
      failedSourceIds: [],
      notFoundSourceIds: ["north"],
    })
    const state = workbench({
      snapshotsById: new Map([
        [
          "gpt-4o",
          {
            modelId: "gpt-4o",
            capturedAt: 100,
            sources: [{ id: "north:", name: "North", stale: false }],
          },
        ],
      ]),
    })
    const { result } = renderHook(() =>
      useFavoriteSnapshots({
        workbench: state,
        favoriteRefreshModels: [],
        catalogTimes: new Map(),
        refreshModelPricingData,
        isLoading: false,
        isOnline: true,
      }),
    )

    await act(async () => {
      await result.current.handleRefreshFavorite?.("gpt-4o")
    })
    await waitFor(() => expect(state.applyRefresh).toHaveBeenCalledOnce())
    expect(state.applyRefresh).toHaveBeenCalledWith(
      "gpt-4o",
      expect.objectContaining({
        failedSourceIds: [],
        notFoundSourceIds: ["north:"],
      }),
    )
  })

  it("records failed account groups from the previous snapshot when refresh yields no rows", async () => {
    const refreshModelPricingData = vi.fn().mockResolvedValue({
      refreshedAt: 789,
      successfulSourceIds: [],
      failedSourceIds: ["north"],
    })
    const state = workbench({
      snapshotsById: new Map([
        [
          "gpt-4o",
          {
            modelId: "gpt-4o",
            capturedAt: 100,
            sources: [
              {
                id: "north:default",
                accountId: "north",
                group: "default",
                name: "North",
                stale: false,
              },
              {
                id: "north:vip",
                accountId: "north",
                group: "vip",
                name: "North",
                stale: false,
              },
            ],
          },
        ],
      ]),
    })
    const { result } = renderHook(() =>
      useFavoriteSnapshots({
        workbench: state,
        favoriteRefreshModels: [],
        catalogTimes: new Map(),
        refreshModelPricingData,
        isLoading: false,
        isOnline: true,
      }),
    )

    await act(async () => {
      await result.current.handleRefreshFavorite?.("gpt-4o")
    })
    await waitFor(() => expect(state.applyRefresh).toHaveBeenCalledOnce())
    expect(state.applyRefresh).toHaveBeenCalledWith(
      "gpt-4o",
      expect.objectContaining({
        failedSourceIds: ["north:default", "north:vip"],
      }),
    )
  })

  it("keeps a shared catalog successful when one account reports the same quote failed", async () => {
    const refreshModelPricingData = vi.fn().mockResolvedValue({
      refreshedAt: 789,
      successfulSourceIds: ["north"],
      failedSourceIds: ["south"],
    })
    const state = workbench({
      sharedCatalogs: new Map([
        ["north", { id: "shared", name: "Shared" }],
        ["south", { id: "shared", name: "Shared" }],
      ]),
    })
    const { result } = renderHook(() =>
      useFavoriteSnapshots({
        workbench: state,
        favoriteRefreshModels: [],
        catalogTimes: new Map(),
        refreshModelPricingData,
        isLoading: false,
        isOnline: true,
      }),
    )

    await act(async () => {
      await result.current.handleRefreshFavorite?.("gpt-4o")
    })
    await waitFor(() => expect(state.applyRefresh).toHaveBeenCalledOnce())
    expect(state.applyRefresh).toHaveBeenCalledWith(
      "gpt-4o",
      expect.objectContaining({ failedSourceIds: [] }),
    )
  })

  it("uses the local capture time when a refresh omits its timestamp", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(789)
    const refreshModelPricingData = vi.fn().mockResolvedValue({
      successfulSourceIds: ["north"],
      failedSourceIds: [],
    })
    const state = workbench()
    const { result } = renderHook(() =>
      useFavoriteSnapshots({
        workbench: state,
        favoriteRefreshModels: [favoriteItem()],
        catalogTimes: new Map(),
        refreshModelPricingData,
        isLoading: false,
        isOnline: true,
      }),
    )

    await act(async () => {
      await result.current.handleRefreshFavorite?.("gpt-4o")
    })
    await waitFor(() => expect(state.applyRefresh).toHaveBeenCalledOnce())
    expect(state.applyRefresh).toHaveBeenCalledWith(
      "gpt-4o",
      expect.objectContaining({ capturedAt: 789 }),
    )
    now.mockRestore()
  })

  it("clears a refresh with no successful or failed sources", async () => {
    const refreshModelPricingData = vi.fn().mockResolvedValue({
      successfulSourceIds: [],
      failedSourceIds: [],
    })
    const state = workbench()
    const { result } = renderHook(() =>
      useFavoriteSnapshots({
        workbench: state,
        favoriteRefreshModels: [],
        catalogTimes: new Map(),
        refreshModelPricingData,
        isLoading: false,
        isOnline: true,
      }),
    )

    await act(async () => {
      await result.current.handleRefreshFavorite?.("gpt-4o")
    })
    expect(result.current.isRefreshing).toBe(false)
    expect(state.applyRefresh).not.toHaveBeenCalled()
  })

  it("retains a failed source identity when no saved quote can expand it", async () => {
    const refreshModelPricingData = vi.fn().mockResolvedValue({
      refreshedAt: 789,
      successfulSourceIds: [],
      failedSourceIds: ["new-source"],
    })
    const state = workbench()
    const { result } = renderHook(() =>
      useFavoriteSnapshots({
        workbench: state,
        favoriteRefreshModels: [],
        catalogTimes: new Map(),
        refreshModelPricingData,
        isLoading: false,
        isOnline: true,
      }),
    )
    await act(async () => result.current.handleRefreshFavorite?.("gpt-4o"))
    expect(state.applyRefresh).toHaveBeenCalledWith(
      "gpt-4o",
      expect.objectContaining({ failedSourceIds: ["new-source"] }),
    )
  })

  it("drops a completed refresh if its favorite was removed meanwhile", async () => {
    const refreshModelPricingData = vi.fn().mockResolvedValue({
      refreshedAt: 789,
      successfulSourceIds: ["north"],
      failedSourceIds: [],
    })
    const state = workbench({ favorites: [] })
    const { result } = renderHook(() =>
      useFavoriteSnapshots({
        workbench: state,
        favoriteRefreshModels: [],
        catalogTimes: new Map(),
        refreshModelPricingData,
        isLoading: false,
        isOnline: true,
      }),
    )

    await act(async () => {
      await result.current.handleRefreshFavorite?.("gpt-4o")
    })
    await waitFor(() => expect(result.current.isRefreshing).toBe(false))
    expect(state.applyRefresh).not.toHaveBeenCalled()
  })
})
