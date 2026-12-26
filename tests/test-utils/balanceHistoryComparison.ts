import { createBalanceHistoryPreview } from "~/features/BalanceHistory/data/createBalanceHistoryPreview"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
} from "~/services/accounts/balanceSnapshot"
import {
  FINANCIAL_COVERAGE,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import { formatLocalDayKey } from "~/utils/core/dayKey"

/** Independent wallets with distinguishable amounts per account and day. */
export function comparisonPreview(count: number, days = 1) {
  const { accounts, store } = createBalanceHistoryPreview("standard")
  const template = accounts[0]!
  const sample = store.financialSnapshotsByAccountId![template.id]!.at(-1)!
  const { capturedAt, positions } = sample.balance!
  const day = formatLocalDayKey(new Date(capturedAt))
  const archive = Object.values(
    store.referenceSnapshotsByAccountId[template.id]!,
  )[0]!
  const position = positions[0]!
  if (position.amount.status !== OBSERVATION_STATUSES.Known)
    throw new Error("Missing preview balance")
  const amount = position.amount
  store.financialSnapshotsByAccountId = {}
  store.referenceSnapshotsByAccountId = {}
  const sites = Array.from({ length: count }, (_, index) => {
    const id = `site-${index + 1}`
    const site_url = `https://${id}.example.invalid`
    const scope = accountBalanceScope({ accountId: id, baseUrl: site_url })
    store.referenceSnapshotsByAccountId[id] = {}
    store.financialSnapshotsByAccountId![id] = Array.from(
      { length: days },
      (_, offset) => {
        const date = new Date(capturedAt)
        const at = date.setDate(date.getDate() - days + 1 + offset)
        store.referenceSnapshotsByAccountId[id]![formatLocalDayKey(date)] = {
          ...archive,
          capturedAt: at,
          balanceUsd: (index === 1 ? 777 : 131 + index) + offset,
        }
        return {
          source: sample.source,
          balance: accountBalanceSnapshot(
            scope,
            [
              {
                ...position,
                scope,
                amount: {
                  ...amount,
                  observedAt: at,
                  value: String(146 + 25 * index + offset),
                },
              },
            ],
            at,
            FINANCIAL_COVERAGE.Complete,
          ),
        }
      },
    )
    return {
      ...template,
      id,
      site_url,
      site_name: count === 2 ? "Same" : `Site ${index + 1}`,
      account_info: { ...template.account_info, id, username: "alice" },
    }
  })
  return { accounts: sites, store, day }
}
