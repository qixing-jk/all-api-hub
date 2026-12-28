import { useCallback, useRef } from "react"

import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import {
  MODEL_LIST_BATCH_VERIFY_PERSIST_FLUSH_SIZE,
  type BatchVerifyModelItem,
} from "~/features/ModelList/verification/batchVerification"
import {
  orderCatalogHistoryWrite,
  pendingCatalogWrite,
} from "~/features/Verification/api/catalogHistoryClears"
import {
  type ApiVerificationApiType,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"
import { toSanitizedErrorSummary } from "~/services/verification/aiApiVerification/utils"
import {
  createAccountModelVerificationHistoryTarget,
  createProfileModelVerificationHistoryTarget,
  createVerificationHistorySummary,
  verificationResultHistoryStorage,
  type ApiVerificationHistorySummary,
} from "~/services/verification/verificationResultHistory"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("BatchVerifyModelsDialog")

/** An unwritable group must not discard other groups or change live results. */
async function saveBatch(rows: ApiVerificationHistorySummary[]) {
  try {
    await verificationResultHistoryStorage.upsertLatestSummaries(rows)
  } catch (persistError) {
    logger.error("Failed to persist batch verification results", {
      count: rows.length,
      message: toSanitizedErrorSummary(persistError, []),
    })
  }
}

/** Buffer completed models and hand each flush to the history adapter. */
export function useBatchVerificationHistory() {
  const pendingSummariesRef = useRef<ApiVerificationHistorySummary[]>([])
  /**
   * Swap the buffer before awaiting. Only a target recovering from a failed
   * deletion needs its own ordered write. Submit the rest as one batch now.
   */
  const flushPendingResults = useCallback(async () => {
    const pending = pendingSummariesRef.current
    if (pending.length === 0) return

    pendingSummariesRef.current = []
    const ready: ApiVerificationHistorySummary[] = []
    const writes: Promise<void>[] = []
    for (const row of pending) {
      if (pendingCatalogWrite(row.target)) {
        writes.push(
          orderCatalogHistoryWrite(row.targetKey, () => saveBatch([row])),
        )
      } else {
        ready.push(row)
      }
    }
    if (ready.length) writes.push(saveBatch(ready))
    await Promise.all(writes)
  }, [])

  const persistResult = useCallback(
    async (
      item: BatchVerifyModelItem,
      apiType: ApiVerificationApiType,
      results: ApiVerificationProbeResult[],
    ) => {
      const target =
        item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
          ? createProfileModelVerificationHistoryTarget(
              item.source.profile.id,
              item.modelId,
            )
          : createAccountModelVerificationHistoryTarget(
              item.source.account.id,
              item.modelId,
            )
      if (!target) return

      const historySummary = createVerificationHistorySummary({
        target,
        apiType,
        preferredModelId: item.modelId,
        results,
      })
      if (!historySummary) return

      pendingSummariesRef.current.push(historySummary)
      if (
        pendingSummariesRef.current.length >=
        MODEL_LIST_BATCH_VERIFY_PERSIST_FLUSH_SIZE
      ) {
        await flushPendingResults()
      }
    },
    [flushPendingResults],
  )

  return { persistResult, flushPendingResults }
}
