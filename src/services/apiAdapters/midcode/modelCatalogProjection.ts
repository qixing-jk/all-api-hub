import { MIDCODE_BILLING_TYPES } from "~/services/apiService/midcode/constants"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type PublishedModelOffer,
} from "~/services/modelList/pricingModel"
import type { ProviderModelCatalogModel } from "~/services/modelList/providerCatalogAdmission"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import { MODEL_VENDOR_EVIDENCE_KINDS } from "~/services/models/modelDescriptor"
import {
  createModelDisplayLabel,
  MODEL_DISPLAY_FACT_TYPES,
  type ModelDisplayFact,
} from "~/services/models/modelDisplayFacts"
import { isRecord } from "~/utils/core/object"

import { parseMidcodePrice } from "./modelPricing"

/** Native inference protocol names map onto the shared endpoint vocabulary. */
const PROTOCOL_ENDPOINTS: ReadonlyMap<string, string> = new Map([
  ["openai", "/v1/chat/completions"],
  ["responses", "/v1/responses"],
  ["claude", "/v1/messages"],
  ["gemini", "/v1beta/models"],
])

const label = (translationKey: string, fallback: string) =>
  createModelDisplayLabel(`displayFacts.${translationKey}`, fallback)

type MidcodePublishedVip = { name: string; priceDisplay: string }

type MidcodePublishedGroup = {
  groupName: string
  priceDisplay: string
  contextPricing: boolean
  vipPrices: MidcodePublishedVip[]
}

type PricedGroup = Omit<MidcodePublishedGroup, "vipPrices"> & {
  plan: PricingPlan | undefined
  vipPrices: (MidcodePublishedVip & { plan: PricingPlan | undefined })[]
}

/** Native formatted prices retain their routing-group and membership scope. */
type MidcodeChannel = {
  routingModel: string
  name: string
  modelProvider: string
  protocol: string
  billingType: string
  priceDisplay: string
  contextPricing: boolean
  groupPrices: readonly MidcodePublishedGroup[]
  description: string
}

/** Reads a trimmed string field from an untyped console row. */
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

/** Parses one catalog row; a malformed row invalidates the whole snapshot. */
function parseChannel(value: unknown): MidcodeChannel | null {
  if (!isRecord(value)) return null
  // `routing_model` is the callable id; `name` is display text and may repeat.
  const routingModel = text(value.routing_model)
  if (!routingModel) return null
  const groupPrices = Array.isArray(value.group_prices)
    ? value.group_prices.flatMap((group) => {
        if (!isRecord(group)) return []
        const groupName = text(group.group_name) || text(group.group_code)
        // A group without a rendered price is still a routing choice (a free
        // trial group); keep it so the row does not look price-complete.
        return groupName
          ? [
              {
                groupName,
                priceDisplay: text(group.price_display),
                contextPricing:
                  (group.gpt_context_pricing ?? value.gpt_context_pricing) ===
                  true,
                vipPrices: parseVipPrices(group.vip_prices),
              },
            ]
          : []
      })
    : []
  return {
    routingModel,
    name: text(value.name),
    modelProvider: text(value.model_provider),
    protocol: text(value.protocol),
    billingType: text(value.billing_type),
    priceDisplay: text(value.price_display),
    contextPricing: value.gpt_context_pricing === true,
    groupPrices,
    description: text(value.description),
  }
}

/** Retains published VIP entries that have a name or a fallback code. */
function parseVipPrices(value: unknown): MidcodePublishedGroup["vipPrices"] {
  if (!Array.isArray(value)) return []
  return value.flatMap((vip) => {
    if (!isRecord(vip)) return []
    const name = text(vip.name) || text(vip.code)
    return name ? [{ name, priceDisplay: text(vip.price_display) }] : []
  })
}

/** Match the console's lexicographic numeric price ordering, keeping one whole group. */
function referenceGroup(
  groups: readonly PricedGroup[],
): PricedGroup | undefined {
  return groups
    .filter((group) => group.priceDisplay)
    .map((group) => ({
      group,
      amounts: Array.from(
        group.priceDisplay.matchAll(/¥\s*(\d+(?:\.\d+)?)/g),
        (match) => Number(match[1]),
      ),
    }))
    .sort(({ group: left, amounts: a }, { group: right, amounts: b }) => {
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const delta = (a[i] ?? Infinity) - (b[i] ?? Infinity)
        if (delta) return delta
      }
      return left.groupName.localeCompare(right.groupName)
    })[0]?.group
}

/** Retain unparsed published text and distinguish an absent price from zero. */
const unparsedPriceFact = (
  name: string,
  priceDisplay: string,
): ModelDisplayFact => ({
  type: MODEL_DISPLAY_FACT_TYPES.Text,
  label: name
    ? { fallback: name }
    : label("midcodePublishedPrice", "Published price (site text)"),
  value:
    priceDisplay ||
    label("midcodeNoPublishedPrice", "This channel publishes no price"),
})

/** Unknown and unpublished prices remain visible without becoming zero rates. */
function priceFacts(
  channel: MidcodeChannel,
  groups: readonly PricedGroup[],
  pricingPlan: PricingPlan | undefined,
  reference: PricedGroup | undefined,
): ModelDisplayFact[] {
  const facts: ModelDisplayFact[] = []
  if (reference && pricingPlan)
    facts.push({
      type: MODEL_DISPLAY_FACT_TYPES.Text,
      label: label("midcodeGroupPrice", "Group price"),
      value: reference.groupName,
    })
  if (!groups.length && !pricingPlan)
    facts.push(unparsedPriceFact("", channel.priceDisplay))
  for (const group of groups) {
    if (!group.plan)
      facts.push(unparsedPriceFact(group.groupName, group.priceDisplay))
  }
  return facts
}

/** Detailed rates share a table; VIP prices never silently replace a normal group rate. */
function priceSections(groups: readonly PricedGroup[]) {
  const entries: Extract<
    ModelDisplayFact,
    { type: typeof MODEL_DISPLAY_FACT_TYPES.PriceTable }
  >["entries"] = []
  const unpublishedVipFacts: ModelDisplayFact[] = []
  const addEntries = (name: string, plan: PricingPlan) => {
    if (Object.keys(plan.rates).length)
      entries.push({
        label: { fallback: name },
        rates: plan.rates,
        ...(plan.source.rulesUnavailable && { rulesUnavailable: true }),
      })
    for (const rule of plan.rules)
      entries.push({
        label: { fallback: `${name} · ${rule.id}` },
        rates: rule.rates,
      })
  }
  for (const group of groups) {
    if (group.plan) addEntries(group.groupName, group.plan)
    for (const vip of group.vipPrices) {
      const name = `${group.groupName} · ${vip.name}`
      if (vip.plan) addEntries(name, vip.plan)
      else unpublishedVipFacts.push(unparsedPriceFact(name, vip.priceDisplay))
    }
  }
  return entries.length || unpublishedVipFacts.length
    ? [
        {
          id: "group-prices",
          label: label("midcodeGroupPrice", "Group price"),
          facts: [
            ...(entries.length
              ? [
                  {
                    type: MODEL_DISPLAY_FACT_TYPES.PriceTable,
                    label: label("midcodeGroupPrice", "Group price"),
                    entries,
                  },
                ]
              : []),
            ...unpublishedVipFacts,
          ],
        },
      ]
    : []
}

/** Projects one native channel into the canonical catalog row. */
function toCatalogRow(channel: MidcodeChannel): ProviderModelCatalogModel {
  const endpoint = PROTOCOL_ENDPOINTS.get(channel.protocol)
  const groups = channel.groupPrices.map((group): PricedGroup => {
    const parsePrice = (value: string) =>
      parseMidcodePrice(value, channel.billingType, group.contextPricing)
    return {
      ...group,
      plan: parsePrice(group.priceDisplay),
      vipPrices: group.vipPrices.map((vip) => ({
        ...vip,
        plan: parsePrice(vip.priceDisplay),
      })),
    }
  })
  const reference = referenceGroup(groups)
  const pricingPlan = reference
    ? reference.plan
    : parseMidcodePrice(
        channel.priceDisplay,
        channel.billingType,
        channel.contextPricing,
      )
  const summaryFacts = priceFacts(channel, groups, pricingPlan, reference)
  const sections = priceSections(groups)
  const billingType =
    channel.billingType === MIDCODE_BILLING_TYPES.Count ? 1 : 0
  const publishedOffers = groups.flatMap(
    (group, index): PublishedModelOffer[] => [
      {
        scope: {
          kind: "reference",
          id: `group:${index}`,
          label: group.groupName,
        },
        billingType,
        pricingPlan: group.plan,
        publishedPriceText: group.priceDisplay || undefined,
      },
      ...group.vipPrices.map((vip, vipIndex): PublishedModelOffer => ({
        scope: {
          kind: "reference",
          id: `group:${index}:vip:${vipIndex}`,
          label: `${group.groupName} · ${vip.name}`,
        },
        billingType,
        pricingPlan: vip.plan,
        publishedPriceText: vip.priceDisplay || undefined,
      })),
    ],
  )
  return {
    model_name: channel.routingModel,
    display_name: channel.name || channel.routingModel,
    ...(channel.description ? { model_description: channel.description } : {}),
    ...(channel.modelProvider
      ? {
          vendorEvidence: {
            kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
            name: channel.modelProvider,
          },
        }
      : {}),
    ...(summaryFacts.length || sections.length
      ? {
          presentation: {
            ...(summaryFacts.length ? { summaryFacts } : {}),
            ...(sections.length ? { sections } : {}),
          },
        }
      : {}),
    quota_type: billingType,
    ...(publishedOffers.length ? { publishedOffers } : {}),
    model_ratio: 0,
    model_price: 0,
    completion_ratio: 1,
    enable_groups: [],
    supported_endpoint_types: endpoint ? [endpoint] : [],
    ...(pricingPlan ? { pricingPlan } : {}),
    price_metadata: {
      source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
      precision: pricingPlan
        ? MODEL_PRICE_PRECISION_KINDS.EXACT
        : MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      ...(!pricingPlan
        ? {
            unavailable_reason:
              MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
          }
        : {}),
    },
  }
}

const invalidCatalog = (endpoint: string) =>
  new ApiError(
    "Invalid MidCode channel catalog",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )

/** Parses the console's `{channels}` payload, rejecting malformed rows. */
export function parseMidcodeChannelCatalog(body: unknown, endpoint: string) {
  if (!isRecord(body) || !Array.isArray(body.channels))
    throw invalidCatalog(endpoint)
  return body.channels.map((value) => {
    const channel = parseChannel(value)
    if (!channel) throw invalidCatalog(endpoint)
    return toCatalogRow(channel)
  })
}
