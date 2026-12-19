import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  listDayKeysInRange,
  type DayKey,
} from "~/features/UsageAnalytics/charts/dayKeys"
import {
  buildAccountDisplayNameMap,
  compareAccountDisplayNames,
} from "~/services/accounts/utils/accountDisplayName"
import { computeUsageHistoryExport } from "~/services/history/usageHistory/analytics"
import { listTagsSorted } from "~/services/tags/tagStoreUtils"
import type { SiteAccount, TagStore } from "~/types"
import type {
  UsageHistoryExport,
  UsageHistoryExportSelection,
  UsageHistoryStore,
} from "~/types/usageHistory"
import { parseDayKey, subtractDaysFromDayKey } from "~/utils/core/dayKey"

import { USAGE_RANGE_DAYS } from "./ranges"
import { formatUsageTokenLabel } from "./usageSelection"

type AccountFilterOption = {
  value: string
  label: string
  baseName: string
  username: string
}

/** Use the account picker’s global name order without exposing its internal sort keys. */
function sortAccountOptions<T extends AccountFilterOption>(options: T[]) {
  options.sort((a, b) =>
    compareAccountDisplayNames(
      {
        id: a.value,
        name: a.label,
        baseName: a.baseName,
        username: a.username,
      },
      {
        id: b.value,
        name: b.label,
        baseName: b.baseName,
        username: b.username,
      },
    ),
  )
  return options.map(
    ({ baseName: _baseName, username: _username, ...rest }) => rest,
  )
}

export const useUsageAnalyticsFilters = (params: {
  tagStore?: TagStore | null
  enabledAccounts: SiteAccount[]
  store: UsageHistoryStore | null
  disabledAccountIdSet: Set<string>
  isLoading: boolean
}) => {
  const { enabledAccounts, store, disabledAccountIdSet, isLoading } = params
  const { t } = useTranslation("usageAnalytics")

  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([])
  const [selectedTokenIds, setSelectedTokenIds] = useState<string[]>([])
  const [range, setRange] = useState<number | null>(USAGE_RANGE_DAYS.Week)
  const [custom, setCustom] = useState<{ start: DayKey; end: DayKey } | null>(
    null,
  )

  const availableDayKeys = useMemo(() => {
    if (!store) return []
    const keys = new Set<string>()
    for (const accountId of Object.keys(store.accounts)) {
      if (disabledAccountIdSet.has(accountId)) continue
      const accountStore = store.accounts[accountId]
      if (!accountStore) continue
      for (const dayKey of Object.keys(accountStore.daily)) {
        keys.add(dayKey)
      }
    }
    return Array.from(keys).sort()
  }, [disabledAccountIdSet, store])

  const minDay = availableDayKeys[0] ?? ""
  const maxDay = availableDayKeys[availableDayKeys.length - 1] ?? ""

  // Reconcile both endpoints together when retention or account changes narrow the store.
  if (custom && minDay && maxDay) {
    const clampDay = (day: DayKey) =>
      day < minDay ? minDay : day > maxDay ? maxDay : day
    const start = clampDay(custom.start)
    const end = clampDay(custom.end)
    if (start !== custom.start || end !== custom.end) setCustom({ start, end })
  }

  const suggested =
    range && maxDay ? subtractDaysFromDayKey(maxDay, range - 1) : minDay
  const startDay = custom?.start ?? (suggested < minDay ? minDay : suggested)
  const endDay = custom?.end ?? maxDay
  const setStartDay = (start: string) => {
    setRange(null)
    setCustom((current) => {
      const end = current?.end ?? endDay
      return { start, end: start > end ? start : end }
    })
  }
  const setEndDay = (end: string) => {
    setRange(null)
    setCustom((current) => {
      const start = current?.start ?? startDay
      return { start, end: end < start ? start : end }
    })
  }
  const applyRange = (days: number) => {
    setRange(days)
    setCustom(null)
  }

  const tokenCountByAccountId = useMemo(() => {
    const out = new Map<string, number>()
    if (!store || !startDay || !endDay) {
      return out
    }

    const hasUsageInRange = (perTokenDaily: Record<string, unknown>) => {
      for (const dayKey of Object.keys(perTokenDaily)) {
        if (dayKey >= startDay && dayKey <= endDay) {
          return true
        }
      }
      return false
    }

    for (const [accountId, accountStore] of Object.entries(store.accounts)) {
      const tokenIds = new Set<string>()

      for (const [tokenId, perTokenDaily] of Object.entries(
        accountStore.dailyByToken ?? {},
      )) {
        if (hasUsageInRange(perTokenDaily)) {
          tokenIds.add(tokenId)
        }
      }

      out.set(accountId, tokenIds.size)
    }

    return out
  }, [endDay, startDay, store])

  const accountLabelById = useMemo(
    () => buildAccountDisplayNameMap(enabledAccounts),
    [enabledAccounts],
  )

  const tagOptions = useMemo(() => {
    if (!params.tagStore) return []
    return listTagsSorted(params.tagStore).map((tag) => ({
      value: tag.id,
      label: tag.name,
      count: enabledAccounts.filter((account) =>
        account.tagIds?.includes(tag.id),
      ).length,
    }))
  }, [params.tagStore, enabledAccounts])

  const accountsForSelectedTags = useMemo(() => {
    if (selectedTagIds.length === 0) {
      return enabledAccounts
    }

    const selected = new Set(selectedTagIds)
    return enabledAccounts.filter((account) =>
      account.tagIds?.some((id) => selected.has(id)),
    )
  }, [enabledAccounts, selectedTagIds])

  const accountOptions = useMemo(() => {
    const options = accountsForSelectedTags.map((account) => ({
      value: account.id,
      label: accountLabelById.get(account.id) ?? account.id,
      count: tokenCountByAccountId.get(account.id) ?? 0,
      baseName: account.site_name,
      username: account.account_info?.username ?? "",
      title: [
        `${t("hover.account")}: ${accountLabelById.get(account.id) ?? account.id}`,
        `${t("hover.site")}: ${account.site_name}`,
        account.site_url ? `${t("hover.url")}: ${account.site_url}` : "",
        account.notes ? `${t("hover.notes")}: ${String(account.notes)}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    }))

    return sortAccountOptions(options)
  }, [accountLabelById, accountsForSelectedTags, t, tokenCountByAccountId])

  const accountLabels = useMemo(() => {
    return Object.fromEntries<string>(
      enabledAccounts.map((account) => [
        account.id,
        accountLabelById.get(account.id) ?? account.id,
      ]),
    )
  }, [accountLabelById, enabledAccounts])

  useEffect(() => {
    if (selectedAccountIds.length === 0) {
      return
    }

    const available = new Set(
      accountsForSelectedTags.map((account) => account.id),
    )
    setSelectedAccountIds((current) =>
      current.filter((id) => available.has(id)),
    )
  }, [accountsForSelectedTags, selectedAccountIds.length])

  useEffect(() => {
    if (isLoading || selectedTagIds.length === 0) {
      return
    }

    const available = new Set(tagOptions.map((option) => option.value))
    setSelectedTagIds((current) => {
      const next = current.filter((tagId) => available.has(tagId))
      return next.length === current.length ? current : next
    })
  }, [isLoading, selectedTagIds, tagOptions])

  const resolvedAccountIds = useMemo(() => {
    if (selectedAccountIds.length > 0) {
      return selectedAccountIds
    }

    if (selectedTagIds.length > 0) {
      return accountsForSelectedTags.map((account) => account.id)
    }

    if (store) {
      return Object.keys(store.accounts).filter(
        (accountId) => !disabledAccountIdSet.has(accountId),
      )
    }

    return enabledAccounts.map((account) => account.id)
  }, [
    disabledAccountIdSet,
    enabledAccounts,
    accountsForSelectedTags,
    selectedAccountIds,
    selectedTagIds.length,
    store,
  ])

  const exportSelection: UsageHistoryExportSelection | null = useMemo(() => {
    if (
      !startDay ||
      !endDay ||
      !parseDayKey(startDay) ||
      !parseDayKey(endDay)
    ) {
      return null
    }

    // Keep the export scoped to the same effective account id set that powers the UI.
    // This ensures disabled accounts do not leak into the "All accounts" view.
    return {
      accountIds:
        resolvedAccountIds.length > 0 ? resolvedAccountIds : ["__none__"],
      startDay,
      endDay,
    }
  }, [endDay, resolvedAccountIds, startDay])

  const exportPreview: UsageHistoryExport | null = useMemo(() => {
    if (!store || !exportSelection) {
      return null
    }

    try {
      return computeUsageHistoryExport({ store, selection: exportSelection })
    } catch {
      return null
    }
  }, [exportSelection, store])

  const tokenOptions = useMemo(() => {
    const tokenNamesById = exportPreview?.fused.tokenNamesById ?? {}
    const tokenIds = new Set<string>([
      ...Object.keys(exportPreview?.fused.dailyByToken ?? {}),
      ...Object.keys(tokenNamesById),
    ])

    const tokenOwnersById = new Map<string, string[]>()
    for (const [accountId, accountData] of Object.entries(
      exportPreview?.accounts ?? {},
    )) {
      const label = accountLabels[accountId] ?? accountId

      for (const tokenId of Object.keys(accountData.dailyByToken ?? {})) {
        const owners = tokenOwnersById.get(tokenId) ?? []
        owners.push(label)
        tokenOwnersById.set(tokenId, owners)
      }

      for (const tokenId of Object.keys(accountData.tokenNamesById ?? {})) {
        const owners = tokenOwnersById.get(tokenId) ?? []
        if (!owners.includes(label)) {
          owners.push(label)
          tokenOwnersById.set(tokenId, owners)
        }
      }
    }

    const options = Array.from(tokenIds).map((tokenId) => {
      const label = formatUsageTokenLabel(
        tokenId,
        tokenNamesById[tokenId],
        t("filters.unknownToken"),
      )

      const owners = (tokenOwnersById.get(tokenId) ?? []).slice().sort()
      return {
        value: tokenId,
        label,
        title: [
          `${t("hover.token")}: ${label}`,
          owners.length > 0 ? `${t("hover.owners")}: ${owners.join(", ")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      }
    })

    options.sort((a, b) => a.label.localeCompare(b.label))
    return options
  }, [accountLabels, exportPreview, t])

  useEffect(() => {
    if (selectedTokenIds.length === 0) {
      return
    }

    const available = new Set(tokenOptions.map((option) => option.value))
    setSelectedTokenIds((current) => current.filter((id) => available.has(id)))
  }, [tokenOptions, selectedTokenIds.length])

  const dayKeysInRange = useMemo(() => {
    if (!startDay || !endDay) return []
    return listDayKeysInRange(startDay, endDay)
  }, [endDay, startDay])

  return {
    range,
    setRange: applyRange,
    reset: () => {
      setSelectedTagIds([])
      setSelectedAccountIds([])
      setSelectedTokenIds([])
      applyRange(USAGE_RANGE_DAYS.Week)
    },
    selectedTagIds,
    setSelectedTagIds,
    selectedAccountIds,
    setSelectedAccountIds,
    selectedTokenIds,
    setSelectedTokenIds,
    startDay,
    setStartDay,
    endDay,
    setEndDay,
    tagOptions,
    accountOptions,
    accountsForSelectedTags,
    tokenOptions,
    accountLabels,
    resolvedAccountIds,
    availableDayKeys,
    minDay,
    maxDay,
    exportSelection,
    exportPreview,
    dayKeysInRange,
  }
}
