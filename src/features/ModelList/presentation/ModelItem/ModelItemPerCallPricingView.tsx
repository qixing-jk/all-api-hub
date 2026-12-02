import { useTranslation } from "react-i18next"

import {
  PriceRateView,
  PriceView,
} from "~/features/ModelList/presentation/ModelItem/ModelItemPicingView"
import type { PerCallPrice } from "~/services/modelList/pricingModel"
import {
  formatPriceCompact,
  resolvePriceAmount,
} from "~/services/models/utils/modelPricing"

interface ModelItemPerCallPricingViewProps {
  perCallPrice: PerCallPrice
  isAvailableForUser: boolean
  exchangeRate: number
  showRealPrice: boolean
  tokenBillingType: boolean
}

export const ModelItemPerCallPricingView = ({
  perCallPrice,
  isAvailableForUser,
  exchangeRate,
  showRealPrice,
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
            value: showRealPrice
              ? formatPriceCompact(
                  resolvePriceAmount(perCallPrice, "CNY", exchangeRate),
                  "CNY",
                )
              : formatPriceCompact(perCallPrice, "USD"),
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
        showRealPrice={showRealPrice}
        tokenBillingType={tokenBillingType}
        isAvailableForUser={isAvailableForUser}
        formatPriceCompact={formatPriceCompact}
      />
    )
  }
}
