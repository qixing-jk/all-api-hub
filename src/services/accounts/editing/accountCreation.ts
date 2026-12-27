/** Account creation workflow. */

import { getAccountLoginMethods } from "~/services/accountLogin/capabilities"
import {
  createLoginProviderClaimGuard,
  LoginProviderClaimConflictError,
} from "~/services/accountLogin/providerClaims"
import { autoProvisionKeyOnAccountAdd } from "~/services/accounts/accountKeyAutoProvisioning/autoProvisionOnAccountAdd"
import {
  ACCOUNT_PERSISTENCE_LOG_STATUSES,
  ACCOUNT_SAVE_FEEDBACK_LEVELS,
  EMPTY_ACCOUNT_INFO_METRICS,
} from "~/services/accounts/accountPersistence/constants"
import {
  normalizeAccountSaveInput,
  type AccountCreateRequest,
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
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
} from "~/services/accounts/balanceSnapshot"
import { withManualAccountDataFetchTimeout } from "~/services/accounts/editing/accountCreationTimeout"
import { isValidAccount } from "~/services/accounts/editing/accountFormValidation"
import { readLegacyAdapterFinancialPatch } from "~/services/accounts/refresh/accountRefreshUpdate"
import { fetchAccountDataWithCheckInStatus } from "~/services/accounts/refresh/fetchAccountData"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { SiteHealthStatus, type SiteAccount } from "~/types"
import type { AccountSaveResponse } from "~/types/serviceResponse"
import { getErrorMessage } from "~/utils/core/error"
import { t } from "~/utils/i18n/core"

/** Normalize persistence failures consistently across immediate and deferred account saves. */
function resolveAccountSaveFailure(
  siteType: Parameters<typeof getAccountOperationLogDetails>[0],
  error: unknown,
): AccountSaveResponse {
  logger.error(
    "Failed to save account",
    getAccountOperationLogDetails(siteType, error, {
      siteType,
      status: ACCOUNT_PERSISTENCE_LOG_STATUSES.PersistFailed,
    }),
  )
  if (error instanceof LoginProviderClaimConflictError) {
    return { success: false, message: error.message }
  }
  const errorMessage = getErrorMessage(error)
  return {
    success: false,
    message: t("messages:errors.operation.saveFailed", {
      error: errorMessage,
    }),
  }
}

/** Validates form data and persists an account addition. */
export async function validateAndSaveAccount(
  request: AccountCreateRequest,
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
    checkInConfig,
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
  const { options = {} } = request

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
    })
  ) {
    return {
      success: false,
      message: t("messages:errors.validation.incompleteAccountInfo"),
    }
  }

  let preparedIdentity: Awaited<
    ReturnType<typeof prepareAccountPersistenceIdentity>
  >
  try {
    preparedIdentity = await prepareAccountPersistenceIdentity({
      baseUrl: url.trim(),
      siteType: normalizedSiteType,
      accessToken,
      userId,
      browserOwnedCookieSession,
      ...(aimlApiAuth ? { aimlApiKey: aimlApiAuth.apiKey } : {}),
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

  // Automatic browser logins claim an identity within their account service. The
  // guard is evaluated inside the account storage transaction below, so two
  // concurrent saves cannot both pass it.
  const loginProviderGuard = await createLoginProviderClaimGuard({
    siteUrl: url,
  })

  const productProfile = getAccountSiteProductProfile(normalizedSiteType)
  let shouldAutoProvisionKeyOnAccountAdd =
    DEFAULT_PREFERENCES.autoProvisionKeyOnAccountAdd ?? false
  let autoProvisionKeyOnAccountAddMode =
    DEFAULT_PREFERENCES.autoProvisionKeyOnAccountAddMode
  let includeTodayCashflow = DEFAULT_PREFERENCES.showTodayCashflow ?? true
  try {
    const prefs = await userPreferences.getPreferences()
    shouldAutoProvisionKeyOnAccountAdd =
      prefs.autoProvisionKeyOnAccountAdd ?? shouldAutoProvisionKeyOnAccountAdd
    autoProvisionKeyOnAccountAddMode = prefs.autoProvisionKeyOnAccountAddMode
    includeTodayCashflow = prefs.showTodayCashflow ?? includeTodayCashflow
  } catch (error) {
    logger.warn(
      "Failed to read user preferences; falling back to defaults",
      getAccountOperationLogDetails(normalizedSiteType, error, {
        status: ACCOUNT_PERSISTENCE_LOG_STATUSES.Fallback,
      }),
    )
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
    manualBalanceUsd,
    excludeFromTotalBalance,
    excludeFromTodayIncome,
    sub2apiAuth,
    aimlApiAuth,
    kimiOpenPlatformAuth: options.kimiOpenPlatformAuth,
    accountIdentity: preparedIdentity.id,
  })
  const { fields, requestAccountIdentity, requestBaseUrl } = persistenceContext
  const emptyBalance = accountBalanceSnapshot(
    accountBalanceScope({ baseUrl: requestBaseUrl }),
    [],
    Date.now(),
  )

  if (options.deferDataRefresh === true) {
    const accountData: Omit<
      SiteAccount,
      "id" | "created_at" | "updated_at" | "user_updated_at"
    > = {
      ...fields,
      disabled: false,
      checkIn: checkInConfig,
      health: { status: SiteHealthStatus.Unknown },
      account_info: {
        ...fields.account_info,
        ...EMPTY_ACCOUNT_INFO_METRICS,
        balance: emptyBalance,
        todayStatsAvailability:
          productProfile.metrics.deferredTodayStatsAvailability,
      },
      last_sync_time: Date.now(),
    }

    try {
      const backgroundMode =
        shouldAutoProvisionKeyOnAccountAdd &&
        !options.skipAutoProvisionKeyOnAccountAdd &&
        options.backgroundProvisioning
      const saved = backgroundMode
        ? await accountMutations.addAccountWithProvisioning(
            accountData,
            backgroundMode,
            loginProviderGuard,
          )
        : {
            accountId: await accountMutations.addAccount(accountData, {
              guard: loginProviderGuard,
            }),
          }
      const { accountId } = saved
      logger.info(
        "Account saved before deferred data refresh",
        getAccountOperationLogDetails(
          normalizedSiteType,
          {
            accountId,
            siteName: siteName.trim(),
            siteType: normalizedSiteType,
          },
          {
            siteType: normalizedSiteType,
            status: ACCOUNT_PERSISTENCE_LOG_STATUSES.SavedBeforeDeferredRefresh,
          },
        ),
      )
      if (!options.skipAutoProvisionKeyOnAccountAdd && !backgroundMode) {
        void autoProvisionKeyOnAccountAdd(
          accountId,
          shouldAutoProvisionKeyOnAccountAdd,
          autoProvisionKeyOnAccountAddMode,
        )
      }

      return {
        success: true,
        message: t("messages:toast.success.accountSaveSuccess"),
        ...saved,
        feedbackLevel: ACCOUNT_SAVE_FEEDBACK_LEVELS.Success,
      }
    } catch (saveError) {
      return resolveAccountSaveFailure(normalizedSiteType, saveError)
    }
  }

  try {
    // 获取账号余额和今日使用情况
    logger.debug(
      "Fetching account data for new account",
      getAccountOperationLogDetails(
        normalizedSiteType,
        {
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
    const accountDataCapability = requireAccountDataCapability(
      normalizedSiteType,
      getSiteTypeCapabilities(normalizedSiteType).account?.data,
    )
    const freshAccountData = await fetchAccountDataWithCheckInStatus(
      {
        fetchData: (request) =>
          withManualAccountDataFetchTimeout(
            accountDataCapability.fetchData(request),
          ),
      },
      {
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: requestBaseUrl,
        siteType: normalizedSiteType,
        checkIn: checkInConfig,
        accountId: undefined, // New account, no ID yet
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
    const capturedAt = Date.now()
    const accountData: Omit<
      SiteAccount,
      "id" | "created_at" | "updated_at" | "user_updated_at"
    > = {
      ...fields,
      health: { status: SiteHealthStatus.Healthy }, // 成功获取数据说明状态正常
      disabled: false,
      checkIn: freshAccountData.checkIn,
      account_info: {
        ...fields.account_info,
        balance: freshAccountData.balance,
        allowances: freshAccountData.allowances,
        settledConsumption: freshAccountData.settledConsumption,
        reportedIncome: freshAccountData.reportedIncome,
        today_prompt_tokens: freshAccountData.today_prompt_tokens,
        today_completion_tokens: freshAccountData.today_completion_tokens,
        today_quota_consumption: freshAccountData.today_quota_consumption ?? 0,
        today_requests_count: freshAccountData.today_requests_count,
        today_income: freshAccountData.today_income,
        todayStatsAvailability: freshAccountData.todayStatsAvailability,
        usage: freshAccountData.usage,
        usageObservations: freshAccountData.usageObservations,
        subscription: freshAccountData.subscription,
        recentUsageRecords: freshAccountData.recentUsageRecords,
        ...readLegacyAdapterFinancialPatch(
          freshAccountData,
          {
            accountId: "",
            siteUrl: requestBaseUrl,
            siteType: normalizedSiteType,
            capturedAt,
          },
          undefined,
        ),
      },
      last_sync_time: capturedAt,
    }

    const accountId = await accountMutations.addAccount(accountData, {
      guard: loginProviderGuard,
    })
    logger.info(
      "Account saved with data refresh",
      getAccountOperationLogDetails(
        normalizedSiteType,
        {
          accountId,
          siteName: siteName.trim(),
          siteType: normalizedSiteType,
        },
        {
          siteType: normalizedSiteType,
          status: ACCOUNT_PERSISTENCE_LOG_STATUSES.SavedWithRefresh,
        },
      ),
    )
    if (!options.skipAutoProvisionKeyOnAccountAdd) {
      void autoProvisionKeyOnAccountAdd(
        accountId,
        shouldAutoProvisionKeyOnAccountAdd,
        autoProvisionKeyOnAccountAddMode,
      )
    }

    return {
      success: true,
      message: t("messages:toast.success.accountSaveSuccess"),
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

    const partialAccountData: Omit<
      SiteAccount,
      "id" | "created_at" | "updated_at" | "user_updated_at"
    > = {
      ...fields,
      disabled: false,
      checkIn: checkInConfig,
      health: {
        status: SiteHealthStatus.Warning,
        reason: getAccountHealthFailureReason(normalizedSiteType, error),
      },
      account_info: {
        ...fields.account_info,
        ...EMPTY_ACCOUNT_INFO_METRICS,
        balance: emptyBalance,
        todayStatsAvailability:
          productProfile.metrics.deferredTodayStatsAvailability,
      },
      last_sync_time: Date.now(),
    }

    // Try to save partial account data
    try {
      const accountId = await accountMutations.addAccount(partialAccountData, {
        guard: loginProviderGuard,
      })
      logger.warn(
        "Account saved without data refresh",
        getAccountOperationLogDetails(
          normalizedSiteType,
          {
            accountId,
            siteName: siteName.trim(),
            siteType,
          },
          {
            siteType: normalizedSiteType,
            status: ACCOUNT_PERSISTENCE_LOG_STATUSES.SavedWithoutDataRefresh,
          },
        ),
      )

      if (!options.skipAutoProvisionKeyOnAccountAdd) {
        void autoProvisionKeyOnAccountAdd(
          accountId,
          shouldAutoProvisionKeyOnAccountAdd,
          autoProvisionKeyOnAccountAddMode,
        )
      }

      return {
        success: true,
        message: t("messages:warnings.accountSavedWithoutDataRefresh"),
        accountId,
        feedbackLevel: ACCOUNT_SAVE_FEEDBACK_LEVELS.Warning,
      }
    } catch (saveError) {
      return resolveAccountSaveFailure(normalizedSiteType, saveError)
    }
  }
}
