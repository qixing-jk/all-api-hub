import { Cpu, Info, LayoutGrid, SearchX } from "lucide-react"
import type { HTMLAttributes, ReactNode } from "react"
import {
  forwardRef,
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso"

import { Badge, EmptyState } from "~/components/ui"
import type {
  ModelManagementItemSource,
  ModelManagementSourceCapabilities,
} from "~/features/ModelList/catalog/modelManagementSources"
import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import type { ModelActionGroups } from "~/features/ModelList/groups/groupContext"
import {
  MODEL_LIST_GROUP_SELECTION_SCOPES,
  type ModelListGroupSelectionScope,
} from "~/features/ModelList/groups/groupSelectionScopes"
import ModelItem from "~/features/ModelList/presentation/ModelItem"
import {
  getModelItemKey,
  type CalculatedModelItem,
} from "~/features/ModelList/presentation/modelListItems"
import {
  createPriceComparisonDisplayGroups,
  getPriceComparisonGroupBillingLabel,
  MODEL_DISPLAY_ENTRY_KINDS,
  type ModelDisplayEntry,
} from "~/features/ModelList/presentation/priceComparisonDisplayGroups"
import type { PriceDisplay } from "~/features/ModelList/presentation/priceDisplay"
import { useModelListHeight } from "~/features/ModelList/presentation/useModelListHeight"
import { resolveKnownAccountExchangeRate } from "~/features/ModelList/pricing/accountExchangeRate"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { cn } from "~/lib/utils"
import { createDisplayAccountRequestContext } from "~/services/accounts/utils/apiServiceRequest"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import type { ApiVerificationHistorySummary } from "~/services/verification/verificationResultHistory"
import {
  createAccountModelVerificationHistoryTarget,
  createProfileModelVerificationHistoryTarget,
  serializeVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"
import { revealNavigationTarget } from "~/utils/dom/navigationTarget"

import { PricePreview } from "./PricePreview"
import { previewTimeZone, publishedOfferRules } from "./priceSchedule"

interface ModelDisplayProps {
  emptyState?: {
    hasSourceModels: boolean
    onReload: () => void
    onClearFilters: () => void
  }
  modelGroupOverrides?: Record<string, string>
  onModelGroupChange?: (itemKey: string, group: string | undefined) => void
  excludedGroupsByAccountId?: Record<string, string[]>
  selectedGroups?: readonly string[]
  onCatalogChanged?: () => Promise<void>
  models: CalculatedModelItem[]
  selectedAccountId?: string
  duplicateAccountNames?: ReadonlySet<string>
  filteredAccountIds?: readonly string[]
  verificationSummariesByKey: Record<string, ApiVerificationHistorySummary>
  onVerifyModel?: (
    source: ModelManagementItemSource,
    modelId: string,
    groups?: ModelActionGroups,
    supportedEndpointTypes?: string[],
  ) => void
  onVerifyCliSupport?: (
    source: ModelManagementItemSource,
    modelId: string,
    groups?: ModelActionGroups,
  ) => void
  onOpenModelKeyDialog?: (
    account: Extract<
      ModelManagementItemSource,
      { kind: typeof MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT }
    >["account"],
    modelId: string,
    groups?: ModelActionGroups,
  ) => void
  onModelClick?: (model: CalculatedModelItem) => void
  count?: number
  priceDisplay?: PriceDisplay
  showEndpointTypes: boolean
  showPriceComparisonGroups?: boolean
  handleGroupClick: (group: string) => void
  groupSelectionScope?: ModelListGroupSelectionScope
  isGroupSelectionInteractive?: boolean
  displayCapabilities?: ModelManagementSourceCapabilities
  onFilterAccount?: (accountId: string) => void
  onResetFilters?: () => void
  onShowUnavailableModels?: () => void
  hasHiddenUnavailableModels?: boolean
  isEmptyCatalog?: boolean
  onRefreshModels?: () => void
}

const ModelRowsList = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function ModelRowsList({ children, className, ...props }, ref) {
  return (
    <div
      ref={ref}
      className={cn("min-w-0 overflow-x-hidden", className)}
      {...props}
    >
      {children}
    </div>
  )
})

const ModelRowsItem = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function ModelRowsItem({ children, className, ...props }, ref) {
  return (
    <div ref={ref} className={cn("min-w-0 pb-density-3", className)} {...props}>
      {children}
    </div>
  )
})

const modelRowsComponents = { Item: ModelRowsItem, List: ModelRowsList }

/** Keeps virtual row identity stable across pricing and measured-height updates. */
function getDisplayEntryKey(_: number, entry: ModelDisplayEntry) {
  return entry.kind === MODEL_DISPLAY_ENTRY_KINDS.MODEL
    ? getModelItemKey(entry.item)
    : entry.group.key
}

/**
 * Virtualized list displaying model cards with pricing and availability data.
 * @param props Component props describing the rendered model list.
 * @returns Virtualized model list or empty state when no matches.
 */
export function ModelDisplay(props: ModelDisplayProps) {
  // Account queries publish progressively. Let requests and interactions
  // interrupt a large comparison group's render while its previous rows stay
  // usable. Defer the complete props so rows and their handlers stay in sync.
  const deferredProps = useDeferredValue(props)
  return <ModelDisplayContent {...deferredProps} />
}

const ModelDisplayContent = memo(function ModelDisplayContent(
  props: ModelDisplayProps,
) {
  const {
    models,
    emptyState,
    selectedAccountId,
    duplicateAccountNames,
    filteredAccountIds,
    modelGroupOverrides,
    excludedGroupsByAccountId,
    selectedGroups,
    onModelGroupChange,
    onCatalogChanged,
    verificationSummariesByKey,
    onVerifyModel,
    onVerifyCliSupport,
    onOpenModelKeyDialog,
    priceDisplay,
    showEndpointTypes,
    showPriceComparisonGroups = false,
    handleGroupClick,
    groupSelectionScope = MODEL_LIST_GROUP_SELECTION_SCOPES.SINGLE_SOURCE,
    isGroupSelectionInteractive = true,
    displayCapabilities,
    onFilterAccount,
    onResetFilters,
    onShowUnavailableModels,
    hasHiddenUnavailableModels = false,
    isEmptyCatalog = false,
    onRefreshModels,
  } = props
  const { t } = useTranslation("modelList")
  const modelKeys = useMemo(() => models.map(getModelItemKey), [models])
  const displayEntries = useMemo<ModelDisplayEntry[]>(
    () =>
      showPriceComparisonGroups
        ? createPriceComparisonDisplayGroups(models).map((group) => ({
            kind: MODEL_DISPLAY_ENTRY_KINDS.PRICE_COMPARISON_GROUP,
            group,
          }))
        : models.map((item) => ({
            kind: MODEL_DISPLAY_ENTRY_KINDS.MODEL,
            item,
          })),
    [models, showPriceComparisonGroups],
  )
  const [expandedModelKeys, setExpandedModelKeys] = useState<string[]>([])
  const { listHeight, handleListHeightChanged } = useModelListHeight()
  const listRef = useRef<VirtuosoHandle>(null)
  const pendingGroupChange = useRef<{
    key: string
    previousModels: CalculatedModelItem[]
  } | null>(null)
  const clearGroupHighlight = useRef<(() => void) | undefined>(undefined)

  useEffect(() => () => clearGroupHighlight.current?.(), [])

  useEffect(() => {
    const pending = pendingGroupChange.current
    if (!pending || pending.previousModels === models) return
    const index = displayEntries.findIndex((entry) =>
      entry.kind === MODEL_DISPLAY_ENTRY_KINDS.MODEL
        ? getModelItemKey(entry.item) === pending.key
        : [
            ...entry.group.comparableItems,
            ...entry.group.notComparedItems,
          ].some((item) => getModelItemKey(item) === pending.key),
    )
    if (index < 0) {
      pendingGroupChange.current = null
      return
    }
    // An offscreen row must mount before its ref can reveal and highlight it.
    listRef.current?.scrollIntoView({ index, behavior: "auto" })
  }, [displayEntries, models])

  useEffect(() => {
    const activeModelKeys = new Set(modelKeys)

    setExpandedModelKeys((currentKeys) => {
      const nextKeys = currentKeys.filter((key) => activeModelKeys.has(key))
      return nextKeys.length === currentKeys.length ? currentKeys : nextKeys
    })
  }, [modelKeys])

  const expandedModelKeySet = useMemo(
    () => new Set(expandedModelKeys),
    [expandedModelKeys],
  )
  const listContainerHeight = listHeight > 0 ? listHeight : "70vh"

  const toggleModelExpand = useCallback((itemKey: string) => {
    setExpandedModelKeys((currentKeys) =>
      currentKeys.includes(itemKey)
        ? currentKeys.filter((key) => key !== itemKey)
        : [...currentKeys, itemKey],
    )
  }, [])

  const renderDisplayEntry = useMemo(() => {
    const renderModelItem = (
      item: CalculatedModelItem,
      isComparisonOffer = false,
      isCurrentEntry = true,
    ) => {
      const itemKey = getModelItemKey(item)
      const sourceForModel = item.source
      const accountForModel =
        sourceForModel.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
          ? sourceForModel.account
          : undefined
      const exchangeRate = resolveKnownAccountExchangeRate(
        accountForModel,
        item.model.price_metadata,
      )
      const modelId = item.model.model_name
      const updateGroup =
        accountForModel && item.model.providerGroup
          ? getSiteTypeCapabilities(accountForModel.siteType).account
              ?.modelPricing?.updateGroup
          : undefined
      const historyTarget =
        sourceForModel.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
          ? createProfileModelVerificationHistoryTarget(
              sourceForModel.profile.id,
              modelId,
            )
          : createAccountModelVerificationHistoryTarget(
              sourceForModel.account.id,
              modelId,
            )
      // History is account/model scoped and cannot establish a group's result.
      const verificationSummary =
        historyTarget && item.comparisonGroup === undefined
          ? (verificationSummariesByKey[
              serializeVerificationHistoryTarget(historyTarget)
            ] ?? null)
          : null

      return (
        <div
          data-model-row-key={itemKey}
          className="rounded-lg transition-colors duration-700 data-[group-change-highlight]:bg-primary-soft data-[group-change-highlight]:ring-2 data-[group-change-highlight]:ring-theme-500 data-[group-change-highlight]:ring-inset motion-reduce:transition-none"
          ref={(element) => {
            const pending = pendingGroupChange.current
            if (
              !element ||
              !isCurrentEntry ||
              pending?.key !== itemKey ||
              pending.previousModels === models
            )
              return
            pendingGroupChange.current = null
            clearGroupHighlight.current?.()
            clearGroupHighlight.current = revealNavigationTarget(element, {
              block: "nearest",
              inline: "nearest",
              behavior: "smooth",
              highlight: {
                onChange: (active) => {
                  element.toggleAttribute("data-group-change-highlight", active)
                },
              },
            })
          }}
        >
          <ModelItem
            selectedModelGroup={modelGroupOverrides?.[itemKey]}
            comparisonGroup={item.comparisonGroup}
            excludedAccountGroups={
              selectedGroups?.length
                ? item.groupContext.usableGroups.filter(
                    (group) => !selectedGroups.includes(group),
                  )
                : accountForModel
                  ? excludedGroupsByAccountId?.[accountForModel.id]
                  : undefined
            }
            onModelGroupChange={
              accountForModel && onModelGroupChange
                ? (group) => {
                    clearGroupHighlight.current?.()
                    pendingGroupChange.current = {
                      key: itemKey,
                      previousModels: models,
                    }
                    onModelGroupChange?.(itemKey, group)
                  }
                : undefined
            }
            onSaveProviderGroup={
              accountForModel && updateGroup
                ? async (group) => {
                    await updateGroup(
                      createDisplayAccountRequestContext(accountForModel)
                        .request,
                      modelId,
                      group,
                    )
                    await onCatalogChanged?.()
                  }
                : undefined
            }
            model={item.model}
            resolvedVendor={item.resolvedVendor}
            modelMetadata={item.modelMetadata}
            calculatedPrice={item.calculatedPrice}
            exchangeRate={exchangeRate}
            priceDisplay={priceDisplay}
            showEndpointTypes={showEndpointTypes}
            groupRatios={item.groupRatios}
            groupContext={item.groupContext}
            activeGroupContext={item.activeGroupContext}
            effectiveGroup={item.effectiveGroup}
            effectiveOffer={item.effectiveOffer}
            readOfferPrices={item.readOfferPrices}
            offerGroupCandidates={item.offerGroupCandidates}
            referenceOfferIds={item.referenceOfferIds}
            onGroupClick={handleGroupClick}
            isLowestPrice={item.isLowestPrice}
            isComparisonOffer={isComparisonOffer}
            showsOptimalGroup={item.hasUniquelyOptimalGroup}
            groupSelectionScope={groupSelectionScope}
            isGroupSelectionInteractive={isGroupSelectionInteractive}
            source={sourceForModel}
            showSourceHost={
              accountForModel &&
              duplicateAccountNames?.has(accountForModel.name)
            }
            isAccountFilterActive={
              accountForModel &&
              filteredAccountIds?.includes(accountForModel.id)
            }
            isSelectedAccountRow={
              selectedAccountId !== undefined &&
              accountForModel?.id === selectedAccountId
            }
            sourceIdentity={item.sourceIdentity}
            isProviderCatalogFallback={item.isProviderCatalogFallback}
            displayCapabilities={displayCapabilities}
            verificationSummary={verificationSummary}
            onFilterAccount={onFilterAccount}
            onVerifyModel={onVerifyModel}
            onVerifyCliSupport={onVerifyCliSupport}
            onOpenModelKeyDialog={onOpenModelKeyDialog}
            isExpanded={expandedModelKeySet.has(itemKey)}
            onToggleExpand={() => {
              toggleModelExpand(itemKey)
            }}
          />
        </div>
      )
    }

    return (index: number, entry: ModelDisplayEntry) => {
      // Virtuoso can call the new renderer with its previous data before
      // reconciling the reordered rows. Only the new position may reveal.
      const isCurrentEntry = displayEntries[index] === entry
      if (entry.kind === MODEL_DISPLAY_ENTRY_KINDS.MODEL) {
        return renderModelItem(entry.item, false, isCurrentEntry)
      }

      const { group } = entry
      const headingId = `model-price-comparison-group-${index}`
      const billingModeId = `${headingId}-billing-mode`

      return (
        <section
          aria-labelledby={`${headingId} ${billingModeId}`}
          className="overflow-hidden rounded-lg border border-border bg-card shadow-sm"
        >
          <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-density-2 border-b border-border bg-surface-subtle/80 px-3 py-density-2-5 sm:px-4 dark:bg-background/45">
            <div className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-density-2 lg:w-auto lg:flex-1">
              <h2
                id={headingId}
                className={cn(
                  "max-w-full min-w-0 font-mono text-sm font-semibold break-all text-foreground",
                )}
              >
                {group.modelName}
              </h2>
              <Badge variant="secondary" size="sm" className="shrink-0">
                <span id={billingModeId}>
                  {getPriceComparisonGroupBillingLabel(t, group)}
                </span>
              </Badge>
            </div>
            <div className="flex w-full flex-wrap items-center gap-x-1.5 gap-y-density-1-5 text-xs lg:w-auto lg:shrink-0 lg:justify-end">
              <span className="rounded-full border border-border bg-card/80 px-2.5 py-density-1 text-muted-foreground dark:bg-card dark:text-secondary-foreground">
                {t("priceComparison.results.comparable")}:{" "}
                <strong className="font-semibold text-success-text">
                  {group.comparableItems.length}
                </strong>
              </span>
              {group.notComparedItems.length > 0 && (
                <span className="rounded-full border border-border bg-card/80 px-2.5 py-density-1 text-muted-foreground dark:bg-card dark:text-secondary-foreground">
                  {t("priceComparison.results.notCompared")}:{" "}
                  <strong className="font-semibold text-foreground">
                    {group.notComparedItems.length}
                  </strong>
                </span>
              )}
            </div>
          </header>

          {group.comparableItems.length > 0 && (
            <ul
              aria-label={t("priceComparison.results.comparable")}
              className="divide-y divide-border/80 dark:divide-border"
            >
              {group.comparableItems.map((item) => (
                <li key={getModelItemKey(item)}>
                  {renderModelItem(item, true, isCurrentEntry)}
                </li>
              ))}
            </ul>
          )}

          {group.notComparedItems.length > 0 && (
            <div
              className={cn(
                "bg-surface-subtle/55 dark:bg-foreground/[0.018]",
                group.comparableItems.length > 0 &&
                  "border-t border-dashed border-border-strong dark:border-border",
              )}
            >
              <div
                role="note"
                className="flex min-w-0 gap-x-2 gap-y-density-2 border-b border-border/80 px-3 py-density-2-5 sm:px-4 dark:border-border"
              >
                <Info
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">
                    {t("priceComparison.results.notCompared")}
                  </p>
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    {group.hasPublishedUnitPrices
                      ? t("priceComparison.results.publishedUnitPricesHint")
                      : t("priceComparison.results.notComparedHint")}
                  </p>
                </div>
              </div>
              <ul
                aria-label={t("priceComparison.results.notCompared")}
                className="divide-y divide-border/80 dark:divide-border"
              >
                {group.notComparedItems.map((item) => (
                  <li key={getModelItemKey(item)}>
                    {renderModelItem(item, true, isCurrentEntry)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )
    }
  }, [
    models,
    selectedAccountId,
    duplicateAccountNames,
    filteredAccountIds,
    modelGroupOverrides,
    excludedGroupsByAccountId,
    selectedGroups,
    onModelGroupChange,
    onCatalogChanged,
    verificationSummariesByKey,
    onVerifyModel,
    onVerifyCliSupport,
    onOpenModelKeyDialog,
    priceDisplay,
    showEndpointTypes,
    handleGroupClick,
    groupSelectionScope,
    isGroupSelectionInteractive,
    displayCapabilities,
    onFilterAccount,
    expandedModelKeySet,
    toggleModelExpand,
    displayEntries,
    t,
  ])

  if (models.length === 0) {
    // Retain the selected instant while hiding controls and suspending live ticks.
    const withoutPrices = (content: ReactNode) => (
      <PricePreview>{content}</PricePreview>
    )
    if (emptyState) {
      const { hasSourceModels, onClearFilters, onReload } = emptyState
      return withoutPrices(
        <EmptyState
          className={
            hasSourceModels ? "py-density-4" : "py-density-8 sm:py-density-12"
          }
          icon={
            hasSourceModels ? (
              <SearchX className="h-12 w-12 dark:text-muted-foreground" />
            ) : (
              <LayoutGrid className="h-12 w-12 dark:text-muted-foreground" />
            )
          }
          title={
            hasSourceModels ? t("noMatchingModels") : t("emptySource.title")
          }
          description={
            hasSourceModels
              ? t("emptySource.noMatchingDescription")
              : t("emptySource.description")
          }
          action={{
            label: hasSourceModels
              ? t("emptySource.clearFilters")
              : t("emptySource.reload"),
            onClick: hasSourceModels ? onClearFilters : onReload,
            variant: "outline",
            className: "w-full sm:w-auto",
          }}
        />,
      )
    }
    const hasUnavailableModels =
      hasHiddenUnavailableModels && !!onShowUnavailableModels
    const emptyTitle = isEmptyCatalog
      ? t("emptyCatalogTitle")
      : hasUnavailableModels
        ? t("noAvailableModelsTitle")
        : t("noMatchingModels")
    const emptyDescription = isEmptyCatalog
      ? t("emptyCatalogDescription")
      : hasUnavailableModels
        ? t("noAvailableModelsDescription")
        : t("noMatchingModelsDescription")
    return withoutPrices(
      <EmptyState
        icon={<Cpu className="h-12 w-12" />}
        title={emptyTitle}
        description={emptyDescription}
        actions={[
          ...(isEmptyCatalog && onRefreshModels
            ? [{ label: t("refreshCatalog"), onClick: onRefreshModels }]
            : []),
          ...(hasHiddenUnavailableModels && onShowUnavailableModels
            ? [
                {
                  label: t("showUnavailableModels"),
                  variant: "secondary" as const,
                  onClick: onShowUnavailableModels,
                },
              ]
            : []),
          ...(!isEmptyCatalog && onResetFilters
            ? [{ label: t("resetFilters"), onClick: onResetFilters }]
            : []),
        ]}
      />,
    )
  }

  const timeZone = previewTimeZone(
    models.flatMap(({ model, calculatedPrice, offerPricingPlans }) => [
      ...publishedOfferRules(model),
      ...(calculatedPrice.publishedPricing?.schedule ??
        calculatedPrice.quote?.publishedSchedule ??
        []),
      ...(offerPricingPlans?.flatMap((plan) => plan.rules) ?? []),
    ]),
  )
  return (
    <PricePreview timeZone={timeZone} sticky>
      <div
        data-testid={MODEL_LIST_TEST_IDS.modelDisplay}
        className="max-h-[70vh] overflow-hidden"
        style={{ height: listContainerHeight }}
      >
        <Virtuoso
          ref={listRef}
          className="h-full"
          data={displayEntries}
          computeItemKey={getDisplayEntryKey}
          components={modelRowsComponents}
          totalListHeightChanged={handleListHeightChanged}
          style={{ height: "100%" }}
          itemContent={renderDisplayEntry}
        />
      </div>
    </PricePreview>
  )
})
