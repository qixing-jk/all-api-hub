import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { CURRENCIES } from "~/constants/money"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import {
  BALANCE_PURPOSES,
  getDisplayBalancePortfolio,
} from "~/services/accounts/metrics/balanceProjection"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import { getDisplayCurrency } from "~/services/preferences/currencyDisplay"
import type { DisplaySiteData } from "~/types"
import { formatBalanceAmount } from "~/utils/core/money"

import { useBalanceAsOf } from "./useBalanceAsOf"

/** Keep the main balance and the separately displayed legacy reference on one snapshot. */
export function useBalancePortfolio(sites: DisplaySiteData[]) {
  const { i18n } = useTranslation("account")
  const {
    currencyType,
    currencyDisplay = currencyType,
    updateCurrencyDisplay,
  } = useUserPreferencesContext()
  const displayCurrency = getDisplayCurrency(currencyDisplay, currencyType)
  const referenceCurrency = displayCurrency ?? CURRENCIES.USD
  const asOf = useBalanceAsOf(sites)
  const portfolio = useMemo(
    () => getDisplayBalancePortfolio(sites, BALANCE_PURPOSES.Available, asOf),
    [sites, asOf],
  )
  const referenceText = portfolio.referenceUsd
    ? formatBalanceAmount(
        {
          asset: { kind: ASSET_KINDS.Currency, code: referenceCurrency },
          value: portfolio.referenceUsd[referenceCurrency],
        },
        i18n.language,
      )
    : undefined
  return {
    sites,
    asOf,
    portfolio,
    referenceText,
    referenceCurrency,
    displayCurrency,
    currencyDisplay,
    updateCurrencyDisplay,
  }
}
