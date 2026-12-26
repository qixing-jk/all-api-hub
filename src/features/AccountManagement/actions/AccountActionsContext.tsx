import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import { CHECK_IN_STATUS_REFRESH_OUTCOMES } from "~/constants/checkIn"
import {
  hasCredentialRecoveryAuthenticationFailure,
  openAccountCredentialRecoverySettings,
} from "~/features/AccountManagement/credentialRecovery/guidance"
import { useAccountDataContext } from "~/features/AccountManagement/data/AccountDataContext"
import { openExternalCheckIns } from "~/features/AccountManagement/utils/openExternalCheckIns"
import toast from "~/lib/notify"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import {
  startProductAnalyticsAction,
  type ProductAnalyticsActionContext,
} from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { buildAccountRefreshDiagnostics } from "~/services/productAnalytics/facts/accountRefresh"
import { withProtectionBypassUserCommand } from "~/services/protectionBypass/client"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { ACCOUNT_AUTH_HEALTH_STATUS_CODES, type DisplaySiteData } from "~/types"
import { getCurrentTempWindowRequestSource } from "~/utils/browser/tempWindowRequestSource"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { t } from "~/utils/i18n/core"

/**
 * Unified logger scoped to account action handlers (refresh, check-in, external flows).
 */
const logger = createLogger("AccountActionsContext")

// 1. 定义 Context 的值类型
interface AccountActionsContextType {
  refreshingAccountId: string | null
  handleRefreshAccount: (
    account: DisplaySiteData,
    force?: boolean,
  ) => Promise<void>
  handleSetAccountDisabled: (
    account: DisplaySiteData,
    disabled: boolean,
  ) => Promise<boolean>
  handleSetAccountsDisabled: (
    accounts: DisplaySiteData[],
    disabled: boolean,
  ) => Promise<{ updatedCount: number; updatedIds: string[] }>
  handleDeleteAccounts: (
    accounts: DisplaySiteData[],
  ) => Promise<{ deletedCount: number; deletedIds: string[] }>
  handleDeleteAccount: (account: DisplaySiteData) => void
  handleCopyUrl: (account: DisplaySiteData) => void
  handleMarkCustomCheckInAsCheckedIn: (
    account: DisplaySiteData,
  ) => Promise<void>
  handleOpenExternalCheckIns: (
    accounts: DisplaySiteData[],
    options?: {
      openAll?: boolean
      openInNewWindow?: boolean
      analyticsContext?: ProductAnalyticsActionContext
    },
  ) => Promise<void>
}

// 2. 创建 Context
const AccountActionsContext = createContext<
  AccountActionsContextType | undefined
>(undefined)

// 3. 创建 Provider 组件
export const AccountActionsProvider = ({
  children,
}: {
  children: ReactNode
}) => {
  const { loadAccountData, reloadAccountsById } = useAccountDataContext()
  const [refreshingAccountId, setRefreshingAccountId] = useState<string | null>(
    null,
  )
  const refreshingAccountIdRef = useRef<string | null>(null)

  const handleRefreshAccount = useCallback(
    async (account: DisplaySiteData, force: boolean = true) => {
      if (refreshingAccountIdRef.current) return
      if (account.disabled === true) return

      const tempWindowRequestSource = getCurrentTempWindowRequestSource()
      refreshingAccountIdRef.current = account.id
      setRefreshingAccountId(account.id)
      try {
        await withProtectionBypassUserCommand(
          PROTECTION_BYPASS_USER_COMMANDS.RefreshAccount,
          tempWindowRequestSource,
          async (execution) => {
            const tracker = startProductAnalyticsAction({
              featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
              actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshAccount,
              surfaceId:
                PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
              entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
            })
            let analyticsCompleted = false

            const refreshPromise = async () => {
              const result = await accountRefresh.refreshAccount(
                account.id,
                force,
                {
                  tempWindowRequestSource,
                  protectionBypassExecution: execution,
                },
              )
              // A failed refresh may still persist health and attempt timestamps.
              await loadAccountData()
              return result
            }

            try {
              await toast.promise(
                refreshPromise().then(async (result) => {
                  if (result && !result.refreshed && result.skippedReason) {
                    analyticsCompleted = true
                    tracker.complete(PRODUCT_ANALYTICS_RESULTS.Skipped, {
                      diagnostics: buildAccountRefreshDiagnostics({
                        sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
                        mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
                        siteType: account.siteType,
                        requestedAuthMode: account.authType,
                        itemCount: 1,
                        successCount: 0,
                        failureCount: 0,
                        skippedCount: 1,
                      }),
                    })
                    return t("messages:toast.success.refreshSkipped")
                  }
                  // Failed requests return null but can persist actionable health.
                  const refreshedAccount = result
                    ? result.account
                    : await accountQueries.getAccountById(account.id)
                  const needsConsoleLogin =
                    refreshedAccount &&
                    getAccountSiteProductProfile(refreshedAccount.site_type)
                      .auth.readsWalletFromConsole &&
                    refreshedAccount.health?.code ===
                      ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED
                  if (
                    refreshedAccount &&
                    (needsConsoleLogin ||
                      hasCredentialRecoveryAuthenticationFailure({
                        siteType: refreshedAccount.site_type,
                        baseUrl: refreshedAccount.site_url,
                        authType: refreshedAccount.authType,
                        disabled: refreshedAccount.disabled,
                        health: refreshedAccount.health,
                      }))
                  ) {
                    analyticsCompleted = true
                    tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
                      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
                      diagnostics: buildAccountRefreshDiagnostics({
                        sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
                        mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
                        siteType: account.siteType,
                        requestedAuthMode: account.authType,
                        itemCount: 1,
                        successCount: 0,
                        failureCount: 1,
                        skippedCount: 0,
                      }),
                    })
                    if (needsConsoleLogin) {
                      toast.warning(
                        t("accountDialog:siteInfo.browserCookieSessionOnly"),
                        {
                          title: t("messages:toast.error.refreshAccount", {
                            accountName: account.name,
                          }),
                        },
                      )
                      return null
                    }
                    toast.warning(
                      t("accountDialog:login.recoveryFailureDescription"),
                      {
                        title: t("messages:toast.error.refreshAccount", {
                          accountName: account.name,
                        }),
                        action: {
                          label: t("accountDialog:login.configureRecovery"),
                          onClick: () =>
                            openAccountCredentialRecoverySettings(
                              refreshedAccount.id,
                            ),
                        },
                      },
                    )
                    return null
                  }
                  if (!result?.refreshed)
                    throw new Error(
                      t("messages:toast.error.refreshAccount", {
                        accountName: account.name,
                      }),
                    )
                  const partial =
                    result.checkInStatusRefreshOutcome ===
                    CHECK_IN_STATUS_REFRESH_OUTCOMES.Unavailable
                  analyticsCompleted = true
                  tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success, {
                    diagnostics: buildAccountRefreshDiagnostics({
                      sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
                      mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
                      siteType: account.siteType,
                      requestedAuthMode: account.authType,
                      itemCount: 1,
                      successCount: 1,
                      failureCount: 0,
                      skippedCount: 0,
                    }),
                  })
                  if (partial)
                    return t("account:list.site.checkInRefreshPartial", {
                      accountName: account.name,
                    })
                  return t("messages:toast.success.refreshAccount", {
                    accountName: account.name,
                  })
                }),
                {
                  loading: t("messages:toast.loading.refreshingAccount", {
                    accountName: account.name,
                  }),
                  success: (message) => message,
                  error: t("messages:toast.error.refreshAccount", {
                    accountName: account.name,
                  }),
                },
              )
            } catch (error) {
              if (!analyticsCompleted) {
                tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
                  errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
                  diagnostics: buildAccountRefreshDiagnostics({
                    sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
                    mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
                    siteType: account.siteType,
                    requestedAuthMode: account.authType,
                    itemCount: 1,
                    successCount: 0,
                    failureCount: 1,
                    skippedCount: 0,
                    error,
                  }),
                })
              }
              logger.error("Error refreshing account", error)
            }
          },
        )
      } finally {
        if (refreshingAccountIdRef.current === account.id) {
          refreshingAccountIdRef.current = null
          setRefreshingAccountId(null)
        }
      }
    },
    [loadAccountData],
  )

  const handleSetAccountDisabled = useCallback(
    async (account: DisplaySiteData, disabled: boolean) => {
      const success = await accountMutations.setAccountDisabled(
        account.id,
        disabled,
      )
      if (!success) {
        toast.error(
          t("messages:toast.error.operationFailed", {
            error: t("messages:storage.updateFailed", { error: "" }),
          }),
        )
        return false
      }

      await reloadAccountsById([account.id])

      toast.success(
        disabled
          ? t("messages:toast.success.accountDisabled", {
              accountName: account.name,
            })
          : t("messages:toast.success.accountEnabled", {
              accountName: account.name,
            }),
      )
      return true
    },
    [reloadAccountsById],
  )

  const handleSetAccountsDisabled = useCallback(
    async (accounts: DisplaySiteData[], disabled: boolean) => {
      const uniqueAccounts = Array.from(
        new Map(accounts.map((account) => [account.id, account])).values(),
      )

      const accountIds = uniqueAccounts
        .filter((account) => account.disabled !== disabled)
        .map((account) => account.id)

      if (accountIds.length === 0) {
        return { updatedCount: 0, updatedIds: [] }
      }

      const result = await accountMutations.setAccountsDisabled(
        accountIds,
        disabled,
      )
      const { updatedCount } = result

      if (updatedCount === 0) {
        toast.error(t("messages:toast.error.operationFailedGeneric"))
        return result
      }

      await reloadAccountsById(result.updatedIds)

      toast.success(
        disabled
          ? t("messages:toast.success.accountsDisabled", {
              count: updatedCount,
            })
          : t("messages:toast.success.accountsEnabled", {
              count: updatedCount,
            }),
      )

      return result
    },
    [reloadAccountsById],
  )

  const handleDeleteAccounts = useCallback(
    async (accounts: DisplaySiteData[]) => {
      const uniqueAccounts = Array.from(
        new Map(accounts.map((account) => [account.id, account])).values(),
      )
      const accountIds = uniqueAccounts
        .map((account) => account.id)
        .filter(Boolean)

      if (accountIds.length === 0) {
        return { deletedCount: 0, deletedIds: [] }
      }

      const result = await toast.promise(
        accountMutations.deleteAccounts(accountIds),
        {
          loading: t("account:bulk.deleting", { count: accountIds.length }),
          success: (deleteResult) =>
            t("account:bulk.deleteSuccess", {
              count: deleteResult.deletedCount,
            }),
          error: (error) =>
            t("account:delete.deleteFailed", {
              error: getErrorMessage(error),
            }),
        },
      )

      await loadAccountData()
      return result
    },
    [loadAccountData],
  )

  const handleDeleteAccount = useCallback(() => {
    // The actual deletion logic is in DelAccountDialog,
    // this just reloads the data after deletion.
    loadAccountData()
  }, [loadAccountData])

  const handleCopyUrl = useCallback((account: DisplaySiteData) => {
    navigator.clipboard.writeText(account.baseUrl)
    toast.success(
      t("messages:toast.success.urlCopied", {
        accountName: account.name,
      }),
    )
  }, [])

  /**
   * 标记账户为已签到
   */
  const handleMarkCustomCheckInAsCheckedIn = useCallback(
    async (account: DisplaySiteData) => {
      if (account.disabled === true) return
      try {
        const success = await accountCheckInState.markAccountAsCustomCheckedIn(
          account.id,
        )
        if (success) {
          await loadAccountData()
        }
      } catch (error) {
        logger.error("Error marking account as checked in", error)
      }
    },
    [loadAccountData],
  )

  /**
   * Bulk open external check-in sites and mark them as checked in.
   *
   * Note: This must run in the background because the popup UI can close early
   * (including programmatically after opening a tab), which would interrupt any
   * in-flight async work if executed directly in the popup context.
   */
  const handleOpenExternalCheckIns = useCallback(
    async (
      accounts: DisplaySiteData[],
      options?: {
        openAll?: boolean
        openInNewWindow?: boolean
        analyticsContext?: ProductAnalyticsActionContext
      },
    ) => {
      const result = await openExternalCheckIns(accounts, {
        openAll: options?.openAll,
        openInNewWindow: options?.openInNewWindow,
        analyticsContext: options?.analyticsContext,
        onSkipped: () => {
          toast.error(t("messages:toast.error.externalCheckInNonePending"))
        },
        onSuccess: loadAccountData,
        onPartialFailure: (failedCount, totalCount) => {
          toast.error(
            t("messages:toast.error.externalCheckInPartialFailed", {
              count: failedCount,
              failedCount,
              totalCount,
            }),
          )
        },
        onFailure: (error) => {
          logger.error("Error opening external check-ins", error)
          toast.error(
            t("messages:errors.operation.failed", {
              error: getErrorMessage(error),
            }),
          )
        },
      })

      if (!result || result.skipped || result.partialFailure || result.failed) {
        return
      }

      toast.success(
        t("messages:toast.success.externalCheckInOpened", {
          count: result.openedAccountCount,
          mode: options?.openAll
            ? t("messages:toast.success.externalCheckInModeAll")
            : t("messages:toast.success.externalCheckInModeUnchecked"),
        }),
      )
    },
    [loadAccountData],
  )

  const value = useMemo(
    () => ({
      refreshingAccountId,
      handleRefreshAccount,
      handleSetAccountDisabled,
      handleSetAccountsDisabled,
      handleDeleteAccounts,
      handleDeleteAccount,
      handleCopyUrl,
      handleMarkCustomCheckInAsCheckedIn,
      handleOpenExternalCheckIns,
    }),
    [
      refreshingAccountId,
      handleRefreshAccount,
      handleSetAccountDisabled,
      handleSetAccountsDisabled,
      handleDeleteAccounts,
      handleDeleteAccount,
      handleCopyUrl,
      handleMarkCustomCheckInAsCheckedIn,
      handleOpenExternalCheckIns,
    ],
  )

  return (
    <AccountActionsContext.Provider value={value}>
      {children}
    </AccountActionsContext.Provider>
  )
}

// 4. 创建自定义 Hook
export const useAccountActionsContext = () => {
  const context = useContext(AccountActionsContext)
  if (
    context === undefined ||
    !context.handleRefreshAccount ||
    !context.handleSetAccountDisabled ||
    !context.handleSetAccountsDisabled ||
    !context.handleDeleteAccounts ||
    !context.handleDeleteAccount ||
    !context.handleCopyUrl ||
    !context.handleMarkCustomCheckInAsCheckedIn
  ) {
    throw new Error(
      "useAccountActionsContext 必须在 AccountActionsProvider 中使用，并且必须提供所有必需的函数",
    )
  }
  return context
}
