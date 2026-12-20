import { Ban, CircleCheck, Pencil, RefreshCw, Trash2 } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { IconButton } from "~/components/ui"
import type { DeeplinkExportTarget } from "~/features/CredentialExport/DeeplinkExportDialog"
import { LinkedCredentialProfileActions } from "~/features/KeyManagement/associations/LinkedCredentialProfileActions"
import { RuntimeKeyHeader } from "~/features/KeyManagement/components/RuntimeKeyActions/RuntimeKeyHeader"
import {
  KeyResourceActionGroup,
  KeyResourceCard,
} from "~/features/KeyManagement/inventory/KeyResourceCard"
import type { KeyResourceCredentialAssociation } from "~/features/KeyManagement/inventory/KeyResourceCard"
import type { AccountKeyResourceCardAdapter } from "~/features/KeyManagement/presentation/accountKeyResourceCardAdapter"
import {
  KEY_RESOURCE_DETAIL_STATUSES,
  type KeyResourceDetailState,
} from "~/features/KeyManagement/presentation/keyResourceCard"
import { useAccountKeySecretDisclosure } from "~/features/KeyManagement/resources/useAccountKeySecretDisclosure"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import type {
  NativeKeyManagementRow,
  NativeKeyManagementRowAction,
} from "~/features/KeyManagement/types"
import { resolveAccountCredentialIdentity } from "~/services/accounts/keys/accountCredentialIdentity"
import { getAccountKeyAuthenticationSecret } from "~/services/accounts/keys/accountKeyAuthenticationSecret"
import { buildAccountKeyResourceRuntimeKeyFromFacts } from "~/services/accounts/keys/accountRuntimeKeys"
import { canRecoverInventorySecret } from "~/services/accounts/keys/keyProductCapabilities"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_RESOURCE_EDIT_ACTIONS as editActions,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type {
  AccountKeyResourceFacts,
  ResourceFailure,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type { ManagedSiteTokenChannelStatus } from "~/services/managedSites/matching/tokenChannelStatus"
import type { DisplaySiteData } from "~/types"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

/** Composes one native account-key resource with the shared key-resource card. */
export function AccountKeyResourceListItem({
  embedded = false,
  row,
  account,
  cardAdapter,
  onEdit,
  onDelete,
  onRevoke,
  detail,
  isDetailLoading = false,
  detailFailure,
  expanded = false,
  onExpandedChange,
  detailsFromRow = false,
  selectionDisabledReason,
  association,
  associatedProfile,
  targetId,
  isNavigationTarget,
  isSelected,
  onSelectionChange,
  onOpenDeeplinkExport,
  managedSiteStatus,
  isManagedSiteStatusChecking,
  onManagedSiteImportSuccess,
  onManagedSiteVerificationRetry,
  guidedManagedSiteImportRequest,
}: {
  embedded?: boolean
  row: NativeKeyManagementRow
  account: DisplaySiteData
  cardAdapter: AccountKeyResourceCardAdapter
  onEdit: NativeKeyManagementRowAction
  onDelete: NativeKeyManagementRowAction
  onRevoke?: NativeKeyManagementRowAction
  detail?: AccountKeyResourceFacts | null
  isDetailLoading?: boolean
  detailFailure?: ResourceFailure | null
  expanded?: boolean
  onExpandedChange: (expanded: boolean) => void
  detailsFromRow?: boolean
  selectionDisabledReason?: string
  association?: KeyResourceCredentialAssociation
  associatedProfile?: ApiCredentialProfile
  targetId?: string
  isNavigationTarget?: boolean
  isSelected?: boolean
  onSelectionChange?: (selected: boolean) => void
  onOpenDeeplinkExport?: (target: DeeplinkExportTarget) => void
  managedSiteStatus?: ManagedSiteTokenChannelStatus
  isManagedSiteStatusChecking?: boolean
  onManagedSiteImportSuccess?: () => void | Promise<void>
  onManagedSiteVerificationRetry?: (
    status: ManagedSiteTokenChannelStatus,
  ) => void | Promise<void>
  guidedManagedSiteImportRequest?: string
}) {
  const actionPendingRef = useRef(false)
  const [pendingAction, setPendingAction] = useState<
    | typeof editActions.Rotate
    | typeof editActions.Enable
    | typeof editActions.Disable
    | null
  >(null)
  const runAction = async (
    action:
      | typeof editActions.Rotate
      | typeof editActions.Enable
      | typeof editActions.Disable,
  ) => {
    if (actionPendingRef.current) return
    actionPendingRef.current = true
    setPendingAction(action)
    try {
      await onEdit(row.facts.ref, action)
    } finally {
      actionPendingRef.current = false
      setPendingAction(null)
    }
  }
  const { t } = useTranslation(["keyManagement", "common"])
  const runtimeKey = useMemo(
    () => buildAccountKeyResourceRuntimeKeyFromFacts(account, row.facts),
    [account, row.facts],
  )
  // The account's own credential resolves from the stored token, so its
  // plaintext is readable even when the provider only returns it at creation.
  const recoverable =
    canRecoverInventorySecret(
      account.siteType,
      row.facts.runtimeKey?.secretAvailable,
    ) || runtimeKey.accountCredential === true
  const {
    secret,
    secretControls,
    associatedProfileWithSecret,
    hasAssociatedSecret,
    resolving,
    copy: copyDisclosedKey,
  } = useAccountKeySecretDisclosure({
    account,
    runtimeKey,
    recoverable,
    associatedProfile,
    maskedLabel: row.facts.maskedLabel,
    displayName: row.facts.displayName,
  })
  const accountCredentialIdentity = resolveAccountCredentialIdentity({
    provider: row.facts.accountCredentialIdentity,
    accountCredential: getAccountKeyAuthenticationSecret(
      account.token,
      account.siteType,
    ),
    linkedSecret: associatedProfileWithSecret?.apiKey,
  })
  const presentation = cardAdapter.buildPresentation(row, t, {
    hasAssociatedSecret,
    accountCredentialIdentity,
  })
  const completeInventory =
    row.facts.detailAvailability === ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete
  const visibleDetail = detail ?? (detailsFromRow ? row.facts : null)
  const loadedContext = visibleDetail
    ? cardAdapter.buildPresentation({ ...row, facts: visibleDetail }, t, {
        hasAssociatedSecret,
        accountCredentialIdentity,
      }).contextFact
    : undefined
  const additionalFacts = visibleDetail
    ? [
        ...(loadedContext ? [loadedContext] : []),
        ...cardAdapter.buildDetailFacts(visibleDetail, t),
      ].filter(
        (fact) =>
          !presentation.summaryFacts.some(
            (summary) =>
              summary.id === fact.id &&
              summary.value === fact.value &&
              !summary.budget,
          ),
      )
    : []
  const detailState: KeyResourceDetailState = completeInventory
    ? {
        status: KEY_RESOURCE_DETAIL_STATUSES.Ready,
        facts: presentation.detailFacts,
      }
    : isDetailLoading
      ? { status: KEY_RESOURCE_DETAIL_STATUSES.Loading }
      : detailFailure
        ? {
            status: KEY_RESOURCE_DETAIL_STATUSES.Error,
            message: cardAdapter.getDetailsLoadFailedMessage(t),
            onRetry: () => onExpandedChange(true),
          }
        : {
            status: KEY_RESOURCE_DETAIL_STATUSES.Ready,
            facts: additionalFacts,
          }
  const lifecycleActions = [
    {
      available: row.facts.actions.canRotate,
      action: editActions.Rotate,
      label: t("native.actions.rotate"),
      Icon: RefreshCw,
    },
    {
      available: row.facts.actions.canEnable,
      action: editActions.Enable,
      label: t("native.actions.enable"),
      Icon: CircleCheck,
    },
    {
      available: row.facts.actions.canDisable,
      action: editActions.Disable,
      label: t("native.actions.disable"),
      Icon: Ban,
    },
  ].filter(({ available }) => available)
  const renderLifecycleAction = ({
    action,
    label,
    Icon,
  }: (typeof lifecycleActions)[number]) => (
    <IconButton
      key={action}
      type="button"
      size="sm"
      variant={
        action === editActions.Rotate
          ? "destructiveGhost"
          : action === editActions.Disable
            ? "warningGhost"
            : "ghost"
      }
      aria-label={label}
      disabled={pendingAction !== null}
      loading={pendingAction === action}
      onClick={() => void runAction(action)}
    >
      <Icon aria-hidden="true" className="h-4 w-4" />
    </IconButton>
  )
  const revokeAction =
    row.facts.actions.canRevoke && onRevoke ? (
      <IconButton
        type="button"
        size="sm"
        variant="warningGhost"
        aria-label={t("native.actions.revoke")}
        disabled={pendingAction !== null}
        onClick={() => onRevoke(row.facts.ref)}
      >
        <Ban aria-hidden="true" className="h-4 w-4" />
      </IconButton>
    ) : undefined
  const managementActions =
    presentation.actions.edit ||
    presentation.actions.delete ||
    lifecycleActions.length > 0 ||
    revokeAction ? (
      <>
        {presentation.actions.edit ? (
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t("native.actions.edit")}
            disabled={pendingAction !== null}
            onClick={() => onEdit(row.facts.ref)}
          >
            <Pencil
              aria-hidden="true"
              className="h-4 w-4 text-theme-500 dark:text-theme-400"
            />
          </IconButton>
        ) : null}
        {lifecycleActions
          .filter(({ action }) => action !== editActions.Rotate)
          .map(renderLifecycleAction)}
        {revokeAction}
        {lifecycleActions
          .filter(({ action }) => action === editActions.Rotate)
          .map(renderLifecycleAction)}
        {presentation.actions.delete ? (
          <IconButton
            type="button"
            size="sm"
            variant="destructiveGhost"
            aria-label={t("native.actions.delete")}
            onClick={() => onDelete(row.facts.ref)}
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
          </IconButton>
        ) : null}
      </>
    ) : undefined
  const showDetails = !completeInventory || presentation.detailFacts.length > 0
  const actions = associatedProfileWithSecret ? (
    <LinkedCredentialProfileActions
      profile={associatedProfileWithSecret}
      managementActions={managementActions}
    />
  ) : managementActions ? (
    <KeyResourceActionGroup
      label={t("actionToolbar.management")}
      separated={showDetails || Boolean(association)}
    >
      {managementActions}
    </KeyResourceActionGroup>
  ) : undefined

  return (
    <KeyResourceCard
      embedded={embedded}
      presentation={presentation}
      secret={secret}
      secretControls={secretControls}
      actions={recoverable ? revokeAction : actions}
      renderHeader={
        recoverable
          ? (headerProps) => (
              <RuntimeKeyHeader
                headerProps={headerProps}
                account={account}
                runtimeKey={runtimeKey}
                actionPolicy={presentation.actions}
                pendingAction={pendingAction}
                association={association}
                copyKey={copyDisclosedKey}
                copyDisabled={resolving}
                handleEditKey={(_key, intent) => {
                  if (
                    intent === editActions.Enable ||
                    intent === editActions.Disable
                  )
                    return runAction(intent)
                  return onEdit(row.facts.ref, intent)
                }}
                handleDeleteKey={() => onDelete(row.facts.ref)}
                onOpenDeeplinkExport={onOpenDeeplinkExport}
                managedSiteStatus={managedSiteStatus}
                isManagedSiteStatusChecking={isManagedSiteStatusChecking}
                onManagedSiteImportSuccess={onManagedSiteImportSuccess}
                onManagedSiteVerificationRetry={
                  onManagedSiteVerificationRetry
                    ? (_key, status) => onManagedSiteVerificationRetry(status)
                    : undefined
                }
                guidedManagedSiteImportRequest={guidedManagedSiteImportRequest}
              />
            )
          : undefined
      }
      details={detailState}
      showDetails={showDetails}
      isDetailsExpanded={expanded}
      onDetailsExpandedChange={onExpandedChange}
      selectionDisabledReason={selectionDisabledReason}
      isSelected={isSelected}
      onSelectionChange={onSelectionChange}
      selectionLabel={t("batchManagedSiteExport.selection.rowLabel", {
        name: presentation.title,
      })}
      testId={KEY_MANAGEMENT_TEST_IDS.nativeKeyRow}
      resourceId={row.facts.ref.resourceId}
      association={association}
      targetId={targetId}
      isNavigationTarget={isNavigationTarget}
    />
  )
}
