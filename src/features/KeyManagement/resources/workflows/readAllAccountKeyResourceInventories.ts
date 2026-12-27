import type { OpenResourceSession } from "~/features/KeyManagement/resources/workflows/accountKeyResourceControllerTypes"
import { awaitAbortable } from "~/features/KeyManagement/resources/workflows/accountKeyResourceWorkflowSupport"
import { createAccountBatchQueue } from "~/services/accounts/accountBatch"
import type {
  AccountKeyResourceFacts,
  AccountKeyScope,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { collectAccountKeyResourceInventory } from "~/services/apiAdapters/nativeResources/accountKeyResourceInventory"
import type { DisplaySiteData } from "~/types"
import { normalizeUrlForOriginKey } from "~/utils/core/urlParsing"

type AccountInventory = {
  rows: AccountKeyResourceFacts[]
  scope: AccountKeyScope | null
}

type InventoryReadOptions = {
  accounts: DisplaySiteData[]
  signal: AbortSignal
  openSession: OpenResourceSession
}

type InventoryResult = PromiseSettledResult<AccountInventory>
type AccountSettlement = { account: DisplaySiteData; result: InventoryResult }

const INVENTORY_UPDATE_INTERVAL_MS = 100
export const INVENTORY_FULFILLED = "fulfilled"

/** Read default scopes with bounded origin concurrency, reporting each account independently. */
export async function readAllAccountKeyResourceInventories({
  accounts,
  signal,
  openSession,
  onSettled,
}: InventoryReadOptions & {
  onSettled: (account: DisplaySiteData, result: InventoryResult) => void
}) {
  const readAccount = async (
    account: DisplaySiteData,
  ): Promise<AccountInventory> => {
    const session = await openSession(account, signal)
    if (!session) return { rows: [], scope: null }
    const scope = await awaitAbortable(
      session.resolveDefaultScope({ signal }),
      signal,
    )
    const collection = await awaitAbortable(
      session.openCollection(scope.scopeKey, { signal }),
      signal,
    )
    const rows = await collectAccountKeyResourceInventory(collection, {
      signal,
    })
    return { rows, scope }
  }

  const queue = createAccountBatchQueue()
  await Promise.all(
    accounts.map((account) => {
      const origin = normalizeUrlForOriginKey(account.baseUrl, {
        stripTrailingSlashes: false,
      })
      return queue.run(origin, async () => {
        if (signal.aborted) return
        const [result] = await Promise.allSettled([readAccount(account)])
        onSettled(account, result)
      })
    }),
  )
}

/** Coalesce intermediate responses without delaying the first keys or completion. */
export async function readAccountInventoryBatches({
  registerFlush,
  hasSettledAccounts,
  hasRetainedRows,
  onScopeRead,
  onBatch,
  ...options
}: InventoryReadOptions & {
  registerFlush: (flush: () => void) => void
  hasSettledAccounts: () => boolean
  hasRetainedRows: (accountId: string) => boolean
  onScopeRead: (
    account: DisplaySiteData,
    scope: AccountKeyScope,
    rows: AccountKeyResourceFacts[],
  ) => void
  onBatch: (batch: readonly AccountSettlement[]) => void
}) {
  let pending: AccountSettlement[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let hasRows = false
  const publish = () => {
    clearTimeout(timer)
    timer = undefined
    if (!pending.length || options.signal.aborted) return
    onBatch(pending)
    pending = []
  }

  registerFlush(publish)
  try {
    await readAllAccountKeyResourceInventories({
      ...options,
      onSettled(account, result) {
        if (options.signal.aborted) return
        // A later mutation can require another fresh read before the UI flushes.
        if (result.status === INVENTORY_FULFILLED && result.value.scope) {
          onScopeRead(account, result.value.scope, result.value.rows)
        }
        pending.push({ account, result })
        const firstRows =
          !hasRows &&
          result.status === INVENTORY_FULFILLED &&
          result.value.rows.length > 0
        hasRows ||= firstRows
        // Retried lists can already contain settled accounts. Start a fixed
        // window at the next response, even after a slow initial render.
        // Existing rows can feed actions in an open batch import. Replace
        // them immediately, including when a successful read returns no keys.
        const replacesRows =
          result.status === INVENTORY_FULFILLED && hasRetainedRows(account.id)
        if (firstRows || replacesRows || !hasSettledAccounts()) publish()
        else timer ??= setTimeout(publish, INVENTORY_UPDATE_INTERVAL_MS)
      },
    })
    publish()
  } finally {
    clearTimeout(timer)
  }
}
