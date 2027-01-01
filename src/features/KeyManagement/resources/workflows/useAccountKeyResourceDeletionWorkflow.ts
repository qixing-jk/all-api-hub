import type { TFunction } from "i18next"
import { useCallback, useEffect, useRef, useState } from "react"
import type { Dispatch, SetStateAction } from "react"

import {
  ACCOUNT_KEY_RESOURCE_CONTROLLER_MODES as controllerModes,
  ACCOUNT_KEY_RESOURCE_REQUEST_SLOTS as requestSlots,
} from "~/features/KeyManagement/constants"
import type { LinkedCleanupNotices } from "~/features/KeyManagement/managedSite/LinkedChannelCleanup"
import { getKeyResourcePresentationPolicy } from "~/features/KeyManagement/presentation/keyResourcePresentationPolicy"
import type {
  ActiveResourceBoundary,
  ControllerMode,
  DeleteState,
  MutationAnalyticsMode,
  RecoverMutationFailure,
  ResolveResourceActionContext,
} from "~/features/KeyManagement/resources/workflows/accountKeyResourceControllerTypes"
import {
  boundaryFromResourceRef,
  boundaryIdentity,
  completeKeyMutationAnalytics,
  keyManagementAnalyticsContext,
  refIdentity,
  toFailure,
} from "~/features/KeyManagement/resources/workflows/accountKeyResourceWorkflowSupport"
import type { AccountKeyResourceInventoryStateOwner } from "~/features/KeyManagement/resources/workflows/useAccountKeyResourceInventoryState"
import type { AccountKeyResourceRequestLifecycle } from "~/features/KeyManagement/resources/workflows/useAccountKeyResourceRequestLifecycle"
import type { AccountKeyResourceRouteStateOwner } from "~/features/KeyManagement/resources/workflows/useAccountKeyResourceRouteState"
import toast from "~/lib/notify"
import { buildAccountKeyResourceLinkedCleanupInput } from "~/services/accounts/keys/accountKeyResourceCleanup"
import { accountRuntimeKeySecretCache } from "~/services/accounts/keys/accountRuntimeKeySecretCache"
import {
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  AccountKeyResourceError,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  deleteWithLinkedChannelCleanup,
  LINKED_CHANNEL_CLEANUP_PREPARE_REASONS,
  LinkedChannelCleanupPrepareError,
} from "~/services/managedSites/linkedChannelCleanup"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"

type WorkflowInputs = {
  state: {
    mode: ControllerMode
    setDeleteState: Dispatch<SetStateAction<DeleteState>>
    deleteState: DeleteState
    mutationAnalyticsMode: MutationAnalyticsMode
    t: TFunction
  }
  actions: {
    isFreshReadRequiredForBoundary: (
      boundary: ActiveResourceBoundary,
    ) => boolean
    isAcceptedResourceRef: (ref: AccountKeyResourceRef) => boolean
    isCurrentResourceRef: (ref: AccountKeyResourceRef) => boolean
    resolveResourceActionContext: ResolveResourceActionContext
    requireFreshRead: (boundary: ActiveResourceBoundary) => void
    recoverMutationFailure: RecoverMutationFailure
  }
  requests: AccountKeyResourceRequestLifecycle
  inventoryState: AccountKeyResourceInventoryStateOwner
  routing: AccountKeyResourceRouteStateOwner
}

/** Owns deletion commands while the controller coordinates shared lifecycle boundaries. */
export function useAccountKeyResourceDeletionWorkflow({
  state: { mode, setDeleteState, deleteState, mutationAnalyticsMode, t },
  actions: {
    isFreshReadRequiredForBoundary,
    isAcceptedResourceRef,
    isCurrentResourceRef,
    resolveResourceActionContext,
    requireFreshRead,
    recoverMutationFailure,
  },
  requests,
  inventoryState,
  routing,
}: WorkflowInputs) {
  const { createdSecretRef, accountsRef } = routing
  const [unconfirmedCleanup, setUnconfirmedCleanup] = useState<{
    acknowledge: () => void
    revoked: boolean
  } | null>(null)
  // These persistent notices point to a retry button owned by this page.
  const cleanupNotices = useRef<LinkedCleanupNotices | null>(null)
  useEffect(() => {
    const notices: LinkedCleanupNotices = new Map()
    cleanupNotices.current = notices
    return () => {
      cleanupNotices.current = null
      for (const notice of notices.values()) toast.dismiss(notice.id)
    }
  }, [])

  const {
    readNativeOwner,
    readAcceptedRows,
    acceptActionContext,
    acceptDeletedResource,
    acceptEditedResource,
  } = inventoryState

  const openDelete = useCallback(
    (ref: AccountKeyResourceRef, operation: "delete" | "revoke" = "delete") => {
      const boundary = boundaryFromResourceRef(ref)
      if (
        mode === controllerModes.Idle ||
        createdSecretRef.current !== null ||
        requests.isInventoryLoading() ||
        isFreshReadRequiredForBoundary(boundary) ||
        (mode === controllerModes.All
          ? !isAcceptedResourceRef(ref)
          : !readNativeOwner().collection || !isCurrentResourceRef(ref))
      )
        return false
      if (
        operation === "revoke" &&
        !readAcceptedRows().find(
          (facts) => refIdentity(facts.ref) === refIdentity(ref),
        )?.actions.canRevoke
      )
        return false
      setDeleteState({
        isOpen: true,
        isExecuting: false,
        ref,
        failure: null,
        failureContext: null,
        operation,
      })
      return true
    },
    [
      isAcceptedResourceRef,
      isCurrentResourceRef,
      isFreshReadRequiredForBoundary,
      mode,
      createdSecretRef,
      requests,
      readNativeOwner,
      readAcceptedRows,
      setDeleteState,
    ],
  )

  const cancelDelete = useCallback(() => {
    if (!deleteState.isExecuting) {
      setDeleteState({
        isOpen: false,
        isExecuting: false,
        ref: null,
        failure: null,
        failureContext: null,
      })
    }
  }, [deleteState.isExecuting, setDeleteState])

  const confirmDelete = useCallback(
    async (cleanup = false): Promise<boolean> => {
      if (
        mode === controllerModes.Idle ||
        createdSecretRef.current !== null ||
        requests.isInventoryLoading() ||
        !deleteState.ref ||
        (mode === controllerModes.All
          ? !isAcceptedResourceRef(deleteState.ref)
          : !readNativeOwner().collection ||
            !isCurrentResourceRef(deleteState.ref))
      )
        return false
      const current = requests.version()
      const ref = deleteState.ref
      const isRevoke = deleteState.operation === "revoke"
      const presentsRevocation =
        isRevoke ||
        getKeyResourcePresentationPolicy(ref.siteType).actions
          ?.deleteIsRevocation === true
      const boundary: ActiveResourceBoundary =
        mode === controllerModes.All
          ? boundaryFromResourceRef(ref)
          : readNativeOwner().boundary!
      if (isFreshReadRequiredForBoundary(boundary)) return false
      const mutationIdentity = boundaryIdentity(boundary)
      const commandIdentity = JSON.stringify([
        deleteState.operation,
        refIdentity(ref),
        cleanup,
      ])
      const existingMutation = requests.getMutation(mutationIdentity)
      if (existingMutation) {
        if (existingMutation.commandIdentity === commandIdentity)
          return Boolean(await existingMutation.promise)
        // Another action owns this collection. Keep confirmation retryable;
        // its result must never masquerade as a completed deletion.
        setDeleteState((state) => ({
          ...state,
          failure: { code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable },
        }))
        return false
      }
      const account = accountsRef.current.find(
        (candidate) => candidate.id === boundary.accountId,
      )
      const tracker = startProductAnalyticsAction(
        keyManagementAnalyticsContext(
          isRevoke
            ? PRODUCT_ANALYTICS_ACTION_IDS.RevokeAccountToken
            : PRODUCT_ANALYTICS_ACTION_IDS.DeleteAccountToken,
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsKeyManagementRowActions,
        ),
      )
      const controller = new AbortController()
      requests.assign(requestSlots.Action, controller)
      setDeleteState((state) => ({
        ...state,
        isExecuting: true,
        failure: null,
        failureContext: null,
      }))
      const deletedKeyName = readAcceptedRows().find(
        (row) => refIdentity(row.ref) === refIdentity(ref),
      )?.displayName
      const run = resolveResourceActionContext(ref, controller)
        .then(async (actionContext) => {
          if (!actionContext) {
            throw new AccountKeyResourceError({
              code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unexpected,
            })
          }
          acceptActionContext(actionContext)
          if (isRevoke) {
            if (!actionContext.collection.revoke)
              throw new AccountKeyResourceError({
                code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
              })
            const revoked = await actionContext.collection.revoke(ref, {
              signal: controller.signal,
            })
            accountRuntimeKeySecretCache.invalidate(ref)
            return { revokedFacts: revoked, cleanupOutcome: undefined }
          }
          let cleanupInput: Parameters<
            typeof deleteWithLinkedChannelCleanup
          >[0] = null
          if (cleanup) {
            const facts = readAcceptedRows().find(
              (row) => refIdentity(row.ref) === refIdentity(ref),
            )
            if (!account)
              throw new AccountKeyResourceError({
                code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
              })
            try {
              cleanupInput = await buildAccountKeyResourceLinkedCleanupInput({
                account,
                ref,
                runtimeKeyBaseUrl: facts?.runtimeKey?.baseUrl,
                keyEvidence: facts,
                secretAvailable: facts?.runtimeKey?.secretAvailable,
                resolveProvider: () =>
                  actionContext.session.runtimeKey?.resolve(ref, {
                    signal: controller.signal,
                  }) ?? Promise.resolve(undefined),
              })
            } catch (error) {
              throw new LinkedChannelCleanupPrepareError(
                LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.SourceKeyUnavailable,
                error instanceof AccountKeyResourceError
                  ? error.failure
                  : { code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable },
              )
            }
          }
          const cleanupOutcome = await deleteWithLinkedChannelCleanup(
            cleanupInput,
            async () => {
              await actionContext.collection.delete(ref, {
                signal: controller.signal,
              })
              accountRuntimeKeySecretCache.invalidate(ref)
            },
          )
          return { revokedFacts: undefined, cleanupOutcome }
        })
        .then(async (result) => {
          const { revokedFacts, cleanupOutcome } = result
          const pendingTargetsCount = cleanupOutcome?.pendingTargetsCount ?? 0
          if (current !== requests.version()) {
            requireFreshRead(boundary)
          } else {
            if (revokedFacts) acceptEditedResource(revokedFacts)
            else acceptDeletedResource(ref)
            setDeleteState({
              isOpen: false,
              isExecuting: false,
              ref: null,
              failure: null,
              failureContext: null,
            })
          }
          if (cleanupOutcome?.cleanupStatus === "unconfirmed") {
            const acknowledge = () =>
              setUnconfirmedCleanup((current) =>
                current?.acknowledge === acknowledge ? null : current,
              )
            setUnconfirmedCleanup({ acknowledge, revoked: presentsRevocation })
          } else if (pendingTargetsCount > 0) {
            const taskId = cleanupOutcome?.pendingTaskId
            const notice =
              cleanupNotices.current &&
              toast.warning(
                presentsRevocation
                  ? t("keyManagement:linkedCleanup.revokedWithPending", {
                      name: deletedKeyName ?? "",
                      pending: t("keyManagement:linkedCleanup.pending", {
                        count: pendingTargetsCount,
                      }),
                      retry: t("keyManagement:linkedCleanup.retry"),
                    })
                  : deletedKeyName
                    ? t("keyManagement:linkedCleanup.deletedWithPending", {
                        name: deletedKeyName,
                        count: pendingTargetsCount,
                      })
                    : t(
                        "keyManagement:linkedCleanup.deletedWithPendingSimple",
                        {
                          count: pendingTargetsCount,
                        },
                      ),
                {
                  id: taskId
                    ? `linked-channel-cleanup-pending:${taskId}`
                    : undefined,
                  duration: Infinity,
                  // Allow the 400 ms exit animation without keeping an obsolete
                  // count in the accessibility tree for a full polling cycle.
                  removeDelay: 500,
                },
              )
            if (notice)
              cleanupNotices.current?.set(taskId ?? notice, {
                id: notice,
                count: pendingTargetsCount,
              })
          } else {
            toast.success(
              presentsRevocation
                ? t("keyManagement:native.revoke.success")
                : deletedKeyName
                  ? t("keyManagement:messages.keyDeleted", {
                      name: deletedKeyName,
                    })
                  : t("keyManagement:messages.keyDeletedSimple"),
            )
          }
          completeKeyMutationAnalytics(
            tracker,
            PRODUCT_ANALYTICS_RESULTS.Success,
            mutationAnalyticsMode,
            account?.siteType,
          )
          return true
        })
        .catch(async (error: unknown) => {
          const failureContext =
            error instanceof LinkedChannelCleanupPrepareError
              ? {
                  stage: "linked_cleanup_prepare" as const,
                  reason: error.reason,
                }
              : null
          const failure =
            error instanceof LinkedChannelCleanupPrepareError
              ? error.failure
              : toFailure(error)
          if (current !== requests.version()) {
            await recoverMutationFailure(failure, boundary, false)
            completeKeyMutationAnalytics(
              tracker,
              PRODUCT_ANALYTICS_RESULTS.Failure,
              mutationAnalyticsMode,
              account?.siteType,
            )
            return false
          }
          setDeleteState((state) => ({
            ...state,
            isExecuting: false,
            failure,
            failureContext,
          }))
          await recoverMutationFailure(failure, boundary, true)
          completeKeyMutationAnalytics(
            tracker,
            PRODUCT_ANALYTICS_RESULTS.Failure,
            mutationAnalyticsMode,
            account?.siteType,
          )
          return false
        })
        .finally(() => {
          requests.releaseMutation(mutationIdentity, run)
          requests.release(requestSlots.Action, controller)
        })
      requests.registerMutation(mutationIdentity, {
        controller,
        promise: run,
        commandIdentity,
      })
      return run
    },
    [
      deleteState.ref,
      deleteState.operation,
      isAcceptedResourceRef,
      isCurrentResourceRef,
      isFreshReadRequiredForBoundary,
      mode,
      mutationAnalyticsMode,
      acceptDeletedResource,
      acceptEditedResource,
      acceptActionContext,
      requireFreshRead,
      recoverMutationFailure,
      resolveResourceActionContext,
      createdSecretRef,
      requests,
      readNativeOwner,
      accountsRef,
      setDeleteState,
      readAcceptedRows,
      t,
    ],
  )
  const openRevoke = useCallback(
    (ref: AccountKeyResourceRef) => openDelete(ref, "revoke"),
    [openDelete],
  )
  return {
    openDelete,
    openRevoke,
    cancelDelete,
    confirmDelete,
    unconfirmedCleanup,
    cleanupNotices,
  }
}
