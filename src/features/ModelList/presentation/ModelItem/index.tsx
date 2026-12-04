import { isEqual } from "lodash-es"
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"

import { Badge, Card, CardContent } from "~/components/ui"
import type {
  ModelManagementItemSource,
  ModelManagementSourceCapabilities,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  MODEL_LIST_GROUP_SEMANTICS,
  MODEL_MANAGEMENT_SOURCE_KINDS,
} from "~/features/ModelList/catalog/modelManagementSources"
import { ModelSourceUrlActions } from "~/features/ModelList/catalog/ModelSourceUrlActions"
import { formatModelListSourceLabel } from "~/features/ModelList/catalog/sourceLabels"
import { AccountModelGroupSelect } from "~/features/ModelList/groups/AccountModelGroupSelect"
import {
  type ActiveModelGroupContext,
  type ModelActionGroups,
  type ModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
import {
  formatGroupLabelFromRatios,
  optimalGroupTitle,
} from "~/features/ModelList/groups/groupLabels"
import {
  MODEL_LIST_GROUP_SELECTION_SCOPES,
  type ModelListGroupSelectionScope,
} from "~/features/ModelList/groups/groupSelectionScopes"
import { ModelAvailabilityNotice } from "~/features/ModelList/presentation/ModelItem/ModelAvailabilityNotice"
import { ModelCapabilityPopover } from "~/features/ModelList/presentation/ModelItem/ModelCapabilityBadges"
import {
  ModelGroupQuotes,
  QUOTE_PARTS,
} from "~/features/ModelList/presentation/ModelItem/ModelGroupQuotes"
import { ModelItemDescription } from "~/features/ModelList/presentation/ModelItem/ModelItemDescription"
import { ModelItemDetails } from "~/features/ModelList/presentation/ModelItem/ModelItemDetails"
import { ModelItemDisclosure } from "~/features/ModelList/presentation/ModelItem/ModelItemDisclosure"
import { ModelItemHeader } from "~/features/ModelList/presentation/ModelItem/ModelItemHeader"
import { ModelItemPricing } from "~/features/ModelList/presentation/ModelItem/ModelItemPricing"
import {
  ModelPresentationDetails,
  ModelPresentationSummary,
} from "~/features/ModelList/presentation/ModelItem/ModelPresentationFacts"
import { ModelPricingSchedule } from "~/features/ModelList/presentation/ModelItem/ModelPricingSchedule"
import { ProviderGroupSelector } from "~/features/ModelList/presentation/ModelItem/ProviderGroupSelector"
import type {
  ModelOfferPrice,
  ReadModelOfferPrices,
} from "~/features/ModelList/presentation/modelListItems"
import type { PriceDisplay } from "~/features/ModelList/presentation/priceDisplay"
import toast from "~/lib/notify"
import { cn } from "~/lib/utils"
import type { ModelListSourceIdentity } from "~/services/modelCatalog/sourceIdentity"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import type { ModelPricing } from "~/services/modelList/pricingModel"
import { MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE } from "~/services/modelPricing/pricingConstants"
import { hasNativeRequestPrice } from "~/services/models/modelDisplayFacts"
import type {
  ModelMetadata,
  ResolvedModelVendor,
} from "~/services/models/modelMetadata/types"
import type { CalculatedPrice } from "~/services/models/utils/modelPricing"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { ApiVerificationHistorySummary } from "~/services/verification/verificationResultHistory"
import { isProdBuild } from "~/utils/core/environment"
import { createLogger } from "~/utils/core/logger"
import { tryParseUrl } from "~/utils/core/urlParsing"

import { ModelExternalLink } from "../ModelCardActions"
import { projectModelCard } from "../modelCardProjection"
import { usePricePreview } from "../PricePreview"
import { ModelPublishedPricing } from "./ModelPublishedPricing"

const logger = createLogger("ModelItem")
const disclosureAnalyticsAction = {
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
  actionId: PRODUCT_ANALYTICS_ACTION_IDS.ToggleModelDetails,
  surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListRowActions,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
}

interface ModelItemProps {
  publishedGroupSelection?: string[]
  selectedModelGroup?: string
  comparisonGroup?: string
  excludedAccountGroups?: string[]
  onModelGroupChange?: (group: string | undefined) => void
  model: ModelPricing
  onSaveProviderGroup?: (group: string) => Promise<void>
  resolvedVendor: ResolvedModelVendor
  modelMetadata?: ModelMetadata
  calculatedPrice: CalculatedPrice
  exchangeRate?: number
  priceDisplay?: PriceDisplay
  showEndpointTypes: boolean
  groupRatios: Record<string, number>
  groupContext: ModelGroupContext
  activeGroupContext: ActiveModelGroupContext
  effectiveGroup?: string
  effectiveOffer?: ModelOfferPrice["offer"]
  readOfferPrices?: ReadModelOfferPrices
  offerGroupCandidates?: string[]
  referenceOfferIds?: string[]
  onGroupClick?: (group: string) => void
  showsOptimalGroup?: boolean
  groupSelectionScope?: ModelListGroupSelectionScope
  isGroupSelectionInteractive?: boolean
  source: ModelManagementItemSource
  isSelectedAccountRow?: boolean
  showSourceHost?: boolean
  isAccountFilterActive?: boolean
  sourceIdentity?: ModelListSourceIdentity
  isProviderCatalogFallback?: boolean
  displayCapabilities?: ModelManagementSourceCapabilities
  isLowestPrice?: boolean
  isComparisonOffer?: boolean
  verificationSummary?: ApiVerificationHistorySummary | null
  onFilterAccount?: (accountId: string) => void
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
  referenceExpansion?: { expanded: boolean; onExpand: () => void }
  isExpanded?: boolean
  onToggleExpand?: () => void
}

/**
 * Renders a single model row with pricing, availability, and expandable details.
 */
export default function ModelItem(props: ModelItemProps) {
  const committedProps = useRef(props)
  useLayoutEffect(() => {
    committedProps.current = props
  }, [props])
  // Catalog projections recreate equal row data and callbacks as other accounts
  // load. Keep action delegates stable, but read their latest committed target.
  // The memoized content still compares every data prop and action's presence.
  const actions = useMemo<
    Required<
      Pick<
        ModelItemProps,
        | "onModelGroupChange"
        | "onSaveProviderGroup"
        | "onGroupClick"
        | "onFilterAccount"
        | "onVerifyModel"
        | "onVerifyCliSupport"
        | "onOpenModelKeyDialog"
        | "onToggleExpand"
      >
    >
  >(
    () => ({
      onModelGroupChange: (...args) =>
        committedProps.current.onModelGroupChange?.(...args),
      onSaveProviderGroup: async (group) => {
        await committedProps.current.onSaveProviderGroup?.(group)
      },
      onGroupClick: (...args) => committedProps.current.onGroupClick?.(...args),
      onFilterAccount: (...args) =>
        committedProps.current.onFilterAccount?.(...args),
      onVerifyModel: (...args) =>
        committedProps.current.onVerifyModel?.(...args),
      onVerifyCliSupport: (...args) =>
        committedProps.current.onVerifyCliSupport?.(...args),
      onOpenModelKeyDialog: (...args) =>
        committedProps.current.onOpenModelKeyDialog?.(...args),
      onToggleExpand: () => committedProps.current.onToggleExpand?.(),
    }),
    [],
  )

  return (
    <ModelItemContent
      {...props}
      onModelGroupChange={
        props.onModelGroupChange && actions.onModelGroupChange
      }
      onSaveProviderGroup={
        props.onSaveProviderGroup && actions.onSaveProviderGroup
      }
      onGroupClick={props.onGroupClick && actions.onGroupClick}
      onFilterAccount={props.onFilterAccount && actions.onFilterAccount}
      onVerifyModel={props.onVerifyModel && actions.onVerifyModel}
      onVerifyCliSupport={
        props.onVerifyCliSupport && actions.onVerifyCliSupport
      }
      onOpenModelKeyDialog={
        props.onOpenModelKeyDialog && actions.onOpenModelKeyDialog
      }
      onToggleExpand={props.onToggleExpand && actions.onToggleExpand}
    />
  )
}

const ModelItemContent = memo(function ModelItemContent(props: ModelItemProps) {
  const clock = usePricePreview()
  const {
    current,
    providerGroup,
    selection,
    summary,
    verification,
    quotes,
    reference,
    sections,
    access: {
      groupPriceNotice,
      availabilityUnknown,
      candidateOnly,
      showGroupDetails,
      hasKnownNoUsableGroup,
      isAvailableForUser,
    },
  } = projectModelCard(props, {
    previewAt: clock?.at,
    previewing: clock?.preview,
    showEndpointTypes: props.showEndpointTypes,
    displayCapabilities: props.displayCapabilities,
    isSelectedAccountRow: props.isSelectedAccountRow,
    selectedModelGroup: props.selectedModelGroup,
    excludedAccountGroups: props.excludedAccountGroups,
    canSelect: !!props.onModelGroupChange,
    canFilterGroup:
      !!props.onGroupClick && props.isGroupSelectionInteractive !== false,
    canSaveProviderGroup: !!props.onSaveProviderGroup,
  })
  const { routeCount, showQuoteRows, hasDetails, canExpand } = sections
  const { model, calculatedPrice, effectiveGroup, effectiveOffer } = current
  const {
    currentGroup: currentQuoteGroup,
    hasRouteOffer,
    selectorGroup,
    canSelect,
    canReset,
    fixed,
  } = selection
  const {
    onSaveProviderGroup,
    resolvedVendor,
    modelMetadata,
    exchangeRate,
    priceDisplay,
    groupRatios: accountRatios,
    groupContext,
    onGroupClick,
    showsOptimalGroup = false,
    groupSelectionScope = MODEL_LIST_GROUP_SELECTION_SCOPES.SINGLE_SOURCE,
    isGroupSelectionInteractive = true,
    source,
    sourceIdentity,
    isSelectedAccountRow = false,
    showSourceHost = false,
    isAccountFilterActive = false,
    isProviderCatalogFallback = false,
    isLowestPrice = false,
    isComparisonOffer = false,
    verificationSummary,
    onFilterAccount,
    onVerifyModel,
    onVerifyCliSupport,
    onOpenModelKeyDialog,
    isExpanded: controlledIsExpanded,
    onToggleExpand,
  } = props
  const { t } = useTranslation("modelList")
  const [uncontrolledIsExpanded, setUncontrolledIsExpanded] = useState(false)
  const isExpansionControlled =
    controlledIsExpanded !== undefined && onToggleExpand !== undefined
  const hasExpansionPropMismatch =
    (controlledIsExpanded !== undefined) !== (onToggleExpand !== undefined)
  const isExpanded = isExpansionControlled
    ? controlledIsExpanded
    : uncontrolledIsExpanded
  useEffect(() => {
    if (!hasExpansionPropMismatch || isProdBuild()) {
      return
    }

    logger.warn(
      "ModelItem expects isExpanded and onToggleExpand to be provided together. Falling back to uncontrolled expansion state.",
      {
        controlledIsExpandedProvided: controlledIsExpanded !== undefined,
        onToggleExpandProvided: onToggleExpand !== undefined,
      },
    )
  }, [controlledIsExpanded, hasExpansionPropMismatch, onToggleExpand])

  const handleToggleExpand = () => {
    if (isExpansionControlled) {
      onToggleExpand()
      return
    }

    setUncontrolledIsExpanded((current) => !current)
  }

  const handleCopyModelName = async () => {
    try {
      await navigator.clipboard.writeText(model.model_name)
      toast.success(t("messages.modelNameCopied"))
    } catch {
      toast.error(t("common:feedback.copyFailed"))
    }
  }

  const isProviderCatalogSource =
    sourceIdentity?.kind === MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG

  const catalogUrl = isProviderCatalogSource
    ? tryParseUrl(sourceIdentity.catalogUrl)
    : null
  const publicCatalogUrl =
    catalogUrl?.protocol === "https:" || catalogUrl?.protocol === "http:"
      ? catalogUrl.href
      : undefined

  const sourceLabel = formatModelListSourceLabel(
    source,
    {
      formatProfileLabel: ({ name, host }) =>
        t("sourceLabels.profileBadge", { name, host }),
      formatProviderCatalogLabel: ({ providerName }) =>
        publicCatalogUrl
          ? t("sourceLabels.publicCatalogBadge", { provider: providerName })
          : t("sourceLabels.providerCatalogBadge", { provider: providerName }),
      formatPersonalizedCatalogLabel: ({ accountName }) =>
        t("sourceLabels.personalizedCatalogBadge", { account: accountName }),
    },
    sourceIdentity,
  )
  const handleFilterAccount =
    !isProviderCatalogSource &&
    source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
    onFilterAccount
      ? () => onFilterAccount(source.account.id)
      : undefined

  const effectiveCapabilities = source.capabilities
  const hasAccountActions =
    source.groupSemantics !== MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG ||
    (isProviderCatalogSource && sourceIdentity.hasSelectedAccount === true)
  // Switchable routes place fallback guidance beside the route list.
  // Single routes keep it in the header.
  const usesRouteQuoteLayout =
    effectiveOffer?.scope.kind === OFFER_SCOPE.ROUTE && !!quotes
  const routePrice =
    usesRouteQuoteLayout &&
    (summary.amount !== null || summary.rates.length > 0)
      ? summary
      : undefined
  const hasRouteSwitches =
    usesRouteQuoteLayout && canSelect && quotes.groups.length > 1
  const hasGroupChips =
    !!quotes && canSelect && !hasRouteOffer && quotes.groups.length > 1
  const optimalLabel =
    hasGroupChips &&
    showsOptimalGroup &&
    !candidateOnly &&
    effectiveGroup &&
    quotes.groups.includes(effectiveGroup)
      ? formatGroupLabelFromRatios(
          effectiveGroup,
          accountRatios,
          model.groupDisplayNames,
        )
      : undefined
  const groupQuoteProps = quotes
    ? {
        ...quotes,
        currentGroup: currentQuoteGroup,
        currentOffer: effectiveOffer,
        currentPrice: routePrice,
        preview: sections.preview,
        onSelect: canSelect ? props.onModelGroupChange : undefined,
        onReset: canReset
          ? () => props.onModelGroupChange?.(undefined)
          : undefined,
        priceDisplay,
        exchangeRate,
        showQuickSwitch: true,
        hasRouteOffer,
        optimalGroup: optimalLabel
          ? {
              label: t("optimalGroup", { group: optimalLabel }),
              title: optimalGroupTitle(
                t,
                optimalLabel,
                groupSelectionScope ===
                  MODEL_LIST_GROUP_SELECTION_SCOPES.ALL_ACCOUNTS,
                isLowestPrice,
              ),
            }
          : undefined,
        candidateOnly,
        isStartingTier: calculatedPrice.isStartingTier,
        isLowestPrice,
      }
    : undefined
  const detailSourceUrl = isExpanded
    ? (sections.modelDetails?.quote?.source.url ??
      (sections.modelDetails?.showPricingDetails
        ? calculatedPrice.publishedPricing?.source.url
        : undefined))
    : undefined
  const referenceQuoteContent = reference && (
    <ModelGroupQuotes
      {...reference}
      {...props.referenceExpansion}
      pricingSourceUrl={
        detailSourceUrl === model.price_metadata?.source_url
          ? undefined
          : model.price_metadata?.source_url
      }
      priceDisplay={priceDisplay}
      exchangeRate={exchangeRate}
    />
  )
  const groupRatios =
    effectiveGroup && current.includedMultiplier !== undefined
      ? { ...accountRatios, [effectiveGroup]: current.includedMultiplier }
      : accountRatios
  const usableGroupLabels = selection.labelGroups.map((group) =>
    formatGroupLabelFromRatios(group, groupRatios, model.groupDisplayNames),
  )
  const [primaryUsableGroupLabel] = usableGroupLabels
  const [switchableGroup] = groupContext.usableGroups
  const groupTitle = candidateOnly
    ? t("candidateGroups")
    : t("currentUsableGroups")
  const groupDetails =
    showGroupDetails && usableGroupLabels.length
      ? `${groupTitle}: ${usableGroupLabels.join(", ")}`
      : undefined
  const publishedRate = model.presentation?.publishedRate
  const publishedGroup = publishedRate?.groupId
    ? formatGroupLabelFromRatios(
        publishedRate.groupId,
        groupRatios,
        model.groupDisplayNames,
      )
    : undefined
  const groupSummary = publishedGroup
    ? {
        label: publishedGroup,
        title: `${t("displayFacts.pricingGroup")}: ${publishedGroup}`,
      }
    : !isSelectedAccountRow &&
        !routeCount &&
        !sections.bound &&
        groupDetails &&
        primaryUsableGroupLabel
      ? {
          label: primaryUsableGroupLabel,
          ...(usableGroupLabels.length > 1
            ? { overflowCount: usableGroupLabels.length - 1 }
            : {}),
          title: groupDetails,
        }
      : undefined

  const compactSourceLabel = showSourceHost
    ? sourceLabel.label
    : sourceLabel.accountLabel || sourceLabel.label

  const showGroupControl = canSelect && groupContext.usableGroups.length > 0
  const isScopePair = Boolean(
    showGroupControl && compactSourceLabel && !isProviderCatalogSource,
  )
  const groupControl = showGroupControl && (
    <AccountModelGroupSelect
      segmented={isScopePair}
      selectedGroup={selectorGroup}
      groups={groupContext.usableGroups}
      excludedGroups={props.excludedAccountGroups ?? []}
      groupRatios={groupRatios}
      displayNames={model.groupDisplayNames}
      selectionKind={hasRouteOffer ? OFFER_SCOPE.ROUTE : OFFER_SCOPE.GROUP}
      onChange={(selection) =>
        props.onModelGroupChange?.(
          selection.kind === OFFER_SCOPE.ROUTE
            ? selection.route
            : selection.group,
        )
      }
    />
  )
  const sourceContent = !isProviderCatalogSource ? (
    <ModelSourceUrlActions
      segmented={isScopePair}
      source={source}
      accountFilter={
        handleFilterAccount
          ? {
              label: compactSourceLabel,
              active: isAccountFilterActive,
              onToggle: handleFilterAccount,
            }
          : undefined
      }
      sourceBadge={
        !handleFilterAccount && compactSourceLabel
          ? {
              label: compactSourceLabel,
              title: sourceLabel.title ?? sourceLabel.label,
            }
          : undefined
      }
    />
  ) : publicCatalogUrl ? (
    <>
      <Badge
        asChild
        variant="outline"
        size="default"
        className="max-w-full min-w-0"
      >
        <ModelExternalLink
          href={publicCatalogUrl}
          target="_blank"
          rel="noreferrer noopener"
        >
          <span className="min-w-0 truncate">{compactSourceLabel}</span>
        </ModelExternalLink>
      </Badge>
      {sourceIdentity.hasSelectedAccount && (
        <ModelSourceUrlActions source={source} />
      )}
    </>
  ) : compactSourceLabel ? (
    <Badge
      variant="outline"
      size="default"
      className="shrink-0 whitespace-nowrap"
      title={sourceLabel.title ?? sourceLabel.label}
    >
      <span>{compactSourceLabel}</span>
    </Badge>
  ) : null

  const scopeControl = (
    <div
      role="group"
      aria-label={
        hasRouteOffer
          ? t("sourceLabels.siteAndRoute")
          : t("sourceLabels.siteAndGroup")
      }
      className="inline-flex h-6.25 max-w-full min-w-0 items-center rounded-full border border-border-strong bg-card"
    >
      {sourceContent}
      <span
        aria-hidden="true"
        className="h-3.5 w-px shrink-0 bg-border-strong"
      />
      {groupControl}
    </div>
  )
  const showStandalonePricing =
    !hasRouteSwitches && !(usesRouteQuoteLayout && sections.preview)
  const inlineRequestPrice =
    showStandalonePricing && hasNativeRequestPrice(model.presentation)
  const pricingContent = (!routePrice || sections.preview) && (
    <div
      className={usesRouteQuoteLayout ? "model-header-pricing" : "empty:hidden"}
    >
      <ModelItemPricing
        sourceLabel={sourceLabel.label}
        usesCardDisclosure={canExpand || sections.missingCatalogPrice}
        model={model}
        calculatedPrice={calculatedPrice}
        preview={sections.preview}
        publishedSchedule={sections.summarySchedule}
        unitRates={summary.unitRates}
        exchangeRate={exchangeRate}
        priceDisplay={priceDisplay}
        showPricing={sections.showPricingSummary}
        groupPriceNotice={groupPriceNotice}
        isAvailableForUser={isAvailableForUser}
        isLowestPrice={isLowestPrice}
        effectiveGroup={effectiveGroup}
        isRouteOffer={hasRouteOffer}
        groupRatios={groupRatios}
        showsOptimalGroup={showsOptimalGroup && !candidateOnly && !optimalLabel}
        groupSelectionScope={groupSelectionScope}
      />
    </div>
  )

  const details = hasDetails && isExpanded && (
    <div
      data-testid="model-list-model-details"
      className={cn(
        "space-y-density-3",
        showQuoteRows && "border-t border-border-subtle pt-density-3",
      )}
    >
      {sections.modelDetails && (
        <ModelItemDetails
          sourceLabel={sourceLabel.label}
          model={model}
          calculatedPrice={calculatedPrice}
          publishedSchedule={sections.baseSchedule ?? sections.remaining}
          calculationSchedule={sections.calculationSchedule}
          exchangeRate={exchangeRate}
          priceDisplay={priceDisplay}
          details={sections.modelDetails}
          groupRatios={groupRatios}
          effectiveGroup={effectiveGroup}
          groupTitle={groupTitle}
          onGroupClick={
            !fixed && isGroupSelectionInteractive ? onGroupClick : undefined
          }
        />
      )}
      {model.presentation?.descriptionInDetails && (
        <ModelItemDescription
          model={model}
          isAvailableForUser={isAvailableForUser}
          full
        />
      )}
      <ModelPresentationDetails presentation={model.presentation} />
    </div>
  )

  return (
    <Card
      variant={isComparisonOffer ? "ghost" : "interactive"}
      className={cn(
        isComparisonOffer
          ? "rounded-none border-0 bg-transparent shadow-none transition-colors hover:bg-surface-subtle/80 hover:shadow-none dark:hover:bg-foreground/[0.025]"
          : isAvailableForUser &&
              "hover:border-theme-300 dark:hover:border-theme-500/50",
        !isAvailableForUser && "bg-surface-subtle dark:bg-card/50",
      )}
    >
      <CardContent padding="default" spacing="none">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex min-w-0 flex-wrap items-start gap-x-2 gap-y-density-2">
            <ModelItemHeader
              model={model}
              resolvedVendor={resolvedVendor}
              isComparisonOffer={isComparisonOffer}
              isAvailableForUser={isAvailableForUser}
              handleCopyModelName={handleCopyModelName}
              groupSummary={groupSummary}
              capabilityControl={
                <ModelCapabilityPopover modelMetadata={modelMetadata} />
              }
              groupControl={
                isScopePair ? (
                  hasRouteSwitches ? (
                    <div className="flex min-w-0 flex-1">{scopeControl}</div>
                  ) : (
                    scopeControl
                  )
                ) : (
                  groupControl || undefined
                )
              }
              verificationSummary={verificationSummary}
              onOpenKeyDialog={
                source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
                hasAccountActions &&
                effectiveCapabilities.supportsTokenCompatibility &&
                onOpenModelKeyDialog
                  ? () =>
                      onOpenModelKeyDialog(
                        source.account,
                        verification.modelId,
                        verification.groups,
                      )
                  : undefined
              }
              onVerifyApi={
                hasAccountActions &&
                effectiveCapabilities.supportsCredentialVerification &&
                onVerifyModel
                  ? () => {
                      if (
                        Array.isArray(verification.endpoints) &&
                        verification.endpoints.length > 0
                      ) {
                        onVerifyModel(
                          source,
                          verification.modelId,
                          verification.groups,
                          verification.endpoints,
                        )
                      } else {
                        onVerifyModel(
                          source,
                          verification.modelId,
                          verification.groups,
                        )
                      }
                    }
                  : undefined
              }
              onVerifyCliSupport={
                hasAccountActions &&
                effectiveCapabilities.supportsCliVerification &&
                onVerifyCliSupport
                  ? () =>
                      onVerifyCliSupport(
                        source,
                        verification.modelId,
                        verification.groups,
                      )
                  : undefined
              }
              trailingContent={
                <>
                  {!isScopePair && sourceContent}
                  {isProviderCatalogFallback && (
                    <Badge
                      variant="warning"
                      title={t("providerCatalogFallbackNotice.description")}
                    >
                      {t("providerCatalogFallbackNotice.badge")}
                    </Badge>
                  )}
                </>
              }
            />
          </div>
          <ModelAvailabilityNotice
            availability={model.availability}
            unavailable={!isAvailableForUser}
            unknown={availabilityUnknown}
            groupHint={
              showGroupDetails && !isAvailableForUser
                ? hasKnownNoUsableGroup || !switchableGroup
                  ? t("noUsableGroupsForModel")
                  : t("clickSwitchGroup", {
                      group: formatGroupLabelFromRatios(
                        switchableGroup,
                        groupRatios,
                      ),
                    })
                : undefined
            }
            groupDetails={
              hasGroupChips && quotes.groups.length === usableGroupLabels.length
                ? undefined
                : groupDetails
            }
          />
          {!model.presentation?.descriptionInDetails && (
            <ModelItemDescription
              model={model}
              isAvailableForUser={isAvailableForUser}
            />
          )}
          {inlineRequestPrice ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-density-1">
              <ModelPresentationSummary presentation={model.presentation} />
              {pricingContent}
            </div>
          ) : (
            <ModelPresentationSummary presentation={model.presentation} />
          )}
          {providerGroup &&
            source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
            onSaveProviderGroup && (
              <ProviderGroupSelector
                key={`${source.account.id}:${model.model_name}`}
                group={providerGroup}
                onSave={onSaveProviderGroup}
              />
            )}

          {showStandalonePricing && !inlineRequestPrice && pricingContent}
          {groupQuoteProps && (
            <ModelGroupQuotes
              {...groupQuoteProps}
              fallbackPricing={
                (hasRouteSwitches || !!sections.preview) && pricingContent
              }
              part={QUOTE_PARTS.SUMMARY}
              expanded={isExpanded}
            />
          )}
          {sections.comparisonPreview && (
            <div className="min-w-0 space-y-density-1 border-t border-border-subtle pt-density-2">
              <p className="text-xs text-muted-foreground">
                {t("scenario.publishedPrices")}
              </p>
              <ModelPublishedPricing
                pricing={
                  calculatedPrice.publishedPricing ?? {
                    source: calculatedPrice.quote!.source,
                    schedule: summary.schedule,
                  }
                }
                schedule={sections.summarySchedule}
                preview={sections.comparisonPreview}
                priceDisplay={priceDisplay}
                exchangeRate={exchangeRate}
                isAvailableForUser={isAvailableForUser}
                tiersDisplayedInDrawer
              />
            </div>
          )}
          {referenceQuoteContent}
        </div>
      </CardContent>
      {canExpand && (
        <ModelItemDisclosure
          isExpanded={isExpanded}
          routeCount={routeCount}
          groupCount={sections.groupCount}
          bound={sections.bound}
          specs={sections.specs}
          analyticsAction={disclosureAnalyticsAction}
          onToggle={handleToggleExpand}
        >
          {groupQuoteProps && showQuoteRows && (
            <ModelGroupQuotes
              {...groupQuoteProps}
              part={QUOTE_PARTS.ROWS}
              expanded
              selectedRouteDetails={sections.selectedRouteDetails}
              showRouteList={sections.showRouteList}
              route={sections.route}
              pricingSourceUrl={sections.route?.source?.url}
            />
          )}
          {sections.boundSource && (
            <ModelPricingSchedule
              schedule={[]}
              source={sections.boundSource}
              sourceLabel={sourceLabel.label}
            />
          )}
          {details}
        </ModelItemDisclosure>
      )}
    </Card>
  )
}, isEqual)
