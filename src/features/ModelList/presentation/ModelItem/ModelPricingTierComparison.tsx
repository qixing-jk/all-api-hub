import { isEqual } from "lodash-es"
import type { CSSProperties, ReactNode } from "react"
import { useTranslation } from "react-i18next"

import {
  formatProjectedPrice,
  projectPrice,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import {
  getPriceRateTextClass,
  pricingRateItemLabels,
  pricingRateUnitLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { cn } from "~/lib/utils"
import type {
  PriceMeter,
  PriceRate,
  PricingPlan,
} from "~/services/modelPricing/pricingPlan"
import { formatPrice } from "~/services/models/utils/modelPricing"

const wideColumns = "[@container(min-width:34rem)]:grid-cols-(--tier-columns)"

/** Compare published tiers in shared columns, with labelled rates on narrow cards. */
export function ModelPricingTierComparison({
  meters,
  routeUnit,
  variants,
  rows,
  baseRates,
  isAvailableForUser,
  priceDisplay = {},
  exchangeRate,
}: {
  meters: PriceMeter[]
  variants?: string[]
  routeUnit?: PriceRate["unit"]
  rows: {
    id: string
    label: string
    matched?: boolean
    conditions: ReactNode
    rates: PricingPlan["rates"]
    cells?: Map<string, PriceRate>
  }[]
  baseRates?: PricingPlan["rates"]
  isAvailableForUser: boolean
  priceDisplay?: PriceDisplay
  exchangeRate?: number
}) {
  const { t } = useTranslation("modelList")
  const labels = pricingRateItemLabels(t)
  const unit = routeUnit
    ? pricingRateUnitLabels(t)[routeUnit]
    : t("scenario.perMillionTokens")
  const headers = variants ?? meters.map((meter) => labels[meter])
  const columns = {
    "--tier-columns": `minmax(8.5rem, 1.55fr) repeat(${headers.length}, minmax(0, 1fr))`,
  } as CSSProperties

  return (
    <div className="@container">
      {routeUnit && (
        <p className="px-3 text-muted-foreground [@container(min-width:34rem)]:hidden">
          {t("scenario.tiered")} · {unit}
        </p>
      )}
      <div
        role="table"
        aria-label={t("scenario.tiered")}
        style={columns}
        className={cn(
          "divide-y divide-border",
          !routeUnit && "rounded-md border border-border",
        )}
      >
        <div
          role="row"
          className={cn(
            "hidden items-end text-muted-foreground [@container(min-width:34rem)]:grid",
            routeUnit
              ? "border-t border-border-subtle font-medium"
              : "rounded-t-md bg-surface-subtle",
            wideColumns,
          )}
        >
          <div role="columnheader" className="px-3 py-density-2">
            {t("scenario.tiered")} · {routeUnit ? unit : `/ ${unit}`}
          </div>
          {headers.map((header, index) => (
            <div
              key={variants ? header : meters[index]}
              role="columnheader"
              className="px-2 py-density-2 text-right wrap-anywhere"
            >
              {!variants && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "me-1.5 inline-block size-1.5 rounded-full bg-current align-middle",
                    getPriceRateTextClass(meters[index]!),
                  )}
                />
              )}
              {header}
            </div>
          ))}
        </div>
        {rows.map(({ id, label, conditions, rates, cells, matched }) => (
          <div
            key={id}
            role="row"
            className={cn(
              "grid grid-cols-2",
              matched && "bg-primary-soft",
              wideColumns,
              routeUnit && rates === baseRates && "bg-surface-subtle",
            )}
          >
            <div
              role="rowheader"
              aria-label={label}
              className="col-span-full min-w-0 px-3 py-density-2 [@container(min-width:34rem)]:col-span-1"
            >
              {conditions}
            </div>
            {headers.map((header, index) => {
              const meter = meters[variants ? 0 : index]!
              const rate = cells ? cells.get(header) : rates[meter]
              const base = baseRates?.[meter]
              const sameAsBase =
                routeUnit && rate && rates !== baseRates && isEqual(base, rate)
              const differsFromBase =
                base &&
                rate &&
                rate.currency === base.currency &&
                rate.amount !== base.amount
              const projection =
                rate && projectPrice(rate, priceDisplay, exchangeRate)
              const formatted =
                projection &&
                formatProjectedPrice(t, projection, (value, currency) =>
                  formatPrice(
                    value,
                    currency,
                    projection.converted && !routeUnit ? 6 : 4,
                  ),
                )
              return (
                <div
                  key={variants ? header : meter}
                  role="cell"
                  className={cn(
                    "min-w-0 px-3 py-density-1 wrap-anywhere tabular-nums [@container(min-width:34rem)]:px-2 [@container(min-width:34rem)]:py-density-2 [@container(min-width:34rem)]:text-right",
                    !rate &&
                      "hidden text-muted-foreground [@container(min-width:34rem)]:block",
                  )}
                >
                  {sameAsBase ? (
                    <span className="text-muted-foreground">
                      <span className="block [@container(min-width:34rem)]:hidden">
                        {header}
                      </span>
                      {t("groupQuotes.sameAsBase")}
                    </span>
                  ) : rate ? (
                    <>
                      <span className="block text-muted-foreground [@container(min-width:34rem)]:hidden">
                        {header}
                      </span>
                      <span
                        className={cn(
                          "wrap-anywhere",
                          differsFromBase && "font-semibold",
                          isAvailableForUser
                            ? "text-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        {formatted?.value}
                      </span>
                      <span className="text-muted-foreground [@container(min-width:34rem)]:hidden">
                        {!routeUnit && "/M"}
                      </span>
                      {formatted?.secondary && (
                        <span className="block text-xs text-muted-foreground">
                          {formatted.secondary}
                        </span>
                      )}
                      {!!rate.freeQuantity && (
                        <span className="block text-muted-foreground">
                          {t("scenario.freeQuantity", {
                            value: rate.freeQuantity,
                          })}
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">
                        {t("scenario.unspecified")}
                      </span>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
