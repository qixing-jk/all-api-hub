import type { AccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import type { DisplayAccountApiSnapshot } from "~/services/accounts/utils/apiServiceRequest"
import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import type {
  AccountKeyResourceFacts,
  AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { accountKeyResourceRefIdentity } from "~/services/apiAdapters/nativeResources/accountKeyResourceInventory"
import {
  SharedRead,
  type ScheduledReadOptions,
} from "~/services/apiTransport/requestScheduling"

type Read = {
  account: DisplayAccountApiSnapshot
  scopeKey: string
  mask: AccountKeyResourceRuntimeKey["keyMask"]
  createdAt?: number
  pending: Map<string, SharedRead<string>>
  secret?: string
}

const sameLogin = (
  previous: DisplayAccountApiSnapshot,
  account: DisplayAccountApiSnapshot,
) =>
  previous.id === account.id &&
  previous.siteType === account.siteType &&
  previous.baseUrl === account.baseUrl &&
  previous.userId === account.userId &&
  previous.authType === account.authType &&
  previous.token === account.token &&
  previous.cookieAuthSessionCookie === account.cookieAuthSessionCookie &&
  previous.aimlApiKey === account.aimlApiKey

const sameKey = (entry: Read, mask: Read["mask"], createdAt?: number) =>
  entry.mask?.prefix === mask?.prefix &&
  entry.mask?.suffix === mask?.suffix &&
  entry.createdAt === createdAt

/** Page-local reads survive list refreshes that reconstruct the same native reference. */
export function createAccountRuntimeKeySecretCache() {
  const reads = new Map<string, Read>()
  const lookup = (
    account: DisplayAccountApiSnapshot,
    key: AccountKeyResourceRuntimeKey,
  ) => {
    const entry = reads.get(accountKeyResourceRefIdentity(key.resourceRef))
    if (!entry || key.providerSecretAvailable === false) return
    if (
      !sameLogin(entry.account, account) ||
      !sameKey(entry, key.keyMask, key.createdAt)
    )
      return
    return entry
  }

  /** Only a complete, unfiltered inventory can establish that a key disappeared. */
  const syncInventory = (
    account: DisplayAccountApiSnapshot,
    scopeKey: string,
    rows: readonly AccountKeyResourceFacts[],
  ) => {
    if (!reads.size) return
    const current = new Map(
      rows.map((row) => [accountKeyResourceRefIdentity(row.ref), row]),
    )
    for (const [id, entry] of reads) {
      if (entry.account.id !== account.id) continue
      if (!sameLogin(entry.account, account)) {
        reads.delete(id)
        continue
      }
      if (entry.scopeKey !== scopeKey) continue
      const row = current.get(id)
      if (
        !row ||
        row.runtimeKey?.secretAvailable === false ||
        (row.runtimeSecret && hasUsableApiTokenKey(row.runtimeSecret)) ||
        !sameKey(entry, row.keyMask, row.runtimeKey?.createdAt)
      )
        reads.delete(id)
    }
  }

  const resolve = (
    account: DisplayAccountApiSnapshot,
    key: AccountKeyResourceRuntimeKey,
    load: (options: Required<ScheduledReadOptions>) => Promise<string>,
    options: ScheduledReadOptions & {
      executionScope?: string
      onCacheHit?: () => void
    } = {},
  ): Promise<string> => {
    if (options.signal?.aborted) return Promise.reject(options.signal.reason)
    const existing = lookup(account, key)
    if (existing?.secret) {
      options.onCacheHit?.()
      return Promise.resolve(existing.secret)
    }
    const scope = options.executionScope ?? ""
    const pending = existing?.pending.get(scope)
    if (pending && !pending.signal.aborted) {
      options.onCacheHit?.()
      return pending.read(options)
    }

    const ref = accountKeyResourceRefIdentity(key.resourceRef)
    const entry: Read = existing ?? {
      pending: new Map(),
      account: {
        id: account.id,
        siteType: account.siteType,
        baseUrl: account.baseUrl,
        userId: account.userId,
        authType: account.authType,
        token: account.token,
        cookieAuthSessionCookie: account.cookieAuthSessionCookie,
        aimlApiKey: account.aimlApiKey,
      },
      scopeKey: key.resourceRef.scopeKey,
      mask: key.keyMask,
      createdAt: key.createdAt,
    }
    const evict = () => {
      if (reads.get(ref) === entry) reads.delete(ref)
    }
    const read = new SharedRead<string>(async (shared) => {
      try {
        const secret = await load(shared)
        if (!shared.signal.aborted && hasUsableApiTokenKey(secret)) {
          entry.secret = secret
        }
        return secret
      } finally {
        if (entry.pending.get(scope) === read) entry.pending.delete(scope)
        if (!entry.secret && !entry.pending.size) evict()
      }
    })
    entry.pending.set(scope, read)
    reads.set(ref, entry)
    return read.read(options)
  }

  return {
    resolve,
    syncInventory,
    invalidate: (ref: AccountKeyResourceRef) =>
      reads.delete(accountKeyResourceRefIdentity(ref)),
    peek: (
      account: DisplayAccountApiSnapshot,
      key: AccountKeyResourceRuntimeKey,
    ) => lookup(account, key)?.secret,
  }
}

export const accountRuntimeKeySecretCache = createAccountRuntimeKeySecretCache()
