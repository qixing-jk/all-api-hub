import type { TFunction } from "i18next"

import type { AccountFallbackControls } from "~/features/ModelList/catalog/modelDataTypes"
import {
  PRIMARY_SOURCE_KINDS,
  type PrimarySource,
} from "~/features/ModelList/presentation/FallbackKeys"

/** Keep the retry target and the explanation shown in favorites in sync. */
export function getFavoriteCatalogRecovery({
  t,
  accountFallback,
  primarySource,
  hasModelData,
  hasRetainedError,
  needsLogin,
  isAllAccountsScope,
}: {
  t: TFunction<"modelList">
  accountFallback: AccountFallbackControls | null
  primarySource: PrimarySource | null
  hasModelData: boolean
  hasRetainedError: boolean
  needsLogin: boolean
  isAllAccountsScope: boolean
}) {
  // Key-only sources have no account catalog to retry. Reuse the directory's
  // scoped operations and leave the choice of multiple keys to its picker.
  const keyCatalog =
    primarySource?.kind === PRIMARY_SOURCE_KINDS.None &&
    accountFallback?.isAvailable
      ? accountFallback
      : null
  const needsKeySelection =
    !!keyCatalog &&
    !hasModelData &&
    keyCatalog.hasLoadedRuntimeKeys &&
    !keyCatalog.runtimeKeyLoadErrorMessage &&
    keyCatalog.runtimeKeys.length > 1 &&
    !keyCatalog.selectedRuntimeKeyId

  // Inventory recovery is independent of the primary catalog retry.
  const keyChoice =
    (!hasModelData ||
      (accountFallback?.isActive && accountFallback.runtimeKeys.length > 1)) &&
    !needsLogin &&
    primarySource &&
    primarySource.kind !== PRIMARY_SOURCE_KINDS.None &&
    accountFallback?.isAvailable &&
    (accountFallback.hasLoadedRuntimeKeys ||
      accountFallback.runtimeKeyLoadErrorMessage)
      ? accountFallback
      : undefined

  /** Offer the primary retry independently of a failed key switch. */
  function getRecovery() {
    if (isAllAccountsScope || needsLogin) return
    // A failed switch leaves the previous key's rows intact. The primary
    // catalog and the attempted key can both need a retry independently.
    if (
      !accountFallback?.retryPrimary ||
      !primarySource ||
      primarySource.kind === PRIMARY_SOURCE_KINDS.None
    )
      return
    const {
      activeRuntimeKeyName,
      failedRuntimeKeyId,
      isActive,
      runtimeKeys,
      loadCatalog,
    } = accountFallback
    if (
      !isActive &&
      !failedRuntimeKeyId &&
      !(keyChoice && primarySource.kind === PRIMARY_SOURCE_KINDS.Plaza)
    )
      return
    const failedKey = runtimeKeys.find((key) => key.id === failedRuntimeKeyId)
    return {
      activeKey: isActive ? activeRuntimeKeyName : null,
      message: t("modelList:status.fallback.failed", {
        source: primarySource.label,
      }),
      retryLabel: t("modelList:status.fallback.retry", {
        source: primarySource.label,
      }),
      retry: accountFallback.retryPrimary,
      retryKey: failedKey
        ? {
            label: failedKey.label,
            retry: () => loadCatalog(failedKey.id),
          }
        : undefined,
    }
  }

  /** Prefer a retained catalog warning over errors for an empty key list. */
  function getFailureMessage() {
    if (
      hasRetainedError ||
      (hasModelData && keyCatalog?.catalogLoadErrorMessage)
    )
      return t("modelList:status.refreshFailedRetainedTitle")
    if (hasModelData) return
    if (keyCatalog?.runtimeKeyLoadErrorMessage)
      return t("modelList:status.fallback.loadKeysFailedFallback")
    if (keyCatalog?.catalogLoadErrorMessage)
      return t("modelList:status.fallback.catalogLoadFailedTitle")
    if (keyCatalog?.hasLoadedRuntimeKeys && !keyCatalog.runtimeKeys.length)
      return t("modelList:status.fallback.noKeysTitle")
    if (needsKeySelection) return t("modelList:status.fallback.guide")
  }

  return {
    keyCatalog,
    needsKeySelection,
    keyChoice,
    getRecovery,
    getFailureMessage,
  }
}
