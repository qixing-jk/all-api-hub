import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import {
  getAccountSiteDefinition,
  type AccountSiteDefinitionOnboardingMetadata,
  type AccountSiteType,
} from "~/services/accountSiteDefinitions"
import {
  BROWSER_USER_STORES,
  QULINK_USER_ID_KEY,
} from "~/services/accountSiteDefinitions/identifiers"
import { isRecord } from "~/utils/core/object"

import {
  readIdentityStorageRecord,
  readIdentityStorageString,
} from "./localIdentityState"

type PrimaryUserStorage = NonNullable<
  AccountSiteDefinitionOnboardingMetadata["browserUserStorage"]
>
type StoredUserHint = {
  kind: PrimaryUserStorage | "compatible-user"
  isPresent(): boolean
  read(): Record<string, unknown> | null
}

/** Reads only local identity hints, without authenticating or recovering a session. */
function createStoredUserHint(
  kind: StoredUserHint["kind"],
  key: string,
  selectUser: (
    record: Record<string, unknown> | null,
  ) => Record<string, unknown> | null,
): StoredUserHint {
  return {
    kind,
    isPresent: () => localStorage.getItem(key) !== null,
    read: () => selectUser(readIdentityStorageRecord(key)),
  }
}

export const compatibleStoredUserHint = createStoredUserHint(
  "compatible-user",
  "user",
  (record) => record,
)

// https://api.apiyi.com/ (v29.8.9) and https://api2.laozhang.ai/ (v31.1.5)
// store their dashboard user in USER_STATE.user. Callers select identity fields;
// the page's X-S-Token is unnecessary for cookie API reads.
export const apiyiStoredUserHint = createStoredUserHint(
  BROWSER_USER_STORES.ApiYi,
  "USER_STATE",
  (record) => (isRecord(record?.user) ? record.user : null),
)

// The current V-API dashboard at https://gpt.ge uses this Zustand envelope.
// Older deployments continue through the compatible `user` store.
export const vApiStoredUserHint = createStoredUserHint(
  BROWSER_USER_STORES.VApi,
  "user-storage",
  (record) => {
    const state = record?.state
    return isRecord(state) && isRecord(state.user) ? state.user : null
  },
)

const qulinkStoredUserHint: StoredUserHint = {
  kind: BROWSER_USER_STORES.Qulink,
  isPresent: () => readIdentityStorageString(QULINK_USER_ID_KEY) !== null,
  read: () => {
    const id = normalizeAccountIdentity(
      readIdentityStorageString(QULINK_USER_ID_KEY),
    )
    return id ? { id } : null
  },
}

const primaryStores: Record<PrimaryUserStorage, StoredUserHint> = {
  [BROWSER_USER_STORES.ApiYi]: apiyiStoredUserHint,
  [BROWSER_USER_STORES.VApi]: vApiStoredUserHint,
  [BROWSER_USER_STORES.Qulink]: qulinkStoredUserHint,
}

/** Shares the declared store between onboarding selection and passive verification. */
export function resolveNewApiStoredUserHint(siteType?: AccountSiteType) {
  const storage = siteType
    ? getAccountSiteDefinition(siteType)?.onboarding?.browserUserStorage
    : undefined
  return storage ? primaryStores[storage] : compatibleStoredUserHint
}
