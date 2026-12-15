import { ACCOUNT_KEY_RESOURCE_STATUSES as statuses } from "~/services/apiAdapters/contracts/accountKeyResource"
import { BANANAROUTER_KEY_STATUSES } from "~/services/apiService/bananarouter/constants"
import type { BananaRouterKey } from "~/services/apiService/bananarouter/keys"

/** Native editor identities shared by descriptors and their presentation policy. */
export const BANANAROUTER_KEY_EDITOR_FIELDS = {
  Name: "name",
  Groups: "groupIds",
  QuotaMode: "quotaMode",
  RequestLimit: "requestLimit",
  AmountLimit: "amountLimit",
  MaxRetries: "maxRetries",
  ExpiresAt: "expiresAt",
  Remark: "remark",
} as const

/** Inventory fact identities; the quota fact depends on the token's own mode. */
export const BANANAROUTER_KEY_FACT_FIELDS = {
  RequestLimit: "requestLimit",
  AmountLimit: "amountLimit",
  Groups: "groups",
} as const

/**
 * The console's own lifecycle mapping: `1` is active and `0` is disabled; a
 * passing `expiredAt` renders 已过期 in the console, which the shared status
 * already expresses.
 */
export const toKeyFactStatus = (key: BananaRouterKey) =>
  key.status === BANANAROUTER_KEY_STATUSES.Disabled
    ? statuses.Disabled
    : key.expiredAt && new Date(key.expiredAt).getTime() < Date.now()
      ? statuses.Expired
      : statuses.Enabled
