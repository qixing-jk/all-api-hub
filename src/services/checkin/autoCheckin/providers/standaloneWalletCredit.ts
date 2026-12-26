import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import {
  STANDALONE_CHECK_IN_ENDPOINT,
  type STANDALONE_CALENDARS,
} from "~/services/apiService/sub2api/checkin/standaloneCheckInProtocol"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import type { SiteAccount } from "~/types"

/** Credits belong to the calendar and origin that confirmed the grant. */
export function standaloneWalletCredit(
  site: SiteAccount,
  calendar: (typeof STANDALONE_CALENDARS)[keyof typeof STANDALONE_CALENDARS],
  amount: string | number,
) {
  return accountAward(site, {
    id: "amount",
    operation: STANDALONE_CHECK_IN_ENDPOINT,
    field: "amount",
    value: amount,
    asset: {
      kind: ASSET_KINDS.Quota,
      id: `${calendar}:${new URL(site.site_url).origin}:credits`,
      label: "credits",
      displayLabel: "credits",
      displayScale: 1,
    },
    target: AWARD_TARGETS.Wallet,
    fulfillment: AWARD_FULFILLMENT.Credited,
  })
}
