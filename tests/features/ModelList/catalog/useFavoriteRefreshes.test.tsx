import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { useFavoriteRefreshes } from "~/features/ModelList/catalog/useFavoriteRefreshes"
import {
  createAllAccountsModelLoadTargets,
  type AccountPricingContext,
  type loadAccountCatalogSource,
} from "~/services/modelCatalog/loader"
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
  beforeEach(() => loadModelSource.mockReset())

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
