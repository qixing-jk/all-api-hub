import { defineExtensionMessaging } from "~/services/runtimeMessaging/extensionMessaging"
import { createRuntimeMessagingLogger } from "~/services/runtimeMessaging/logger"
import { UsageHistoryMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import type { RuntimeMessageResponse } from "~/services/runtimeMessaging/result"
import type { UsageHistoryPreferences } from "~/types/usageHistory"

import type { syncUsageHistoryForAccount } from "./sync"

export interface UsageHistoryUpdateSettingsRequest {
  settings: Partial<
    Pick<
      UsageHistoryPreferences,
      "enabled" | "retentionDays" | "scheduleMode" | "syncIntervalMinutes"
    >
  >
}

export interface UsageHistorySyncNowRequest {
  accountIds?: string[]
  runId?: string
  pageOpen?: boolean
  /** Limit a user command to accounts still due when the worker reads them. */
  pendingOnly?: boolean
}

export type UsageHistoryUpdateSettingsResponse = RuntimeMessageResponse<{
  warning?: string
  pruneFailed?: boolean
}>

export type UsageHistorySyncNowAccountResult = Awaited<
  ReturnType<typeof syncUsageHistoryForAccount>
>

export type UsageHistorySyncNowResponse = RuntimeMessageResponse<{
  cancelled?: boolean
  totals: {
    success: number
    skipped: number
    error: number
    unsupported: number
  }
  perAccount: UsageHistorySyncNowAccountResult[]
} | null>

interface UsageHistoryProtocolMap {
  [UsageHistoryMessageTypes.UpdateSettings](
    data: UsageHistoryUpdateSettingsRequest,
  ): UsageHistoryUpdateSettingsResponse
  [UsageHistoryMessageTypes.SyncNow](
    data?: UsageHistorySyncNowRequest,
  ): UsageHistorySyncNowResponse
  [UsageHistoryMessageTypes.ControlSync](data: {
    runId: string
    cancel?: boolean
  }): { completed: number } | null
  [UsageHistoryMessageTypes.Prune](): RuntimeMessageResponse<undefined>
}

export const {
  sendMessage: sendUsageHistoryMessage,
  onMessage: onUsageHistoryMessage,
} = defineExtensionMessaging<UsageHistoryProtocolMap>({
  logger: createRuntimeMessagingLogger("UsageHistoryMessaging"),
})
