import { CURRENCIES, QUOTA_PER_USD } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import {
  ASSET_KINDS,
  EVIDENCE_KINDS,
} from "~/services/amounts/financialConstants"
import { recordedLogCharge } from "~/services/amounts/usage"
import type { UsageHistoryCapability } from "~/services/apiAdapters/contracts/usageHistory"
import { refableTimezoneOffset } from "~/services/apiService/refable/accountData"
import {
  REFABLE_ENDPOINTS,
  REFABLE_WALLET_CONTRACT_VERSION,
} from "~/services/apiService/refable/constants"
import { fetchRefableUsageWindowPage } from "~/services/apiService/refable/usage"
import {
  legacyLogTokenCounts,
  LogType,
  type LogItem,
} from "~/services/history/usageHistory/usageLogModel"
import { normalizeToMs } from "~/utils/core/formatters"

/**
 * Refable's usage log is the account's request history. Amounts arrive as USD
 * (`user_cost`), so they are converted to the shared quota unit; the console's
 * window filter is a named range, and the shared ingestion asks for explicit
 * timestamps, so the service projects the native pages into that inclusive
 * window before shared ingestion applies its bounded oldest-first traversal.
 */
export const refableUsageHistory: UsageHistoryCapability = {
  async fetchPage(request, query) {
    const data = await fetchRefableUsageWindowPage(request, {
      ...query,
      timeZone: refableTimezoneOffset(),
    })
    const items = data.items.map((item): LogItem => {
      const timestamp = normalizeToMs(item.createdAt)
      if (!timestamp || !Number.isFinite(timestamp))
        throw new Error("Invalid Refable usage timestamp")
      return {
        id: item.id,
        user_id: Number(request.auth?.userId) || 0,
        created_at: Math.floor(timestamp / 1000),
        type: LogType.Consume,
        content: item.status,
        username: "",
        token_name: item.keyName,
        model_name: item.model,
        quota: Math.round(
          Math.max(0, Number(item.userCostUsd ?? 0)) * QUOTA_PER_USD,
        ),
        consumption: recordedLogCharge(
          { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          item.userCostUsd,
          accountBalanceScope(request, {
            walletId: String(request.auth.userId),
          }),
          {
            adapter: SITE_TYPES.REFABLE,
            operation: REFABLE_ENDPOINTS.UsageLogs,
            contractVersion: REFABLE_WALLET_CONTRACT_VERSION,
            kind: EVIDENCE_KINDS.Reported,
            inputs: ["user_cost"],
          },
          timestamp,
        ),
        ...legacyLogTokenCounts(item.inputTokens, item.outputTokens),
        use_time: -1,
        // Zero is ambiguous on Refable. Preserve it only for cursor replay.
        ...(item.firstTokenMs !== null && item.firstTokenMs >= 0
          ? {
              legacyUseTime: item.firstTokenMs / 1000,
              firstTokenMs: item.firstTokenMs || undefined,
            }
          : {}),
        is_stream: false,
        channel_id: 0,
        channel_name: "",
        token_id: 0,
        group: "",
        ip: "",
        other: JSON.stringify({
          cache_tokens: item.cacheTokens,
          cache_read_tokens: item.cacheReadTokens,
          status: item.status,
          user_cost_usd: item.userCostUsd,
        }),
      }
    })
    return { items, total: data.total }
  },
}
