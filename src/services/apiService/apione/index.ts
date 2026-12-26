import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import type {
  AccountData,
  ApiServiceAccountRequest,
} from "~/services/accounts/accountDataModel"
import {
  accountBalanceObservation,
  accountBalanceScope,
} from "~/services/accounts/balanceSnapshot"
import { createUnavailableTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { balancePosition } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BALANCE_NATURES,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
  WALLET_BALANCE_COLLECTION_KEY,
} from "~/services/amounts/financialConstants"
import { ACCOUNT_TODAY_METRIC_REASONS } from "~/types/accountTodayStats"

import { APIONE_WALLET_PATH, fetchApioneWallet } from "./console"

export { fetchApioneUserInfo } from "./console"

/** Only personal pay-as-you-go USD belongs in the saved wallet. */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  const identity = await fetchApioneWallet(request)
  const scope = accountBalanceScope(request, {
    walletId: String(identity.id),
  })
  const asset = { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD }
  const observedAt = Date.now()
  return {
    ...accountBalanceObservation(
      scope,
      [
        balancePosition({
          id: "balance",
          collectionKey: WALLET_BALANCE_COLLECTION_KEY,
          scope,
          asset,
          nature: BALANCE_NATURES.Prepaid,
          value: identity.balanceUsd,
          observedAt,
          source: {
            adapter: SITE_TYPES.APIONE,
            operation: APIONE_WALLET_PATH,
            contractVersion: "wallet-usd/v1",
            kind: EVIDENCE_KINDS.Reported,
            inputs: ["Personal balance"],
          },
        }),
      ],
      observedAt,
      FINANCIAL_ENUMERATION.Complete,
    ),
    today_quota_consumption: 0,
    today_requests_count: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_income: 0,
    todayStatsAvailability: createUnavailableTodayStatsAvailability(
      ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
    ),
    checkIn: request.checkIn,
  }
}
