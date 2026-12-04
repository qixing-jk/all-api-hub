import { getAccountLoginMethods } from "~/services/accountLogin/capabilities"
import {
  createLoginProviderClaimGuard,
  LoginProviderClaimConflictError,
} from "~/services/accountLogin/providerClaims"
import {
  ACCOUNT_PERSISTENCE_LOG_STATUSES,
  ACCOUNT_SAVE_FEEDBACK_LEVELS,
} from "~/services/accounts/accountPersistence/constants"
import {
  normalizeAccountSaveInput,
  type AccountUpdateRequest,
} from "~/services/accounts/accountPersistence/request"
import {
  buildAccountPersistenceContext,
  getAccountHealthFailureReason,
  getAccountOperationLogDetails,
  getCredentialValidationMessage,
  accountPersistenceLogger as logger,
  prepareAccountPersistenceIdentity,
  requireAccountDataCapability,
} from "~/services/accounts/accountPersistence/shared"
import {
  ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS,
  getAccountSiteProductProfile,
} from "~/services/accounts/accountSiteProfile"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  AccountUpdateUserTimestampMode,
  applySiteAccountUpdates,
} from "~/services/accounts/editing/accountDefaults"
import { isValidAccount } from "~/services/accounts/editing/accountFormValidation"
import { prepareAccountSiteMigration } from "~/services/accounts/editing/accountSiteMigration"
import { fetchAccountDataWithCheckInStatus } from "~/services/accounts/refresh/fetchAccountData"
import { isAnyRouterAccountMigration } from "~/services/accountSiteDefinitions/deployments"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  AccountWriteRejectedError,
  type AccountWriteGuard,
} from "~/services/core/accountWriteGuard"
import { userPreferences } from "~/services/preferences/userPreferences"
import { AuthTypeEnum, SiteHealthStatus, type SiteAccount } from "~/types"
import type { AccountSaveResponse } from "~/types/serviceResponse"
import type { DeepPartial } from "~/types/utils"
import { t } from "~/utils/i18n/core"

/**
 * Saves one check-in draft, mapping a refused login-provider claim onto the
 * message the user must see instead of the generic update failure.
 */
async function saveCheckInDraft(
  accountId: string,
  updates: Omit<DeepPartial<SiteAccount>, "checkIn">,
  draft: SiteAccount["checkIn"],
  options: Parameters<typeof accountMutations.updateAccountWithCheckInDraft>[3],
): Promise<{ ok: true } | { ok: false; message: string }> {
  const genericMessage = t("messages:errors.validation.updateAccountFailed", {
    error: "",
  })
  try {
    const saved = await accountMutations.updateAccountWithCheckInDraft(
      accountId,
      updates,
      draft,
      options,
    )
    return saved ? { ok: true } : { ok: false, message: genericMessage }
  } catch (error) {
    if (error instanceof AccountWriteRejectedError) {
      return { ok: false, message: error.message }
    }
    return { ok: false, message: genericMessage }
  }
}

/** Validates form data and persists an account update. */
export async function validateAndUpdateAccount(
  request: AccountUpdateRequest,
): Promise<AccountSaveResponse> {
  const {
    url,
    siteName,
    username,
    accessToken,
    userId,
    exchangeRate,
    notes,
    tagIds,
    checkInConfig: requestedCheckInConfig,
    siteType,
    authType,
    cookieAuthSessionCookie,
    manualBalanceUsd,
    excludeFromTotalBalance,
    excludeFromTodayIncome,
    sub2apiAuth,
    aimlApiAuth,
    normalizedSiteType,
    browserOwnedCookieSession,
    sessionCookieHeader,
  } = normalizeAccountSaveInput(request)
  const { accountId, options = {} } = request

  // 表单验证
  if (
    !isValidAccount({
      url,
      loginChange: request.loginChange,
      loginMethods: request.loginChange
        ? getAccountLoginMethods({
            site_type: normalizedSiteType,
            site_url: url,
            account_info: { id: userId, username },
          })
        : undefined,
      siteName,
      username,
      userId,
      siteType: normalizedSiteType,
      authType,
      accessToken,
      cookieAuthSessionCookie: sessionCookieHeader,
      exchangeRate,
      manualBalanceUsd: options.migrationConfirmation
        ? manualBalanceUsd
        : undefined,
    })
  ) {
    return {
      success: false,
      message: t("messages:errors.validation.incompleteAccountInfo"),
    }
  }

  // Automatic browser logins claim an identity within their account service. The
  // guard runs inside the account storage transaction below, so two concurrent
  // saves cannot both pass it.
  const loginProviderGuard = await createLoginProviderClaimGuard({
    siteUrl: url,
  })

  const persistence =
    getSiteTypeCapabilities(normalizedSiteType).account?.persistence
  const backupKey =
    persistence?.validateBackupManagementKey && authType === AuthTypeEnum.Cookie
      ? request.gptGodBackupKey?.trim()
      : undefined
  let existingAccount: SiteAccount | undefined
  if (persistence || accountId) {
    try {
      existingAccount = (await accountQueries.getAllAccountsOrThrow()).find(
        (account) => account.id === accountId,
      )
    } catch {
      logger.error("Failed to load account for update", {
        siteType: normalizedSiteType,
        status: ACCOUNT_PERSISTENCE_LOG_STATUSES.LoadFailed,
      })
      return {
        success: false,
        message: t("messages:errors.validation.updateAccountFailed", {
          error: "",
        }),
      }
    }
    if (!existingAccount) {
      logger.warn("Account update failed: account not found", {
        siteType: normalizedSiteType,
        status: ACCOUNT_PERSISTENCE_LOG_STATUSES.NotFound,
      })
      return {
        success: false,
        message: t("messages:errors.validation.updateAccountFailed", {
          error: "",
        }),
      }
    }
  }
  const migration =
    existingAccount &&
    isAnyRouterAccountMigration(
      existingAccount.site_type,
      normalizedSiteType,
      url,
    )
      ? await prepareAccountSiteMigration({
          account: existingAccount,
          targetSiteType: normalizedSiteType,
          url,
          userId,
          authType,
          accessToken,
          checkIn: requestedCheckInConfig,
          selectionChanged: options.selectionChanged,
          migrationConfirmation: options.migrationConfirmation,
          protectionBypassExecution: options.protectionBypassExecution,
        })
      : undefined
  // Another editor may have migrated the account since the confirmation was shown.
  // Consent to retry verification must never authorize a regular credential update.
  if (options.migrationConfirmation && !migration)
    return {
      success: false,
      message: t("shieldBypass:history.denials.resource_stale"),
    }
  if (migration && !migration.ok)
    return {
      success: false,
      message: migration.message,
      ...(migration.confirmationRequired
        ? { confirmationRequired: migration.confirmationRequired }
        : {}),
    }

  const checkInConfig = migration?.checkIn ?? requestedCheckInConfig
  const discoveryBaseSelection = migration
    ? migration.discoveryBaseSelection
    : options.discoveryBaseSelection
  const guard: AccountWriteGuard | undefined = migration
    ? (config, nextAccount) => {
        migration.guard(config, nextAccount)
        loginProviderGuard?.(config, nextAccount)
      }
    : loginProviderGuard
  let preparedIdentity: Awaited<
    ReturnType<typeof prepareAccountPersistenceIdentity>
  >
  try {
    if (backupKey)
      await persistence?.validateBackupManagementKey?.({
        baseUrl: url.trim(),
        userId,
        key: backupKey,
      })
    preparedIdentity = await prepareAccountPersistenceIdentity({
      baseUrl: url.trim(),
      siteType: normalizedSiteType,
      accessToken,
      userId,
      browserOwnedCookieSession,
      ...(aimlApiAuth ? { aimlApiKey: aimlApiAuth.apiKey } : {}),
      existingAccount,
    })
  } catch (error) {
    logger.warn("Account credential validation failed", {
      siteType: normalizedSiteType,
      status: ACCOUNT_PERSISTENCE_LOG_STATUSES.Rejected,
    })
    return {
      success: false,
      message: getCredentialValidationMessage(normalizedSiteType, error),
    }
  }
  const persistenceContext = buildAccountPersistenceContext({
    url,
    siteName,
    username: preparedIdentity.username ?? username,
    accessToken,
    userId,
    exchangeRate,
    notes,
    tagIds,
    checkInConfig,
    loginChange: request.loginChange,
    siteType: normalizedSiteType,
    authType,
    cookieAuthSessionCookie,
    sessionCookieHeader,
    clearCookieAuth: migration !== undefined,
    manualBalanceUsd,
    excludeFromTotalBalance,
    excludeFromTodayIncome,
    sub2apiAuth,
    aimlApiAuth,
    kimiOpenPlatformAuth: options.kimiOpenPlatformAuth,
    accountIdentity: preparedIdentity.id,
  })
  const { requestAccountIdentity, requestBaseUrl } = persistenceContext
  const fields = {
    ...persistenceContext.fields,
    ...(backupKey !== undefined
      ? { gptGodBackupKey: backupKey || undefined }
      : {}),
  }

  if (options.deferDataRefresh === true) {
    const updateData = {
      ...fields,
      account_info: {
        ...fields.account_info,
      },
    }

    const save = await saveCheckInDraft(accountId, updateData, checkInConfig, {
      userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      selectionChanged: options.selectionChanged,
      discoveryBaseSelection,
      guard,
      loadedKimiAuth: options.loadedKimiAuth,
      loadedSub2ApiAuth: options.loadedSub2ApiAuth,
    })
    if (!save.ok) {
      return { success: false, message: save.message }
    }

    logger.info(
      "Account updated before deferred data refresh",
      getAccountOperationLogDetails(
        normalizedSiteType,
        {
          accountId,
          siteName: siteName.trim(),
          siteType: normalizedSiteType,
        },
        {
          siteType: normalizedSiteType,
          status: ACCOUNT_PERSISTENCE_LOG_STATUSES.UpdatedBeforeDeferredRefresh,
        },
      ),
    )

    return {
      success: true,
      message: t("messages:toast.success.accountUpdateSuccess"),
      accountId,
      feedbackLevel: ACCOUNT_SAVE_FEEDBACK_LEVELS.Success,
    }
  }

  let balanceRefresh: Parameters<
    typeof accountMutations.updateAccountWithCheckInDraft
  >[3]["balanceRefresh"]
  try {
    // 获取账号余额和今日使用情况
    logger.debug(
      "Fetching account data for update",
      getAccountOperationLogDetails(
        normalizedSiteType,
        {
          accountId,
          baseUrl: requestBaseUrl,
          siteType: normalizedSiteType,
          authType,
          userId: requestAccountIdentity,
        },
        {
          authType,
          siteType: normalizedSiteType,
          status: ACCOUNT_PERSISTENCE_LOG_STATUSES.Fetching,
        },
      ),
    )
    const includeTodayCashflow =
      (await userPreferences.getPreferences()).showTodayCashflow ?? true
    const accountData = requireAccountDataCapability(
      normalizedSiteType,
      getSiteTypeCapabilities(normalizedSiteType).account?.data,
    )
    const beforeRefresh = (await accountQueries.getAllAccountsOrThrow()).find(
      (account) => account.id === accountId,
    )
    if (!beforeRefresh) throw new Error("account_not_found")
    const generation = await accountMutations.beginBalanceRefresh(
      accountId,
      beforeRefresh,
    )
    if (generation === null) throw new Error("account_identity_changed")
    balanceRefresh = {
      generation,
      requestSnapshot: applySiteAccountUpdates({
        account: beforeRefresh,
        updates: fields,
        now: Date.now(),
        userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
      }),
    }
    // The console transport resolves organization from the saved session until
    // this draft commits. Do not attribute that observation to an edited org.
    if (
      getAccountSiteProductProfile(normalizedSiteType).authSession.kind ===
      ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.KimiRefreshToken
    ) {
      balanceRefresh.requestSnapshot.kimiOpenPlatformAuth =
        beforeRefresh.kimiOpenPlatformAuth
    }
    const freshAccountData = await fetchAccountDataWithCheckInStatus(
      accountData,
      {
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: requestBaseUrl,
        siteType: normalizedSiteType,
        checkIn: checkInConfig,
        accountId,
        exchangeRate: fields.exchange_rate,
        includeTodayCashflow,
        auth: {
          authType,
          userId: requestAccountIdentity,
          accessToken: fields.account_info.access_token,
          cookie: fields.cookieAuth?.sessionCookie,
        },
      },
    )
    const updateData: DeepPartial<
      Omit<SiteAccount, "id" | "created_at" | "updated_at" | "user_updated_at">
    > = {
      ...fields,
      health: { status: SiteHealthStatus.Healthy }, // 成功获取数据说明状态正常
      account_info: {
        ...fields.account_info,
        today_prompt_tokens: freshAccountData.today_prompt_tokens,
        today_completion_tokens: freshAccountData.today_completion_tokens,
        today_quota_consumption: freshAccountData.today_quota_consumption,
        today_requests_count: freshAccountData.today_requests_count,
        today_income: freshAccountData.today_income,
        todayStatsAvailability: freshAccountData.todayStatsAvailability,
        usage: freshAccountData.usage,
        usageObservations: freshAccountData.usageObservations,
        subscription: freshAccountData.subscription,
        recentUsageRecords: freshAccountData.recentUsageRecords,
      },
      last_sync_time: Date.now(),
    }

    const save = await saveCheckInDraft(accountId, updateData, checkInConfig, {
      userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      selectionChanged: options.selectionChanged,
      discoveryBaseSelection,
      refreshed: freshAccountData.checkIn,
      guard,
      loadedKimiAuth: options.loadedKimiAuth,
      loadedSub2ApiAuth: options.loadedSub2ApiAuth,
      balanceRefresh: { ...balanceRefresh, data: freshAccountData },
    })
    if (!save.ok) {
      return { success: false, message: save.message }
    }

    logger.info(
      "Account updated with data refresh",
      getAccountOperationLogDetails(
        normalizedSiteType,
        {
          accountId,
          siteName: siteName.trim(),
          siteType,
        },
        {
          siteType: normalizedSiteType,
          status: ACCOUNT_PERSISTENCE_LOG_STATUSES.UpdatedWithRefresh,
        },
      ),
    )

    return {
      success: true,
      message: t("messages:toast.success.accountUpdateSuccess"),
      accountId,
      feedbackLevel: ACCOUNT_SAVE_FEEDBACK_LEVELS.Success,
    }
  } catch (error) {
    // A refused claim is decided, not a data failure: the fallback save would be
    // rejected for the same reason, so report it instead of retrying.
    if (error instanceof LoginProviderClaimConflictError) {
      return { success: false, message: error.message }
    }
    // FALLBACK: 即使获取数据失败也要保存配置
    logger.warn(
      "Data fetch failed; saving configuration only",
      getAccountOperationLogDetails(normalizedSiteType, error, {
        siteType: normalizedSiteType,
        status: ACCOUNT_PERSISTENCE_LOG_STATUSES.Fallback,
      }),
    )

    const partialUpdateData = {
      ...fields,
      health: {
        status: SiteHealthStatus.Warning,
        reason: getAccountHealthFailureReason(normalizedSiteType, error),
      },
      account_info: {
        ...fields.account_info,
      },
      last_sync_time: Date.now(),
    }

    // Try to save partial update
    const save = await saveCheckInDraft(
      accountId,
      partialUpdateData,
      checkInConfig,
      {
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
        selectionChanged: options.selectionChanged,
        discoveryBaseSelection,
        guard,
        loadedKimiAuth: options.loadedKimiAuth,
        loadedSub2ApiAuth: options.loadedSub2ApiAuth,
        balanceRefresh,
      },
    )
    if (!save.ok) {
      return { success: false, message: save.message }
    }

    return {
      success: true,
      message: t("messages:warnings.accountUpdatedWithoutDataRefresh"),
      accountId,
      feedbackLevel: ACCOUNT_SAVE_FEEDBACK_LEVELS.Warning,
    }
  }
}
