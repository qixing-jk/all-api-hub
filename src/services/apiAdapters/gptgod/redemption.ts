import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import { GPTGOD_CREDIT_ASSET } from "~/services/accountSiteDefinitions/identifiers"
import { confirmedAward } from "~/services/amounts/awards"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
  EVIDENCE_KINDS,
} from "~/services/amounts/financialConstants"
import type { RedemptionCapability } from "~/services/apiAdapters/contracts/redemption"
import { NATIVE_RESOURCE_MUTATION_CERTAINTIES } from "~/services/apiAdapters/contracts/resourceNative"
import { runNativeResourceMutation } from "~/services/apiAdapters/nativeResources/mutation"
import { GPTGOD_ENDPOINTS } from "~/services/apiService/gptgod/constants"
import { redeemGptGodCode } from "~/services/apiService/gptgod/redemption"
import { RedemptionOutcomeUncertainError } from "~/services/redemption/errors"
import { t } from "~/utils/i18n/core"

/**
 * Redeems a native CDKey for the account's credit wallet.
 *
 * The console answers an accepted code without guaranteeing a credit amount.
 * A reported grant stays a reported fact; a wallet delta established by the
 * surrounding readback is marked as derived. A request dispatched without a
 * definite response is reported as an uncertain one-time claim rather than a
 * retryable failure.
 */
export const gptGodRedemption: RedemptionCapability = {
  async redeem({ request, code }) {
    const mutation = await runNativeResourceMutation({
      request,
      execute: (mutationRequest) => redeemGptGodCode(mutationRequest, code),
      mapFailure: (error) => error,
    })
    if (mutation.certainty === NATIVE_RESOURCE_MUTATION_CERTAINTIES.NotApplied)
      throw mutation.failure
    if (mutation.certainty !== NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied)
      throw new RedemptionOutcomeUncertainError(
        t("redemptionAssist:messages.redemptionUncertain"),
      )

    const result = mutation.value
    if (result.creditsGranted === null)
      return {
        awards: [],
        message: t("redemptionAssist:messages.redeemedUnknownAmount"),
      }

    const derived = result.source === "derived"
    return {
      ...(result.message ? { message: result.message } : {}),
      awards: [
        confirmedAward({
          id: "credits",
          asset: { kind: ASSET_KINDS.Quota, ...GPTGOD_CREDIT_ASSET },
          value: result.creditsGranted,
          source: {
            adapter: "gptgod",
            operation: GPTGOD_ENDPOINTS.Redeem,
            contractVersion: "1",
            kind: derived ? EVIDENCE_KINDS.Derived : EVIDENCE_KINDS.Reported,
            inputs: derived
              ? [
                  `${GPTGOD_ENDPOINTS.Info}:tokens:before`,
                  `${GPTGOD_ENDPOINTS.Info}:tokens:after`,
                ]
              : ["data.credits"],
          },
          scope: accountBalanceScope(request),
          observedAt: Date.now(),
          // A reported grant has not been confirmed in the wallet; a readback
          // delta observed the credit in the same native balance.
          target: derived ? AWARD_TARGETS.Wallet : AWARD_TARGETS.Unknown,
          fulfillment: derived
            ? AWARD_FULFILLMENT.Credited
            : AWARD_FULFILLMENT.Unknown,
        }),
      ],
    }
  },
}
