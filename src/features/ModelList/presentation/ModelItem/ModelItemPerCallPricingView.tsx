import { useTranslation } from "react-i18next"

import { CURRENCIES } from "~/constants/money"
import {
  PriceRateView,
  PriceView,
} from "~/features/ModelList/presentation/ModelItem/ModelItemPicingView"
import {
  formatProjectedPrice,
  projectPrice,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import type { PerCallPrice } from "~/services/modelList/pricingModel"
import { formatPriceCompact } from "~/services/models/utils/modelPricing"

interface ModelItemPerCallPricingViewProps {
  perCallPrice: PerCallPrice
  isAvailableForUser: boolean
  exchangeRate?: number
  priceDisplay?: PriceDisplay
  tokenBillingType: boolean
}

export const ModelItemPerCallPricingView = ({
  perCallPrice,
  isAvailableForUser,
  exchangeRate,
  priceDisplay,
  tokenBillingType,
}: ModelItemPerCallPricingViewProps) => {
  const { t } = useTranslation("modelList")
  if (typeof perCallPrice === "number") {
    if (tokenBillingType && perCallPrice === 0) return null
    return (
      <PriceRateView
        isAvailableForUser={isAvailableForUser}
        items={[
          {
            key: "request",
            label: t("scenario.rateItems.request"),
            ...formatProjectedPrice(
              t,
              projectPrice(
                { amount: perCallPrice, currency: CURRENCIES.USD },
                priceDisplay ?? {},
                exchangeRate,
              ),
              formatPriceCompact,
            ),
            suffix: ` / ${t("scenario.requestUnit")}`,
            className: "text-pricing-per-call",
          },
        ]}
      />
    )
  } else {
    return (
      <PriceView
        prices={perCallPrice}
        exchangeRate={exchangeRate}
        priceDisplay={priceDisplay}
        tokenBillingType={tokenBillingType}
        isAvailableForUser={isAvailableForUser}
        formatPriceCompact={formatPriceCompact}
      />
    )
  }
}
