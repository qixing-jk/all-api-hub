import type { TFunction } from "i18next"
import { ChevronDown, ChevronUp } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible"
import { CURRENCIES } from "~/constants/money"
import { ModelPricingSchedule } from "~/features/ModelList/presentation/ModelItem/ModelPricingSchedule"
import { ModelPublishedUnitPrices } from "~/features/ModelList/presentation/ModelItem/ModelPublishedUnitPrices"
import type {
  ModelOfferPrice,
  ReadModelOfferPrices,
} from "~/features/ModelList/presentation/modelListItems"
import {
  completeQuoteAmount,
  currencyPriceAsset,
  findPriceMinima,
  priceComparisonDomain,
} from "~/features/ModelList/pricing/priceMinima"
import {
  compactPricingRateUnitLabels,
  pricingQuoteUnitLabel,
  pricingRateItemLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { PRICE_RATE_UNITS } from "~/services/modelPricing/pricingConstants"
import type { PriceMeter } from "~/services/modelPricing/pricingPlan"
import { normalizePublishedSchedule } from "~/services/modelPricing/publishedPricing"
import {
  formatPrice,
  formatPriceCompact,
} from "~/services/models/utils/modelPricing"

/** Reads the published base rates and notes whether additional tiers apply. */
function getGroupRates(price: ModelOfferPrice["price"]) {
  const schedule = normalizePublishedSchedule(
    price?.publishedPricing?.schedule ?? [],
  )
  return {
    schedule,
    rates: Object.entries(
      schedule.find((rule) => !rule.conditions.length)?.rates ?? {},
    ),
    hasConditions: schedule.some((rule) => rule.conditions.length > 0),
  }
}

/** Shows the quote behind a model card and lets users compare its available groups. */
export function ModelGroupQuotes({
  groups,
  kind,
  currentGroup,
  currentOffer,
  readOfferPrices,
  pricingSourceUrl,
  onSelect,
  onReset,
  showRealPrice,
  exchangeRate,
}: {
  groups: string[]
  kind?: "reference"
  currentGroup?: string
  currentOffer?: ModelOfferPrice["offer"]
  readOfferPrices: ReadModelOfferPrices
  pricingSourceUrl?: string
  onSelect?: (group: string) => void
  onReset?: () => void
  showRealPrice: boolean
  exchangeRate: number
}) {
  const { t } = useTranslation("modelList")
  const [open, setOpen] = useState(false)
  const sections = new Map<string, { heading: string; rows: GroupQuoteRow[] }>()
  const rateLabels = pricingRateItemLabels(t)
  const unitLabels = compactPricingRateUnitLabels(t)
  if (open) {
    for (const row of readOfferPrices(groups, kind)) {
      const published = getGroupRates(row.price)
      const quote = row.price?.quote
      const unit = published.rates[0]?.[1].unit
      const key = quote
        ? priceComparisonDomain(currencyPriceAsset(quote.currency), quote.unit)
        : (unit ?? "")
      const heading = quote
        ? pricingQuoteUnitLabel(t, quote.unit)
        : unit === PRICE_RATE_UNITS.TOKEN
          ? t("scenario.perMillionTokens")
          : unit
            ? unitLabels[unit]
            : ""
      const section = sections.get(key) ?? { heading, rows: [] }
      section.rows.push({
        ...row,
        ...published,
        amount: quote ? completeQuoteAmount(quote) : null,
      })
      sections.set(key, section)
    }
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="@container space-y-density-2"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {currentGroup !== undefined && (
          <span className="text-muted-foreground">
            {t(
              currentOffer?.scope.kind === "route"
                ? "groupQuotes.currentRoute"
                : currentOffer?.scope.kind === "key-bound"
                  ? "groupQuotes.currentKeyGroup"
                  : "groupQuotes.current",
              {
                group:
                  currentOffer && currentOffer.scope.kind !== "source"
                    ? currentOffer.scope.label
                    : currentGroup,
              },
            )}
          </span>
        )}
        {(groups.length > 1 || currentGroup === undefined) && (
          <CollapsibleTrigger asChild>
            <Button type="button" size="xs" variant="link" className="px-0">
              {t("groupQuotes.view", { count: groups.length })}
              {open ? (
                <ChevronUp aria-hidden="true" className="size-3.5" />
              ) : (
                <ChevronDown aria-hidden="true" className="size-3.5" />
              )}
            </Button>
          </CollapsibleTrigger>
        )}
        {groups.length === 1 && currentGroup !== undefined && onReset && (
          <Button
            type="button"
            size="xs"
            variant="link"
            className="px-0"
            onClick={onReset}
          >
            {t("groupQuotes.automatic")}
          </Button>
        )}
      </div>
      <CollapsibleContent className="space-y-density-3 border-t pt-density-2">
        {onReset && (
          <Button
            type="button"
            size="xs"
            variant="link"
            className="px-0"
            onClick={onReset}
          >
            {t("groupQuotes.automatic")}
          </Button>
        )}
        {Array.from(sections, ([key, { heading, rows }]) => {
          const minimum = findPriceMinima(
            rows.flatMap((row) =>
              row.amount === null
                ? []
                : [{ offer: row.offer, amount: row.amount }],
            ),
            () => key,
            (a, b) => a.amount - b.amount,
          ).get(key)
          const bestOffer =
            minimum && minimum.count > 1 && minimum.winners.length === 1
              ? minimum.winners[0].offer
              : undefined
          return (
            <div key={key}>
              {heading && (
                <h4 className="text-xs font-medium text-muted-foreground">
                  {heading}
                </h4>
              )}
              <ul
                aria-label={
                  heading || t("groupQuotes.view", { count: groups.length })
                }
                className="divide-y"
              >
                {rows.map((row) =>
                  row.offer.scope.kind === "source" ? null : (
                    <ModelGroupQuoteRow
                      key={row.offer.scope.id}
                      row={row}
                      currentGroup={currentGroup}
                      onSelect={onSelect}
                      isBestOffer={row.offer === bestOffer}
                      showRealPrice={showRealPrice}
                      exchangeRate={exchangeRate}
                      t={t}
                      rateLabels={rateLabels}
                      unitLabels={unitLabels}
                    />
                  ),
                )}
              </ul>
            </div>
          )
        })}
        {pricingSourceUrl && (
          <a
            href={pricingSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs underline underline-offset-2"
          >
            {t("scenario.source")}
          </a>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

type GroupQuoteRow = ModelOfferPrice &
  ReturnType<typeof getGroupRates> & { amount: number | null }

/** Shows the reference schedule, comparable quote, or published rates for one group. */
function ModelGroupQuoteRow({
  row: {
    offer,
    price,
    schedule,
    rates,
    hasConditions,
    publishedPriceText,
    publishedUnitPrices,
    amount,
  },
  currentGroup,
  onSelect,
  isBestOffer,
  showRealPrice,
  exchangeRate,
  t,
  rateLabels,
  unitLabels,
}: {
  row: GroupQuoteRow
  currentGroup?: string
  onSelect?: (group: string) => void
  isBestOffer: boolean
  showRealPrice: boolean
  exchangeRate: number
  t: TFunction<"modelList">
  rateLabels: ReturnType<typeof pricingRateItemLabels>
  unitLabels: ReturnType<typeof compactPricingRateUnitLabels>
}) {
  if (offer.scope.kind === "source") return null
  const quote = price?.quote
  const publishedPricing = price?.publishedPricing
  const { id: group, label: name } = offer.scope
  return (
    <li
      aria-current={group === currentGroup || undefined}
      className="grid gap-x-4 gap-y-1 py-density-2 text-sm @md:grid-cols-[minmax(9rem,1fr)_3fr]"
    >
      <div className="min-w-0 wrap-anywhere">
        {onSelect ? (
          <button
            type="button"
            className="cursor-pointer text-start text-link underline-offset-2 hover:underline aria-pressed:font-medium aria-pressed:text-foreground"
            aria-pressed={group === currentGroup}
            aria-label={t("groupQuotes.select", {
              group: name,
            })}
            onClick={() => {
              if (group !== currentGroup) onSelect(group)
            }}
          >
            {name}
          </button>
        ) : (
          <span className="font-medium">{name}</span>
        )}
        {offer.multiplier !== undefined && (
          <span className="ms-1 text-xs text-muted-foreground">
            {offer.multiplier}×
          </span>
        )}
      </div>
      {offer.scope.kind === "reference" ? (
        <div className="min-w-0 space-y-density-1 text-xs">
          {publishedPricing && schedule.length > 0 ? (
            <ModelPricingSchedule
              schedule={schedule}
              source={publishedPricing.source}
            />
          ) : publishedPriceText || !publishedUnitPrices?.length ? (
            <p className="whitespace-pre-line text-muted-foreground">
              {publishedPriceText || t("groupQuotes.unpublished")}
            </p>
          ) : null}
          {!!publishedUnitPrices?.length && (
            <ModelPublishedUnitPrices
              prices={publishedUnitPrices}
              isAvailableForUser
              showRealPrice={showRealPrice}
              exchangeRate={exchangeRate}
            />
          )}
          {publishedPricing?.source.rulesUnavailable && (
            <p className="text-muted-foreground">
              {t("unavailablePriceReasons.pricingRulesUnavailable")}
            </p>
          )}
        </div>
      ) : quote ? (
        <span className="tabular-nums">
          {amount !== null
            ? formatPrice(amount, quote.currency, 6)
            : t("scenario.noComparisonPrice")}
          {isBestOffer && (
            <span className="ms-2 text-xs text-muted-foreground">
              {t("scenario.lowest")}
            </span>
          )}
        </span>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <dl className="contents">
            {rates.map(([meter, rate]) => {
              const currency =
                !hasConditions &&
                Number.isFinite(exchangeRate) &&
                exchangeRate > 0
                  ? showRealPrice
                    ? CURRENCIES.CNY
                    : CURRENCIES.USD
                  : rate.currency
              const amount =
                currency === rate.currency
                  ? rate.amount
                  : currency === CURRENCIES.CNY
                    ? rate.amount * exchangeRate
                    : rate.amount / exchangeRate
              return (
                <div
                  key={meter}
                  className="flex flex-wrap items-baseline gap-x-1.5"
                >
                  <dt className="text-xs text-muted-foreground">
                    {rateLabels[meter as PriceMeter]}
                  </dt>
                  <dd className="tabular-nums">
                    {formatPriceCompact(amount, currency)}
                    {rate.unit === PRICE_RATE_UNITS.TOKEN
                      ? "/M"
                      : ` / ${unitLabels[rate.unit]}`}
                  </dd>
                </div>
              )
            })}
          </dl>
          {(hasConditions || rates.length === 0) && (
            <div className="text-xs text-muted-foreground">
              {hasConditions || !publishedPriceText
                ? t(
                    hasConditions
                      ? "scenario.conditional"
                      : "groupQuotes.unpublished",
                  )
                : publishedPriceText}
            </div>
          )}
        </div>
      )}
    </li>
  )
}
