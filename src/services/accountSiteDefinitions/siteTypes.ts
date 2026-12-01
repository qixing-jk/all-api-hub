import {
  type ACCOUNT_SITE_TYPE_ORDER,
  type MANAGED_SITE_TYPE_ORDER,
} from "./definitions"
import { SITE_TYPES } from "./identifiers"
import { getAccountSiteTypeValues, getManagedSiteTypeValues } from "./registry"

export {
  AIHUBMIX_API_ORIGIN,
  AIHUBMIX_HOSTNAMES,
  AIHUBMIX_WEB_ORIGIN,
  MIDCODE_HOSTNAMES,
  MIDCODE_WEB_ORIGIN,
  NOVITA_HOSTNAMES,
  NOVITA_WEB_ORIGIN,
  OPENROUTER_HOSTNAMES,
  OPENROUTER_WEB_ORIGIN,
  SHAREDCHAT_HOSTNAMES,
} from "./identifiers"

export { SITE_TYPES }

export type AccountSiteType = (typeof ACCOUNT_SITE_TYPE_ORDER)[number]
export const ACCOUNT_SITE_TYPES = getAccountSiteTypeValues() as readonly [
  ...typeof ACCOUNT_SITE_TYPE_ORDER,
]
export const ACCOUNT_SITE_TYPE_VALUES = [...ACCOUNT_SITE_TYPES]

/** Returns whether the value resolves to the unknown account-site fallback. */
export function isUnknownAccountSiteType(value: unknown): boolean {
  return value === SITE_TYPES.UNKNOWN
}

export type ManagedSiteType = (typeof MANAGED_SITE_TYPE_ORDER)[number]
export const MANAGED_SITE_TYPES = getManagedSiteTypeValues() as readonly [
  ...typeof MANAGED_SITE_TYPE_ORDER,
]

export type SiteType = AccountSiteType | ManagedSiteType
