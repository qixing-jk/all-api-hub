import { useCallback, useEffect, useMemo, useState } from "react"

import { KEY_INVENTORY_CHECK_CONCURRENCY } from "~/features/KeyManagement/constants"
import {
  matchesKeyMask,
  matchesKeyResourceSearch,
  matchesKeyValue,
} from "~/features/KeyManagement/inventory/keyInventorySearch"
import type { NativeKeyManagementRow } from "~/features/KeyManagement/types"
import { getInHandResourceSecret } from "~/services/accounts/keys/accountKeyAuthenticationSecret"
import { resolveAccountKeyForUserCommand } from "~/services/accounts/keys/accountKeyCommands"
import {
  AccountRuntimeKeySecretUnavailableError,
  buildAccountKeyResourceRuntimeKeyFromFacts,
  formatAccountRuntimeKeyMaskForSite,
  hasLinkedRuntimeKeySecret,
  type AccountKeyResourceRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { accountRuntimeKeySecretCache } from "~/services/accounts/keys/accountRuntimeKeySecretCache"
import { canRecoverInventorySecret } from "~/services/accounts/keys/keyProductCapabilities"
import {
  formatOptionalSkPrefixSiteTokenAuthKey,
  formatOptionalSkPrefixSiteTokenComparableKey,
  hasUsableApiTokenKey,
  isMaskedApiTokenKey,
} from "~/services/accountTokens/apiTokenKey"
import { REQUEST_SCHEDULING_PRIORITIES } from "~/services/apiTransport/requestScheduling"
import { resolveSiteRequestLimitKey } from "~/services/apiTransport/siteRequestLimiter"
import type { DisplaySiteData } from "~/types"
import { mapWithConcurrency } from "~/utils/core/mapWithConcurrency"

type Candidate = {
  rowKey: string
  account: DisplaySiteData
  key: AccountKeyResourceRuntimeKey
}
type SearchResult = {
  run: symbol
  checked: ReadonlyMap<string, boolean>
  incomplete: boolean
  pending: boolean
}

const SEARCH_DELAY_MS = 400

type SearchInventory = {
  rows: readonly NativeKeyManagementRow[]
  accounts: readonly DisplaySiteData[]
  getLinkedKey?: (row: NativeKeyManagementRow) => string | undefined
}

/** Use the same linked-secret eligibility rule as the reveal action. */
function getLinkedSecret(
  row: NativeKeyManagementRow,
  key: AccountKeyResourceRuntimeKey,
  getLinkedKey: SearchInventory["getLinkedKey"],
) {
  const linked = getLinkedKey?.(row)
  return linked &&
    hasLinkedRuntimeKeySecret(linked, key.providerSecretAvailable)
    ? linked
    : undefined
}

/** Compute local matches and eligible reads without dispatching provider requests. */
function planKeySearch(
  query: string,
  { rows, accounts, getLinkedKey }: SearchInventory,
) {
  const local = new Map<string, boolean>()
  const automatic: Candidate[] = []
  const opaque: Candidate[] = []
  const remaining: Candidate[] = []
  if (!query) return { local, automatic, remaining }
  const canRead = !isMaskedApiTokenKey(query) && !/\s/.test(query)
  const byId = new Map(accounts.map((account) => [account.id, account]))
  for (const row of rows) {
    const { facts, rowKey } = row
    const account = byId.get(row.accountId)
    if (
      !account ||
      account.id !== facts.ref.accountId ||
      account.siteType !== facts.ref.siteType
    )
      continue
    const key = buildAccountKeyResourceRuntimeKeyFromFacts(account, facts)
    const recoverable = canRecoverInventorySecret(
      account.siteType,
      facts.runtimeKey?.secretAvailable,
    )
    const inHand =
      getInHandResourceSecret(key, account.token) ??
      (recoverable
        ? accountRuntimeKeySecretCache.peek(account, key)
        : undefined)
    const secret = inHand || getLinkedSecret(row, key, getLinkedKey)
    if (secret) {
      local.set(rowKey, matchesKeyValue(query, secret, account.siteType))
      continue
    }
    if (
      !recoverable ||
      !canRead ||
      matchesKeyResourceSearch(query, { ...facts, keyMask: undefined })
    )
      continue

    const candidate = { rowKey, account, key }
    remaining.push(candidate)
    const mask = formatAccountRuntimeKeyMaskForSite(key)
    if (
      !mask ||
      (!mask.suffix &&
        !formatOptionalSkPrefixSiteTokenComparableKey(
          mask.prefix,
          account.siteType,
        ))
    ) {
      opaque.push(candidate)
    } else if (
      matchesKeyMask(
        formatOptionalSkPrefixSiteTokenAuthKey(query, account.siteType),
        mask,
      )
    )
      automatic.push(candidate)
  }
  // Allow one batch of opaque rows. Confirmed edge matches are always targeted.
  if (opaque.length <= KEY_INVENTORY_CHECK_CONCURRENCY)
    automatic.push(...opaque)
  return { local, automatic, remaining }
}

/** Search without changing card visibility. A new plan cancels the previous scan. */
export function useKeySecretSearch({
  search,
  rows,
  accounts,
  getLinkedKey,
}: SearchInventory & { search: string }) {
  const query = search.trim()
  const [result, setResult] = useState<SearchResult>()
  const [request, setRequest] = useState<{
    generation: symbol
    run: symbol
    checked?: ReadonlyMap<string, boolean>
  }>()
  const { local, automatic, remaining, generation } = useMemo(
    () => ({
      ...planKeySearch(query, { rows, accounts, getLinkedKey }),
      generation: Symbol(),
    }),
    [accounts, getLinkedKey, query, rows],
  )

  // A manual scan belongs to exactly one query and filter snapshot, including on retry.
  const full = request?.generation === generation ? request : undefined
  const run = full?.run ?? generation
  const candidates = full ? remaining : automatic
  const current = result?.run === run ? result : undefined
  const pending = candidates.length > 0 && current?.pending !== false

  useEffect(() => {
    if (!candidates.length) return
    const controller = new AbortController()
    const { signal } = controller
    const check = async () => {
      const checked = new Map(full?.checked)
      // Stop adding work to a throttled site. The shared transport owns Retry-After.
      const throttled = new Set<string>()
      let incomplete = false
      await mapWithConcurrency(
        candidates,
        KEY_INVENTORY_CHECK_CONCURRENCY,
        async ({ rowKey, account, key }) => {
          if (signal.aborted || checked.has(rowKey)) return
          const origin = resolveSiteRequestLimitKey(account.baseUrl)
          if (throttled.has(origin)) {
            incomplete = true
            return
          }
          try {
            const resolved = await resolveAccountKeyForUserCommand(
              account,
              key,
              {
                abortSignal: signal,
                shareInventoryRead: true,
                requestScheduling: {
                  priority: full
                    ? REQUEST_SCHEDULING_PRIORITIES.Foreground
                    : REQUEST_SCHEDULING_PRIORITIES.Background,
                },
              },
            )
            if (signal.aborted) return
            if (!hasUsableApiTokenKey(resolved.secret)) {
              incomplete = true
              return
            }
            const match = matchesKeyValue(
              query,
              resolved.secret,
              account.siteType,
            )
            checked.set(rowKey, match)
            if (match)
              setResult({
                run,
                checked: new Map(checked),
                incomplete,
                pending: true,
              })
          } catch (error) {
            if (signal.aborted) return
            incomplete = true
            if (
              error instanceof AccountRuntimeKeySecretUnavailableError &&
              error.rateLimited
            ) {
              throttled.add(origin)
            }
          }
        },
      )
      if (!signal.aborted)
        setResult({ run, checked, incomplete, pending: false })
    }
    const timer = setTimeout(() => void check(), full ? 0 : SEARCH_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [candidates, full, run, query])

  const canSearchAll =
    !pending && remaining.length > (current?.checked.size ?? 0)
  const searchAll = () => {
    if (canSearchAll)
      setRequest({ generation, run: Symbol(), checked: current?.checked })
  }
  const waiting = useMemo(
    () => new Set(pending ? candidates.map(({ rowKey }) => rowKey) : []),
    [pending, candidates],
  )
  const matches = useCallback(
    (
      row: NativeKeyManagementRow,
      groups?: readonly string[],
      localMatch?: boolean,
    ) => {
      const verified =
        local.get(row.rowKey) ??
        (current?.checked ?? full?.checked)?.get(row.rowKey)
      if (verified) return true
      // Only use mask-only candidates when disclosure is unavailable or failed.
      if (
        row.facts.keyMask &&
        (verified === false || waiting.has(row.rowKey))
      ) {
        return matchesKeyResourceSearch(
          query,
          { ...row.facts, keyMask: undefined },
          groups,
        )
      }
      return localMatch ?? matchesKeyResourceSearch(query, row.facts, groups)
    },
    [current, full, local, query, waiting],
  )
  return {
    matches,
    pending,
    incomplete: !!current?.incomplete,
    canSearchAll,
    searchAll,
    onSearchAllKeys:
      canSearchAll && !current?.incomplete ? searchAll : undefined,
  }
}
