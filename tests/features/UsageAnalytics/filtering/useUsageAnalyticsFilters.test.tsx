import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { useUsageAnalyticsFilters } from "~/features/UsageAnalytics/filtering/useUsageAnalyticsFilters"
import * as usageAnalytics from "~/services/history/usageHistory/analytics"
import { createEmptyUsageHistoryAccountStore } from "~/services/history/usageHistory/core"
import type { SiteAccount } from "~/types"
import {
  USAGE_HISTORY_STORE_SCHEMA_VERSION,
  type UsageHistoryStore,
} from "~/types/usageHistory"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

function tagStore(id: string) {
  return {
    version: 1,
    tagsById: { [id]: { id, name: "Project", createdAt: 1, updatedAt: 1 } },
  }
}

type HookProps = {
  enabledAccounts: SiteAccount[]
  isLoading: boolean
}

describe("useUsageAnalyticsFilters", () => {
  const createStore = (
    accounts: Record<
      string,
      ReturnType<typeof createEmptyUsageHistoryAccountStore>
    >,
  ): UsageHistoryStore => ({
    schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
    accounts,
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("keeps recognizable account details in filter hints without internal site type identifiers", async () => {
    const account = buildSiteAccount({
      id: "friendly-hint",
      site_name: "Production team",
      site_url: "https://production.example.com",
      site_type: SITE_TYPES.NEW_API,
    })
    const { result } = renderHook(() =>
      useUsageAnalyticsFilters({
        enabledAccounts: [account],
        store: null,
        disabledAccountIdSet: new Set<string>(),
        isLoading: false,
      }),
    )
    await waitFor(() => expect(result.current.accountOptions).toHaveLength(1))
    const title = result.current.accountOptions[0]!.title
    expect(title).toContain("Production team")
    expect(title).toContain("https://production.example.com")
    expect(title).not.toContain("new-api")
  })

  it("preserves restored tag selections until account loading finishes", async () => {
    const account = buildSiteAccount({
      id: "account-a",
      site_name: "Shared Site",
    })

    const { result, rerender } = renderHook(
      ({ enabledAccounts, isLoading }: HookProps) =>
        useUsageAnalyticsFilters({
          tagStore: enabledAccounts.length ? tagStore(account.id) : null,
          enabledAccounts,
          store: null,
          disabledAccountIdSet: new Set<string>(),
          isLoading,
        }),
      {
        initialProps: {
          enabledAccounts: [] as SiteAccount[],
          isLoading: true,
        },
      },
    )

    await waitFor(() => {
      expect(result.current).toBeTruthy()
    })

    act(() => {
      result.current!.setSelectedTagIds([account.id])
    })

    expect(result.current!.selectedTagIds).toEqual([account.id])

    rerender({
      enabledAccounts: [],
      isLoading: true,
    })

    expect(result.current!.selectedTagIds).toEqual([account.id])

    rerender({
      enabledAccounts: [account],
      isLoading: false,
    })

    await waitFor(() => {
      expect(result.current!.selectedTagIds).toEqual([account.id])
    })

    rerender({
      enabledAccounts: [],
      isLoading: false,
    })

    await waitFor(() => {
      expect(result.current!.selectedTagIds).toEqual([])
    })
  })

  it("cleans selected accounts and tokens when the selected tag no longer includes them", async () => {
    const accountA = buildSiteAccount({
      id: "account-a",
      site_name: "Site A",
      account_info: { username: "alice" } as any,
    })
    const accountB = buildSiteAccount({
      id: "account-b",
      site_name: "Site B",
      tagIds: ["account-b"],
      account_info: { username: "bob" } as any,
    })

    const storeA = createEmptyUsageHistoryAccountStore()
    storeA.daily["2026-01-01"] = {
      requests: 1,
      promptTokens: 2,
      completionTokens: 3,
      totalTokens: 5,
      referenceCostUsd: 0.000002,
    }
    storeA.dailyByToken["1"] = {
      "2026-01-01": { ...atIndex(storeA.daily, "2026-01-01") },
    }
    storeA.tokenNamesById["1"] = "Token A"

    const storeB = createEmptyUsageHistoryAccountStore()
    storeB.daily["2026-01-01"] = {
      requests: 1,
      promptTokens: 1,
      completionTokens: 1,
      totalTokens: 2,
      referenceCostUsd: 0.000002,
    }
    storeB.dailyByToken["2"] = {
      "2026-01-01": { ...atIndex(storeB.daily, "2026-01-01") },
    }
    storeB.tokenNamesById["2"] = "Token B"

    const { result } = renderHook(() =>
      useUsageAnalyticsFilters({
        enabledAccounts: [accountA, accountB],
        tagStore: tagStore("account-b"),
        store: createStore({
          "account-a": storeA,
          "account-b": storeB,
        }),
        disabledAccountIdSet: new Set<string>(),
        isLoading: false,
      }),
    )

    await waitFor(() => {
      expect(result.current.startDay).toBe("2026-01-01")
      expect(result.current.endDay).toBe("2026-01-01")
      expect(result.current.tokenOptions).toHaveLength(2)
    })

    act(() => {
      result.current.setSelectedAccountIds(["account-a"])
      result.current.setSelectedTokenIds(["1"])
      result.current.setSelectedTagIds(["account-b"])
    })

    await waitFor(() => {
      expect(result.current.selectedAccountIds).toEqual([])
      expect(result.current.selectedTokenIds).toEqual([])
      expect(result.current.resolvedAccountIds).toEqual(["account-b"])
      expect(
        result.current.accountsForSelectedTags.map((account) => account.id),
      ).toEqual(["account-b"])
    })
  })

  it("uses a __none__ export selection when all resolved accounts are disabled", async () => {
    const disabledStore = createEmptyUsageHistoryAccountStore()
    disabledStore.daily["2026-01-01"] = {
      requests: 1,
      promptTokens: 2,
      completionTokens: 3,
      totalTokens: 5,
      referenceCostUsd: 0.000002,
    }

    const { result } = renderHook(() =>
      useUsageAnalyticsFilters({
        enabledAccounts: [],
        store: createStore({
          "disabled-account": disabledStore,
        }),
        disabledAccountIdSet: new Set(["disabled-account"]),
        isLoading: false,
      }),
    )

    await waitFor(() => {
      expect(result.current.resolvedAccountIds).toEqual([])
      expect(result.current.availableDayKeys).toEqual([])
      expect(result.current.exportSelection).toBeNull()
    })

    act(() => {
      result.current.setStartDay("2026-01-01")
      result.current.setEndDay("2026-01-01")
    })

    await waitFor(() => {
      expect(result.current.exportSelection).toEqual({
        accountIds: ["__none__"],
        startDay: "2026-01-01",
        endDay: "2026-01-01",
      })
      expect(result.current.exportPreview).not.toBeNull()
    })
  })

  it("keeps valid custom dates and clamps pruned endpoints before exporting", async () => {
    const account = buildSiteAccount({ id: "a" })
    const { result, rerender } = renderHook(
      ({ days }: { days: string[] }) => {
        const data = createEmptyUsageHistoryAccountStore()
        for (const day of days)
          data.daily[day] = {
            requests: 1,
            totalTokens: 2,
            promptTokens: 1,
            completionTokens: 1,
          }
        return useUsageAnalyticsFilters({
          enabledAccounts: [account],
          store: createStore({ a: data }),
          disabledAccountIdSet: new Set<string>(),
          isLoading: false,
        })
      },
      { initialProps: { days: ["2026-01-01", "2026-01-10"] } },
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    act(() => {
      result.current.setEndDay("2026-01-08")
      result.current.setStartDay("2026-01-02")
    })
    rerender({ days: ["2026-01-05", "2026-01-10"] })
    expect(result.current.exportSelection).toMatchObject({
      startDay: "2026-01-05",
      endDay: "2026-01-08",
    })
    rerender({ days: ["2026-01-09", "2026-01-10"] })
    expect(result.current.dayKeysInRange).toEqual(["2026-01-09"])
    rerender({ days: ["2026-01-01", "2026-01-06"] })
    expect(result.current.dayKeysInRange).toEqual(["2026-01-06"])
    act(() => result.current.reset())
    expect(result.current.range).toBe(7)
  })

  it("derives a rolling default range, ignores out-of-range token usage, and normalizes inverted dates", async () => {
    const account = buildSiteAccount({
      id: "account-a",
      site_name: "Range Site",
    })

    const accountStore = createEmptyUsageHistoryAccountStore()
    for (let day = 1; day <= 10; day += 1) {
      const dayKey = `2026-01-${String(day).padStart(2, "0")}`
      accountStore.daily[dayKey] = {
        requests: 1,
        promptTokens: 2,
        completionTokens: 3,
        totalTokens: 5,
        referenceCostUsd: 0.000002,
      }
    }
    accountStore.dailyByToken["fresh-token"] = {
      "2026-01-10": { ...atIndex(accountStore.daily, "2026-01-10") },
    }
    accountStore.dailyByToken["stale-token"] = {
      "2026-01-01": { ...atIndex(accountStore.daily, "2026-01-01") },
    }

    const { result } = renderHook(() =>
      useUsageAnalyticsFilters({
        enabledAccounts: [account],
        store: createStore({
          "account-a": accountStore,
        }),
        disabledAccountIdSet: new Set<string>(),
        isLoading: false,
      }),
    )

    await waitFor(() => {
      expect(result.current.startDay).toBe("2026-01-04")
      expect(result.current.endDay).toBe("2026-01-10")
      expect(result.current.dayKeysInRange).toEqual([
        "2026-01-04",
        "2026-01-05",
        "2026-01-06",
        "2026-01-07",
        "2026-01-08",
        "2026-01-09",
        "2026-01-10",
      ])
      expect(result.current.accountOptions).toEqual([
        expect.objectContaining({
          value: "account-a",
          count: 1,
        }),
      ])
    })

    act(() => {
      result.current.setStartDay("2026-01-08")
      result.current.setEndDay("2026-01-05")
    })

    await waitFor(() => {
      expect(result.current.startDay).toBe("2026-01-08")
      expect(result.current.endDay).toBe("2026-01-08")
      expect(result.current.dayKeysInRange).toEqual(["2026-01-08"])
    })
  })

  it("falls back to a null preview when export computation throws", async () => {
    const account = buildSiteAccount({
      id: "account-a",
      site_name: "Broken Export",
    })

    const accountStore = createEmptyUsageHistoryAccountStore()
    accountStore.daily["2026-01-01"] = {
      requests: 1,
      promptTokens: 1,
      completionTokens: 1,
      totalTokens: 2,
      referenceCostUsd: 0.000002,
    }

    vi.spyOn(usageAnalytics, "computeUsageHistoryExport").mockImplementation(
      () => {
        throw new Error("preview failed")
      },
    )

    const { result } = renderHook(() =>
      useUsageAnalyticsFilters({
        enabledAccounts: [account],
        store: createStore({
          "account-a": accountStore,
        }),
        disabledAccountIdSet: new Set<string>(),
        isLoading: false,
      }),
    )

    await waitFor(() => {
      expect(result.current.exportSelection).toEqual({
        accountIds: ["account-a"],
        startDay: "2026-01-01",
        endDay: "2026-01-01",
      })
      expect(result.current.exportPreview).toBeNull()
      expect(result.current.tokenOptions).toEqual([])
    })
  })

  it("formats token labels and owner titles for unknown, unnamed, and named tokens", async () => {
    const account = buildSiteAccount({
      id: "account-a",
      site_name: "Token Site",
      site_url: "",
      site_type: SITE_TYPES.UNKNOWN,
      notes: "Needs review",
      account_info: undefined as any,
    })

    const accountStore = createEmptyUsageHistoryAccountStore()
    accountStore.daily["2026-01-01"] = {
      requests: 3,
      promptTokens: 6,
      completionTokens: 9,
      totalTokens: 15,
      referenceCostUsd: 0.000004,
    }
    accountStore.dailyByToken.unknown = {
      "2026-01-01": { ...atIndex(accountStore.daily, "2026-01-01") },
    }
    accountStore.dailyByToken["5"] = {
      "2026-01-01": { ...atIndex(accountStore.daily, "2026-01-01") },
    }
    accountStore.dailyByToken["7"] = {
      "2026-01-01": { ...atIndex(accountStore.daily, "2026-01-01") },
    }
    accountStore.tokenNamesById["7"] = "Named Token"

    const { result } = renderHook(() =>
      useUsageAnalyticsFilters({
        enabledAccounts: [account],
        store: createStore({
          "account-a": accountStore,
        }),
        disabledAccountIdSet: new Set<string>(),
        isLoading: false,
      }),
    )

    await waitFor(() => {
      expect(result.current.accountOptions).toEqual([
        expect.objectContaining({
          value: "account-a",
        }),
      ])
      expect(result.current.accountOptions).toEqual([
        expect.objectContaining({
          value: "account-a",
        }),
      ])
      expect(result.current.tokenOptions.map((option) => option.label)).toEqual(
        ["#5", "Named Token (#7)", "usageAnalytics:filters.unknownToken"],
      )
    })

    const accountLabel = result.current.accountLabels["account-a"]
    const namedToken = result.current.tokenOptions.find(
      (option) => option.value === "7",
    )
    const unknownToken = result.current.tokenOptions.find(
      (option) => option.value === "unknown",
    )

    expect(result.current.accountOptions[0]?.title).not.toContain(
      "usageAnalytics:hover.url",
    )
    expect(result.current.accountOptions[0]?.title).not.toContain(
      "usageAnalytics:hover.type",
    )
    expect(result.current.accountOptions[0]?.title).toContain(
      "usageAnalytics:hover.notes: Needs review",
    )
    expect(namedToken?.title).toContain(
      `usageAnalytics:hover.owners: ${accountLabel}`,
    )
    expect(namedToken?.title).not.toContain(`${accountLabel}, ${accountLabel}`)
    expect(unknownToken?.title).toContain(
      "usageAnalytics:hover.token: usageAnalytics:filters.unknownToken",
    )
  })
})
