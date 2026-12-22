import { createKeyedTaskQueue } from "~/services/core/keyedTaskQueue"

/** Per batch, independent of transport limits and of other running workflows. */
export const ACCOUNT_BATCH_CONCURRENCY = 32

/** Key by origin for inventories, or by account for refreshes and check-ins. */
export function createAccountBatchQueue() {
  return createKeyedTaskQueue({ concurrency: ACCOUNT_BATCH_CONCURRENCY })
}
