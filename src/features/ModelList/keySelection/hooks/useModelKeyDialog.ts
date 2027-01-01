import type { TFunction } from "i18next"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"

import { feedbackDescription } from "~/features/KeyManagement/resources/accountKeyResourceEditorFeedback"
import { modelKeyName } from "~/features/ModelList/keySelection/modelKeyName"
import toast from "~/lib/notify"
import {
  prepareAccountKeyCreationForUserCommand,
  resolveAccountKeyForUserCommand,
} from "~/services/accounts/keys/accountKeyCommands"
import {
  getCreatedAccountRuntimeKey,
  getCreatedAccountRuntimeKeyId,
  type AccountKeyCreationResult,
} from "~/services/accounts/keys/accountKeyCreation"
import {
  appendOrReplaceAccountRuntimeKey,
  MODEL_KEY_ACTIONS,
  selectRuntimeKeysForModelAction,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import type { CreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  canCreateAccountKeyResources,
  canListAccountRuntimeKeys,
} from "~/services/accounts/keys/keyProductCapabilities"
import { fetchDisplayAccountRuntimeKeys } from "~/services/accounts/utils/apiServiceRequest"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failureCodes,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { AuthTypeEnum, type DisplaySiteData } from "~/types"
import { sleep } from "~/utils/core/async"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

/**
 * Logger scoped to the "model key" dialog so runtime-key loading and clipboard failures can be diagnosed safely.
 */
const logger = createLogger("ModelKeyDialogHook")
const POST_CREATE_TOKEN_REFRESH_ATTEMPTS = 5
const POST_CREATE_TOKEN_REFRESH_INTERVAL_MS = 1_000

const feedbackKinds = {
  CreatedWithoutSecret: "created-without-secret",
  Unsupported: "unsupported",
  GroupRequired: "group-required",
  InheritedGroupChanged: "inherited-group-changed",
  NoCompatibleKey: "no-compatible-key",
  Failed: "failed",
  ReadbackFailed: "readback-failed",
} as const

type CreateFeedback =
  | { kind: typeof feedbackKinds.CreatedWithoutSecret }
  | {
      kind:
        | typeof feedbackKinds.Unsupported
        | typeof feedbackKinds.GroupRequired
        | typeof feedbackKinds.InheritedGroupChanged
    }
  | { kind: typeof feedbackKinds.NoCompatibleKey; modelId: string }
  | {
      kind: typeof feedbackKinds.Failed | typeof feedbackKinds.ReadbackFailed
      message: string
    }

/** Translates create outcomes while preserving the attempted model context. */
function presentCreateFeedback(feedback: CreateFeedback | null, t: TFunction) {
  if (!feedback) return null
  const confirmed = {
    title: t("modelList:keyDialog.createSuccess"),
    variant: "info" as const,
  }
  const failed = {
    title: t("modelList:keyDialog.createErrorTitle"),
    variant: "destructive" as const,
  }
  switch (feedback.kind) {
    case feedbackKinds.CreatedWithoutSecret:
      return {
        ...confirmed,
        description: t("modelList:keyDialog.createdSecretUnavailable"),
      }
    case feedbackKinds.NoCompatibleKey:
      // The localized description already includes the successful write.
      return {
        variant: "info" as const,
        description: t("modelList:keyDialog.noCompatibleFoundAfterCreate", {
          modelId: feedback.modelId,
        }),
      }
    case feedbackKinds.ReadbackFailed:
      return {
        ...confirmed,
        description: t("modelList:keyDialog.loadFailed", {
          error: feedback.message || t("messages:errors.unknown"),
        }),
      }
    case feedbackKinds.Unsupported:
      return {
        ...failed,
        description: t("modelList:keyDialog.createNotSupported"),
      }
    case feedbackKinds.GroupRequired:
      return {
        ...failed,
        description: t("modelList:keyDialog.createGroupRequired"),
      }
    case feedbackKinds.InheritedGroupChanged:
      return {
        ...failed,
        description: t("modelList:keyDialog.quickGroupChanged", {
          action: t("modelList:keyDialog.createCustomKey"),
        }),
      }
    case feedbackKinds.Failed:
      return {
        ...failed,
        description: feedback.message || t("messages:errors.unknown"),
      }
  }
}

export const MODEL_KEY_CREATE_RESULTS = {
  Success: "success",
  Failure: "failure",
  Skipped: "skipped",
  InputRequired: "input-required",
} as const

export type ModelKeyDialogCreateResult =
  (typeof MODEL_KEY_CREATE_RESULTS)[keyof typeof MODEL_KEY_CREATE_RESULTS]

/**
 * Input params for `useModelKeyDialog`.
 */
type UseModelKeyDialogParams = {
  isOpen: boolean
  account: DisplaySiteData | null
  modelId: string
  modelEnableGroups?: string[]
  compatibleGroups?: string[]
  onLateCreated?: (created: AccountKeyCreationResult) => void
}

/**
 * Dialog state + actions for the model→key compatibility flow.
 */
export function useModelKeyDialog(params: UseModelKeyDialogParams) {
  const { isOpen, account, modelId, modelEnableGroups } = params
  const compatibleGroups = modelEnableGroups ?? params.compatibleGroups
  const modelSupportedGroups =
    modelEnableGroups === undefined && compatibleGroups?.length
      ? compatibleGroups
      : undefined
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
    modelId,
    modelEnableGroups,
    compatibleGroups,
  ])
  const sourceRef = useRef(sourceKey)
  useLayoutEffect(() => {
    sourceRef.current = sourceKey
  }, [sourceKey])
  const lateCreatedObserver = useRef(params.onLateCreated)
  useLayoutEffect(() => {
    lateCreatedObserver.current = params.onLateCreated
  }, [params.onLateCreated])
  const creationAbort = useRef<AbortController | null>(null)
  const uncertainSources = useRef(new Set<string>())
  const { t } = useTranslation(["modelList", "common", "messages"])

  const [runtimeKeys, setRuntimeKeys] = useState<AccountRuntimeKey[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setError] = useState<string | null>(null)

  const [selectedRuntimeKeyId, setSelectedRuntimeKeyId] = useState<
    string | null
  >(null)

  const [isCreating, setIsCreating] = useState(false)
  const [createFeedback, setCreateFeedback] = useState<CreateFeedback | null>(
    null,
  )
  const [oneTimeSecret, setOneTimeSecret] =
    useState<CreatedRuntimeSecret | null>(null)
  useEffect(() => {
    setIsCreating(false)
    setCreateFeedback(null)
    setOneTimeSecret(null)
    return () => {
      creationAbort.current?.abort()
      creationAbort.current = null
    }
  }, [sourceKey])
  // Incremented to invalidate slower runtime-key inventory requests after account eligibility changes.
  const fetchRequestIdRef = useRef(0)

  const canCreateToken = useMemo(
    () => canCreateAccountKeyResources(account),
    [account],
  )

  const canLoadRuntimeKeys = useMemo(
    () => canListAccountRuntimeKeys(account),
    [account],
  )

  const ineligibleDescription = useMemo(() => {
    if (!account) return null
    if (canCreateToken) return null
    if (account.disabled === true)
      return t("modelList:keyDialog.ineligible.accountDisabled")
    if (account.authType === AuthTypeEnum.None)
      return t("modelList:keyDialog.ineligible.missingAuth")
    if (canLoadRuntimeKeys)
      return t("modelList:keyDialog.ineligible.readOnlyRuntimeKeys")
    return t("modelList:keyDialog.ineligible.missingCredentials")
  }, [account, canCreateToken, canLoadRuntimeKeys, t])

  const fetchRuntimeKeys = useCallback(async () => {
    if (!account) return false
    if (!canLoadRuntimeKeys) {
      fetchRequestIdRef.current += 1
      setRuntimeKeys([])
      setSelectedRuntimeKeyId(null)
      setError(null)
      setCreateFeedback(null)
      setOneTimeSecret(null)
      setIsLoading(false)
      return false
    }

    const requestId = (fetchRequestIdRef.current += 1)
    setIsLoading(true)
    setError(null)
    setCreateFeedback(null)

    try {
      const fetchedRuntimeKeys = await fetchDisplayAccountRuntimeKeys(account)
      if (
        fetchRequestIdRef.current !== requestId ||
        sourceRef.current !== sourceKey
      )
        return false
      setRuntimeKeys(fetchedRuntimeKeys)
      return true
    } catch (error) {
      if (
        fetchRequestIdRef.current !== requestId ||
        sourceRef.current !== sourceKey
      )
        return false
      const errorMessage = getErrorMessage(error)
      logger.error("Failed to load runtime-key list for model key dialog", {
        message: errorMessage,
        accountId: account.id,
        baseUrl: account.baseUrl,
        siteType: account.siteType,
      })
      setError(errorMessage)
      return false
    } finally {
      if (
        fetchRequestIdRef.current === requestId &&
        sourceRef.current === sourceKey
      ) {
        setIsLoading(false)
      }
    }
  }, [account, canLoadRuntimeKeys, sourceKey])

  const modelContext = useMemo(
    () => ({ id: modelId, enableGroups: compatibleGroups }),
    [compatibleGroups, modelId],
  )

  const { compatibleRuntimeKeys, hasUnreadableMatch } = useMemo(
    () =>
      selectRuntimeKeysForModelAction(
        runtimeKeys,
        modelContext,
        MODEL_KEY_ACTIONS.Copy,
      ),
    [modelContext, runtimeKeys],
  )

  useEffect(() => {
    if (!isOpen || !account) {
      setRuntimeKeys([])
      setIsLoading(false)
      setError(null)
      setSelectedRuntimeKeyId(null)
      setIsCreating(false)
      setCreateFeedback(null)
      setOneTimeSecret(null)
      return
    }

    setRuntimeKeys([])
    setSelectedRuntimeKeyId(null)
    void fetchRuntimeKeys()
    return () => {
      fetchRequestIdRef.current += 1
    }
  }, [account, fetchRuntimeKeys, isOpen])

  useEffect(() => {
    if (!isOpen) return

    setSelectedRuntimeKeyId((prev) => {
      if (
        prev !== null &&
        compatibleRuntimeKeys.some((runtimeKey) => runtimeKey.id === prev)
      ) {
        return prev
      }

      const [onlyCompatibleKey] = compatibleRuntimeKeys
      if (
        onlyCompatibleKey !== undefined &&
        compatibleRuntimeKeys.length === 1
      ) {
        return onlyCompatibleKey.id
      }

      return null
    })
  }, [compatibleRuntimeKeys, isOpen])

  const selectedRuntimeKey = useMemo(
    () =>
      selectedRuntimeKeyId !== null
        ? (compatibleRuntimeKeys.find(
            (runtimeKey) => runtimeKey.id === selectedRuntimeKeyId,
          ) ?? null)
        : null,
    [compatibleRuntimeKeys, selectedRuntimeKeyId],
  )

  const fetchRuntimeKeysUntilCompatibleAfterCreate = useCallback(
    async (
      currentAccount: DisplaySiteData,
      createdId: string | null,
      isCurrent: () => boolean,
    ) => {
      for (
        let attempt = 1;
        attempt <= POST_CREATE_TOKEN_REFRESH_ATTEMPTS;
        attempt++
      ) {
        if (!isCurrent()) return null
        const keys = await fetchDisplayAccountRuntimeKeys(currentAccount)
        if (!isCurrent()) return null
        const key = keys.find((candidate) => candidate.id === createdId)
        if (
          (key &&
            selectRuntimeKeysForModelAction(
              [key],
              modelContext,
              MODEL_KEY_ACTIONS.Copy,
            ).defaultRuntimeKey) ||
          attempt === POST_CREATE_TOKEN_REFRESH_ATTEMPTS
        ) {
          return { keys, key }
        }

        await sleep(POST_CREATE_TOKEN_REFRESH_INTERVAL_MS)
      }

      return null
    },
    [modelContext],
  )

  const copySelectedKey = useCallback(async () => {
    if (!account || !selectedRuntimeKey) return

    try {
      const resolvedRuntimeKey = await resolveAccountKeyForUserCommand(
        account,
        selectedRuntimeKey,
      )
      if (sourceRef.current !== sourceKey) return
      await navigator.clipboard.writeText(resolvedRuntimeKey.secret)
      if (sourceRef.current !== sourceKey) return
      toast.success(t("modelList:keyDialog.keyCopied"))
    } catch (error) {
      if (sourceRef.current !== sourceKey) return
      const errorMessage = getErrorMessage(
        error,
        t("common:feedback.copyFailed"),
      )
      logger.error("Failed to copy key to clipboard from model key dialog", {
        message: errorMessage,
      })
      toast.error(errorMessage)
    }
  }, [account, selectedRuntimeKey, sourceKey, t])

  const refreshRuntimeKeysAfterCreate = useCallback(
    async (created: AccountKeyCreationResult) => {
      if (!account || sourceRef.current !== sourceKey)
        return MODEL_KEY_CREATE_RESULTS.Skipped

      if (!canCreateToken) {
        setCreateFeedback({ kind: feedbackKinds.Unsupported })
        return MODEL_KEY_CREATE_RESULTS.Skipped
      }

      setCreateFeedback(null)
      setIsLoading(true)

      try {
        if (created.createdSecret) setOneTimeSecret(created.createdSecret)
        let key = getCreatedAccountRuntimeKey(account, created)
        if (key) {
          const createdKey = key
          setRuntimeKeys((keys) =>
            appendOrReplaceAccountRuntimeKey(keys, createdKey),
          )
        } else {
          const refreshed = await fetchRuntimeKeysUntilCompatibleAfterCreate(
            account,
            getCreatedAccountRuntimeKeyId(created),
            () => sourceRef.current === sourceKey,
          )
          if (!refreshed || sourceRef.current !== sourceKey)
            return MODEL_KEY_CREATE_RESULTS.Skipped
          setRuntimeKeys(refreshed.keys)
          key = refreshed.key ?? null
        }

        const selection = selectRuntimeKeysForModelAction(
          key ? [key] : [],
          modelContext,
          MODEL_KEY_ACTIONS.Copy,
        )
        if (selection.hasUnreadableMatch) {
          setCreateFeedback({ kind: feedbackKinds.CreatedWithoutSecret })
          return MODEL_KEY_CREATE_RESULTS.Success
        }
        if (!key || !selection.defaultRuntimeKey) {
          setCreateFeedback({ kind: feedbackKinds.NoCompatibleKey, modelId })
          return MODEL_KEY_CREATE_RESULTS.Failure
        }

        setSelectedRuntimeKeyId(key.id)
        toast.success(t("modelList:keyDialog.createSuccess"))
        return MODEL_KEY_CREATE_RESULTS.Success
      } catch (error) {
        if (sourceRef.current !== sourceKey)
          return MODEL_KEY_CREATE_RESULTS.Skipped
        const errorMessage = getErrorMessage(error)
        logger.error(
          "Failed to refresh runtime-key list after create (model key dialog)",
          {
            message: errorMessage,
            accountId: account.id,
            baseUrl: account.baseUrl,
            siteType: account.siteType,
          },
        )
        setCreateFeedback({
          kind: feedbackKinds.ReadbackFailed,
          message: errorMessage,
        })
        return MODEL_KEY_CREATE_RESULTS.Failure
      } finally {
        if (sourceRef.current === sourceKey) setIsLoading(false)
      }
    },
    [
      account,
      canCreateToken,
      fetchRuntimeKeysUntilCompatibleAfterCreate,
      modelContext,
      modelId,
      sourceKey,
      t,
    ],
  )

  const createDefaultKey = useCallback(
    async (group: string) => {
      if (!account) return MODEL_KEY_CREATE_RESULTS.Skipped

      if (!canCreateToken) {
        setCreateFeedback({ kind: feedbackKinds.Unsupported })
        return MODEL_KEY_CREATE_RESULTS.Skipped
      }

      const normalizedGroup = typeof group === "string" ? group.trim() : ""
      if (!normalizedGroup) {
        setCreateFeedback({ kind: feedbackKinds.GroupRequired })
        return MODEL_KEY_CREATE_RESULTS.Skipped
      }

      const writeKey = JSON.stringify([
        account.id,
        account.siteType,
        account.baseUrl.replace(/\/+$/, ""),
        account.userId,
        normalizedGroup,
        [...(modelEnableGroups ?? [])].map((value) => value.trim()).sort(),
      ])
      if (creationAbort.current || uncertainSources.current.has(writeKey))
        return MODEL_KEY_CREATE_RESULTS.Skipped
      setIsCreating(true)
      setCreateFeedback(null)

      try {
        const controller = new AbortController()
        creationAbort.current = controller
        const plan = await prepareAccountKeyCreationForUserCommand(account, {
          signal: controller.signal,
          intent: {
            nameHint: modelKeyName(account.siteType, normalizedGroup),
            preferredGroup: normalizedGroup,
            allowedGroups: modelEnableGroups,
            modelSupportedGroups,
          },
        })
        if (sourceRef.current !== sourceKey || controller.signal.aborted)
          return MODEL_KEY_CREATE_RESULTS.Skipped
        if (plan.kind !== "ready") return MODEL_KEY_CREATE_RESULTS.InputRequired
        const created = await plan.create()
        if (sourceRef.current !== sourceKey || controller.signal.aborted) {
          lateCreatedObserver.current?.(created)
          return MODEL_KEY_CREATE_RESULTS.Skipped
        }
        return await refreshRuntimeKeysAfterCreate(created)
      } catch (error) {
        const failure =
          error instanceof AccountKeyResourceError ? error.failure : undefined
        if (failure?.code === failureCodes.MutationStateUncertain)
          uncertainSources.current.add(writeKey)
        if (sourceRef.current !== sourceKey)
          return MODEL_KEY_CREATE_RESULTS.Skipped
        const groupChanged =
          failure?.code === failureCodes.InheritedGroupChanged
        const errorMessage =
          groupChanged || failure?.code === failureCodes.Unavailable
            ? feedbackDescription(failure, t)
            : getErrorMessage(error)
        logger.error("Failed to create default token (model key dialog)", {
          message: errorMessage,
          accountId: account.id,
          baseUrl: account.baseUrl,
          siteType: account.siteType,
        })
        setCreateFeedback(
          groupChanged
            ? { kind: feedbackKinds.InheritedGroupChanged }
            : { kind: feedbackKinds.Failed, message: errorMessage },
        )
        return MODEL_KEY_CREATE_RESULTS.Failure
      } finally {
        if (sourceRef.current === sourceKey) {
          creationAbort.current = null
          setIsCreating(false)
        }
      }
    },
    [
      account,
      canCreateToken,
      modelSupportedGroups,
      modelEnableGroups,
      refreshRuntimeKeysAfterCreate,
      sourceKey,
      t,
    ],
  )

  return {
    modelSupportedGroups,
    runtimeKeys,
    compatibleRuntimeKeys,
    hasUnreadableMatch,
    isLoading,
    error:
      loadError !== null
        ? t("modelList:keyDialog.loadFailed", {
            error: loadError || t("messages:errors.unknown"),
          })
        : null,
    selectedRuntimeKeyId,
    setSelectedRuntimeKeyId,
    selectedRuntimeKey,
    canCreateToken,
    ineligibleDescription,
    isCreating,
    createdWithoutSecret:
      createFeedback?.kind === feedbackKinds.CreatedWithoutSecret,
    createNotice: presentCreateFeedback(createFeedback, t),
    oneTimeSecret,
    fetchRuntimeKeys,
    copySelectedKey,
    createDefaultKey,
    refreshRuntimeKeysAfterCreate,
    clearOneTimeSecret: () => {
      setOneTimeSecret(null)
    },
  }
}
