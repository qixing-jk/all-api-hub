import { SITE_TYPES } from "~/constants/siteType"
import { SupersededSavedReadError } from "~/services/accountCredentialRecovery/savedRead"
import type {
  ApiServiceAccountRequest,
  RefreshAccountResult,
} from "~/services/accounts/accountDataModel"
import { bindSavedAccountRequest } from "~/services/accounts/accountSiteProfile/authSession"
import { normalizeAccountSiteSupplementalAuth } from "~/services/accounts/accountSiteProfile/supplementalAuth"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import type { RefreshStorageBatch } from "~/services/accounts/accountStorage/refreshStorageBatch"
import { AccountUpdateUserTimestampMode } from "~/services/accounts/editing/accountDefaults"
import { hasSameAccountRequestIdentity } from "~/services/accounts/identity/accountIdentity"
import { buildAccountRefreshUpdate } from "~/services/accounts/refresh/accountRefreshUpdate"
import {
  ACCOUNT_REFRESH_FAILURE_MODES,
  ACCOUNT_REFRESH_SKIP_REASONS,
} from "~/services/accounts/refresh/constants"
import { createSavedReadGuard } from "~/services/accounts/refresh/savedReadGuard"
import type { AccountRefreshCapability } from "~/services/apiAdapters/contracts/accountRefresh"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { discoverSavedAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/postSaveDiscovery"
import { refreshSelectedStatus } from "~/services/checkin/autoCheckin/scheduling/refresh"
import { sub2ApiRefreshLockName } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { maybeCaptureDailyBalanceSnapshot } from "~/services/history/dailyBalanceHistory/capture"
import { usageHistoryScheduler } from "~/services/history/usageHistory/scheduler"
import { userPreferences } from "~/services/preferences/userPreferences"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { getAccountSiteType } from "~/services/siteDetection/detectSiteType"
import { SiteHealthStatus, type SiteAccount } from "~/types"
import type { CheckInStatusRefreshOutcome } from "~/types/checkIn"
import {
  DAILY_BALANCE_HISTORY_CAPTURE_SOURCES,
  type DailyBalanceHistoryCaptureSource,
} from "~/types/dailyBalanceHistory"
import type { TempWindowRequestSource } from "~/types/tempWindowFetch"
import type { DeepPartial } from "~/types/utils"
import { deepOverride } from "~/utils"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { tryParseOrigin } from "~/utils/core/urlParsing"
import { t } from "~/utils/i18n/core"

const logger = createLogger("AccountRefresh")

const createMissingAccountRefreshResult = (
  siteType: string,
): RefreshAccountResult => ({
  success: false,
  healthStatus: {
    status: SiteHealthStatus.Unknown,
    message: `accountRefresh is not implemented for ${siteType}`,
    code: undefined,
  },
})

export type RefreshAccountOptions = {
  batch?: RefreshStorageBatch
  /** Validate the selected account after waiting for any required credential lock. */
  matchesBatchAccount?: (current: SiteAccount) => boolean
  /** Read-only discovery requested by a successful user save, never a periodic refresh. */
  discoverCheckInAfterSave?: boolean
  includeTodayCashflow?: boolean
  /** Background callers wait for history follow-ups before reporting completion. */
  awaitUsageHistory?: boolean
  balanceHistoryCaptureSource?: DailyBalanceHistoryCaptureSource
  allowDisabled?: boolean
  reEnableOnSuccess?: boolean
  tempWindowRequestSource?: TempWindowRequestSource
  protectionBypassExecution?: ProtectionBypassExecution
}

interface StoredAccountRefreshResult {
  /** Receipt for history persistence; account refresh success is independent. */
  balanceHistoryCaptured?: boolean
  account: SiteAccount | null
  refreshed: boolean
  checkInStatusRefreshOutcome?: CheckInStatusRefreshOutcome
  reEnabled?: boolean
  skippedReason?: (typeof ACCOUNT_REFRESH_SKIP_REASONS)[keyof typeof ACCOUNT_REFRESH_SKIP_REASONS]
}

interface RefreshAttempt {
  requestFailed?: boolean
  result: StoredAccountRefreshResult
  /** A successful adapter result accepted by storage, before optional follow-ups. */
  followUpAccount: SiteAccount | null
}

/** Refreshes one saved account and runs follow-ups after releasing credential locks. */
export async function refreshStoredAccount(
  id: string,
  force: boolean = false,
  options?: RefreshAccountOptions,
): Promise<StoredAccountRefreshResult | null> {
  try {
    const account = await accountQueries.getAccountById(
      id,
      options?.batch?.readAccounts,
    )
    const shouldSerializeSub2ApiRefresh =
      account &&
      Boolean(
        normalizeAccountSiteSupplementalAuth({
          siteType: account.site_type,
          sub2apiAuth: account.sub2apiAuth,
        }).sub2apiAuth,
      )
    const runRefresh = () => runRefreshAttempt(id, force, options)
    const attempt = shouldSerializeSub2ApiRefresh
      ? await withExtensionStorageWriteLock(
          sub2ApiRefreshLockName(id),
          runRefresh,
        )
      : await runRefresh()
    return attempt.requestFailed
      ? null
      : await runRefreshFollowUps(id, attempt, options)
  } catch (error) {
    logger.error("刷新账号数据失败", { accountId: id, error })
    // Only the generation-guarded acceptance path may publish request failures.
    return null
  }
}

/** A replacement must not inherit refresh or re-enable options from a queued account. */
function skipChangedAccount(account: SiteAccount): RefreshAttempt {
  return {
    result: {
      account,
      refreshed: false,
      skippedReason: ACCOUNT_REFRESH_SKIP_REASONS.AccountIdentityChanged,
    },
    followUpAccount: null,
  }
}

/** A skipped dispatch can be swallowed by optional statistics or status readers. */
function discardSupersededRead(account: SiteAccount): RefreshAttempt {
  return { ...skipChangedAccount(account), requestFailed: true }
}

/** Fetches and persists an account refresh within any required credential lock. */
async function runRefreshAttempt(
  id: string,
  force: boolean,
  options?: RefreshAccountOptions,
): Promise<RefreshAttempt> {
  let account = await accountQueries.getAccountById(
    id,
    options?.batch?.readAccounts,
  )
  if (!account) {
    throw new Error(t("messages:storage.accountNotFound", { id }))
  }
  if (options?.matchesBatchAccount && !options.matchesBatchAccount(account)) {
    return skipChangedAccount(account)
  }
  if (account.disabled && options?.allowDisabled !== true) {
    logger.debug("账号已禁用，跳过刷新", {
      accountId: account.id,
      siteName: account.site_name,
    })
    return {
      result: {
        account,
        refreshed: false,
        skippedReason: ACCOUNT_REFRESH_SKIP_REASONS.AccountDisabled,
      },
      followUpAccount: null,
    }
  }

  const withMetadata = await refreshSiteMetadataIfNeeded(
    account,
    options?.protectionBypassExecution,
  )
  if (!withMetadata) return skipChangedAccount(account)
  account = withMetadata
  if (await shouldSkipRefresh(account, force)) {
    logger.debug("账号刷新间隔未到，跳过刷新", {
      accountId: account.id,
      siteName: account.site_name,
    })
    return {
      result: {
        account,
        refreshed: false,
        skippedReason: ACCOUNT_REFRESH_SKIP_REASONS.IntervalNotElapsed,
      },
      followUpAccount: null,
    }
  }

  const prefs = await (options?.batch?.readPreferences() ??
    userPreferences.getPreferences())
  const includeTodayCashflow =
    options?.includeTodayCashflow ?? prefs?.showTodayCashflow ?? true
  const balanceGeneration = await accountMutations.beginBalanceRefresh(
    id,
    account,
    { requireEnabled: options?.allowDisabled !== true, batch: options?.batch },
  )
  if (balanceGeneration === null) return skipChangedAccount(account)
  const guard = createSavedReadGuard(account, balanceGeneration)
  let accountRefresh: AccountRefreshCapability | undefined
  let result: RefreshAccountResult
  let requestFailed = false
  try {
    accountRefresh = getSiteTypeCapabilities(account.site_type).account?.refresh
    result = await fetchAccountRefresh(
      accountRefresh,
      account,
      includeTodayCashflow,
      guard,
      options,
    )
    // Optional statistics may translate a skipped dispatch into missing data.
    if (guard.superseded) return discardSupersededRead(account)
  } catch (error) {
    if (error instanceof SupersededSavedReadError)
      return discardSupersededRead(account)
    requestFailed = true
    result = {
      success: false,
      healthStatus: {
        status: SiteHealthStatus.Unknown,
        message: getErrorMessage(error),
      },
    }
  }

  const updateData = buildAccountRefreshUpdate(
    account,
    result,
    options?.reEnableOnSuccess === true,
  )
  let checkInStatusRefreshOutcome: CheckInStatusRefreshOutcome | undefined
  const shouldReEnable = updateData.disabled === false
  if (result.success) {
    const refreshedAccount = deepOverride<SiteAccount>(account, updateData)
    const statusRequest =
      result.checkInRequest ??
      createAccountRefreshRequest(
        refreshedAccount,
        includeTodayCashflow,
        options,
      )
    if (accountRefresh?.refreshAccount.savedRead)
      statusRequest.beforeDispatch = guard.beforeDispatch
    result.data.checkIn = await refreshSelectedStatus({
      onOutcome: (outcome) => {
        checkInStatusRefreshOutcome = outcome
      },
      config: result.data.checkIn ?? account.checkIn,
      siteType: refreshedAccount.site_type,
      account: refreshedAccount,
      request: statusRequest,
    })
    // A status provider can translate any error to "unavailable". Never publish a skipped read.
    if (guard.superseded) return discardSupersededRead(account)
  }
  const refreshedCheckIn = result.success ? result.data.checkIn : undefined
  const observation = result.success ? result.data : result.failureMode
  // Compare the enabled state for every shared read, including ordinary
  // failures. Only recovered observations need the additional credential check.
  const reservation = accountRefresh?.refreshAccount.savedRead
    ? {
        generation: balanceGeneration,
        disabled: !!account.disabled,
        requireSameCredentials:
          result.success && !!(result.checkInRequest || result.authUpdate),
      }
    : balanceGeneration
  const persistedAccount = await accountMutations.updateAccountFromRefresh(
    id,
    updateData,
    refreshedCheckIn,
    account,
    observation,
    reservation,
    options?.batch,
  )
  const didPersist = persistedAccount !== null
  const updatedAccount = persistedAccount ?? account
  let balanceHistoryCaptured = false
  if (
    persistedAccount &&
    prefs &&
    observation !== ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount
  ) {
    try {
      const historyWritten = await maybeCaptureDailyBalanceSnapshot({
        config: prefs.balanceHistory,
        accountId: account.id,
        generation: persistedAccount.balanceRefreshGeneration,
        balance: persistedAccount.account_info.balance,
        allowances: persistedAccount.account_info.allowances,
        settledConsumption: persistedAccount.account_info.settledConsumption,
        usage: [
          ...(persistedAccount.account_info.usage
            ? [persistedAccount.account_info.usage]
            : []),
          ...(persistedAccount.account_info.usageObservations ?? []),
        ],
        reportedIncome: persistedAccount.account_info.reportedIncome,
        source:
          options?.balanceHistoryCaptureSource ??
          DAILY_BALANCE_HISTORY_CAPTURE_SOURCES.Refresh,
      })
      balanceHistoryCaptured = result.success && historyWritten
    } catch (error) {
      logger.debug("Failed to capture daily balance snapshot", {
        accountId: account.id,
        error,
      })
    }
  }

  const followUpAccount = didPersist && result.success ? updatedAccount : null
  const reEnabled =
    didPersist && shouldReEnable && updatedAccount?.disabled === false

  if (account.health?.status !== result.healthStatus.status) {
    logger.info("账号健康状态变化", {
      accountId: account.id,
      siteName: account.site_name,
      from: account.health?.status,
      to: result.healthStatus.status,
      detail: result.healthStatus.message,
    })
  }
  return {
    requestFailed: requestFailed || !result.success || !didPersist,
    result: {
      account: updatedAccount,
      balanceHistoryCaptured,
      refreshed: didPersist,
      reEnabled,
      ...(didPersist && checkInStatusRefreshOutcome
        ? { checkInStatusRefreshOutcome }
        : {}),
    },
    followUpAccount,
  }
}

/** Dispatches the account's credentials and refresh options to its adapter. */
async function fetchAccountRefresh(
  accountRefresh: AccountRefreshCapability | undefined,
  account: SiteAccount,
  includeTodayCashflow: boolean,
  guard: ReturnType<typeof createSavedReadGuard>,
  options?: RefreshAccountOptions,
): Promise<RefreshAccountResult> {
  if (!accountRefresh)
    return createMissingAccountRefreshResult(account.site_type)
  const request = createAccountRefreshRequest(
    account,
    includeTodayCashflow,
    options,
  )
  if (!accountRefresh.refreshAccount.savedRead)
    return accountRefresh.refreshAccount(request)
  request.beforeDispatch = guard.beforeDispatch
  return accountRefresh.refreshAccount(request, guard.isCurrent)
}

/** Shares credentials and protection context between data and read-only status refreshes. */
function createAccountRefreshRequest(
  account: SiteAccount,
  includeTodayCashflow: boolean,
  options?: RefreshAccountOptions,
): ApiServiceAccountRequest {
  const baseUrl = tryParseOrigin(account.site_url) ?? account.site_url
  const auth = {
    authType: account.authType,
    userId: account.account_info.id,
    accessToken: account.account_info.access_token,
    cookie: account.cookieAuth?.sessionCookie,
    refreshToken: account.sub2apiAuth?.refreshToken,
    tokenExpiresAt: account.sub2apiAuth?.tokenExpiresAt,
  }
  return bindSavedAccountRequest(
    {
      baseUrl,
      accountId: account.id,
      checkIn: account.checkIn,
      siteType: account.site_type,
      exchangeRate: account.exchange_rate,
      auth,
      includeTodayCashflow,
      // Background refresh carries the second static credential too, so billing
      // reads do not depend on an open console tab.
      ...(account.aimlApiAuth?.apiKey
        ? { aimlApiKey: account.aimlApiAuth.apiKey }
        : {}),
      ...(options?.tempWindowRequestSource
        ? { tempWindowRequestSource: options.tempWindowRequestSource }
        : {}),
    },
    options?.protectionBypassExecution ??
      API_DIRECT_REQUEST_REASONS.CallerManaged,
  )
}

/** Runs optional discovery and schedules history after the refresh lock is released. */
async function runRefreshFollowUps(
  id: string,
  attempt: RefreshAttempt,
  options?: RefreshAccountOptions,
): Promise<StoredAccountRefreshResult> {
  const refreshedResult = attempt.result
  const shouldSyncUsageHistory = Boolean(
    attempt.followUpAccount && !attempt.followUpAccount.disabled,
  )
  // Release refresh-token serialization before optional, slow read-only discovery.
  if (
    attempt.followUpAccount &&
    options?.discoverCheckInAfterSave &&
    refreshedResult.account
  ) {
    try {
      refreshedResult.account =
        (await discoverSavedAccountCheckIn(refreshedResult.account, {
          tempWindowRequestSource: options?.tempWindowRequestSource,
          protectionBypassExecution: options?.protectionBypassExecution,
        })) ?? refreshedResult.account
    } catch (error) {
      logger.warn("Post-save discovery failed after a successful refresh", {
        accountId: id,
        error: getErrorMessage(error),
      })
    }
  }
  // All refresh callers share this follow-up, after persistence and outside
  // refresh-token serialization. History failures never fail the refresh.
  if (shouldSyncUsageHistory) {
    const historySync = (
      options?.discoverCheckInAfterSave && options.matchesBatchAccount
        ? usageHistoryScheduler.runAfterRefreshSync(
            [id],
            options.matchesBatchAccount,
          )
        : usageHistoryScheduler.runAfterRefreshSync([id])
    ).catch((error) => {
      logger.warn("Usage-history sync after account refresh failed", error)
    })
    if (options?.awaitUsageHistory) {
      await historySync
    }
  }
  return refreshedResult
}

/** Applies the configured minimum interval unless the caller forces a refresh. */
async function shouldSkipRefresh(
  account: SiteAccount,
  force: boolean = false,
): Promise<boolean> {
  if (force) return false
  const preferences = await userPreferences.getPreferences()
  return (
    Date.now() - (account.last_sync_time || 0) <
    preferences.accountAutoRefresh.minInterval * 1000
  )
}

/** Recovers unknown site identity without changing the user's edit timestamp. */
async function refreshSiteMetadataIfNeeded(
  account: SiteAccount,
  protectionBypassExecution?: ProtectionBypassExecution,
): Promise<SiteAccount | null> {
  const normalizedUrl = tryParseOrigin(account.site_url)
  if (
    !normalizedUrl ||
    (account.site_type && account.site_type !== SITE_TYPES.UNKNOWN)
  ) {
    return account
  }
  const updates: DeepPartial<SiteAccount> = {}
  try {
    const detectedType = await getAccountSiteType(
      normalizedUrl,
      protectionBypassExecution,
    )
    if (detectedType && detectedType !== SITE_TYPES.UNKNOWN) {
      updates.site_type = detectedType
    }
  } catch (error) {
    logger.warn("Failed to detect site type", {
      baseUrl: normalizedUrl,
      error,
    })
  }
  if (Object.keys(updates).length === 0) return account

  await accountMutations.updateAccount(account.id, updates, {
    userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
    requestSnapshot: account,
  })
  // A concurrent refresh may already have committed the same type. Keep this
  // caller's discovery or history work only if the stored identity now matches.
  const current = await accountQueries.getAccountById(account.id)
  const expected = deepOverride<SiteAccount>(account, updates)
  return current && hasSameAccountRequestIdentity(current, expected)
    ? current
    : null
}
