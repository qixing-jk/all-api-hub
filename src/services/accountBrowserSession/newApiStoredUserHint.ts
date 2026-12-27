import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import {
  getAccountSiteDefinition,
  type AccountSiteDefinitionOnboardingMetadata,
  type AccountSiteType,
} from "~/services/accountSiteDefinitions"
import {
  A6API_USER_ID_KEY,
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
const STORED_USER_HINT_KINDS = {
  ...BROWSER_USER_STORES,
  Compatible: "compatible-user",
  A6Api: "a6api-user-id",
} as const

type StoredUserHint = {
  kind: (typeof STORED_USER_HINT_KINDS)[keyof typeof STORED_USER_HINT_KINDS]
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
  STORED_USER_HINT_KINDS.Compatible,
  "user",
  (record) => record,
)

// https://api.apiyi.com/ (v29.8.9) and https://api2.laozhang.ai/ (v31.1.5)
// store their dashboard user in USER_STATE.user. Callers select identity fields;
// the page's X-S-Token is unnecessary for cookie API reads.
export const apiyiStoredUserHint = createStoredUserHint(
  STORED_USER_HINT_KINDS.ApiYi,
  "USER_STATE",
  (record) => (isRecord(record?.user) ? record.user : null),
)

// The current V-API dashboard at https://gpt.ge uses this Zustand envelope.
// Older deployments continue through the compatible `user` store.
export const vApiStoredUserHint = createStoredUserHint(
  STORED_USER_HINT_KINDS.VApi,
  "user-storage",
  (record) => {
    const state = record?.state
    return isRecord(state) && isRecord(state.user) ? state.user : null
  },
)

const qulinkStoredUserHint: StoredUserHint = {
  kind: STORED_USER_HINT_KINDS.Qulink,
  isPresent: () => readIdentityStorageString(QULINK_USER_ID_KEY) !== null,
  read: () => {
    const id = normalizeAccountIdentity(
      readIdentityStorageString(QULINK_USER_ID_KEY),
    )
    return id ? { id } : null
  },
}

/**
 * The ordinary A6API console uses this ID for New-Api-User. Its generic
 * `user` record can belong to the admin UI. Completion still verifies /self.
 */
function readA6ApiUserId() {
  for (const store of ["localStorage", "sessionStorage"] as const) {
    try {
      const id = Number(window[store].getItem(A6API_USER_ID_KEY))
      if (Number.isInteger(id) && id > 0) return id
    } catch {
      // Browser storage access can be restricted independently.
    }
  }
  return null
}

export const a6apiStoredUserHint: StoredUserHint = {
  kind: STORED_USER_HINT_KINDS.A6Api,
  isPresent: () => readA6ApiUserId() !== null,
  read: () => {
    const id = readA6ApiUserId()
    return id === null ? null : { id }
  },
}

/** Fall back only when the selected store has no record, before validating its identity. */
export function readStoredUserWithFallback(primary: StoredUserHint) {
  return (
    primary.read() ??
    (primary === compatibleStoredUserHint
      ? null
      : compatibleStoredUserHint.read())
  )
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
