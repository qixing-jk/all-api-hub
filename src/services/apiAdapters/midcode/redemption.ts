import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import { confirmedAward } from "~/services/amounts/awards"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
  EVIDENCE_KINDS,
} from "~/services/amounts/financialConstants"
import type { RedemptionCapability } from "~/services/apiAdapters/contracts/redemption"
import {
  MIDCODE_CREDITS_PER_CNY,
  MIDCODE_ENDPOINTS,
  MIDCODE_FINANCIAL_CONTRACT_VERSION,
} from "~/services/apiService/midcode/constants"
import { redeemMidcodeCode } from "~/services/apiService/midcode/redemption"

/** Redeem once and preserve the confirmed CNY wallet grant at native precision. */
export const midcodeRedemption: RedemptionCapability = {
  async redeem({ request, code }) {
    const result = await redeemMidcodeCode(request, code)
    return {
      awards: [
        confirmedAward({
          id: "credit",
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
          value: result.creditsGranted,
          nativeUnitsPerAsset: MIDCODE_CREDITS_PER_CNY,
          source: {
            adapter: SITE_TYPES.MIDCODE,
            operation: MIDCODE_ENDPOINTS.Redeem,
            contractVersion: MIDCODE_FINANCIAL_CONTRACT_VERSION,
            kind: EVIDENCE_KINDS.Reported,
            inputs: ["credits"],
          },
          scope: accountBalanceScope(request),
          observedAt: Date.now(),
          fulfillment: AWARD_FULFILLMENT.Credited,
          target: AWARD_TARGETS.Wallet,
        }),
      ],
    }
  },
}
