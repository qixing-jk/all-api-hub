import type { CSSProperties, ReactNode } from "react"
import { useTranslation } from "react-i18next"

import {
  getPriceRateTextClass,
  pricingRateItemLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { cn } from "~/lib/utils"
import type {
  PriceMeter,
  PricingPlan,
} from "~/services/modelPricing/pricingPlan"
import { formatPrice } from "~/services/models/utils/modelPricing"

const wideColumns = "[@container(min-width:34rem)]:grid-cols-(--tier-columns)"

/** Compare published token tiers in shared columns, with labelled rates on narrow cards. */
export function ModelPricingTierComparison({
  meters,
  rows,
  baseRates,
  isAvailableForUser,
}: {
  meters: PriceMeter[]
  rows: {
    id: string
    label: string
    conditions: ReactNode
    rates: PricingPlan["rates"]
  }[]
  baseRates?: PricingPlan["rates"]
  isAvailableForUser: boolean
}) {
  const { t } = useTranslation("modelList")
  const labels = pricingRateItemLabels(t)
  const columns = {
    "--tier-columns": `minmax(8.5rem, 1.55fr) repeat(${meters.length}, minmax(0, 1fr))`,
  } as CSSProperties

  return (
    <div className="@container">
      <div
        role="table"
        aria-label={t("scenario.tiered")}
        style={columns}
        className="divide-y divide-border rounded-md border border-border"
      >
        <div
          role="row"
          className={cn(
            "hidden items-end rounded-t-md bg-surface-subtle text-muted-foreground [@container(min-width:34rem)]:grid",
            wideColumns,
          )}
        >
          <div role="columnheader" className="px-3 py-density-2">
            {t("scenario.tiered")} · / {t("scenario.perMillionTokens")}
          </div>
          {meters.map((meter) => (
            <div
              key={meter}
              role="columnheader"
              className="px-2.5 py-density-2 text-right wrap-anywhere"
            >
              {labels[meter]}
            </div>
          ))}
        </div>
        {rows.map(({ id, label, conditions, rates }) => (
          <div
            key={id}
            role="row"
            className={cn("grid grid-cols-2", wideColumns)}
          >
            <div
              role="rowheader"
              aria-label={label}
              className="col-span-full min-w-0 px-3 py-density-2 [@container(min-width:34rem)]:col-span-1"
            >
              {conditions}
            </div>
            {meters.map((meter) => {
              const rate = rates[meter]
              const base = baseRates?.[meter]
              const differsFromBase =
                base &&
                rate &&
                rate.currency === base.currency &&
                rate.amount !== base.amount
              return (
                <div
                  key={meter}
                  role="cell"
                  className={cn(
                    "min-w-0 px-2.5 py-density-2 tabular-nums [@container(min-width:34rem)]:text-right",
                    differsFromBase && "font-semibold",
                    !rate &&
                      "hidden text-muted-foreground [@container(min-width:34rem)]:block",
                  )}
                >
                  {rate ? (
                    <>
                      <span className="block text-muted-foreground [@container(min-width:34rem)]:hidden">
                        {labels[meter]}
                      </span>
                      <span
                        className={cn(
                          "wrap-anywhere",
                          isAvailableForUser
                            ? getPriceRateTextClass(meter)
                            : "text-muted-foreground",
                        )}
                      >
                        {formatPrice(rate.amount, rate.currency)}
                      </span>
                      <span className="text-muted-foreground [@container(min-width:34rem)]:hidden">
                        /M
                      </span>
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
