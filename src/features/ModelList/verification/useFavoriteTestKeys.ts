import { useEffect, useState } from "react"

import { fetchDisplayAccountRuntimeKeys } from "~/services/accounts/utils/apiServiceRequest"
import { createAccountRuntimeKeyModelListSourceIdentity } from "~/services/modelCatalog/sourceIdentity"

import type { ModelManagementAccountSource } from "../catalog/modelManagementSources"
import {
  selectBatchVerifyRuntimeKeys,
  type BatchVerifyModelItem,
} from "./batchVerification"
import { isAccountBatchVerifyModelItem } from "./batchVerificationState"

type Choice = {
  value: string
  label: string
  source: ModelManagementAccountSource
  keyId: string
  baseUrl: string
}
type Inventory = { options: Choice[]; failed: boolean }

/** Resolve names only on opening the dialog. Pin the previewed key across a new inventory read at execution. */
export function useFavoriteTestKeys(
  items: BatchVerifyModelItem[],
  isOpen: boolean,
) {
  const [inventories, setInventories] = useState(new Map<string, Inventory>())
  const [choices, setChoices] = useState(new Map<string, string>())
  useEffect(() => {
    if (!isOpen || !items.some((item) => item.favorite)) return
    const controller = new AbortController()
    const { signal } = controller
    setInventories(new Map())
    setChoices(new Map())
    const reads = new Map<
      string,
      ReturnType<typeof fetchDisplayAccountRuntimeKeys>
    >()
    for (const item of items) {
      if (!item.favorite || !isAccountBatchVerifyModelItem(item)) continue
      const sources = item.favorite.chooseFrom ?? [item.source]
      void Promise.allSettled(
        sources.map(async (source) => {
          const { account } = source
          const read =
            reads.get(account.id) ??
            fetchDisplayAccountRuntimeKeys(account, { signal })
          reads.set(account.id, read)
          const { compatibleRuntimeKeys } = selectBatchVerifyRuntimeKeys(
            await read,
            item,
          )
          return compatibleRuntimeKeys.map((key) => ({
            value: JSON.stringify([account.id, key.id]),
            source,
            keyId: key.id,
            baseUrl: key.baseUrl || account.baseUrl,
            label: item.favorite?.chooseFrom
              ? account.name + " · " + key.label
              : key.label,
          }))
        }),
      ).then((results) => {
        if (signal.aborted) return
        const options = results.flatMap((result) =>
          result.status === "fulfilled" ? result.value : [],
        )
        const failed = results.some((result) => result.status === "rejected")
        setInventories((previous) =>
          new Map(previous).set(item.key, { options, failed }),
        )
      })
    }
    return () => controller.abort()
  }, [items, isOpen])

  const selection = (item: BatchVerifyModelItem) => {
    const inventory = inventories.get(item.key)
    const selected = item.favorite?.chooseFrom
      ? inventory?.options.find(
          (option) => option.value === choices.get(item.key),
        )
      : inventory?.options[0]
    return { inventory, selected }
  }
  const resolve = (item: BatchVerifyModelItem) => {
    if (!item.favorite) return item
    const { selected } = selection(item)
    if (!selected) return
    return {
      ...item,
      source: selected.source,
      sourceIdentity: createAccountRuntimeKeyModelListSourceIdentity({
        accountId: selected.source.account.id,
        runtimeKeyId: selected.keyId,
      }),
    }
  }
  return {
    selection,
    resolve,
    choose: (key: string, value: string) =>
      setChoices((previous) => new Map(previous).set(key, value)),
  }
}
