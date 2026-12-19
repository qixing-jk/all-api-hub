import {
  MODEL_LIST_GROUP_SEMANTICS,
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementSourceCapabilities,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  getPublishedModelActionGroups,
  MODEL_GROUP_ACCESS_STATES,
} from "~/features/ModelList/groups/groupContext"
import {
  completeQuoteAmount,
  currencyPriceAsset,
  findPriceMinima,
  priceComparisonDomain,
  quotaQuotePrice,
  quotePriceAsset,
} from "~/features/ModelList/pricing/priceMinima"
import { MODEL_LIST_ROUTE_DETAILS } from "~/services/accounts/accountSiteProfile/contracts"
import { getAccountSiteModelListProfile } from "~/services/accounts/accountSiteProfile/modelList"
import { assetIdentity } from "~/services/amounts/assets"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import {
  isModelPriceUnavailable,
  isPublishedQuotaRate,
  MODEL_OFFER_DETAIL_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type ModelPricePrecisionKind,
} from "~/services/modelList/pricingModel"
import { resolveCanonicalPricingPlan } from "~/services/modelPricing/canonicalPricingPlan"
import {
  CALCULATED_PRICE_KINDS,
  MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_METERS,
  QUOTE_STATUSES,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceMeter,
  PriceRate,
  QuoteResult,
} from "~/services/modelPricing/pricingPlan"
import { normalizePublishedSchedule } from "~/services/modelPricing/publishedPricing"
import { QUOTA_QUOTE_STATUSES } from "~/services/modelPricing/quotaPricing"
import { isTokenBillingType } from "~/services/models/utils/modelPricing"

import {
  projectModelDetails,
  visibleModelDetails,
} from "./modelDetailProjection"
import type { CalculatedModelItem, ModelOfferPrice } from "./modelListItems"
import {
  flatOfferRates,
  projectUnitRates,
  type OfferRateSource,
} from "./offerRates"
import { projectPriceSchedule } from "./priceSchedule"

type CardItem = Pick<
  CalculatedModelItem,
  | "source"
  | "sourceIdentity"
  | "publishedGroupSelection"
  | "isProviderCatalogFallback"
  | "model"
  | "calculatedPrice"
  | "groupContext"
  | "activeGroupContext"
  | "effectiveGroup"
  | "effectiveOffer"
  | "comparisonGroup"
  | "offerGroupCandidates"
  | "readOfferPrices"
  | "referenceOfferIds"
>

interface CardContext {
  previewAt?: Date
  previewing?: boolean
  showEndpointTypes?: boolean
  displayCapabilities?: ModelManagementSourceCapabilities
  isSelectedAccountRow?: boolean
  canSelect?: boolean
  canFilterGroup?: boolean
  canSaveProviderGroup?: boolean
  selectedModelGroup?: string
  excludedAccountGroups?: string[]
}

/** Project published rates without evaluating a second quote for the card. */
export function projectOfferPrice(
  price: ModelOfferPrice["price"],
  precision?: ModelPricePrecisionKind,
  scope?: ModelOfferPrice["offer"]["scope"],
  source: OfferRateSource = {},
  owner?: CardItem["source"],
) {
  const rawSchedule =
    price?.publishedPricing?.schedule ?? price?.quote?.publishedSchedule ?? []
  const published = normalizePublishedSchedule(rawSchedule)
  const unitRates = projectUnitRates(source, rawSchedule)
  // The route terms already show the excess input-image charge. Keep it
  // in settlement, but don't use it as the starting price of an output.
  const schedule =
    scope?.kind === OFFER_SCOPE.ROUTE &&
    scope.details?.some(
      (detail) => detail.kind === MODEL_OFFER_DETAIL_KINDS.EXCESS_INPUT_IMAGE,
    )
      ? published.filter(
          (rule) =>
            rule.conditions.length ||
            !rule.rates[PRICING_METERS.REFERENCE_IMAGE] ||
            Object.keys(rule.rates).length > 1,
        )
      : published
  const rates = schedule.flatMap((rule) =>
    rule.conditions.length
      ? []
      : (Object.entries(rule.rates) as [PriceMeter, PriceRate][]),
  )
  // Only a monetary quote replaces the full price column. A quota quote
  // supplements native rates and billing rules, including when it is missing.
  const amount = price?.quote ? completeQuoteAmount(price.quote) : null
  const quotaPlan = price?.isComparisonActive ? source.quotaPricing : undefined
  const quota =
    quotaPlan &&
    owner &&
    price?.quotaQuote?.status === QUOTA_QUOTE_STATUSES.Complete
      ? quotaQuotePrice(quotaPlan, price.quotaQuote, owner)
      : undefined
  const routeQuote = price?.quote
    ? {
        amount,
        domain: priceComparisonDomain(
          quotePriceAsset(price.quote, price.isStartingTier),
          price.quote.unit,
        ),
      }
    : quotaPlan && {
        quotaUnit: quotaPlan.unit,
        amount: quota?.primary ?? null,
        domain: quota && priceComparisonDomain(quota.asset, quota.unit),
      }
  return {
    price,
    precision,
    unitRates,
    flatRates: flatOfferRates(rates, unitRates),
    amount,
    routeQuote,
    schedule,
    rates,
    hasConditions: schedule.some((rule) => rule.conditions.length > 0),
  }
}

export type ProjectedQuoteRow = ModelOfferPrice &
  ReturnType<typeof projectOfferPrice> & {
    scheduleInCalculation?: boolean
    usesBaseRates?: boolean
  }

/** A zero request fee alone does not price the tokens in a conditional schedule. */
export function hasTieredTokenPricing({
  rates,
  schedule,
}: ReturnType<typeof projectOfferPrice>) {
  const [base] = rates
  return (
    rates.length === 1 &&
    base?.[0] === PRICING_METERS.REQUEST &&
    base[1].amount === 0 &&
    schedule.some(
      ({ conditions, rates }) =>
        conditions.length > 0 && rates[PRICING_METERS.INPUT],
    )
  )
}

interface QuoteSection {
  key: string
  quoteUnit?: QuoteResult["unit"]
  rateUnit?: PriceRate["unit"]
  rows: ProjectedQuoteRow[]
}

/** Group only comparable amounts. Mixed rate lists keep their individual units. */
export function projectQuoteSections(rows: ProjectedQuoteRow[]) {
  const sections = new Map<string, QuoteSection>()
  for (const row of rows) {
    const quote = row.price?.quote
    const rates = [
      ...row.schedule.flatMap((rule) =>
        Object.values(rule.rates).map((rate) => ({
          ...rate,
          asset: currencyPriceAsset(rate.currency),
        })),
      ),
      ...row.unitRates.prices.map((rate) => ({
        ...rate,
        asset: assetIdentity(rate.asset),
      })),
    ]
    const first = rates[0]
    const common =
      first &&
      rates.every(
        (rate) =>
          rate.unit === first.unit &&
          rate.asset === first.asset &&
          rate.per === first.per,
      )
        ? first
        : undefined
    const key =
      (quote && row.routeQuote?.domain) ??
      (common ? JSON.stringify([common.asset, common.unit, common.per]) : "")
    const section: QuoteSection = sections.get(key) ?? {
      key,
      quoteUnit: quote?.unit,
      rateUnit: common?.unit,
      rows: [],
    }
    section.rows.push(row)
    sections.set(key, section)
  }
  return Array.from(sections.values(), (section) => {
    const minimum = findPriceMinima(
      section.rows.flatMap((row) =>
        row.offer.scope.kind === OFFER_SCOPE.REFERENCE || row.amount === null
          ? []
          : [{ offer: row.offer, amount: row.amount }],
      ),
      () => section.key,
      (a, b) => a.amount - b.amount,
    ).get(section.key)
    const bestOffer =
      minimum && minimum.count > 1 && minimum.winners.length === 1
        ? minimum.winners[0].offer
        : undefined
    return { ...section, bestOffer }
  })
}

/** Normalize each alternative once per projection, only when its price is visible. */
function quoteRows(
  groups: string[],
  read: NonNullable<CardItem["readOfferPrices"]>,
  owner: CardItem["source"],
  current?: ProjectedQuoteRow,
  {
    kind,
    selectedGroup,
  }: { kind?: typeof OFFER_SCOPE.REFERENCE; selectedGroup?: string } = {},
) {
  const scope = current?.offer.scope
  const activeId =
    scope && scope.kind !== OFFER_SCOPE.SOURCE ? scope.id : undefined
  const visibleSelection = activeId ?? selectedGroup
  let rows: ProjectedQuoteRow[] | undefined
  const byId = new Map<string, ProjectedQuoteRow>()
  if (current && activeId !== undefined) byId.set(activeId, current)
  /** Retain filtered order and never ask the alternatives for the active price. */
  function readRows(limit?: number) {
    const partial = limit !== undefined && limit < groups.length
    if (!partial && rows) return rows
    const visible = partial ? groups.slice(0, limit) : groups
    if (
      partial &&
      visibleSelection !== undefined &&
      groups.includes(visibleSelection) &&
      !visible.includes(visibleSelection)
    )
      visible[visible.length - 1] = visibleSelection
    const alternatives = visible.filter((id) => !byId.has(id))
    if (alternatives.length) {
      for (const row of read(alternatives, kind)) {
        const { scope } = row.offer
        if (scope.kind === OFFER_SCOPE.SOURCE || scope.id === activeId) continue
        byId.set(scope.id, {
          ...row,
          ...projectOfferPrice(row.price, undefined, scope, row, owner),
        })
      }
    }
    const result = visible.flatMap((id) => byId.get(id) ?? [])
    if (!partial) rows = result
    return result
  }
  return { groups, kind, readRows }
}

/** An override is a lock only while it matches the evaluated scope. */
function projectSelection(
  item: CardItem,
  context: CardContext,
  showGroupDetails: boolean,
) {
  const {
    model,
    groupContext: { usableGroups },
    activeGroupContext,
    effectiveOffer,
    effectiveGroup,
    comparisonGroup,
  } = item
  const groups =
    comparisonGroup === undefined
      ? usableGroups.filter(
          (group) =>
            !context.excludedAccountGroups?.includes(group) &&
            (item.offerGroupCandidates?.includes(group) ?? true),
        )
      : [comparisonGroup]
  const scope = effectiveOffer?.scope
  const hasRouteOffer =
    scope?.kind === OFFER_SCOPE.ROUTE ||
    !!model.publishedOffers?.some(
      ({ scope }) => scope.kind === OFFER_SCOPE.ROUTE,
    )
  // A sole, explicitly selected unpriced group still has an action target.
  const [onlyActionGroup] = activeGroupContext.actionGroups
  const currentGroup =
    effectiveGroup ??
    (activeGroupContext.actionGroups.length === 1 &&
    onlyActionGroup !== undefined &&
    groups.includes(onlyActionGroup)
      ? onlyActionGroup
      : undefined)
  const lockedGroup =
    comparisonGroup === undefined &&
    context.selectedModelGroup === currentGroup &&
    currentGroup !== undefined &&
    groups.includes(currentGroup)
      ? currentGroup
      : undefined
  const canSelect =
    !!context.canSelect &&
    comparisonGroup === undefined &&
    showGroupDetails &&
    scope?.kind !== OFFER_SCOPE.KEY_BOUND &&
    !model.providerGroup
  const canReset = canSelect && lockedGroup !== undefined
  const labelGroups =
    comparisonGroup !== undefined
      ? [comparisonGroup]
      : hasRouteOffer &&
          currentGroup !== undefined &&
          usableGroups.includes(currentGroup)
        ? [
            currentGroup,
            ...usableGroups.filter((group) => group !== currentGroup),
          ]
        : usableGroups
  return {
    groups,
    labelGroups,
    selectorGroup: hasRouteOffer ? currentGroup : lockedGroup,
    canSelect,
    canReset,
    currentGroup,
    lockedGroup,
    hasRouteOffer,
    fixed: comparisonGroup !== undefined,
  }
}

/** Keep an unknown group scope distinct from a known empty scope. */
function projectAccess(item: CardItem, context: CardContext) {
  const {
    model,
    calculatedPrice,
    groupContext: { usableGroups, accessState },
    activeGroupContext,
  } = item
  const account =
    item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
      ? item.source.account
      : undefined
  const { capabilities } = item.source
  const display = context.displayCapabilities ?? capabilities
  const showPricing =
    !!account && capabilities.supportsPricing && display.supportsPricing
  const supportsGroups =
    item.source.groupSemantics !==
      MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG &&
    capabilities.supportsGroupFiltering &&
    display.supportsGroupFiltering
  const details = projectModelDetails(model, calculatedPrice, {
    groupContext: item.groupContext,
    showGroupDetails: !!account && supportsGroups,
    showEndpointTypes:
      !!context.showEndpointTypes && (showPricing || supportsGroups),
    showPricingDetails: showPricing,
  })
  const showGroupDetails = !!details.groups
  const priceUnavailable =
    isModelPriceUnavailable(model) ||
    calculatedPrice.kind === CALCULATED_PRICE_KINDS.UNAVAILABLE
  const candidateOnly =
    accessState === MODEL_GROUP_ACCESS_STATES.COMPATIBLE_PRICED_FALLBACK
  const availabilityUnknown =
    model.availability?.available === null ||
    candidateOnly ||
    accessState === MODEL_GROUP_ACCESS_STATES.UNKNOWN
  const hasKnownNoUsableGroup =
    accessState === MODEL_GROUP_ACCESS_STATES.KNOWN && !usableGroups.length
  // The availability notice owns the group explanation. A failed lookup
  // cannot establish that a group is usable but lacks a multiplier.
  const groupPriceNotice =
    showGroupDetails &&
    calculatedPrice.kind === CALCULATED_PRICE_KINDS.UNAVAILABLE &&
    ((hasKnownNoUsableGroup &&
      calculatedPrice.reason ===
        MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP &&
      model.availability?.available !== false) ||
      (accessState === MODEL_GROUP_ACCESS_STATES.UNKNOWN &&
        calculatedPrice.reason ===
          MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE))
  const isAvailableForUser =
    model.availability?.available !== false &&
    !hasKnownNoUsableGroup &&
    (priceUnavailable ||
      accessState === MODEL_GROUP_ACCESS_STATES.UNKNOWN ||
      !showGroupDetails ||
      activeGroupContext.activeUsableGroups.length > 0)
  return {
    showPricing,
    showGroupDetails,
    groupPriceNotice,
    candidateOnly,
    availabilityUnknown,
    hasKnownNoUsableGroup,
    isAvailableForUser,
    details,
    priceUnavailable,
  }
}

const CONDITION_OWNERS = { CALCULATION: "calculation", GROUP: "group" } as const

/** Separate the published group base from the evaluated rates and calculation. */
function projectGroupPricing(
  { model, calculatedPrice, effectiveOffer }: CardItem,
  summary: ReturnType<typeof projectOfferPrice>,
  groups: string[],
) {
  const scope = effectiveOffer?.scope
  // Resolve published call components through the shared conversion, never
  // by dividing an effective price (the selected group may have a zero rate).
  const groupPlan =
    scope?.kind === OFFER_SCOPE.GROUP &&
    model.pricingPlan?.groupMultiplier === PRICING_GROUP_MULTIPLIERS.PENDING
      ? model.pricingPlan
      : undefined
  const baseRates =
    scope?.kind === OFFER_SCOPE.GROUP &&
    !model.pricingPlan &&
    calculatedPrice.kind === CALCULATED_PRICE_KINDS.PER_CALL
      ? resolveCanonicalPricingPlan(model, 1).rates
      : groupPlan?.rates
  const baseSchedule =
    baseRates && !summary.hasConditions && summary.rates.length
      ? normalizePublishedSchedule([
          { id: "base", conditions: [], rates: baseRates },
        ])
      : undefined
  // Token expressions can publish only a zero request fee outside their
  // required tiers. Keep that fee in details and preview a conditional rate.
  const summarySchedule =
    groupPlan?.requiresRuleMatch &&
    groupPlan.rates.request?.amount === 0 &&
    hasTieredTokenPricing(summary)
      ? summary.schedule.filter(({ conditions }) => conditions.length > 0)
      : summary.schedule
  const hasGroupSchedule =
    (groupPlan || scope?.kind === OFFER_SCOPE.KEY_BOUND) &&
    summary.hasConditions &&
    calculatedPrice.publishedPricing
  const conditionsOwner = !hasGroupSchedule
    ? undefined
    : calculatedPrice.quote
      ? CONDITION_OWNERS.CALCULATION
      : (scope?.kind === OFFER_SCOPE.KEY_BOUND ||
            (scope?.kind === OFFER_SCOPE.GROUP && groups.length > 1)) &&
          groups.includes(scope.id)
        ? CONDITION_OWNERS.GROUP
        : undefined
  // Incomplete scenarios can have a subtotal or no calculable lines.
  // Both retain the selected group's published rates, including its multiplier.
  const calculationSchedule =
    conditionsOwner === CONDITION_OWNERS.CALCULATION &&
    calculatedPrice.quote?.status !== QUOTE_STATUSES.COMPLETE
      ? summary.schedule
      : baseSchedule
  return { baseSchedule, calculationSchedule, summarySchedule, conditionsOwner }
}

/** Assign the published schedule and calculation to a single visible section. */
function projectSections(
  item: CardItem,
  context: CardContext,
  access: ReturnType<typeof projectAccess>,
  selection: ReturnType<typeof projectSelection>,
  summary: ReturnType<typeof projectOfferPrice>,
  quotes: ReturnType<typeof quoteRows> | undefined,
  groupPricing: ReturnType<typeof projectGroupPricing>,
) {
  const { model, calculatedPrice } = item
  const { showPricing, priceUnavailable, details } = access
  const { endpointTypes } = details
  const account =
    item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
      ? item.source.account
      : undefined
  const scope = item.effectiveOffer?.scope
  // Reference-only catalogs can publish text without a numerical tariff.
  // Their disclosure owns the evidence, including explicitly missing prices.
  const referenceOnly =
    !!item.referenceOfferIds?.length &&
    !!item.readOfferPrices &&
    priceUnavailable &&
    !summary.schedule.length &&
    !model.publishedUnitPrices?.length &&
    !model.quotaPricing &&
    !model.pricingPlan &&
    !quotes
  const routeCount =
    quotes && selection.hasRouteOffer ? selection.groups.length : 0
  const bound = scope?.kind === OFFER_SCOPE.KEY_BOUND
  const groupCount =
    quotes && !routeCount && !bound ? selection.groups.length : 0
  const selectedRouteDetails =
    !!routeCount &&
    !!account &&
    getAccountSiteModelListProfile(account.siteType).routeDetails ===
      MODEL_LIST_ROUTE_DETAILS.SELECTED
  const { quote, publishedPricing } = calculatedPrice
  const source = publishedPricing?.source ?? quote?.source
  const browsing = calculatedPrice.isComparisonActive === false
  const projected =
    showPricing &&
    !access.groupPriceNotice &&
    !model.quotaPricing &&
    ((browsing && publishedPricing) ||
      (!browsing && context.previewing && (publishedPricing || quote)))
      ? projectPriceSchedule(
          summary.schedule,
          context.previewAt ?? new Date(),
          publishedPricing?.requiresRuleMatch ??
            model.pricingPlan?.requiresRuleMatch,
        )
      : undefined
  const preview = browsing ? projected : undefined
  const comparisonPreview = !browsing && projected?.time ? projected : undefined
  const remaining = preview?.remaining ?? summary.schedule
  const hasPublishedDetails = preview
    ? !!(
        remaining.length ||
        source?.url ||
        source?.capturedAt ||
        source?.notes?.length ||
        source?.pricingDescription ||
        source?.conversion ||
        publishedPricing?.groupRateBasis
      )
    : summary.hasConditions ||
      summary.schedule.length > 1 ||
      Boolean(
        source?.notes?.length ||
        source?.pricingDescription ||
        source?.hasUnpricedCharges,
      )
  const breakdown =
    summary.amount !== null &&
    quote?.calculation?.totalWeight &&
    quote.lines.length
      ? quote
      : undefined
  // Selected routes own their entire matrix and weighted contributions. A
  // non-comparable quote without a matrix still needs the calculation drawer.
  const routeOwnsPricing =
    !!routeCount &&
    (calculatedPrice.isComparisonActive === false ||
      summary.hasConditions ||
      (selectedRouteDetails && summary.amount !== null))
  // Comparing a catalog-only row can yield an unavailable quote containing
  // no lines, rates or conditions. Keep its missing-price reason in the summary.
  const missingCatalogPrice =
    model.price_metadata?.unavailable_reason ===
      MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING &&
    !summary.schedule.length &&
    !hasPublishedDetails &&
    !quote?.lines.length &&
    (!quote || quote.status === QUOTE_STATUSES.UNAVAILABLE)
  const showPricingDetails =
    showPricing &&
    !referenceOnly &&
    !model.presentation?.publishedRate &&
    !model.quotaPricing &&
    !routeOwnsPricing &&
    !access.groupPriceNotice
  const detailQuote =
    showPricingDetails && !missingCatalogPrice ? details.quote : undefined
  // Keep filter actions and unsupported groups even when all local quotes are visible.
  const duplicatesComparison =
    !context.canFilterGroup &&
    groupCount > 1 &&
    groupCount === details.groups?.usableGroups.length &&
    !details.groups.supportedOnlyGroups.length
  const groups =
    !duplicatesComparison &&
    !context.isSelectedAccountRow &&
    !routeCount &&
    details.groups &&
    (details.groups.usableGroups.length > 1 ||
      details.groups.supportedOnlyGroups.length)
      ? details.groups
      : undefined
  const hasPresentationDetails = !!model.presentation?.sections?.some(
    (section) => section.facts.length,
  )
  // A bound rate is already final. Preserve its source beneath the single
  // offer row without repeating it as an undiscounted price.
  const boundSource =
    bound &&
    quotes &&
    !detailQuote &&
    !summary.hasConditions &&
    summary.rates.length
      ? source
      : undefined
  // Keep the base row alongside other details, without creating an empty
  // disclosure for an otherwise self-contained flat price.
  const showPublishedPricingDetails =
    showPricingDetails &&
    !boundSource &&
    groupPricing.conditionsOwner !== CONDITION_OWNERS.GROUP &&
    !detailQuote &&
    (hasPublishedDetails ||
      (!preview &&
        summary.schedule.length > 0 &&
        (!!groups || !!endpointTypes || hasPresentationDetails || !!quotes)) ||
      // Only legacy rows can add a missing-price explanation in details.
      (isTokenBillingType(model.quota_type) &&
        priceUnavailable &&
        (!publishedPricing || calculatedPrice.isComparisonActive !== false) &&
        !quote &&
        !model.publishedUnitPrices?.length))
  const modelDetails = visibleModelDetails({
    groups,
    endpointTypes,
    quote: detailQuote,
    showPricingDetails: showPublishedPricingDetails,
  })
  const hasDetails =
    !!modelDetails ||
    hasPresentationDetails ||
    !!model.presentation?.descriptionInDetails
  const showRouteList =
    !selectedRouteDetails ||
    routeCount > 1 ||
    selection.canReset ||
    scope?.kind !== OFFER_SCOPE.ROUTE
  const route =
    selectedRouteDetails &&
    routeOwnsPricing &&
    scope?.kind === OFFER_SCOPE.ROUTE
      ? {
          schedule: summary.hasConditions ? remaining : [],
          source,
          breakdown,
        }
      : undefined
  const showQuoteRows =
    !!quotes &&
    (showRouteList || !!route?.schedule.length || !!route?.breakdown)
  const canExpand =
    (!!account || !!item.isProviderCatalogFallback) &&
    (hasDetails || showQuoteRows)
  return {
    ...groupPricing,
    preview,
    remaining,
    comparisonPreview,
    missingCatalogPrice,
    boundSource,
    showPricingSummary: showPricing && !referenceOnly,
    modelDetails,
    routeCount,
    groupCount,
    bound,
    specs:
      hasPresentationDetails &&
      !model.presentation?.publishedRate &&
      !showQuoteRows &&
      !detailQuote &&
      !showPublishedPricingDetails,
    selectedRouteDetails,
    showRouteList,
    route,
    showQuoteRows,
    hasDetails,
    canExpand,
  }
}

/**
 * An incomplete image schedule falls back to a source quote. Its known rates
 * still belong to the runtime key, independently of quote and action eligibility.
 */
function withKeyBoundReference(item: CardItem): CardItem {
  const { usableGroups } = item.groupContext
  const [group] = usableGroups
  if (
    item.effectiveOffer?.scope.kind !== OFFER_SCOPE.SOURCE ||
    item.sourceIdentity?.kind !==
      MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY ||
    item.model.price_metadata?.included_multiplier === undefined ||
    item.groupContext.accessState !== MODEL_GROUP_ACCESS_STATES.KNOWN ||
    usableGroups.length !== 1 ||
    group === undefined
  )
    return item

  return {
    ...item,
    effectiveGroup: group,
    effectiveOffer: {
      scope: {
        kind: OFFER_SCOPE.KEY_BOUND,
        id: group,
        label: item.model.groupDisplayNames?.[group] ?? group,
      },
    },
  }
}

/** The evaluator owns selection and applies route overrides before this boundary. */
export function projectModelCard(input: CardItem, context: CardContext) {
  const item = withKeyBoundReference(input)
  const {
    model,
    calculatedPrice,
    effectiveGroup,
    effectiveOffer: evaluatedOffer,
    activeGroupContext,
    groupContext: { accessState, supportedGroups },
  } = item
  const includedMultiplier =
    evaluatedOffer?.scope.kind === OFFER_SCOPE.KEY_BOUND
      ? model.price_metadata?.included_multiplier
      : undefined
  const effectiveOffer =
    evaluatedOffer && includedMultiplier !== undefined
      ? { ...evaluatedOffer, multiplier: includedMultiplier }
      : evaluatedOffer
  const access = projectAccess(item, context)
  const { showPricing, showGroupDetails } = access
  const selection = projectSelection(item, context, showGroupDetails)
  const { groups, hasRouteOffer } = selection
  const summary = projectOfferPrice(
    calculatedPrice,
    model.price_metadata?.precision,
    effectiveOffer?.scope,
    model,
    item.source,
  )
  const read = showPricing ? item.readOfferPrices : undefined
  const groupPricing = projectGroupPricing(
    item,
    summary,
    showGroupDetails && read ? groups : [],
  )
  const quotes =
    showGroupDetails &&
    read &&
    groups.length > 0 &&
    (hasRouteOffer ||
      groups.length > 1 ||
      effectiveOffer?.scope.kind === OFFER_SCOPE.KEY_BOUND)
      ? quoteRows(
          groups,
          read,
          item.source,
          effectiveOffer && {
            offer: effectiveOffer,
            ...summary,
            scheduleInCalculation:
              groupPricing.conditionsOwner === CONDITION_OWNERS.CALCULATION,
          },
          { selectedGroup: selection.currentGroup },
        )
      : undefined
  const reference =
    read && item.referenceOfferIds?.length
      ? {
          ...quoteRows(item.referenceOfferIds, read, item.source, undefined, {
            kind: OFFER_SCOPE.REFERENCE,
          }),
          // Only fill an empty summary. A source with its own unit prices
          // keeps reference offers in their separate disclosure.
          previewReference:
            !summary.unitRates.prices.length &&
            !!model.publishedOffers?.some(
              (offer) =>
                offer.scope.kind === OFFER_SCOPE.REFERENCE &&
                offer.publishedUnitPrices?.some(isPublishedQuotaRate),
            ),
        }
      : undefined
  return {
    access,
    providerGroup:
      context.canSaveProviderGroup &&
      item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
        ? model.providerGroup
        : undefined,
    selection,
    summary,
    quotes,
    reference,
    sections: projectSections(
      item,
      context,
      access,
      selection,
      summary,
      quotes,
      groupPricing,
    ),
    current: {
      model,
      calculatedPrice,
      effectiveGroup,
      effectiveOffer,
      includedMultiplier,
    },
    verification: {
      modelId: model.model_name,
      groups:
        item.source.groupSemantics ===
        MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG
          ? getPublishedModelActionGroups(
              supportedGroups,
              item.publishedGroupSelection,
            )
          : accessState === MODEL_GROUP_ACCESS_STATES.KNOWN
            ? activeGroupContext.actionGroups
            : accessState !== MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE &&
                supportedGroups.length
              ? { supportedGroups }
              : undefined,
      endpoints: model.supported_endpoint_types,
    },
  }
}
