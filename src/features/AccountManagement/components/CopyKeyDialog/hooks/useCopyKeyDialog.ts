import type { TFunction } from "i18next"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"

import { keySecretFailureMessage } from "~/features/KeyManagement/presentation/keySecretFailure"
import {
  KEY_MANAGEMENT_DISPLAY_ROW_KINDS,
  type NativeKeyManagementRow,
} from "~/features/KeyManagement/types"
import toast from "~/lib/notify"
import { resolveAccountKeyForUserCommand } from "~/services/accounts/keys/accountKeyCommands"
import {
  getCreatedAccountRuntimeKey,
  getCreatedAccountRuntimeKeyId,
  type AccountKeyCreationResult,
} from "~/services/accounts/keys/accountKeyCreation"
import { fetchDisplayAccountKeyResourceInventory } from "~/services/accounts/keys/accountKeyResourceInventory"
import {
  buildAccountKeyResourceRuntimeKeyFromFacts,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import type { CreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  canCreateAccountKeyResources,
  canListAccountKeyResources,
  canListAccountRuntimeKeys,
  supportsAccountKeyCreation,
  supportsRecoverableAccountRuntimeKeySecrets,
} from "~/services/accounts/keys/keyProductCapabilities"
import {
  fetchDisplayAccountRuntimeKeys,
  fetchDisplayAccountServiceRuntimeKeys,
} from "~/services/accounts/utils/apiServiceRequest"
import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as keyFailures,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { DisplaySiteData } from "~/types"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

/**
 * Logger scoped to the "copy key" dialog so runtime-key loading and clipboard failures can be diagnosed safely.
 */
const logger = createLogger("CopyKeyDialogHook")
const copyKeyAnalyticsContext = {
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
  actionId: PRODUCT_ANALYTICS_ACTION_IDS.CopyApiKey,
  surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
}

type PostCreateFailure =
  { kind: "unsupported" | "empty" } | { kind: "failed"; message: string }

/** Resolves persistent create feedback in the current UI language. */
function presentPostCreateFailure(
  failure: PostCreateFailure | null,
  t: TFunction,
) {
  if (!failure) return null
  switch (failure.kind) {
    case "unsupported":
      return t("keyManagement:copyKeyDialog.createNotSupported")
    case "empty":
      return t("keyManagement:copyKeyDialog.noKeyFoundAfterCreate")
    case "failed":
      return t("keyManagement:copyKeyDialog.createFailed", {
        error: failure.message || t("keyManagement:copyKeyDialog.getFailed"),
      })
  }
}

/**
 * CopyKeyDialog 核心逻辑 hook，负责加载密钥清单、处理复制与展开状态。
 * @param isOpen 对话框是否打开
 * @param account 当前账号（可能为空）
 * @returns runtime key 数据、加载状态、错误以及相关操作方法
 */
export function useCopyKeyDialog(
  isOpen: boolean,
  account: DisplaySiteData | null,
) {
  const { t } = useTranslation("keyManagement")
  const sourceKey = JSON.stringify([
    isOpen,
    account?.id,
    account?.baseUrl,
    account?.siteType,
    account?.authType,
    account?.userId,
    account?.token,
    account?.cookieAuthSessionCookie,
    account?.disabled,
  ])
  const sourceRef = useRef(sourceKey)
  useLayoutEffect(() => {
    sourceRef.current = sourceKey
  }, [sourceKey])
  const [runtimeKeys, setRuntimeKeys] = useState<AccountRuntimeKey[]>([])
  const [nativeKeyRows, setNativeKeyRows] = useState<NativeKeyManagementRow[]>(
    [],
  )
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setError] = useState<string | null>(null)
  const [authenticationFailed, setAuthenticationFailed] = useState(false)
  const [managementConfigurationRequired, setManagementConfigurationRequired] =
    useState(false)
  const [postCreateFailure, setPostCreateError] =
    useState<PostCreateFailure | null>(null)
  const [oneTimeSecret, setOneTimeSecret] =
    useState<CreatedRuntimeSecret | null>(null)
  const [copiedRuntimeKeyId, setCopiedRuntimeKeyId] = useState<string | null>(
    null,
  )
  const [expandedRuntimeKeys, setExpandedRuntimeKeys] = useState<Set<string>>(
    new Set(),
  )
  const copiedRuntimeKeyResetTimeoutRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null)
  // Incremented to invalidate slower inventory requests after account eligibility changes.
  const fetchRequestIdRef = useRef(0)
  const inventoryAbortControllerRef = useRef<AbortController | null>(null)

  const canCreateDefaultKey = canCreateAccountKeyResources(account)
  const canLoadRuntimeKeys = canListAccountRuntimeKeys(account)
  const canLoadNativeKeys = canListAccountKeyResources(account)
  const supportsApiTokenCreation = Boolean(
    account && supportsAccountKeyCreation(account.siteType),
  )

  const resetPresentationState = useCallback(() => {
    setRuntimeKeys([])
    setNativeKeyRows([])
    setError(null)
    setAuthenticationFailed(false)
    setManagementConfigurationRequired(false)
    setPostCreateError(null)
    setOneTimeSecret(null)
    setCopiedRuntimeKeyId(null)
    setExpandedRuntimeKeys(new Set())
  }, [])

  const clearCopiedRuntimeKeyResetTimeout = useCallback(() => {
    if (copiedRuntimeKeyResetTimeoutRef.current === null) return

    clearTimeout(copiedRuntimeKeyResetTimeoutRef.current)
    copiedRuntimeKeyResetTimeoutRef.current = null
  }, [])

  const fetchKeyInventory = useCallback(async () => {
    if (!account) return
    inventoryAbortControllerRef.current?.abort()

    if (!canLoadRuntimeKeys && !canLoadNativeKeys) {
      fetchRequestIdRef.current += 1
      resetPresentationState()
      setIsLoading(false)
      return
    }

    const requestId = (fetchRequestIdRef.current += 1)
    const controller = new AbortController()
    inventoryAbortControllerRef.current = controller
    setIsLoading(true)
    setError(null)
    setAuthenticationFailed(false)
    setManagementConfigurationRequired(false)
    setPostCreateError(null)

    try {
      if (canLoadNativeKeys) {
        const [serviceResult, inventoryResult] = await Promise.allSettled([
          fetchDisplayAccountServiceRuntimeKeys(account, {
            signal: controller.signal,
          }),
          fetchDisplayAccountKeyResourceInventory(account, {
            signal: controller.signal,
          }),
        ])
        if (fetchRequestIdRef.current !== requestId) return
        const serviceKeys =
          serviceResult.status === "fulfilled" ? serviceResult.value : []
        setRuntimeKeys(serviceKeys)
        setNativeKeyRows([])
        if (serviceResult.status === "rejected") {
          setError(getErrorMessage(serviceResult.reason))
          setAuthenticationFailed(
            mapAccountKeyResourceFailure(serviceResult.reason).code ===
              keyFailures.AuthenticationFailed,
          )
        }
        if (inventoryResult.status === "rejected") {
          if (
            inventoryResult.reason instanceof AccountKeyResourceError &&
            inventoryResult.reason.failure.code ===
              keyFailures.ConfigurationRequired
          ) {
            setManagementConfigurationRequired(true)
            if (serviceResult.status === "rejected") throw serviceResult.reason
            return serviceKeys
          }
          throw inventoryResult.reason
        }
        const inventory = inventoryResult.value
        setNativeKeyRows(
          inventory.items.map((facts, index) => ({
            kind: KEY_MANAGEMENT_DISPLAY_ROW_KINDS.AccountKeyResource,
            rowKey: `copy-key-native-${requestId}-${index}`,
            accountId: account.id,
            accountName: account.name,
            scopeName: inventory.scope.displayName,
            facts,
          })),
        )
        return [
          ...serviceKeys,
          ...inventory.items
            .filter((facts) => facts.runtimeKey)
            .map((facts) =>
              buildAccountKeyResourceRuntimeKeyFromFacts(account, facts),
            ),
        ]
      }

      const loadedRuntimeKeys = await fetchDisplayAccountRuntimeKeys(account)
      if (fetchRequestIdRef.current !== requestId) return
      setNativeKeyRows([])
      setRuntimeKeys(loadedRuntimeKeys)
      return loadedRuntimeKeys
    } catch (error) {
      if (
        fetchRequestIdRef.current !== requestId ||
        controller.signal.aborted
      ) {
        return
      }
      logger.error("Failed to load key list", {
        error,
        accountId: account.id,
        baseUrl: account.baseUrl,
        siteType: account.siteType,
      })
      setError(getErrorMessage(error))
      setAuthenticationFailed(
        mapAccountKeyResourceFailure(error).code ===
          keyFailures.AuthenticationFailed,
      )
    } finally {
      if (fetchRequestIdRef.current === requestId) {
        if (inventoryAbortControllerRef.current === controller) {
          inventoryAbortControllerRef.current = null
        }
        setIsLoading(false)
      }
    }
  }, [account, canLoadNativeKeys, canLoadRuntimeKeys, resetPresentationState])

  useEffect(() => {
    resetPresentationState()
    if (isOpen && account) {
      void fetchKeyInventory()
    } else {
      inventoryAbortControllerRef.current?.abort()
      inventoryAbortControllerRef.current = null
      clearCopiedRuntimeKeyResetTimeout()
      resetPresentationState()
    }
    return () => {
      fetchRequestIdRef.current++
      inventoryAbortControllerRef.current?.abort()
    }
  }, [
    account,
    clearCopiedRuntimeKeyResetTimeout,
    fetchKeyInventory,
    isOpen,
    resetPresentationState,
  ])

  useEffect(() => {
    return () => {
      inventoryAbortControllerRef.current?.abort()
      clearCopiedRuntimeKeyResetTimeout()
    }
  }, [clearCopiedRuntimeKeyResetTimeout])

  const copyKey = useCallback(
    async (runtimeKey: AccountRuntimeKey) => {
      if (!account || sourceRef.current !== sourceKey) return

      const tracker = startProductAnalyticsAction(copyKeyAnalyticsContext)
      let keyResolved = false

      try {
        const resolvedRuntimeKey = await resolveAccountKeyForUserCommand(
          account,
          runtimeKey,
        )
        if (sourceRef.current !== sourceKey) return
        keyResolved = true
        await navigator.clipboard.writeText(resolvedRuntimeKey.secret)
        if (sourceRef.current !== sourceKey) return
        setCopiedRuntimeKeyId(runtimeKey.id)
        toast.success(t("keyManagement:copyKeyDialog.keyCopied"))
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)

        clearCopiedRuntimeKeyResetTimeout()
        copiedRuntimeKeyResetTimeoutRef.current = setTimeout(() => {
          setCopiedRuntimeKeyId(null)
          copiedRuntimeKeyResetTimeoutRef.current = null
        }, 2000)
      } catch (error) {
        if (sourceRef.current !== sourceKey) return
        const manualCopy = t("keyManagement:copyKeyDialog.copyFailedManual")
        toast.error(
          keyResolved
            ? manualCopy
            : (keySecretFailureMessage(error, t) ??
                getErrorMessage(error, manualCopy)),
        )
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        })
      }
    },
    [account, clearCopiedRuntimeKeyResetTimeout, sourceKey, t],
  )

  /** Retains creation-only secrets even if the independent inventory refresh fails. */
  const refreshRuntimeKeysAfterCreate = useCallback(
    async (created: AccountKeyCreationResult) => {
      if (!account || sourceRef.current !== sourceKey) return
      setPostCreateError(null)
      if (created.createdSecret) setOneTimeSecret(created.createdSecret)
      const createdRuntimeKey = getCreatedAccountRuntimeKey(account, created)
      const refreshed = await fetchKeyInventory()
      if (sourceRef.current !== sourceKey) return
      if (created.createdSecret) return
      const createdId = getCreatedAccountRuntimeKeyId(created)
      const refreshedKey = refreshed?.find(
        (candidate) => candidate.id === createdId,
      )
      const key = createdRuntimeKey ?? refreshedKey
      if (
        key &&
        key.capabilities.copy !== false &&
        refreshedKey?.capabilities.copy !== false &&
        supportsRecoverableAccountRuntimeKeySecrets(account.siteType)
      ) {
        await copyKey(key)
        return
      }
      if (!refreshed) return
      if (!refreshed.length || (createdId && !key)) {
        setPostCreateError({ kind: "empty" })
        return
      }
      toast.success(t("keyManagement:copyKeyDialog.createSuccess"))
    },
    [account, copyKey, fetchKeyInventory, sourceKey, t],
  )

  const toggleRuntimeKeyExpansion = (runtimeKeyId: string) => {
    setExpandedRuntimeKeys((prev) => {
      const newSet = new Set(prev)
      if (newSet.has(runtimeKeyId)) {
        newSet.delete(runtimeKeyId)
      } else {
        newSet.add(runtimeKeyId)
      }
      return newSet
    })
  }

  return {
    runtimeKeys,
    nativeKeyRows,
    isLoading,
    authenticationFailed,
    managementConfigurationRequired,
    error:
      loadError !== null
        ? t("keyManagement:copyKeyDialog.loadFailed", {
            error: loadError || t("keyManagement:copyKeyDialog.getFailed"),
          })
        : null,
    postCreateError: presentPostCreateFailure(postCreateFailure, t),
    oneTimeSecret,
    copiedRuntimeKeyId,
    expandedRuntimeKeys,
    canCreateDefaultKey,
    supportsApiTokenCreation,
    fetchKeyInventory,
    copyKey,
    refreshRuntimeKeysAfterCreate,
    toggleRuntimeKeyExpansion,
    clearOneTimeSecret: () => {
      setOneTimeSecret(null)
    },
  }
}
