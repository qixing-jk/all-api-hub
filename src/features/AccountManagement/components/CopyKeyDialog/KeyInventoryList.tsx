import type { TFunction } from "i18next"
import { KeyRound, Pencil, Plus } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Alert,
  EmptyState,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import type { DeeplinkExportTarget } from "~/features/CredentialExport/DeeplinkExportDialog"
import { ACCOUNT_KEY_STATUS_FILTERS } from "~/features/KeyManagement/constants"
import { matchesKeyInventorySearch } from "~/features/KeyManagement/inventory/keyInventorySearch"
import { KeySearchStatus } from "~/features/KeyManagement/inventory/KeySearchStatus"
import { TokenEmptyState } from "~/features/KeyManagement/inventory/TokenEmptyState"
import { useKeySecretSearch } from "~/features/KeyManagement/inventory/useKeySecretSearch"
import type { NativeKeyManagementRow } from "~/features/KeyManagement/types"
import {
  ACCOUNT_RUNTIME_KEY_SOURCES,
  ACCOUNT_RUNTIME_KEY_STATUSES,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  ACCOUNT_KEY_GROUP_EMPTY_VALUES,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type { CredentialExportSource } from "~/services/integrations/credentialExport"
import type { DisplaySiteData } from "~/types"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

import { AccountKeyResourceItem } from "./AccountKeyResourceItem"
import { RuntimeKeyItem } from "./RuntimeKeyItem"

export const KEY_EDITOR_ACTIONS = {
  Default: "default",
  Custom: "custom",
} as const
export type KeyEditorAction =
  (typeof KEY_EDITOR_ACTIONS)[keyof typeof KEY_EDITOR_ACTIONS]
const ITEM_KINDS = { Runtime: "runtime", Native: "native" } as const

interface KeyInventoryListProps {
  getCredentialProfile?: (
    row: NativeKeyManagementRow,
  ) => ApiCredentialProfile | undefined
  runtimeKeys: AccountRuntimeKey[]
  nativeKeyRows?: NativeKeyManagementRow[]
  expandedRuntimeKeys: Set<string>
  copiedRuntimeKeyId: string | null
  onToggleRuntimeKey: (id: string) => void
  onCopyKey: (runtimeKey: AccountRuntimeKey) => void
  account: DisplaySiteData
  onOpenDeeplinkExport?: (
    target: DeeplinkExportTarget,
    source: CredentialExportSource,
  ) => void
  canCreateDefaultKey?: boolean
  isCreating?: boolean
  openingEditorAction?: KeyEditorAction | null
  createError?: string | null
  onCreateDefaultKey?: () => void
  onOpenAddTokenDialog?: () => void
  supportsApiTokenCreation?: boolean
}

type InventoryStatus =
  (typeof ACCOUNT_KEY_STATUS_FILTERS)[keyof typeof ACCOUNT_KEY_STATUS_FILTERS]

type InventoryItem =
  | {
      kind: typeof ITEM_KINDS.Runtime
      key: AccountRuntimeKey
      groups: string[]
      status: InventoryStatus
    }
  | {
      kind: typeof ITEM_KINDS.Native
      row: NativeKeyManagementRow
      groups: string[]
      status: InventoryStatus
    }

const statusFilters = Object.values(ACCOUNT_KEY_STATUS_FILTERS)

/** Returns provider-declared groups, falling back to the inventory scope. */
function getNativeGroups(row: NativeKeyManagementRow, t: TFunction) {
  const fact = row.facts.displayFacts?.find(
    (candidate) => candidate.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.Group,
  )
  if (fact) {
    const values =
      typeof fact.value === "string" ? [fact.value] : [...fact.value]
    if (values.length > 0) return values
    return [
      fact.emptyValue === ACCOUNT_KEY_GROUP_EMPTY_VALUES.AccountGroup
        ? t("keyManagement:keyDetails.followsAccountGroup")
        : t("keyManagement:keyDetails.ungrouped"),
    ]
  }
  return [row.scopeName]
}

/** Maps the account-key status vocabulary onto Key Management's filters. */
function getRuntimeStatus(key: AccountRuntimeKey): InventoryStatus {
  if (key.status === ACCOUNT_RUNTIME_KEY_STATUSES.Active)
    return ACCOUNT_KEY_STATUS_FILTERS.Enabled
  if (key.status === ACCOUNT_RUNTIME_KEY_STATUSES.Inactive)
    return ACCOUNT_KEY_STATUS_FILTERS.Disabled
  return ACCOUNT_KEY_STATUS_FILTERS.Unknown
}

/** Applies the shared account-key status filter to one inventory item. */
function matchesStatus(status: InventoryStatus, filter: InventoryStatus) {
  return filter === ACCOUNT_KEY_STATUS_FILTERS.All || status === filter
}

/** Renders account-scoped keys with the same search and status semantics as Key Management. */
export function KeyInventoryList({
  runtimeKeys,
  nativeKeyRows = [],
  getCredentialProfile,
  expandedRuntimeKeys,
  copiedRuntimeKeyId,
  onToggleRuntimeKey,
  onCopyKey,
  account,
  onOpenDeeplinkExport,
  canCreateDefaultKey = false,
  isCreating = false,
  openingEditorAction = null,
  createError,
  onCreateDefaultKey,
  onOpenAddTokenDialog,
  supportsApiTokenCreation = false,
}: KeyInventoryListProps) {
  const { t } = useTranslation(["keyManagement", "common"])
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<InventoryStatus>(
    ACCOUNT_KEY_STATUS_FILTERS.All,
  )
  const [groupFilter, setGroupFilter] = useState<string | null>(null)
  const isOpeningEditor = openingEditorAction !== null

  const allItems = useMemo<InventoryItem[]>(
    () => [
      ...runtimeKeys.map((key) => ({
        kind: ITEM_KINDS.Runtime,
        key,
        groups: [
          key.source === ACCOUNT_RUNTIME_KEY_SOURCES.ServiceCredential
            ? t("keyManagement:copyKeyDialog.serviceCredentialGroup")
            : t("keyManagement:copyKeyDialog.defaultGroup"),
        ],
        status: getRuntimeStatus(key),
      })),
      ...nativeKeyRows.map((row) => ({
        kind: ITEM_KINDS.Native,
        row,
        groups: getNativeGroups(row, t),
        status: row.facts.status,
      })),
    ],
    [nativeKeyRows, runtimeKeys, t],
  )
  const groupOptions = useMemo(
    () => [...new Set(allItems.flatMap((item) => item.groups))],
    [allItems],
  )
  const accounts = useMemo(() => [account], [account])
  const getLinkedKey = useCallback(
    (row: NativeKeyManagementRow) => getCredentialProfile?.(row)?.apiKey,
    [getCredentialProfile],
  )
  const matchesFilters = useCallback(
    (item: InventoryItem) =>
      matchesStatus(item.status, statusFilter) &&
      (!groupFilter || item.groups.includes(groupFilter)),
    [groupFilter, statusFilter],
  )
  const readableRows = useMemo(
    () =>
      new Set(
        allItems.flatMap((item) =>
          item.kind === ITEM_KINDS.Native && matchesFilters(item)
            ? [item.row]
            : [],
        ),
      ),
    [allItems, matchesFilters],
  )
  const secretSearch = useKeySecretSearch({
    search,
    rows: nativeKeyRows,
    readableRows,
    accounts,
    getLinkedKey,
  })
  const { matches } = secretSearch
  const matchingItems = useMemo(
    () =>
      allItems.filter((item) => {
        if (item.kind === ITEM_KINDS.Runtime) {
          return matchesKeyInventorySearch(search, {
            label: item.key.label,
            siteType: item.key.siteType,
            secret: item.key.secret,
            keyMask: item.key.keyMask,
            searchValues: item.groups,
          })
        }
        return matches(item.row, item.groups)
      }),
    [allItems, matches, search],
  )
  const statusCounts = useMemo(() => {
    const itemsInSelectedGroup = matchingItems.filter(
      (item) => !groupFilter || item.groups.includes(groupFilter),
    )
    return new Map(
      statusFilters.map((status) => [
        status,
        status === ACCOUNT_KEY_STATUS_FILTERS.All
          ? itemsInSelectedGroup.length
          : itemsInSelectedGroup.filter((item) => item.status === status)
              .length,
      ]),
    )
  }, [groupFilter, matchingItems])
  const visibleItems = matchingItems.filter(matchesFilters)
  const totalCount = runtimeKeys.length + nativeKeyRows.length
  const noInventory = totalCount === 0

  if (noInventory) {
    const actions = supportsApiTokenCreation
      ? [
          ...(onCreateDefaultKey
            ? [
                {
                  label: t("keyManagement:copyKeyDialog.createKey"),
                  loadingLabel:
                    openingEditorAction === KEY_EDITOR_ACTIONS.Default
                      ? t("keyManagement:native.editor.opening.loading")
                      : t("keyManagement:copyKeyDialog.creatingKey"),
                  onClick: onCreateDefaultKey,
                  icon: <Plus className="h-4 w-4" />,
                  disabled:
                    !canCreateDefaultKey || isCreating || isOpeningEditor,
                  loading:
                    isCreating ||
                    openingEditorAction === KEY_EDITOR_ACTIONS.Default,
                },
              ]
            : []),
          ...(onOpenAddTokenDialog
            ? [
                {
                  label: t("keyManagement:copyKeyDialog.createCustomKey"),
                  loadingLabel: t(
                    "keyManagement:native.editor.opening.loading",
                  ),
                  loading: openingEditorAction === KEY_EDITOR_ACTIONS.Custom,
                  onClick: onOpenAddTokenDialog,
                  icon: <Pencil className="h-4 w-4" />,
                  variant: "outline" as const,
                  disabled:
                    !canCreateDefaultKey || isCreating || isOpeningEditor,
                },
              ]
            : []),
        ]
      : []

    return (
      <div className="space-y-density-4">
        {createError ? (
          <Alert compact variant="destructive" description={createError} />
        ) : null}
        <EmptyState
          icon={<KeyRound className="h-12 w-12" />}
          className="py-density-6"
          title={t("keyManagement:copyKeyDialog.noKeys")}
          description={t("keyManagement:copyKeyDialog.noKeysDescription")}
          actions={actions}
        />
      </div>
    )
  }

  const activeStatusLabel =
    statusFilter === ACCOUNT_KEY_STATUS_FILTERS.All
      ? undefined
      : t(`keyManagement:native.status.${statusFilter}`)
  const hasActiveFilters = Boolean(
    search.trim() ||
    groupFilter ||
    statusFilter !== ACCOUNT_KEY_STATUS_FILTERS.All,
  )

  return (
    <div className="space-y-density-3">
      {createError ? (
        <Alert variant="destructive" description={createError} />
      ) : null}
      <div className="space-y-density-2 border-b border-border-subtle pb-density-3 dark:border-border">
        <div className="flex min-w-0 items-center gap-2">
          <Input
            type="text"
            aria-label={t("keyManagement:searchPlaceholder")}
            placeholder={t(
              "keyManagement:copyKeyDialog.searchPlaceholderCompact",
            )}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="none"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch("")}
            clearButtonLabel={t("common:actions.clear")}
            containerClassName="min-w-0 flex-1"
          />
          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as InventoryStatus)}
          >
            <SelectTrigger
              className="w-32 shrink-0 sm:hidden"
              aria-label={t("keyManagement:native.statusFilter.label")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {statusFilters.map((status) => (
                <SelectItem key={status} value={status}>
                  {t(`keyManagement:native.status.${status}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div
          className="hidden flex-wrap gap-density-1 sm:flex"
          role="group"
          aria-label={t("keyManagement:native.statusFilter.label")}
          data-testid="copy-key-dialog-status-filters"
        >
          {statusFilters
            .filter(
              (status) =>
                status !== ACCOUNT_KEY_STATUS_FILTERS.Unknown ||
                statusCounts.get(status) !== 0,
            )
            .map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={statusFilter === status}
                className="rounded-full border border-border-subtle px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:border-theme-600 aria-pressed:bg-theme-50 aria-pressed:text-theme-800 dark:border-border dark:hover:bg-secondary dark:aria-pressed:bg-theme-950 dark:aria-pressed:text-theme-200"
                onClick={() => setStatusFilter(status)}
              >
                {t(`keyManagement:native.status.${status}`)}{" "}
                {statusCounts.get(status)}
              </button>
            ))}
        </div>
        {groupOptions.length > 1 ? (
          <div
            className="flex gap-density-1 overflow-x-auto pb-1"
            role="group"
            aria-label={t("keyManagement:native.groupFilter.label")}
            data-testid="copy-key-dialog-group-filters"
          >
            <button
              type="button"
              aria-pressed={groupFilter === null}
              className="shrink-0 rounded-full border border-border-subtle px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:border-theme-600 aria-pressed:bg-theme-50 aria-pressed:text-theme-800 dark:border-border dark:hover:bg-secondary dark:aria-pressed:bg-theme-950 dark:aria-pressed:text-theme-200"
              onClick={() => setGroupFilter(null)}
            >
              {t("keyManagement:native.groupFilter.all")}
            </button>
            {groupOptions.map((group) => (
              <button
                key={group}
                type="button"
                aria-pressed={groupFilter === group}
                aria-label={group}
                className="shrink-0 rounded-full border border-border-subtle px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:border-theme-600 aria-pressed:bg-theme-50 aria-pressed:text-theme-800 dark:border-border dark:hover:bg-secondary dark:aria-pressed:bg-theme-950 dark:aria-pressed:text-theme-200"
                onClick={() => setGroupFilter(group)}
              >
                {group}{" "}
                <span className="text-faint-foreground">
                  {
                    matchingItems.filter((item) => item.groups.includes(group))
                      .length
                  }
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <KeySearchStatus {...secretSearch} />
      {hasActiveFilters ? (
        <div className="text-xs text-muted-foreground">
          {t("keyManagement:showingCount", { count: visibleItems.length })}
        </div>
      ) : null}
      {visibleItems.length === 0 &&
      hasActiveFilters &&
      !secretSearch.pending ? (
        <TokenEmptyState
          selectedAccount={account.id}
          totalCount={totalCount}
          handleAddToken={() => onOpenAddTokenDialog?.()}
          canCreateTokens={supportsApiTokenCreation}
          displayData={[account]}
          searchTerm={search}
          onSearchAllKeys={secretSearch.onSearchAllKeys}
          statusFilterLabel={activeStatusLabel}
          otherFilterLabels={groupFilter ? [groupFilter] : []}
          onClearFilters={() => {
            setSearch("")
            setStatusFilter(ACCOUNT_KEY_STATUS_FILTERS.All)
            setGroupFilter(null)
          }}
        />
      ) : (
        <div className="divide-y divide-border-subtle dark:divide-border">
          {visibleItems.map((item) =>
            item.kind === ITEM_KINDS.Runtime ? (
              <RuntimeKeyItem
                key={item.key.id}
                runtimeKey={item.key}
                isExpanded={expandedRuntimeKeys.has(item.key.id)}
                copiedRuntimeKeyId={copiedRuntimeKeyId}
                onToggle={() => onToggleRuntimeKey(item.key.id)}
                onCopyKey={onCopyKey}
                account={account}
                onOpenDeeplinkExport={onOpenDeeplinkExport}
              />
            ) : (
              <AccountKeyResourceItem
                key={item.row.rowKey}
                row={item.row}
                associatedProfile={getCredentialProfile?.(item.row)}
                account={account}
                copiedRuntimeKeyId={copiedRuntimeKeyId}
                onCopyKey={onCopyKey}
                onOpenDeeplinkExport={onOpenDeeplinkExport}
              />
            ),
          )}
        </div>
      )}
    </div>
  )
}
