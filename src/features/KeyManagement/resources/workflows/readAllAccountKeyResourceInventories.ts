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

/** Read default scopes with bounded origin concurrency, reporting each account independently. */
export async function readAllAccountKeyResourceInventories({
  accounts,
  signal,
  openSession,
  onSettled,
}: {
  accounts: DisplaySiteData[]
  signal: AbortSignal
  openSession: OpenResourceSession
  onSettled: (
    account: DisplaySiteData,
    result: PromiseSettledResult<AccountInventory>,
  ) => void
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
