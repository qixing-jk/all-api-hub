import type { RefObject } from "react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { DIALOG_MODES, type DialogMode } from "~/constants/dialogModes"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { isUnknownAccountSiteType } from "~/constants/siteType"
import { startAccountDialogAnalyticsAction } from "~/features/AccountManagement/components/AccountDialog/analytics"
import type { createAccountCredentialEvidence } from "~/features/AccountManagement/components/AccountDialog/form/accountCredentialEvidence"
import {
  getAccountDialogSitePolicy,
  shouldProvisionOnAccountAdd,
} from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import type { DraftCredentialPersistenceLease } from "~/features/AccountManagement/components/AccountDialog/form/useDraftCredentialOwnership"
import { type useOpenRouterAccountOnboarding } from "~/features/AccountManagement/components/AccountDialog/form/useOpenRouterAccountOnboarding"
import { type useSub2ApiAccountSession } from "~/features/AccountManagement/components/AccountDialog/form/useSub2ApiAccountSession"
import { type AccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/models"
import { type useAccountPostSaveWorkflow } from "~/features/AccountManagement/components/AccountDialog/postSave/useAccountPostSaveWorkflow"
import { type useAccountDuplicateConfirmation } from "~/features/AccountManagement/components/AccountDialog/saving/useAccountDuplicateConfirmation"
import toast from "~/lib/notify"
import { ACCOUNT_SAVE_FEEDBACK_LEVELS } from "~/services/accounts/accountPersistence/constants"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { validateAndSaveAccount } from "~/services/accounts/editing/accountCreation"
import { validateAndUpdateAccount } from "~/services/accounts/editing/accountUpdate"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import { buildActionFailureDiagnostics } from "~/services/productAnalytics/diagnostics/diagnosticsError"
import { withProtectionBypassUserCommand } from "~/services/protectionBypass/client"
import {
  PROTECTION_BYPASS_USER_COMMANDS,
  type ProtectionBypassExecution,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, type DisplaySiteData, type SiteAccount } from "~/types"
import type { AccountKeyAutoProvisionMode } from "~/types/accountKeyAutoProvisioning"
import { ACCOUNT_KEY_AUTO_PROVISION_MODES } from "~/types/accountKeyAutoProvisioning"
import type { CheckInMethodSelection } from "~/types/checkIn"
import {
  ACCOUNT_SAVE_CONFIRMATIONS,
  type AccountMigrationConfirmation,
} from "~/types/serviceResponse"
import type { TempWindowRequestSource } from "~/types/tempWindowFetch"
import {
  isMessageReceiverUnavailableError,
  sendRuntimeMessage,
} from "~/utils/browser/runtimeMessages"
import { getCurrentTempWindowRequestSource } from "~/utils/browser/tempWindowRequestSource"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { openKeysPage } from "~/utils/navigation"

import { getAccountSiteTypeDisplayName } from "../form/siteTypeSelectorOptions"

const logger = createLogger("AccountDialogHook")

/** Site type may change during recovery, but the saved site and remote user must still match. */
function savedSiteRecovery(url: string, userId: string) {
  const matchesBatchAccount = (current: SiteAccount) =>
    current.site_url === url &&
    normalizeAccountIdentity(current.account_info.id) ===
      normalizeAccountIdentity(userId)

  return {
    matchesBatchAccount,
    async readCurrentType(accountId: string) {
      // Discovery can outlive the row. Even a successful refresh can return an old snapshot.
      const current = await accountQueries.getAccountById(accountId)
      if (!current || !matchesBatchAccount(current)) return null
      return isUnknownAccountSiteType(current.site_type)
        ? undefined
        : getAccountSiteTypeDisplayName(current.site_type)
    },
  }
}

/** Notify the initiating view and other open account lists after either refresh path. */
async function publishPostSaveRefresh(
  accountId: string,
  onPostSaveAccountRefresh?: (accountIds: string[]) => Promise<void>,
) {
  if (onPostSaveAccountRefresh) {
    await onPostSaveAccountRefresh([accountId])
  }

  try {
    await sendRuntimeMessage(
      {
        action: RuntimeActionIds.AccountRefreshCompleted,
        updatedAccountIds: [accountId],
      },
      { maxAttempts: 1 },
    )
  } catch (error) {
    const errorMessage = getErrorMessage(error)
    if (isMessageReceiverUnavailableError(error)) {
      logger.debug("Post-save account refresh notification ignored", {
        accountId,
        error: errorMessage,
      })
      return
    }

    logger.warn("Post-save account refresh notification failed", {
      accountId,
      error: errorMessage,
    })
  }
}

/**
 * Refreshes saved account data after the save command has persisted the account.
 */
async function refreshPostSaveAccount(
  accountId: string,
  tempWindowRequestSource: TempWindowRequestSource,
  protectionBypassExecution: ProtectionBypassExecution,
  onPostSaveAccountRefresh?: (accountIds: string[]) => Promise<void>,
  recovery?: ReturnType<typeof savedSiteRecovery> & {
    onResolved: (type: string) => void
  },
) {
  try {
    const result = await accountRefresh.refreshAccount(accountId, true, {
      discoverCheckInAfterSave: true,
      ...(recovery && { matchesBatchAccount: recovery.matchesBatchAccount }),
      tempWindowRequestSource,
      protectionBypassExecution,
    })
    // Metadata can be saved even if the subsequent balance request fails.
    const resolved = await recovery?.readCurrentType(accountId)
    if (resolved === null) return
    if (resolved) recovery?.onResolved(resolved)
    if (!result?.refreshed && !resolved) {
      return
    }

    await publishPostSaveRefresh(accountId, onPostSaveAccountRefresh)
  } catch (error) {
    logger.warn("Post-save initial account refresh failed", {
      accountId,
      error: getErrorMessage(error),
    })
  }
}

type SaveWorkflowInput = {
  mode: DialogMode
  account?: DisplaySiteData | null
  url: string
  draft: AccountDialogDraft
  sub2ApiSession: Pick<
    ReturnType<typeof useSub2ApiAccountSession>,
    "auth" | "beginPersistence" | "hasSelectedBrowserSession"
  >
  autoProvisionKeyOnAccountAdd: boolean
  autoProvisionKeyOnAccountAddMode: AccountKeyAutoProvisionMode
  confirmDuplicateAccount: ReturnType<
    typeof useAccountDuplicateConfirmation
  >["confirm"]
  confirmSavedOpenRouterCredential: ReturnType<
    typeof useOpenRouterAccountOnboarding
  >["confirmSavedCredential"]
  postSaveWorkflow: Pick<
    ReturnType<typeof useAccountPostSaveWorkflow>,
    "openDefaultKeyPrompt"
  >
  checkInSelectionChangedRef: RefObject<boolean>
  checkInDiscoveryBaseSelectionRef: RefObject<CheckInMethodSelection | null>
  credentialEvidence: ReturnType<typeof createAccountCredentialEvidence>
  onPostSaveAccountRefresh?: (accountIds: string[]) => Promise<void>
}
/** Own persistence, protected refresh and successful-save follow-up ordering. */
export function useAccountDialogSaveWorkflow({
  mode,
  account,
  url,
  draft,
  sub2ApiSession,
  autoProvisionKeyOnAccountAdd,
  autoProvisionKeyOnAccountAddMode,
  confirmDuplicateAccount,
  confirmSavedOpenRouterCredential,
  postSaveWorkflow,
  checkInSelectionChangedRef,
  checkInDiscoveryBaseSelectionRef,
  credentialEvidence,
  onPostSaveAccountRefresh,
}: SaveWorkflowInput) {
  const { t } = useTranslation(["accountDialog", "settings", "messages"])
  const [isSaving, setIsSaving] = useState(false)
  const {
    siteName,
    username,
    accessToken,
    userId,
    exchangeRate,
    manualBalanceUsd,
    notes,
    tagIds,
    excludeFromTotalBalance,
    excludeFromTodayIncome,
    checkIn,
    siteType,
    authType,
    cookieAuthSessionCookie,
  } = draft
  const isAddMode = mode === DIALOG_MODES.ADD
  const automaticAdd = isAddMode && autoProvisionKeyOnAccountAdd
  const handleSaveAccount = async (options?: {
    migrationConfirmation?: AccountMigrationConfirmation
    skipSub2ApiKeyPrompt?: boolean
    skipAutoProvisionKeyOnAccountAdd?: boolean
  }) => {
    const tempWindowRequestSource = getCurrentTempWindowRequestSource()
    const analyticsActionRef: {
      current: ReturnType<typeof startAccountDialogAnalyticsAction> | null
    } = { current: null }
    const startSaveAnalyticsAction = () => {
      if (!analyticsActionRef.current) {
        analyticsActionRef.current = startAccountDialogAnalyticsAction(
          mode === DIALOG_MODES.ADD
            ? PRODUCT_ANALYTICS_ACTION_IDS.CreateAccount
            : PRODUCT_ANALYTICS_ACTION_IDS.UpdateAccount,
        )
      }
      return analyticsActionRef.current
    }
    let isAnalyticsActionCompleted = false
    let persistenceLease: DraftCredentialPersistenceLease | undefined

    try {
      setIsSaving(true)
      const policy = getAccountDialogSitePolicy(siteType, url)
      const saveAnalyticsAction = startSaveAnalyticsAction()
      const duplicateConfirmed = await confirmDuplicateAccount()
      if (!duplicateConfirmed?.isCurrent()) {
        saveAnalyticsAction.complete(PRODUCT_ANALYTICS_RESULTS.Cancelled)
        isAnalyticsActionCompleted = true
        // Let callers distinguish cancellation from a failed save.
        return null
      }
      const skipAutoProvisionKeyOnAccountAdd =
        options?.skipAutoProvisionKeyOnAccountAdd === true
      const queueProvisioning = shouldProvisionOnAccountAdd({
        isAddMode,
        autoProvisionKeyOnAccountAdd,
        policy,
        skipAutoProvisionKeyOnAccountAdd,
      })
      const sub2apiAuth = sub2ApiSession.auth
      const { loadedSub2ApiAuth } = credentialEvidence.read()
      const clearSub2ApiRefreshCredentials =
        authType === AuthTypeEnum.AccessToken &&
        Boolean(loadedSub2ApiAuth?.refreshToken?.trim()) &&
        sub2ApiSession.hasSelectedBrowserSession()
      const normalizedUserId = userId.trim()
      const normalizedAccessToken = accessToken.trim()

      const saveInput = {
        url: url.trim(),
        siteName: siteName.trim(),
        username: username.trim(),
        accessToken: normalizedAccessToken,
        userId: normalizedUserId,
        exchangeRate: exchangeRate,
        notes: notes.trim(),
        tagIds: tagIds,
        checkInConfig: checkIn,
        loginChange: draft.loginChanged ? (draft.login ?? null) : undefined,
        siteType: siteType,
        authType: authType,
        cookieAuthSessionCookie: cookieAuthSessionCookie.trim(),
        manualBalanceUsd: manualBalanceUsd,
        excludeFromTotalBalance: excludeFromTotalBalance,
        excludeFromTodayIncome: excludeFromTodayIncome,
        sub2apiAuth: sub2apiAuth,
        ...(draft.aimlApiKey.trim()
          ? { aimlApiAuth: { apiKey: draft.aimlApiKey.trim() } }
          : {}),
      }
      // The console tab reads both owner and balance. Persist them
      // together so the first row already shows the verified personal amount.
      const deferDataRefresh =
        !isAddMode ||
        !getAccountSiteProductProfile(siteType).auth.readsWalletFromConsole
      const saveAccount = (
        protectionBypassExecution: ProtectionBypassExecution,
      ) =>
        mode === DIALOG_MODES.ADD
          ? validateAndSaveAccount({
              ...saveInput,
              options: {
                deferDataRefresh,
                skipAutoProvisionKeyOnAccountAdd,
                ...(queueProvisioning
                  ? { backgroundProvisioning: autoProvisionKeyOnAccountAddMode }
                  : {}),
                ...(draft.kimiOpenPlatformAuth
                  ? { kimiOpenPlatformAuth: draft.kimiOpenPlatformAuth }
                  : {}),
              },
            })
          : validateAndUpdateAccount({
              accountId: account!.id,
              ...saveInput,
              ...(draft.gptGodBackupKeyChanged
                ? { gptGodBackupKey: draft.gptGodBackupKey }
                : {}),
              options: {
                deferDataRefresh: true,
                protectionBypassExecution,
                ...(options?.migrationConfirmation
                  ? { migrationConfirmation: options.migrationConfirmation }
                  : {}),
                ...(draft.kimiOpenPlatformAuth
                  ? { kimiOpenPlatformAuth: draft.kimiOpenPlatformAuth }
                  : {}),
                selectionChanged: checkInSelectionChangedRef.current,
                loadedKimiAuth: credentialEvidence.read().loadedKimiAuth,
                loadedSub2ApiAuth,
                ...(clearSub2ApiRefreshCredentials
                  ? { clearSub2ApiRefreshCredentials: true }
                  : {}),
                ...(checkInDiscoveryBaseSelectionRef.current
                  ? {
                      discoveryBaseSelection:
                        checkInDiscoveryBaseSelectionRef.current,
                    }
                  : {}),
              },
            })
      const saveCommand =
        mode === DIALOG_MODES.ADD
          ? PROTECTION_BYPASS_USER_COMMANDS.AddAccount
          : PROTECTION_BYPASS_USER_COMMANDS.ReauthenticateAccount
      const { result, protectionBypassExecution } =
        await withProtectionBypassUserCommand(
          saveCommand,
          tempWindowRequestSource,
          async (protectionBypassExecution) => {
            persistenceLease = sub2ApiSession.beginPersistence({
              baseUrl: saveInput.url,
              userId: normalizedUserId,
              siteType: saveInput.siteType,
              accessToken: normalizedAccessToken,
              refreshToken: sub2apiAuth?.refreshToken,
            })
            const saveResult = await saveAccount(protectionBypassExecution)
            await persistenceLease?.settle(saveResult.success === true)
            persistenceLease = undefined
            return { result: saveResult, protectionBypassExecution }
          },
        )

      if (!result.success) {
        if (
          result.confirmationRequired?.kind ===
          ACCOUNT_SAVE_CONFIRMATIONS.UnverifiedMigration
        ) {
          saveAnalyticsAction.complete(PRODUCT_ANALYTICS_RESULTS.Cancelled)
          isAnalyticsActionCompleted = true
          return result
        }
        saveAnalyticsAction.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          diagnostics: {
            failure: buildActionFailureDiagnostics({
              error: new Error(result.message || t("messages.saveFailed")),
            }),
          },
        })
        isAnalyticsActionCompleted = true
        throw new Error(result.message || t("messages.saveFailed"))
      }

      saveAnalyticsAction.complete(PRODUCT_ANALYTICS_RESULTS.Success)
      isAnalyticsActionCompleted = true
      confirmSavedOpenRouterCredential(normalizedAccessToken)

      const savedAccountId =
        typeof result.accountId === "string" && result.accountId.trim().length
          ? result.accountId.trim()
          : null

      const unknown = isUnknownAccountSiteType(siteType)
      const recovery = unknown
        ? savedSiteRecovery(saveInput.url, normalizedUserId)
        : undefined
      const partial =
        result.feedbackLevel === ACCOUNT_SAVE_FEEDBACK_LEVELS.Warning
      const name = saveInput.siteName
      const resolvedMessage = (siteType: string) =>
        t("messages:toast.info.siteTypeResolved", { name, siteType })
      const feedbackMessage = unknown
        ? partial
          ? t("messages:warnings.accountSavedUnknownWithoutData", { name })
          : t("messages:warnings.accountSavedUnknown", { name })
        : typeof result.message === "string" && result.message.trim().length > 0
          ? result.message
          : mode === DIALOG_MODES.ADD
            ? t("messages.addSuccess", {
                name: siteName,
              })
            : t("messages.updateSuccess", {
                name: siteName,
              })

      // The retry dismisses the original warning. Both refreshes must update
      // the surviving notice, and a stale result cannot undo a resolved type.
      let feedbackId: string | undefined
      let resolutionShown = false
      const showResolved = (siteType: string) => {
        if (resolutionShown) return
        resolutionShown = true
        toast.info(resolvedMessage(siteType), { id: feedbackId })
      }
      if (partial || unknown) {
        feedbackId = toast.warning(feedbackMessage, {
          action:
            savedAccountId && !(unknown && account?.disabled)
              ? {
                  label: unknown
                    ? t("mode.reDetect")
                    : t("common:actions.refresh"),
                  pendingLabel: t("common:status.refreshing"),
                  onClick: async () => {
                    if (resolutionShown) return
                    const accountName =
                      name || t("messages:toast.success.accountSaveSuccess")
                    const toastId = toast.loading(
                      t("messages:toast.loading.refreshingAccount", {
                        accountName,
                      }),
                    )
                    feedbackId = toastId

                    try {
                      const tempWindowRequestSource =
                        getCurrentTempWindowRequestSource()
                      const refreshResult =
                        await withProtectionBypassUserCommand(
                          saveCommand,
                          tempWindowRequestSource,
                          (protectionBypassExecution) =>
                            accountRefresh.refreshAccount(
                              savedAccountId,
                              true,
                              {
                                ...(recovery && {
                                  discoverCheckInAfterSave: true,
                                  matchesBatchAccount:
                                    recovery.matchesBatchAccount,
                                }),
                                tempWindowRequestSource,
                                protectionBypassExecution,
                              },
                            ),
                        )

                      if (recovery) {
                        let resolved =
                          await recovery.readCurrentType(savedAccountId)
                        if (
                          resolved !== null &&
                          (resolved || refreshResult?.refreshed)
                        ) {
                          await publishPostSaveRefresh(
                            savedAccountId,
                            onPostSaveAccountRefresh,
                          )
                          // Another view can edit or delete the account during reload.
                          resolved =
                            await recovery.readCurrentType(savedAccountId)
                        }
                        if (resolved === null) {
                          toast.dismiss(toastId)
                          return
                        }
                        if (resolved) showResolved(resolved)
                        else if (!resolutionShown)
                          toast.info(t("siteTypeSelector.savedUnknown"), {
                            id: toastId,
                          })
                        return
                      }
                      if (!refreshResult?.refreshed) {
                        toast.error(
                          t("messages:toast.error.refreshAccount", {
                            accountName,
                          }),
                          { id: toastId },
                        )
                        return
                      }

                      // A synchronous wallet save has no deferred refresh to update the lists.
                      if (!deferDataRefresh) {
                        await publishPostSaveRefresh(
                          savedAccountId,
                          onPostSaveAccountRefresh,
                        )
                      }
                      toast.success(
                        t("messages:toast.success.refreshAccount", {
                          accountName,
                        }),
                        { id: toastId },
                      )
                    } catch (error) {
                      if (!resolutionShown)
                        toast.error(
                          t("messages:toast.error.refreshAccount", {
                            accountName,
                          }),
                          { id: toastId },
                        )
                      logger.error("Post-save warning refresh failed", {
                        accountId: savedAccountId,
                        error: getErrorMessage(error),
                      })
                    }
                  },
                }
              : undefined,
        })
      } else if (result.provisioningQueued !== false) {
        toast.success(
          result.provisioningQueued
            ? [feedbackMessage, t("accountDialog:backgroundKeys.running")].join(
                " · ",
              )
            : feedbackMessage,
        )
      }

      if (savedAccountId && deferDataRefresh) {
        // Start only after the save notice exists, so even a fast result can replace it.
        // Execution metadata is immutable and validated at each protected request.
        void refreshPostSaveAccount(
          savedAccountId,
          tempWindowRequestSource,
          protectionBypassExecution,
          onPostSaveAccountRefresh,
          recovery
            ? {
                ...recovery,
                onResolved: (siteType) => {
                  if (document.visibilityState === "visible")
                    showResolved(siteType)
                },
              }
            : undefined,
        )
      } else if (savedAccountId && !partial) {
        // The synchronous wallet read already persisted the balance.
        void publishPostSaveRefresh(
          savedAccountId,
          onPostSaveAccountRefresh,
        ).catch((error) =>
          logger.warn("Post-save list update failed", {
            accountId: savedAccountId,
            error: getErrorMessage(error),
          }),
        )
      }

      if (result.provisioningQueued === false)
        toast.warning(t("accountDialog:backgroundKeys.unavailable"), {
          action: savedAccountId
            ? {
                label: t("account:actions.keyManagement"),
                onClick: () => openKeysPage(savedAccountId),
              }
            : undefined,
        })

      const autoProvisioningAllGroups =
        automaticAdd &&
        autoProvisionKeyOnAccountAddMode ===
          ACCOUNT_KEY_AUTO_PROVISION_MODES.AllGroups &&
        !skipAutoProvisionKeyOnAccountAdd
      const skipSub2ApiKeyPrompt =
        options?.skipSub2ApiKeyPrompt === true ||
        autoProvisioningAllGroups ||
        queueProvisioning
      if (
        savedAccountId &&
        policy.openSub2ApiTokenDialogPostSave &&
        !skipSub2ApiKeyPrompt
      ) {
        try {
          await postSaveWorkflow.openDefaultKeyPrompt(savedAccountId)
        } catch (error) {
          logger.error("Post-save Sub2API token dialog failed", {
            accountId: savedAccountId,
            error: getErrorMessage(error),
          })
        }
      }

      return result
    } catch (error) {
      if (analyticsActionRef.current && !isAnalyticsActionCompleted) {
        analyticsActionRef.current.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          diagnostics: {
            failure: buildActionFailureDiagnostics({
              error,
            }),
          },
        })
      }
      toast.error(
        t("common:feedback.operationFailed", { error: getErrorMessage(error) }),
      )
      throw error
    } finally {
      await persistenceLease?.settle(false)
      setIsSaving(false)
    }
  }

  return {
    isSaving,
    handleSaveAccount,
    showProvisioningHint:
      automaticAdd &&
      getAccountDialogSitePolicy(siteType, url).supportsKeyProvisioning,
  }
}
