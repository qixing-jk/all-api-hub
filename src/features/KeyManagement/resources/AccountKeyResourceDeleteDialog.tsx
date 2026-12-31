import type { TFunction } from "i18next"
import { RefreshCw } from "lucide-react"
import { useCallback, useId, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Alert,
  Checkbox,
  ConfirmDialog,
  InlineMessage,
  Label,
  NoticeActionButton,
} from "~/components/ui"
import type { useKeyCredentialAssociations } from "~/features/KeyManagement/associations/useKeyCredentialAssociations"
import { LinkedChannelCleanupOption } from "~/features/KeyManagement/managedSite/LinkedChannelCleanup"
import { getKeyResourcePresentationPolicy } from "~/features/KeyManagement/presentation/keyResourcePresentationPolicy"
import type { useAccountKeyResourceController } from "~/features/KeyManagement/resources/workflows/useAccountKeyResourceController"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import {
  ACCOUNT_CREDENTIAL_IDENTITY_STATUSES,
  resolveAccountCredentialIdentity,
} from "~/services/accounts/keys/accountCredentialIdentity"
import { getAccountKeyAuthenticationSecret } from "~/services/accounts/keys/accountKeyAuthenticationSecret"
import {
  ACCOUNT_RUNTIME_KEY_SOURCES,
  hasLinkedRuntimeKeySecret,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { canRecoverInventorySecret } from "~/services/accounts/keys/keyProductCapabilities"
import { hasAccountKeyManagementPermission } from "~/services/apiAdapters/accountKeyResources/displayFacts"
import { ACCOUNT_KEY_RESOURCE_FAILURE_CODES } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  LINKED_CHANNEL_CLEANUP_PREPARE_REASONS,
  type LinkedChannelCleanupPrepareReason,
} from "~/services/managedSites/linkedChannelCleanup"
import type { DisplaySiteData } from "~/types"
import { sanitizeSensitiveErrorText } from "~/utils/core/sanitizeSensitiveErrorText"

const linkedCleanupPrepareFailureMessage = (
  reason: LinkedChannelCleanupPrepareReason,
  code: string | undefined,
  t: TFunction,
  isDahlRevocation: boolean,
  confirmAction: string,
) => {
  if (isDahlRevocation) {
    const reasonKey = (() => {
      switch (reason) {
        case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.InteractiveVerification:
          return "interactiveVerification"
        case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.PermissionDenied:
          return "permissionDenied"
        case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.AuthenticationFailed:
          return "authenticationFailed"
        case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.Unsupported:
          return "unsupported"
        case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.ConfigurationUnavailable:
          if (code === ACCOUNT_KEY_RESOURCE_FAILURE_CODES.ConfigurationRequired)
            return "configurationRequired"
          if (code === ACCOUNT_KEY_RESOURCE_FAILURE_CODES.InvalidConfiguration)
            return "invalidConfiguration"
          return "configurationUnavailable"
        case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.SaveFailed:
          return "saveFailed"
        case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.SourceKeyUnavailable:
          return "sourceKeyUnavailable"
        default:
          return "unavailable"
      }
    })()
    return [
      t("keyManagement:linkedCleanup.revocationReason." + reasonKey),
      t("keyManagement:linkedCleanup.revocationGuidance", {
        action: confirmAction,
      }),
    ].join(" ")
  }
  switch (reason) {
    case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.InteractiveVerification:
      return t(
        isDahlRevocation
          ? "keyManagement:linkedCleanup.prepareFailed.interactiveVerificationRevocation"
          : "keyManagement:linkedCleanup.prepareFailed.interactiveVerification",
      )
    case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.PermissionDenied:
      return t(
        isDahlRevocation
          ? "keyManagement:linkedCleanup.prepareFailed.permissionDeniedRevocation"
          : "keyManagement:linkedCleanup.prepareFailed.permissionDenied",
      )
    case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.AuthenticationFailed:
      return t(
        isDahlRevocation
          ? "keyManagement:linkedCleanup.prepareFailed.authenticationFailedRevocation"
          : "keyManagement:linkedCleanup.prepareFailed.authenticationFailed",
      )
    case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.Unsupported:
      return t("keyManagement:linkedCleanup.prepareFailed.unsupported")
    case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.ConfigurationUnavailable:
      if (code === ACCOUNT_KEY_RESOURCE_FAILURE_CODES.ConfigurationRequired)
        return t(
          "keyManagement:linkedCleanup.prepareFailed.configurationRequired",
        )
      if (code === ACCOUNT_KEY_RESOURCE_FAILURE_CODES.InvalidConfiguration)
        return t(
          "keyManagement:linkedCleanup.prepareFailed.invalidConfiguration",
        )
      return t(
        "keyManagement:linkedCleanup.prepareFailed.configurationUnavailable",
      )
    case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.SaveFailed:
      return t(
        isDahlRevocation
          ? "keyManagement:linkedCleanup.prepareFailed.saveFailedRevocation"
          : "keyManagement:linkedCleanup.prepareFailed.saveFailed",
      )
    case LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.SourceKeyUnavailable:
      return t("keyManagement:linkedCleanup.prepareFailed.sourceKeyUnavailable")
    default:
      return t("keyManagement:linkedCleanup.prepareFailed.unavailable")
  }
}

const nativeDeleteFailureMessage = (
  code: string | undefined,
  t: TFunction,
  isRevoke: boolean,
) => {
  switch (code) {
    case ACCOUNT_KEY_RESOURCE_FAILURE_CODES.AuthenticationFailed:
      return t("keyManagement:native.delete.feedback.authenticationFailed")
    case ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied:
      return t("keyManagement:native.delete.feedback.permissionDenied")
    case ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable:
      return t("keyManagement:native.delete.feedback.unavailable")
    case ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain:
      return t("keyManagement:native.delete.feedback.uncertain")
    default:
      return isRevoke
        ? t("keyManagement:native.revoke.feedback.error")
        : t("keyManagement:native.delete.feedback.error")
  }
}

type DeleteDialogInput = {
  nativeKeys: Pick<
    ReturnType<typeof useAccountKeyResourceController>,
    "allRows" | "deleteState" | "refresh" | "confirmDelete" | "cancelDelete"
  >
  accounts: DisplaySiteData[]
  getProfileForLocator: ReturnType<
    typeof useKeyCredentialAssociations
  >["getProfileForLocator"]
}

/** Own deletion confirmation policy while the controller retains mutation ordering. */
export function AccountKeyResourceDeleteDialog({
  nativeKeys,
  ...props
}: DeleteDialogInput) {
  const ref = nativeKeys.deleteState.ref
  if (!nativeKeys.deleteState.isOpen || !ref) return null
  return (
    <AccountKeyResourceDeleteSession
      key={JSON.stringify([
        nativeKeys.deleteState.operation,
        ref.accountId,
        ref.siteType,
        ref.scopeKey,
        ref.resourceId,
      ])}
      nativeKeys={nativeKeys}
      {...props}
    />
  )
}

/** Keeps cleanup selection local to one open deletion target. */
function AccountKeyResourceDeleteSession({
  nativeKeys,
  accounts: displayData,
  getProfileForLocator,
}: DeleteDialogInput) {
  const { t } = useTranslation(["keyManagement", "common"])
  const isRevoke = nativeKeys.deleteState.operation === "revoke"
  // Once offered, keep the selection mounted for this dialog. Unlinking a
  // profile changes what the next check can read, not what the user requested.
  const [nativeCleanupLinkedChannels, setNativeCleanupLinkedChannels] =
    useState<boolean>()
  const [
    accountCredentialWarningAcknowledged,
    setAccountCredentialWarningAcknowledged,
  ] = useState(false)
  const accountCredentialAcknowledgeId = useId()
  const labels = getKeyResourcePresentationPolicy(
    nativeKeys.deleteState.ref?.siteType,
  ).actions
  const presentsRevocation = isRevoke || labels?.deleteIsRevocation === true
  const isDahlRevocation = labels?.deleteIsRevocation === true
  const confirmAction = isRevoke
    ? t("keyManagement:native.actions.revoke")
    : (labels?.deleteLabel(t) ?? t("keyManagement:native.delete.confirm"))
  const nativeDeleteFacts = nativeKeys.deleteState.ref
    ? nativeKeys.allRows.find(
        (facts) =>
          facts.ref.accountId === nativeKeys.deleteState.ref?.accountId &&
          facts.ref.scopeKey === nativeKeys.deleteState.ref?.scopeKey &&
          facts.ref.resourceId === nativeKeys.deleteState.ref?.resourceId,
      )
    : null
  const deleteAccount = useMemo(
    () =>
      nativeKeys.deleteState.ref
        ? displayData.find(
            (a) => a.id === nativeKeys.deleteState.ref?.accountId,
          )
        : null,
    [displayData, nativeKeys.deleteState.ref],
  )
  const canResolveDeleteKeySecret = useMemo(() => {
    if (isRevoke || !nativeKeys.deleteState.ref || !deleteAccount) return false
    if (
      canRecoverInventorySecret(
        deleteAccount.siteType,
        nativeDeleteFacts?.runtimeKey?.secretAvailable,
      )
    ) {
      return true
    }
    const profile = getProfileForLocator(
      {
        source: ACCOUNT_RUNTIME_KEY_SOURCES.AccountKeyResource,
        ref: nativeDeleteFacts?.ref ?? nativeKeys.deleteState.ref,
      },
      nativeDeleteFacts ?? undefined,
    )
    return hasLinkedRuntimeKeySecret(
      profile?.apiKey,
      nativeDeleteFacts?.runtimeKey?.secretAvailable,
    )
  }, [
    deleteAccount,
    isRevoke,
    getProfileForLocator,
    nativeDeleteFacts,
    nativeKeys.deleteState.ref,
  ])
  const nativeDeleteIsUncertain =
    nativeKeys.deleteState.failure?.code ===
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain
  // Deleting or revoking the account's own credential cuts it off from every
  // management endpoint; losing other manage keys only affects their users.
  const linkedDeleteProfile = nativeDeleteFacts
    ? getProfileForLocator(
        {
          source: ACCOUNT_RUNTIME_KEY_SOURCES.AccountKeyResource,
          ref: nativeDeleteFacts.ref,
        },
        nativeDeleteFacts,
      )
    : undefined
  const deleteCredentialIdentity = resolveAccountCredentialIdentity({
    provider: nativeDeleteFacts?.accountCredentialIdentity,
    accountCredential: getAccountKeyAuthenticationSecret(
      deleteAccount?.token,
      deleteAccount?.siteType,
    ),
    linkedSecret: linkedDeleteProfile?.apiKey,
  })
  const deletesAccountCredential =
    deleteCredentialIdentity.status ===
    ACCOUNT_CREDENTIAL_IDENTITY_STATUSES.Confirmed
  const deletesManageKey =
    !isRevoke && hasAccountKeyManagementPermission(nativeDeleteFacts)
  const confirmBlockedByCredentialWarning =
    deletesAccountCredential && !accountCredentialWarningAcknowledged
  const handleConfirmDeleteNativeKey = useCallback(async () => {
    if (nativeDeleteIsUncertain) {
      await nativeKeys.refresh()
      return
    }
    await nativeKeys.confirmDelete(nativeCleanupLinkedChannels ?? false)
  }, [nativeCleanupLinkedChannels, nativeDeleteIsUncertain, nativeKeys])
  const linkedCleanupPrepareContext =
    !isRevoke &&
    nativeKeys.deleteState.failureContext?.stage === "linked_cleanup_prepare"
      ? nativeKeys.deleteState.failureContext
      : null
  const safeLinkedCleanupDetail = (() => {
    const raw = nativeKeys.deleteState.failure?.message?.trim()
    if (!raw || !linkedCleanupPrepareContext) return null
    if (
      raw === nativeKeys.deleteState.failure?.code ||
      raw === linkedCleanupPrepareContext.reason
    ) {
      return null
    }
    return sanitizeSensitiveErrorText(raw)
  })()
  return (
    <ConfirmDialog
      intent={nativeDeleteIsUncertain || isRevoke ? "warning" : "destructive"}
      icon={nativeDeleteIsUncertain ? RefreshCw : undefined}
      isOpen={nativeKeys.deleteState.isOpen}
      onClose={nativeKeys.cancelDelete}
      title={
        isRevoke
          ? t("keyManagement:native.revoke.title")
          : (labels?.deleteTitle(t) ?? t("keyManagement:native.delete.title"))
      }
      description={
        isRevoke
          ? t("keyManagement:native.revoke.description", {
              name: nativeDeleteFacts?.displayName ?? "",
            })
          : (labels?.deleteDescription(
              t,
              nativeDeleteFacts?.displayName ?? "",
            ) ??
            t("keyManagement:native.delete.description", {
              name: nativeDeleteFacts?.displayName ?? "",
            }))
      }
      cancelLabel={t("common:actions.cancel")}
      confirmLabel={
        nativeDeleteIsUncertain
          ? t("keyManagement:native.delete.refresh")
          : confirmAction
      }
      workingLabel={
        nativeDeleteIsUncertain
          ? t("common:status.refreshing")
          : presentsRevocation
            ? t("keyManagement:native.revoke.working")
            : t("common:status.deleting")
      }
      confirmButtonTestId={KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton}
      isWorking={nativeKeys.deleteState.isExecuting}
      confirmDisabled={confirmBlockedByCredentialWarning}
      onConfirm={() => void handleConfirmDeleteNativeKey()}
      details={
        <>
          {deletesAccountCredential ? (
            <Alert
              variant="destructive"
              role="alert"
              title={t(
                isRevoke
                  ? "keyManagement:native.revoke.accountCredentialWarningTitle"
                  : "keyManagement:native.delete.accountCredentialWarningTitle",
              )}
              description={t(
                isRevoke
                  ? "keyManagement:native.revoke.accountCredentialWarningDescription"
                  : "keyManagement:native.delete.accountCredentialWarningDescription",
              )}
              data-testid={
                KEY_MANAGEMENT_TEST_IDS.nativeDeleteCredentialWarning
              }
            />
          ) : deletesManageKey ? (
            <Alert
              variant="warning"
              role="alert"
              description={t("keyManagement:native.delete.manageKeyWarning")}
              data-testid={
                KEY_MANAGEMENT_TEST_IDS.nativeDeleteCredentialWarning
              }
            />
          ) : null}
          {deletesAccountCredential ? (
            <div className="flex items-start gap-x-2 gap-y-density-2">
              <Checkbox
                id={accountCredentialAcknowledgeId}
                checked={accountCredentialWarningAcknowledged}
                disabled={nativeKeys.deleteState.isExecuting}
                onCheckedChange={(value) =>
                  setAccountCredentialWarningAcknowledged(value === true)
                }
                data-testid={
                  KEY_MANAGEMENT_TEST_IDS.nativeDeleteCredentialAcknowledge
                }
              />
              <Label htmlFor={accountCredentialAcknowledgeId}>
                {t("keyManagement:native.delete.accountCredentialAcknowledge")}
              </Label>
            </div>
          ) : null}
          {canResolveDeleteKeySecret ||
          nativeCleanupLinkedChannels !== undefined ? (
            <LinkedChannelCleanupOption
              checked={nativeCleanupLinkedChannels ?? false}
              onCheckedChange={setNativeCleanupLinkedChannels}
              disabled={nativeKeys.deleteState.isExecuting}
            />
          ) : null}
          {linkedCleanupPrepareContext ? (
            nativeCleanupLinkedChannels ? (
              <Alert
                variant="warning"
                role="alert"
                title={
                  linkedCleanupPrepareContext.reason ===
                  LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.SaveFailed
                    ? t(
                        isDahlRevocation
                          ? "keyManagement:linkedCleanup.revocationSaveFailedTitle"
                          : "keyManagement:linkedCleanup.prepareFailed.saveFailedTitle",
                      )
                    : t(
                        isDahlRevocation
                          ? "keyManagement:linkedCleanup.revocationCheckFailedTitle"
                          : "keyManagement:linkedCleanup.prepareFailed.title",
                      )
                }
                description={linkedCleanupPrepareFailureMessage(
                  linkedCleanupPrepareContext.reason,
                  nativeKeys.deleteState.failure?.code,
                  t,
                  isDahlRevocation,
                  confirmAction,
                )}
              >
                {safeLinkedCleanupDetail ? (
                  <p className="text-xs break-words text-muted-foreground">
                    {safeLinkedCleanupDetail}
                  </p>
                ) : null}
                <div className="pt-density-1">
                  <NoticeActionButton
                    className="text-sm text-warning-soft-foreground underline hover:text-foreground"
                    disabled={nativeKeys.deleteState.isExecuting}
                    onClick={() => setNativeCleanupLinkedChannels(false)}
                  >
                    {t("keyManagement:linkedCleanup.uncheckOption")}
                  </NoticeActionButton>
                </div>
              </Alert>
            ) : (
              <InlineMessage tone="info" role="note" size="sm">
                {t(
                  presentsRevocation
                    ? "keyManagement:linkedCleanup.uncheckedAfterRevocationFailure"
                    : "keyManagement:linkedCleanup.uncheckedAfterFailure",
                  { action: confirmAction },
                )}
              </InlineMessage>
            )
          ) : nativeKeys.deleteState.failure ? (
            <Alert
              variant="warning"
              role="alert"
              title={nativeDeleteFailureMessage(
                nativeKeys.deleteState.failure.code,
                t,
                presentsRevocation,
              )}
            >
              {nativeKeys.deleteState.failure.message}
            </Alert>
          ) : undefined}
        </>
      }
    />
  )
}
