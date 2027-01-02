import { Plus, Search, Star } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Button, EmptyState, Input } from "~/components/ui"
import { InlineMessage } from "~/components/ui/InlineMessage"
import { NoticeActionButton } from "~/components/ui/NoticeActionButton"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import { pricingQuoteUnitLabel } from "~/features/ModelList/pricing/pricingScenarioOptions"
import {
  createBatchVerifyModelItems,
  type BatchVerifyModelItem,
} from "~/features/ModelList/verification/batchVerification"
import {
  getOffers,
  groupWorkbenchModels,
} from "~/features/ModelList/workbench/workbenchPrice"
import {
  type FavoriteModelIndexEntry,
  type FavoriteModelSnapshot,
} from "~/services/modelList/workbench"
import type { DisplaySiteData } from "~/types"

import {
  ALL_ACCOUNTS_SOURCE_VALUE,
  isProfileSourceValue,
  toAccountSourceValue,
  toProfileSourceValue,
} from "../catalog/modelManagementSources"
import { CorrectFavoriteId } from "./CorrectFavoriteId"
import { FavoriteCatalogBar, type FavoriteCatalog } from "./FavoriteCatalogBar"
import { matchesFavorite } from "./favoriteEntry"
import {
  FavoriteModelHeader,
  FavoriteRefreshButton,
  type FavoriteActions,
} from "./FavoriteModelHeader"
import {
  FavoriteOfferDetails,
  formatAmount,
  formatPrice,
} from "./FavoriteOfferDetails"
import { createFavoriteTestItems } from "./favoriteTestItems"

const NARROW_FILTER_THRESHOLD = 5

/** Data and user actions needed to display one model-list workbench view. */
interface FavoriteModelWorkbenchProps extends Omit<
  FavoriteActions,
  "canCompare"
> {
  query: string
  onQueryChange: (query: string) => void
  onAdd: () => void
  onFavoriteId: (id: string) => Promise<void>
  onCorrectId: (from: string, to: string) => Promise<boolean>
  onOpenKeys: () => void
  onBrowseCatalog: (query?: string) => void
  onFindSimilar: (id: string) => void
  selectedId: string | null
  onSelect: (id: string | null) => void
  favorites: FavoriteModelIndexEntry[]
  snapshotsById: ReadonlyMap<string, FavoriteModelSnapshot>
  modelIdentity: (modelId: string) => string
  models: CalculatedModelItem[]
  accounts?: DisplaySiteData[]
  testModels?: CalculatedModelItem[]
  catalogTimes?: ReadonlyMap<string, number>
  isOnline: boolean
  hasModelData: boolean
  isLoading: boolean
  isRefreshing?: boolean
  hasStorageError: boolean
  onRetryStorage: () => void
  onRetryCatalog: () => void
  catalog: FavoriteCatalog
  onRefreshModel?: (modelId: string) => void
  onTestModel: (items: BatchVerifyModelItem[]) => void
}

/** Renders favorite models, cached source details, and existing manual actions. */
export function FavoriteModelWorkbench({
  onView,
  onRename,
  catalog,
  query,
  onQueryChange: setQuery,
  onAdd,
  onFavoriteId,
  onCorrectId,
  onOpenKeys,
  onBrowseCatalog,
  onFindSimilar,
  selectedId,
  onSelect: setSelectedId,
  favorites,
  snapshotsById,
  modelIdentity,
  models,
  accounts = [],
  testModels = models,
  catalogTimes,
  isOnline,
  hasModelData,
  isLoading,
  isRefreshing = false,
  hasStorageError,
  onRetryStorage,
  onRetryCatalog,
  onRemoveFavorite,
  onRefreshModel,
  onTestModel,
}: FavoriteModelWorkbenchProps) {
  const { t, i18n } = useTranslation("modelList")
  const visible = favorites.filter((item) => matchesFavorite(item, query))
  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language, {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    [i18n.resolvedLanguage, i18n.language],
  )

  const [adding, setAdding] = useState(false)
  const [showSources, setShowSources] = useState(false)
  const activeChoice = useRef<HTMLButtonElement>(null)
  const reasonId = useId()
  const selectedFavorite = visible.find(
    (favorite) => favorite.id === selectedId,
  )
  const activeFavorite = selectedFavorite ?? visible[0]
  const modelsByIdentity = useMemo(() => {
    return groupWorkbenchModels(models, modelIdentity)
  }, [modelIdentity, models])
  const modelsFor = (favorite: FavoriteModelIndexEntry) =>
    modelsByIdentity.get(modelIdentity(favorite.id)) ?? []
  const activeModels = activeFavorite ? modelsFor(activeFavorite) : []
  const savedSnapshot = activeFavorite
    ? snapshotsById.get(activeFavorite.id)
    : undefined
  const live = isOnline && hasModelData
  const showPrices =
    isOnline &&
    (hasModelData || !catalog.selectedSourceValue || !!onRefreshModel)
  const offers = getOffers(
    showPrices ? activeModels : [],
    savedSnapshot,
    catalogTimes,
    !isOnline,
  )
  const snapshot = offers.snapshot
  const targets =
    testModels === models
      ? activeModels
      : testModels.filter(
          (item) =>
            activeFavorite &&
            modelIdentity(item.model.model_name) ===
              modelIdentity(activeFavorite.id),
        )
  const testItems = live
    ? createBatchVerifyModelItems(targets)
    : isOnline &&
        activeFavorite &&
        !isProfileSourceValue(catalog.selectedSourceValue)
      ? createFavoriteTestItems(activeFavorite.id, targets, snapshot, accounts)
      : []
  const showActions =
    isOnline && (!!onRefreshModel || hasModelData || !!testItems.length)
  const hasQuotes = !!offers.rows.length || !!offers.lowest
  const needsSetup =
    isOnline &&
    !catalog.accounts.length &&
    !catalog.profiles.length &&
    !catalog.retryInitialAccountRead &&
    !catalog.retryProfileRead &&
    !isLoading
  const checkedAt = snapshot?.refreshFailedAt ?? snapshot?.capturedAt
  const selectedSourceName =
    catalog.selectedSourceValue === ALL_ACCOUNTS_SOURCE_VALUE
      ? t("allAccounts")
      : (catalog.accounts.find(
          (account) =>
            toAccountSourceValue(account.id) === catalog.selectedSourceValue,
        )?.name ??
        catalog.profiles.find(
          (profile) =>
            toProfileSourceValue(profile.id) === catalog.selectedSourceValue,
        )?.name)
  // A saved query time does not establish a result for the selected source.
  const currentSourceNoMatch =
    live &&
    !isLoading &&
    catalog.totalModels > 0 &&
    !catalog.incompleteCatalog &&
    !catalog.failureMessage &&
    !targets.length
  const noMatch =
    !hasQuotes && (snapshot?.notFoundAt !== undefined || currentSourceNoMatch)
  const testUnavailable =
    isOnline && !testItems.length && !!activeFavorite && !needsSetup
  const testUnavailableReason = noMatch
    ? selectedSourceName &&
      catalog.selectedSourceValue !== ALL_ACCOUNTS_SOURCE_VALUE
      ? currentSourceNoMatch
        ? t("favorites.noMatchSource", {
            id: activeFavorite?.id,
            source: selectedSourceName,
          })
        : t("favorites.noMatchHistory", { id: activeFavorite?.id })
      : t("favorites.noMatch", { id: activeFavorite?.id })
    : !hasQuotes
      ? t("favorites.noPricesYet")
      : !hasModelData
        ? t("favorites.noTestableSources")
        : t("favorites.testUnavailable")
  const showKeyHelp =
    hasQuotes && testUnavailable && !live && !!catalog.accounts.length
  const centerActions =
    !testItems.length && (!hasQuotes || showKeyHelp || needsSetup)
  const canCompare = isOnline && !!onRefreshModel
  const switchAll = testUnavailable &&
    live &&
    catalog.suggestAllAccounts &&
    catalog.selectedSourceValue !== ALL_ACCOUNTS_SOURCE_VALUE && (
      <NoticeActionButton
        onClick={() => {
          setShowSources(true)
          catalog.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
        }}
      >
        {t("favorites.switchAll")}
      </NoticeActionButton>
    )
  const testSummary = snapshot?.testSummary ?? t("favorites.noTest")

  useEffect(() => {
    if (selectedId && !favorites.some((favorite) => favorite.id === selectedId))
      setSelectedId(null)
  }, [favorites, selectedId, setSelectedId])

  const refreshButton = (empty = false) =>
    canCompare &&
    activeFavorite && (
      <FavoriteRefreshButton
        key={JSON.stringify([activeFavorite.id, catalog.selectedSourceValue])}
        primary={!testItems.length && !showKeyHelp}
        empty={empty}
        refreshing={isRefreshing}
        onRefresh={() => onRefreshModel(activeFavorite.id)}
        accountCount={catalog.refreshAccountCount ?? catalog.accounts.length}
      />
    )

  useEffect(() => {
    activeChoice.current?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    })
  }, [activeFavorite?.id, catalog.selectedSourceValue])

  /** Explicit catalog actions can start a source when no scope is selected. */
  function loadCatalogForBrowse() {
    if (!catalog.selectedSourceValue && catalog.canLoadAllAccounts)
      catalog.setSelectedSourceValue(ALL_ACCOUNTS_SOURCE_VALUE)
  }

  /** Actions depend on selected model and source, never on a separate fetch. */
  function nextActions(favorite: FavoriteModelIndexEntry) {
    const refresh = refreshButton(!hasQuotes && !noMatch)
    if (needsSetup)
      return (
        <>
          <Button size="sm" onClick={catalog.onOpenAccounts}>
            {t("account:title")}
          </Button>
          <Button size="sm" variant="outline" onClick={catalog.onOpenProfiles}>
            {t("apiCredentialProfiles:title")}
          </Button>
        </>
      )
    if (showKeyHelp)
      return (
        <>
          <Button size="sm" onClick={onOpenKeys}>
            {t("favorites.checkKeys")}
          </Button>
          {refresh}
        </>
      )
    return (
      <>
        {refresh}
        <Button
          size="sm"
          variant={refresh ? "outline" : "default"}
          onClick={() => {
            loadCatalogForBrowse()
            if (noMatch) onFindSimilar(favorite.id)
            else onBrowseCatalog()
          }}
        >
          {noMatch ? t("favorites.findSimilar") : t("favorites.browseModels")}
        </Button>
        {switchAll}
        {noMatch && (
          <>
            <CorrectFavoriteId
              id={favorite.id}
              isDuplicate={(id) =>
                favorites.some(
                  (item) =>
                    item.id !== favorite.id &&
                    modelIdentity(item.id) === modelIdentity(id),
                )
              }
              onSave={onCorrectId}
            />
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              onClick={() => onRemoveFavorite(favorite)}
            >
              {t("favorites.removeFromWorkbench")}
            </Button>
          </>
        )}
      </>
    )
  }

  return (
    <section
      className="mt-density-4 mb-density-6 min-w-0 wrap-anywhere"
      aria-label={t("favorites.title")}
    >
      {(favorites.length > 0 || !isOnline) && (
        <FavoriteCatalogBar
          catalog={catalog}
          isOnline={isOnline}
          isLoading={isLoading}
          isRefreshing={isRefreshing}
          hasModelData={hasModelData}
          onDismiss={showSources ? () => setShowSources(false) : undefined}
          onShowSources={
            !showSources && catalog.selectedSourceValue
              ? () => setShowSources(true)
              : undefined
          }
          onRetry={onRetryCatalog}
        />
      )}

      {hasStorageError && (
        <div
          className="mb-density-4 flex items-center gap-3 text-sm text-destructive"
          role="alert"
        >
          <span>{t("favorites.storageFailed")}</span>
          <Button size="sm" variant="outline" onClick={onRetryStorage}>
            {t("common:actions.retry")}
          </Button>
        </div>
      )}

      {favorites.length === 0 ? (
        <EmptyState
          icon={<Star className="h-10 w-10" />}
          title={t("favorites.emptyTitle")}
          actions={[
            {
              label: t("favorites.browseCatalog"),
              onClick: () => onBrowseCatalog(),
            },
            {
              label: t("favorites.manual"),
              onClick: onAdd,
              leftIcon: <Plus />,
              variant: "outline",
            },
          ]}
          description={t("favorites.emptyDescription")}
        />
      ) : (
        <div className="grid min-w-0 grid-cols-1 border-t lg:grid-cols-[minmax(14rem,1fr)_minmax(0,3fr)]">
          <nav
            aria-label={t("favorites.listLabel")}
            className="min-w-0 max-lg:border-b lg:border-e"
          >
            <Input
              type="search"
              aria-label={t("favorites.filter")}
              placeholder={t("favorites.filter")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              leftIcon={<Search className="size-4" />}
              className="rounded-none border-0 border-b bg-transparent py-2 shadow-none focus-visible:ring-inset dark:bg-transparent"
              containerClassName={
                favorites.length < NARROW_FILTER_THRESHOLD && !query
                  ? "max-lg:hidden"
                  : "lg:my-2 lg:me-3"
              }
            />
            <div className="flex scroll-px-2 gap-1 overflow-x-auto p-2 lg:max-h-[65vh] lg:flex-col lg:overflow-y-auto">
              {visible.map((favorite) => {
                const current = modelsFor(favorite)
                const rowSnapshot = snapshotsById.get(favorite.id)
                const row =
                  favorite === activeFavorite
                    ? offers
                    : getOffers(
                        showPrices ? current : [],
                        rowSnapshot,
                        catalogTimes,
                        !isOnline,
                      )
                const rowPrice =
                  live && current.length && !row.stale && row.lowest
                    ? formatAmount(row.lowest)
                    : formatPrice(t, row.lowest)
                const detail = favorite.vendor ?? favorite.type ?? favorite.id
                return (
                  <button
                    key={favorite.id}
                    ref={favorite === activeFavorite ? activeChoice : undefined}
                    type="button"
                    onClick={() => setSelectedId(favorite.id)}
                    aria-current={
                      activeFavorite?.id === favorite.id ? "true" : undefined
                    }
                    className="flex w-full shrink-0 flex-col justify-start gap-0.5 rounded-lg border border-transparent px-3 py-2.5 text-start hover:bg-surface-subtle focus-visible:-outline-offset-2 aria-[current=true]:border-primary-soft-border aria-[current=true]:bg-primary-soft aria-[current=true]:text-primary-soft-foreground max-lg:w-[min(13rem,43%)] max-lg:only:w-full"
                  >
                    <span
                      className="block w-full truncate text-sm font-medium"
                      title={favorite.name}
                    >
                      {favorite.name}
                    </span>
                    {detail !== favorite.name && (
                      <span className="block w-full truncate text-xs text-muted-foreground">
                        {detail}
                      </span>
                    )}
                    {rowPrice && (
                      <span className="text-xs wrap-anywhere text-muted-foreground tabular-nums">
                        {rowPrice}
                        {row.referenceMinimum && ` · ${t("referencePrice")}`}
                        {row.stale && (
                          <span className="block font-medium">
                            · {t("favorites.lastSavedMinimum")}
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </nav>
          {!activeFavorite && (
            <div className="flex min-w-0 flex-col items-center gap-4 py-10 text-center lg:ps-6">
              <p role="status" className="text-sm text-muted-foreground">
                {t("favorites.noMatching", { query: query.trim() })}
              </p>
              <div className="flex max-w-full min-w-0 flex-wrap justify-center gap-2">
                <Button
                  className="h-auto max-w-full wrap-anywhere whitespace-normal"
                  size="sm"
                  loading={adding}
                  onClick={async () => {
                    setAdding(true)
                    try {
                      await onFavoriteId(query.trim())
                    } finally {
                      setAdding(false)
                    }
                  }}
                >
                  {t("favorites.direct", { id: query.trim() })}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setQuery("")}
                >
                  {t("favorites.clearFilter")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    loadCatalogForBrowse()
                    onBrowseCatalog(query.trim())
                  }}
                >
                  {t("favorites.findInCatalog")}
                </Button>
              </div>
            </div>
          )}
          {activeFavorite && (
            <div className="min-w-0 py-4 lg:ps-6">
              <FavoriteModelHeader
                key={`header-${activeFavorite.id}`}
                resolvedVendor={targets[0]?.resolvedVendor}
                favorite={activeFavorite}
                onView={onView}
                onRename={onRename}
                canCompare={canCompare}
                onRemoveFavorite={onRemoveFavorite}
                showActions={showActions}
                reasonId={testUnavailable ? reasonId : undefined}
                testUnavailableReason={
                  testUnavailable ? testUnavailableReason : undefined
                }
                onShowSources={
                  isOnline && !needsSetup && !showSources
                    ? () => setShowSources(true)
                    : undefined
                }
                refreshButton={!centerActions && refreshButton()}
                onTest={
                  testItems.length ? () => onTestModel(testItems) : undefined
                }
              />
              {!centerActions && testUnavailable && (
                <InlineMessage className="mt-3" role="note">
                  <span id={reasonId}>{testUnavailableReason}</span> {switchAll}
                </InlineMessage>
              )}

              {(hasQuotes || snapshot?.testSummary) && (
                <div className="mt-4 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] items-start gap-x-6 gap-y-3 border-y py-4 text-xs sm:grid-cols-[minmax(0,1fr)_fit-content(25%)_fit-content(40%)]">
                  {hasQuotes && (
                    <>
                      <div className="min-w-0 max-sm:col-span-2">
                        <p className="text-muted-foreground">
                          {offers.stale
                            ? t("favorites.lastSavedMinimum")
                            : t("favorites.lowestPrice")}
                          {offers.referenceMinimum &&
                            ` · ${t("referencePrice")}`}
                        </p>
                        <p className="mt-1 font-semibold tabular-nums">
                          {offers.lowest ? (
                            <>
                              <span className="text-xl sm:text-2xl">
                                {formatAmount(offers.lowest)}
                              </span>{" "}
                              / {pricingQuoteUnitLabel(t, offers.lowest.unit)}
                            </>
                          ) : (
                            t("favorites.notComparable")
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">
                          {t("favorites.sourceCount")}
                        </p>
                        <p className="mt-1 font-semibold">{offers.count}</p>
                      </div>
                    </>
                  )}
                  <div className={hasQuotes ? undefined : "col-span-full"}>
                    <p className="text-muted-foreground">
                      {t("favorites.latestTest")}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 font-medium">
                      {snapshot?.testSummary && (
                        <span
                          aria-hidden
                          className="size-1.5 shrink-0 rounded-full bg-muted-foreground"
                        />
                      )}
                      {testSummary}
                    </p>
                    {snapshot?.testCapturedAt !== undefined && (
                      <p className="mt-0.5 text-muted-foreground tabular-nums">
                        {dateFormat.format(snapshot.testCapturedAt)}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div role="region" aria-label={t("favorites.offers")}>
                {centerActions && (
                  <div
                    key={activeFavorite.id}
                    className="mt-4 flex min-w-0 flex-col items-center gap-4 rounded-xl bg-surface-subtle px-4 py-8 text-center"
                  >
                    <div
                      role="note"
                      className="text-sm font-medium wrap-anywhere"
                    >
                      <span id={reasonId}>
                        {!isOnline
                          ? t("favorites.noSnapshot")
                          : needsSetup
                            ? t("noSourcesTitle")
                            : testUnavailableReason}
                      </span>
                      {isOnline &&
                        !needsSetup &&
                        noMatch &&
                        checkedAt !== undefined &&
                        !snapshot?.missingSourceIds?.length && (
                          <p className="mt-1 text-xs font-normal text-muted-foreground">
                            {t("favorites.checkedAt", {
                              date: dateFormat.format(checkedAt),
                            })}
                          </p>
                        )}
                    </div>
                    {isOnline && (
                      <div className="flex w-full flex-wrap items-center justify-center gap-2 max-sm:flex-col max-sm:[&>button]:w-full">
                        {nextActions(activeFavorite)}
                      </div>
                    )}
                  </div>
                )}
                {(hasQuotes ||
                  !!snapshot?.missingSourceIds?.length ||
                  snapshot?.refreshFailedAt !== undefined) && (
                  <FavoriteOfferDetails
                    offers={offers}
                    testItems={testItems}
                    accounts={accounts}
                    dateFormat={dateFormat}
                    isOnline={isOnline}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
