import { useCallback, useRef } from "react"

import { type AccountBatchVerifyModelItem } from "~/features/ModelList/verification/batchVerificationState"
import { resolveAccountKeyForUserCommand } from "~/services/accounts/keys/accountKeyCommands"
import { type AccountRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { fetchDisplayAccountRuntimeKeys } from "~/services/accounts/utils/apiServiceRequest"

/** Own runtime-key promises for one batch verification session. */
export function useBatchVerificationRuntimeKeys() {
  const preflightRef = useRef(new Map<string, Promise<AccountRuntimeKey[]>>())
  const runtimeKeyCacheRef = useRef(
    new Map<string, Promise<AccountRuntimeKey[]>>(),
  )
  const resolvedRuntimeKeyCacheRef = useRef(
    new Map<string, Promise<AccountRuntimeKey>>(),
  )
  const clearCachedRuntimeKeyPromises = useCallback(() => {
    preflightRef.current.clear()
    runtimeKeyCacheRef.current.clear()
    resolvedRuntimeKeyCacheRef.current.clear()
  }, [])

  const preflightAccount = useCallback((item: AccountBatchVerifyModelItem) => {
    const account = item.source.account
    const pending =
      preflightRef.current.get(account.id) ??
      fetchDisplayAccountRuntimeKeys(account)
    preflightRef.current.set(account.id, pending)
    return pending
  }, [])

  const getAccountRuntimeKeys = useCallback(
    (
      item: AccountBatchVerifyModelItem,
      signal: AbortSignal,
    ): Promise<AccountRuntimeKey[]> => {
      const account = item.source.account
      const cached = runtimeKeyCacheRef.current.get(account.id)
      if (cached) return cached

      // Share even a rejected execution read until an explicit rerun. A failed
      // preflight gets one recovery read regardless of when Start was clicked.
      const pending = preflightRef.current.get(account.id)
      const promise = pending
        ? pending.catch((error) => {
            if (signal.aborted) throw error
            return fetchDisplayAccountRuntimeKeys(account)
          })
        : fetchDisplayAccountRuntimeKeys(account)
      runtimeKeyCacheRef.current.set(account.id, promise)
      return promise
    },
    [],
  )

  const getResolvedRuntimeKey = useCallback(
    (
      item: AccountBatchVerifyModelItem,
      runtimeKey: AccountRuntimeKey,
      abortSignal?: AbortSignal,
    ): Promise<AccountRuntimeKey> => {
      const cacheKey = `${item.source.account.id}:${runtimeKey.id}`
      const cached = resolvedRuntimeKeyCacheRef.current.get(cacheKey)
      const promise =
        cached ??
        resolveAccountKeyForUserCommand(item.source.account, runtimeKey, {
          abortSignal,
        })
      if (!cached) {
        const cachedPromise = promise.catch((error) => {
          resolvedRuntimeKeyCacheRef.current.delete(cacheKey)
          throw error
        })
        cachedPromise.catch(() => {})
        resolvedRuntimeKeyCacheRef.current.set(cacheKey, cachedPromise)
      }

      if (!abortSignal || !cached) return promise
      if (abortSignal.aborted) {
        return Promise.reject(
          abortSignal.reason ?? new DOMException("Aborted", "AbortError"),
        )
      }

      return Promise.race([
        promise,
        new Promise<AccountRuntimeKey>((_resolve, reject) => {
          abortSignal.addEventListener(
            "abort",
            () =>
              reject(
                abortSignal.reason ?? new DOMException("Aborted", "AbortError"),
              ),
            { once: true },
          )
        }),
      ])
    },
    [],
  )

  return {
    preflightAccount,
    getAccountRuntimeKeys,
    getResolvedRuntimeKey,
    clearCachedRuntimeKeyPromises,
  }
}
