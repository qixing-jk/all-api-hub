import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { useFavoriteRefreshes } from "~/features/ModelList/catalog/useFavoriteRefreshes"
import * as apiAdapterRegistry from "~/services/apiAdapters/registry"
import {
  createAllAccountsModelLoadTargets,
  type AccountPricingContext,
  type loadAccountCatalogSource,
} from "~/services/modelCatalog/loader"
import { MODEL_LIST_ACCOUNT_SOURCE_ROUTES } from "~/services/modelList/accountSources"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const { loadModelSource } = vi.hoisted(() => ({ loadModelSource: vi.fn() }))

vi.mock("~/services/modelCatalog/loader", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/modelCatalog/loader")>()
  return {
    ...actual,
    loadAccountCatalogModelSource: (...args: unknown[]) =>
      loadModelSource(...args),
  }
})

function context(account: ReturnType<typeof buildDisplaySiteData>, id: string) {
  return {
    account,
    pricing: { data: [{ model_name: "gpt-4o" }] },
    sourceIdentity: { kind: "account", id },
  } as AccountPricingContext
}

function renderRefreshHook(
  accounts: ReturnType<typeof buildDisplaySiteData>[],
  queries: readonly {
    data: Awaited<ReturnType<typeof loadAccountCatalogSource>> | undefined
  }[] = accounts.map(() => ({ data: undefined })),
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const loadTargets = createAllAccountsModelLoadTargets(accounts)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return {
    ...renderHook(() => useFavoriteRefreshes(loadTargets, queries), {
      wrapper,
    }),
    loadTargets,
  }
}

describe("useFavoriteRefreshes", () => {
  beforeEach(() => {
    loadModelSource.mockReset()
  })

  it("retains the account source identity after a thrown model refresh", async () => {
    const account = buildDisplaySiteData({
      id: "north",
      siteType: SITE_TYPES.NEW_API,
    })
    const previous = context(account, "north")
    delete previous.sourceIdentity
    loadModelSource.mockRejectedValue(new Error("offline"))
    const { result } = renderRefreshHook(
      [account],
      [{ data: { contexts: [previous] } }],
    )
    await act(async () => {
      const outcome = await result.current.refreshModelPricingData!(
        "gpt-4o",
        (id) => id,
      )
      expect(outcome.failedSourceIds).toEqual(["north"])
      expect(outcome.successfulSourceIds).toEqual([])
    })
  })

  it("reports an attempted source even when a thrown refresh has no cached quote", async () => {
    const account = buildDisplaySiteData({
      id: "north",
      siteType: SITE_TYPES.NEW_API,
    })
    loadModelSource.mockRejectedValue(new Error("offline"))
    const { result } = renderRefreshHook([account])
    await act(async () => {
      const outcome = await result.current.refreshModelPricingData!(
        "gpt-4o",
        (id) => id,
      )
      expect(outcome.failedSourceIds).toEqual(["north"])
    })
  })

  it("turns an empty successful model response into a failed source outcome", async () => {
    const account = buildDisplaySiteData({
      id: "north",
      siteType: SITE_TYPES.NEW_API,
    })
    loadModelSource.mockResolvedValue({ contexts: [], failedSourceIds: [] })
    const { result } = renderRefreshHook([account])

    const refresh = result.current.refreshModelPricingData
    expect(refresh).toBeDefined()
    let outcome:
      | Awaited<
          ReturnType<NonNullable<typeof result.current.refreshModelPricingData>>
        >
      | undefined
    await act(async () => {
      outcome = await refresh!("gpt-4o", (id) => id)
    })
    expect(outcome?.successfulSourceIds).toEqual([])
    expect(outcome?.failedSourceIds).toEqual(["north"])
  })

  it("preserves a successful catalog miss as a not-found source outcome", async () => {
    const account = buildDisplaySiteData({
      id: "north",
      siteType: SITE_TYPES.NEW_API,
    })
    loadModelSource.mockResolvedValue({
      contexts: [],
      notFoundSourceIds: ["north"],
    })
    const { result } = renderRefreshHook([account])

    let outcome:
      | Awaited<
          ReturnType<NonNullable<typeof result.current.refreshModelPricingData>>
        >
      | undefined
    await act(async () => {
      outcome = await result.current.refreshModelPricingData!(
        "gpt-4o",
        (id) => id,
      )
    })

    expect(outcome?.notFoundSourceIds).toEqual(["north"])
    expect(outcome?.successfulSourceIds).toEqual([])
    expect(outcome?.failedSourceIds).toEqual([])
  })

  it("does not turn a confirmed-missing prior runtime key into a failure", async () => {
    const account = buildDisplaySiteData({
      id: "north",
      siteType: SITE_TYPES.SUB2API,
    })
    const previous = context(account, "north:runtime-key:7")
    vi.spyOn(apiAdapterRegistry, "getSiteTypeCapabilities").mockReturnValueOnce(
      {
        siteType: SITE_TYPES.SUB2API,
        account: { modelCatalog: { fetchModels: vi.fn() } },
      } as any,
    )
    loadModelSource.mockResolvedValue({
      contexts: [],
      notFoundSourceIds: ["north:runtime-key:7"],
    })
    const { result, loadTargets } = renderRefreshHook(
      [account],
      [{ data: { contexts: [previous] } }],
    )
    expect(loadTargets[0]?.readiness.route).toBe(
      MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog,
    )
    expect(loadTargets[0]?.availability.canLoadCatalog).toBe(true)

    let outcome:
      | Awaited<
          ReturnType<NonNullable<typeof result.current.refreshModelPricingData>>
        >
      | undefined
    await act(async () => {
      outcome = await result.current.refreshModelPricingData!(
        "gpt-4o",
        (id) => id,
      )
    })

    expect(loadModelSource).toHaveBeenCalledOnce()
    expect(outcome?.notFoundSourceIds).toEqual(["north:runtime-key:7"])
    expect(outcome?.failedSourceIds).toEqual([])
  })

  it("lets a shared successful source override another account's absence", async () => {
    const accounts = [
      buildDisplaySiteData({ id: "north", siteType: SITE_TYPES.NEW_API }),
      buildDisplaySiteData({ id: "south", siteType: SITE_TYPES.NEW_API }),
    ]
    loadModelSource
      .mockResolvedValueOnce({
        contexts: [],
        notFoundSourceIds: ["provider-catalog:public"],
      })
      .mockResolvedValueOnce({
        contexts: [context(accounts[1]!, "provider-catalog:public")],
      })
    const { result } = renderRefreshHook(accounts)
    let outcome:
      | Awaited<
          ReturnType<NonNullable<typeof result.current.refreshModelPricingData>>
        >
      | undefined
    await act(async () => {
      outcome = await result.current.refreshModelPricingData!(
        "gpt-4o",
        (id) => id,
      )
    })
    expect(outcome?.successfulSourceIds).toEqual(["provider-catalog:public"])
    expect(outcome?.notFoundSourceIds).toEqual([])
  })

  it("retains prior quote identities when a scoped refresh fails", async () => {
    const account = buildDisplaySiteData({
      id: "north",
      siteType: SITE_TYPES.NEW_API,
    })
    loadModelSource.mockResolvedValue({
      contexts: [],
      failedSourceIds: ["north:runtime-key:7"],
    })
    const { result } = renderRefreshHook(
      [account],
      [{ data: { contexts: [context(account, "north:runtime-key:7")] } }],
    )

    const refresh = result.current.refreshModelPricingData
    expect(refresh).toBeDefined()
    let outcome:
      | Awaited<
          ReturnType<NonNullable<typeof result.current.refreshModelPricingData>>
        >
      | undefined
    await act(async () => {
      outcome = await refresh!("GPT-4O", (id) => id.toLowerCase())
    })
    expect(outcome?.failedSourceIds).toEqual(["north:runtime-key:7"])
  })
})
