import {
  createAccountModelListSourceIdentity,
  createAccountRuntimeKeyModelListSourceIdentity,
  MODEL_LIST_SOURCE_IDENTITY_KINDS,
  type ModelListSourceIdentity,
} from "~/services/modelCatalog/sourceIdentity"
import {
  getModelListAccountSourceAvailability,
  MODEL_LIST_ACCOUNT_SOURCE_ROUTES,
  resolveModelListAccountSourceReadiness,
} from "~/services/modelList/accountSources"
import {
  workbenchSourceKey,
  type FavoriteModelSnapshot,
} from "~/services/modelList/workbench"
import type { DisplaySiteData } from "~/types"

import { createAccountSource } from "../catalog/modelManagementSources"
import { type CalculatedModelItem } from "../presentation/modelListItems"
import {
  createBatchVerifyModelItems,
  type BatchVerifyModelItem,
} from "../verification/batchVerification"
import {
  sharedFavoriteCatalogs,
  toWorkbenchSourceSnapshot,
} from "./workbenchPrice"

/** Legacy rows encode the key in the source ID. Never split colons inside a key. */
function savedIdentity(
  accountId: string,
  id: string,
): ModelListSourceIdentity | undefined {
  const prefix = accountId + ":runtime-key:"
  if (id.startsWith(prefix) && id.length > prefix.length)
    return createAccountRuntimeKeyModelListSourceIdentity({
      accountId,
      runtimeKeyId: id.slice(prefix.length),
    })
  const tokenPrefix = accountId + ":token:"
  if (
    id.startsWith(tokenPrefix) &&
    /^\d+$/.test(id.slice(tokenPrefix.length))
  ) {
    return {
      kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN,
      id,
      tokenId: Number(id.slice(tokenPrefix.length)),
    }
  }
  if (id === "personalized-catalog:" + accountId)
    return {
      kind: MODEL_LIST_SOURCE_IDENTITY_KINDS.PERSONALIZED_CATALOG,
      id,
      accountId,
    }
  if (id === accountId || id === "account:" + accountId)
    return createAccountModelListSourceIdentity(accountId)
}

/** Prefer current rows per source. Only saved account IDs and explicitly chosen public accounts can fill gaps. */
export function createFavoriteTestItems(
  modelId: string,
  models: CalculatedModelItem[],
  snapshot: FavoriteModelSnapshot | undefined,
  accounts: DisplaySiteData[],
) {
  const items: BatchVerifyModelItem[] = []
  const shared = sharedFavoriteCatalogs(accounts)
  const byId = new Map(accounts.map((account) => [account.id, account]))
  const represented = new Set<string>()
  const seen = new Set<string>()
  for (const model of models) {
    const row = toWorkbenchSourceSnapshot(model)
    const id = workbenchSourceKey(row)
    const quote = snapshot?.sources.find((source) => source.id === row.id)
    const [item] = createBatchVerifyModelItems([model])
    // A shared price represents the provider, never the account that fetched it.
    // Preserve explicit verification exclusions even for a saved quote.
    if (item && !row.accountId) continue
    represented.add(id)
    const account = row.accountId && byId.get(row.accountId)
    if (!item || !account || seen.has(item.key)) continue
    seen.add(item.key)
    items.push({
      ...item,
      source: createAccountSource(account),
      favorite: {
        offerId: row.id,
        group: row.group,
        quotedAt: quote?.stale
          ? undefined
          : quote?.catalogUpdatedAt || snapshot?.capturedAt,
      },
    })
  }
  for (const row of snapshot?.sources ?? []) {
    const id = workbenchSourceKey(row)
    if (represented.has(id)) continue
    const identity = row.accountId
      ? savedIdentity(row.accountId, id)
      : undefined
    if (row.accountId && !identity) continue
    const exactKey =
      identity?.kind === MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY ||
      identity?.kind === MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN
    const candidates = accounts.filter((account) => {
      if (
        row.accountId
          ? account.id !== row.accountId
          : shared.get(account.id)?.id !== id
      )
        return false
      const availability = getModelListAccountSourceAvailability(account)
      // A saved key can still be used when the same account's plaza is browse-only.
      return exactKey
        ? availability.canLoadFallbackKeys
        : availability.canOfferAggregateVerification
    })
    const first = candidates[0]
    if (!first) continue
    const source = createAccountSource(first)
    const needsPicker =
      !row.accountId ||
      (identity?.kind === MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT &&
        resolveModelListAccountSourceReadiness(first).route ===
          MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog)
    items.push({
      key: JSON.stringify([id, modelId, row.group]),
      modelId,
      source,
      sourceIdentity: identity,
      enableGroups: row.group ? [row.group] : null,
      favorite: {
        offerId: row.id,
        group: row.group,
        quotedAt: row.stale
          ? undefined
          : row.catalogUpdatedAt || snapshot?.capturedAt,
        ...(needsPicker && {
          chooseFrom: candidates.map(createAccountSource),
          providerName: row.name,
        }),
      },
    })
  }
  return items
}
