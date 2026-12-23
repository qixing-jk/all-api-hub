import { ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS } from "~/constants/accountLogin"
import type { SiteType } from "~/constants/siteType"
import { createCookieRecoverySessionRequest } from "~/services/accountCredentialRecovery/sessionRequest"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import { hasSameAccountRequestIdentity } from "~/services/accounts/identity/accountIdentity"
import { createAccountApiRequestFromStoredAccount } from "~/services/accounts/utils/apiServiceRequest"
import { isCompatibleAccountFamily } from "~/services/accountSiteDefinitions/contracts"
import { EVIDENCE_KINDS } from "~/services/amounts/financialConstants"
import { recordedLogCharge } from "~/services/amounts/usage"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { compatibleLogTiming } from "~/services/apiAdapters/usageHistoryTiming"
import { newApiFinancialAmount } from "~/services/apiService/newApiFamily/quotaAsset"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { REQUEST_CONFIG } from "~/services/apiTransport/constant"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { LogType } from "~/services/history/usageHistory/usageLogModel"
import type {
  LogItem,
  LogResponseData,
} from "~/services/history/usageHistory/usageLogModel"
import { userPreferences } from "~/services/preferences/userPreferences"
import { createUserCommandProtectionBypassExecution } from "~/services/protectionBypass/client"
import {
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import type { SiteAccount } from "~/types"
import {
  DEFAULT_USAGE_HISTORY_PREFERENCES,
  USAGE_HISTORY_SCHEDULE_MODE,
  USAGE_HISTORY_SYNC_STATES,
  type UsageHistoryPreferences,
} from "~/types/usageHistory"
import { getErrorMessage } from "~/utils/core/error"
import { t } from "~/utils/i18n/core"

import { USAGE_HISTORY_LIMITS } from "./constants"
import { needsUsageHistorySync } from "./freshness"
import { usageHistoryStorage } from "./storage"

export const USAGE_HISTORY_SYNC_TRIGGERS = {
  Manual: "manual",
  AfterRefresh: "afterRefresh",
  Alarm: "alarm",
  PageOpen: "pageOpen",
} as const

export type UsageHistorySyncTrigger =
  (typeof USAGE_HISTORY_SYNC_TRIGGERS)[keyof typeof USAGE_HISTORY_SYNC_TRIGGERS]

const USAGE_HISTORY_SYNC_RESULTS = {
  Success: USAGE_HISTORY_SYNC_STATES.Success,
  Skipped: "skipped",
  Error: USAGE_HISTORY_SYNC_STATES.Error,
  Unsupported: USAGE_HISTORY_SYNC_STATES.Unsupported,
} as const

interface UsageHistoryAccountSyncSummary {
  accountId: string
  status: (typeof USAGE_HISTORY_SYNC_RESULTS)[keyof typeof USAGE_HISTORY_SYNC_RESULTS]
  ingestedCount: number
  pagesFetched: number
  itemsFetched: number
  partial: boolean
  error?: string
}

/** Skipped and failed attempts report no committed history. */
function emptySyncSummary(
  accountId: string,
  status: Exclude<
    UsageHistoryAccountSyncSummary["status"],
    typeof USAGE_HISTORY_SYNC_RESULTS.Success
  >,
): UsageHistoryAccountSyncSummary {
  return {
    accountId,
    status,
    ingestedCount: 0,
    pagesFetched: 0,
    itemsFetched: 0,
    partial: false,
  }
}

/**
 * Resolve usage-history preferences from the full user preferences snapshot.
 */
function getUsageHistoryPreferences(
  preferences: Awaited<ReturnType<typeof userPreferences.getPreferences>>,
): UsageHistoryPreferences {
  return preferences.usageHistory ?? DEFAULT_USAGE_HISTORY_PREFERENCES
}

/**
 * Detect errors that likely indicate the `/api/log/self` endpoint is unsupported.
 */
function isUnsupportedLogEndpointError(error: unknown): boolean {
  if (error instanceof ApiError) {
    const statusCode = error.statusCode
    return (
      error.code === API_ERROR_CODES.FEATURE_UNSUPPORTED ||
      statusCode === 404 ||
      statusCode === 405 ||
      statusCode === 500
    )
  }

  return false
}

/**
 * Fetch a single page of Consume logs from `/api/log/self`.
 */
async function fetchConsumeLogPage(params: {
  request: ApiServiceRequest
  page: number
  startTimestamp: number
  endTimestamp: number
  siteType: SiteType
}): Promise<LogResponseData> {
  const { request, page, startTimestamp, endTimestamp, siteType } = params
  const capabilities = getSiteTypeCapabilities(siteType)
  const nativeHistory = capabilities.account?.usageHistory
  if (nativeHistory)
    return nativeHistory.fetchPage(request, {
      page,
      pageSize: REQUEST_CONFIG.DEFAULT_PAGE_SIZE,
      startTimestamp,
      endTimestamp,
    })

  const searchParams = new URLSearchParams({
    p: String(page),
    page_size: String(REQUEST_CONFIG.DEFAULT_PAGE_SIZE),
    type: String(LogType.Consume),
    token_name: "",
    model_name: "",
    start_timestamp: String(startTimestamp),
    end_timestamp: String(endTimestamp),
    group: "",
  })

  const compatibleSiteType = isCompatibleAccountFamily(capabilities.family)
    ? siteType
    : null
  const data = await newApiFamilyRequests.data<LogResponseData>(request, {
    endpoint: `/api/log/self?${searchParams.toString()}`,
    credentialRecovery: compatibleSiteType
      ? ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS.Read
      : undefined,
  })
  // This fallback needs an explicit total to visit older pages before moving
  // the cursor. Bare arrays need a provider-owned paging contract, not an
  // implicit successful empty collection or a guessed single page.
  if (
    !data ||
    !Array.isArray(data.items) ||
    !Number.isSafeInteger(data.total) ||
    data.total < data.items.length
  ) {
    throw new ApiError(
      t("messages:errors.api.invalidResponseFormat"),
      undefined,
      "/api/log/self",
    )
  }

  const scope = accountBalanceScope(request)
  return {
    ...data,
    items: data.items.map((item) => {
      if (item.type !== LogType.Consume || !Number.isFinite(item.created_at))
        return item
      const charge = newApiFinancialAmount(
        item.quota,
        request.baseUrl,
        compatibleSiteType,
      )
      return {
        ...item,
        ...compatibleLogTiming(item, siteType),
        consumption: recordedLogCharge(
          charge.asset,
          charge.value,
          scope,
          {
            adapter: params.siteType ?? "usage-history",
            operation: "/api/log/self:quota",
            contractVersion: charge.contractVersion,
            kind: EVIDENCE_KINDS.Reported,
            amountInputs: charge.amountInputs,
          },
          item.created_at * 1000,
        ),
      }
    }),
  }
}

/**
 * Resolve total pages from a response using the same paging constants used in requests.
 */
function resolveTotalPages(logData: LogResponseData): number {
  const total = typeof logData.total === "number" ? logData.total : 0
  if (total <= 0) {
    const itemsCount = Array.isArray(logData.items) ? logData.items.length : 0
    return itemsCount > 0 ? 1 : 0
  }
  return Math.ceil(total / REQUEST_CONFIG.DEFAULT_PAGE_SIZE)
}

/**
 * Sync usage-history for a single account using cursor-based incremental ingestion.
 *
 * The cursor is based on `created_at` and a privacy-safe fingerprint (New-API masks ids),
 * and aggregates are stored as bounded daily buckets.
 */
export async function syncUsageHistoryForAccount(params: {
  accountId: string
  /** Recheck the original refresh target after queued imports have settled. */
  matchesAccount?: (current: SiteAccount) => boolean
  trigger: UsageHistorySyncTrigger
  /**
   * Manual commands bypass the automatic schedule and interval. Their
   * target scope can still require a freshness check.
   */
  force?: boolean
  /** Manual pending-only commands bypass the schedule but retain the freshness check. */
  pendingOnly?: boolean
  /**
   * Optional timezone override used only for deterministic tests.
   */
  timeZone?: string
  /**
   * Manual batches may share configuration. Automatic runs recheck each account.
   */
  config?: UsageHistoryPreferences
  /** Cancel between pages, before advancing the cursor. */
  signal?: AbortSignal
}): Promise<UsageHistoryAccountSyncSummary> {
  const { accountId, trigger, force = false, timeZone } = params
  const nowMs = Date.now()
  const nowUnixSeconds = Math.floor(nowMs / 1000)

  // A batch may outlive the automatic policy that admitted it.
  const config =
    params.config ??
    getUsageHistoryPreferences(await userPreferences.getPreferencesStrict())

  // Check if sync should be skipped based on preferences and trigger.
  if (!config.enabled && !force) {
    return emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
  }

  if (
    trigger === USAGE_HISTORY_SYNC_TRIGGERS.PageOpen &&
    config.scheduleMode === USAGE_HISTORY_SCHEDULE_MODE.MANUAL
  ) {
    return emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
  }
  // Schedule mode checks.
  if (!force) {
    if (
      trigger === USAGE_HISTORY_SYNC_TRIGGERS.AfterRefresh &&
      config.scheduleMode !== USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH
    ) {
      return emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
    }

    if (
      trigger === USAGE_HISTORY_SYNC_TRIGGERS.Alarm &&
      config.scheduleMode !== USAGE_HISTORY_SCHEDULE_MODE.ALARM
    ) {
      return emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
    }
  }

  // Load account info.
  const account = await accountQueries.getAccountById(accountId)
  if (!account) {
    return {
      ...emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Error),
      error: t("messages:storage.accountNotFound", { id: accountId }),
    }
  }
  if (
    account.disabled ||
    (params.matchesAccount && !params.matchesAccount(account))
  ) {
    return emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
  }

  // A saved-site retry can outlive the selected account. Hold the account
  // lock through the history write only, never through provider requests.
  const writeForCurrentAccount = <T>(write: () => Promise<T>) => {
    if (!params.matchesAccount) return write()
    return accountConfigStore.runExclusive(async (transaction) => {
      const current = (await transaction.read()).accounts.find(
        (entry) => entry.id === accountId,
      )
      if (
        !current ||
        current.disabled ||
        current.authType !== account.authType ||
        !hasSameAccountRequestIdentity(current, account)
      )
        return null
      return write()
    })
  }

  // Defensive: preferences may be corrupted or come from untyped sources; avoid NaN propagation.
  const retentionDaysRaw = Number(config.retentionDays)
  const retentionDays = Number.isFinite(retentionDaysRaw)
    ? Math.max(1, Math.trunc(retentionDaysRaw))
    : 1
  const retentionStartTimestamp = Math.max(
    0,
    nowUnixSeconds - retentionDays * 24 * 60 * 60,
  )

  try {
    const accountStore = await usageHistoryStorage.getSyncState(accountId)

    // Due check: unsupported cooldown.
    if (
      !force &&
      typeof accountStore.status.unsupportedUntil === "number" &&
      accountStore.status.unsupportedUntil > nowMs
    ) {
      return emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
    }

    // Keep alarms on their existing attempt interval. Failed account refreshes
    // must not postpone a retry until the next successful-sync interval.
    const lastSync =
      trigger === USAGE_HISTORY_SYNC_TRIGGERS.AfterRefresh
        ? accountStore.status.lastSuccessAt
        : accountStore.status.lastSyncAt
    const checkFreshness =
      params.pendingOnly ||
      (!force && trigger === USAGE_HISTORY_SYNC_TRIGGERS.PageOpen)
    const syncIntervalMinutesRaw = Number(config.syncIntervalMinutes)
    const intervalMs =
      (Number.isFinite(syncIntervalMinutesRaw)
        ? Math.max(1, Math.trunc(syncIntervalMinutesRaw))
        : 1) *
      60 *
      1000
    if (
      checkFreshness
        ? !needsUsageHistorySync(accountStore.status, nowMs)
        : !force &&
          typeof lastSync === "number" &&
          nowMs - lastSync < intervalMs
    ) {
      return emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
    }

    const apiRequest = createCookieRecoverySessionRequest(
      createAccountApiRequestFromStoredAccount(account, {
        protectionBypassExecution:
          trigger === USAGE_HISTORY_SYNC_TRIGGERS.Manual
            ? createUserCommandProtectionBypassExecution(
                PROTECTION_BYPASS_USER_COMMANDS.SyncUsageHistory,
                PROTECTION_BYPASS_SURFACES.Options,
              )
            : undefined,
      }).request,
    )
    // Determine fetch range based on cursor and retention.
    const startTimestamp = Math.max(
      accountStore.cursor.lastSeenCreatedAt,
      retentionStartTimestamp,
    )
    const endTimestamp = nowUnixSeconds
    // Collection is bounded and remains outside the storage write lock.
    let pagesFetched = 0
    let itemsFetched = 0
    let partial = false
    const collectedItems: LogItem[] = []

    const cancelled = () =>
      emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
    // Recheck page-entry policy immediately before each provider request.
    const mayFetch = async () => {
      if (trigger === USAGE_HISTORY_SYNC_TRIGGERS.PageOpen) {
        const current = getUsageHistoryPreferences(
          await userPreferences.getPreferencesStrict(),
        )
        if (
          !current.enabled ||
          current.scheduleMode === USAGE_HISTORY_SCHEDULE_MODE.MANUAL
        )
          return false
      }
      return !params.signal?.aborted
    }
    if (!(await mayFetch())) return cancelled()
    const firstPage = await fetchConsumeLogPage({
      siteType: account.site_type,
      request: apiRequest,
      page: 1,
      startTimestamp,
      endTimestamp,
    })

    const totalPages = resolveTotalPages(firstPage)
    const processPageItems = (items: LogItem[]) => {
      if (itemsFetched >= USAGE_HISTORY_LIMITS.maxItems) {
        partial = true
        return
      }

      const remaining = USAGE_HISTORY_LIMITS.maxItems - itemsFetched
      const sliced =
        remaining < items.length ? items.slice(0, remaining) : items
      itemsFetched += sliced.length

      collectedItems.push(...sliced)

      if (sliced.length < items.length) {
        partial = true
      }
    }

    // Iterate from older pages to newer pages so that cursor advancement is safe under caps.
    for (let page = totalPages; page >= 1; page -= 1) {
      if (params.signal?.aborted) return cancelled()
      if (pagesFetched >= USAGE_HISTORY_LIMITS.maxPages) {
        partial = true
        break
      }

      if (page !== 1 && !(await mayFetch())) return cancelled()
      const logData =
        page === 1
          ? firstPage
          : await fetchConsumeLogPage({
              siteType: account.site_type,
              request: apiRequest,
              page,
              startTimestamp,
              endTimestamp,
            })

      pagesFetched += 1
      const items = Array.isArray(logData.items) ? logData.items : []
      processPageItems(items)

      if (partial) {
        break
      }
    }

    if (params.signal?.aborted) return cancelled()
    const committed = await writeForCurrentAccount(() =>
      usageHistoryStorage.commitSync(accountId, {
        signal: params.signal,
        items: collectedItems,
        nowMs,
        partial,
        retentionDays,
        timeZone,
      }),
    )
    if (!committed) return cancelled()

    return {
      accountId,
      status: USAGE_HISTORY_SYNC_RESULTS.Success,
      ingestedCount: committed.ingestedCount,
      pagesFetched,
      itemsFetched,
      partial,
    }
  } catch (error) {
    if (params.signal?.aborted)
      return emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
    const isUnsupported = isUnsupportedLogEndpointError(error)
    const message = getErrorMessage(error)

    try {
      const recorded = await writeForCurrentAccount(() =>
        usageHistoryStorage.recordSyncFailure(accountId, {
          nowMs,
          unsupported: isUnsupported,
          message,
        }),
      )
      if (recorded === null)
        return emptySyncSummary(accountId, USAGE_HISTORY_SYNC_RESULTS.Skipped)
    } catch {
      // The original operation has already failed. A second storage failure
      // must not reject the batch or recursively attempt another status write.
    }

    return {
      ...emptySyncSummary(
        accountId,
        isUnsupported
          ? USAGE_HISTORY_SYNC_RESULTS.Unsupported
          : USAGE_HISTORY_SYNC_RESULTS.Error,
      ),
      error: message,
    }
  }
}
