import {
  Ban,
  CircleCheck,
  Copy,
  Pencil,
  Terminal,
  Trash2,
  Wrench,
} from "lucide-react"
import { useTranslation } from "react-i18next"

import { IconButton } from "~/components/ui"
import { VerifyApiCredentialProfileDialog } from "~/features/ApiCredentialProfiles/verification/VerifyApiCredentialProfileDialog"
import type { DeeplinkExportTarget } from "~/features/CredentialExport/DeeplinkExportDialog"
import {
  KeyResourceActionGroup,
  KeyResourceActionToolbar,
  type KeyResourceCredentialAssociation,
} from "~/features/KeyManagement/inventory/KeyResourceCard"
import type { KeyResourceActionPolicy } from "~/features/KeyManagement/presentation/keyResourceCard"
import { getKeyResourcePresentationPolicy } from "~/features/KeyManagement/presentation/keyResourcePresentationPolicy"
import { VerifyCliSupportDialog } from "~/features/Verification/cli"
import type { AccountRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import {
  ACCOUNT_KEY_RESOURCE_EDIT_ACTIONS as editActions,
  type AccountKeyResourceEditAction,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type { ManagedSiteTokenChannelStatus } from "~/services/managedSites/matching/tokenChannelStatus"
import type { DisplaySiteData } from "~/types"

import { KEY_MANAGEMENT_TEST_IDS } from "../../testIds"
import {
  hasRuntimeKeyIntegrationActionGroup,
  RuntimeKeyIntegrationActionGroup,
  RuntimeKeyIntegrationDialogs,
} from "./RuntimeKeyIntegrationActions"
import { useRuntimeKeyIntegrationActions } from "./useRuntimeKeyIntegrationActions"
import { useRuntimeKeyVerificationActions } from "./useRuntimeKeyVerificationActions"

export interface RuntimeKeyActionButtonsProps {
  association?: KeyResourceCredentialAssociation
  actionPolicy: KeyResourceActionPolicy
  pendingAction?: AccountKeyResourceEditAction | null
  runtimeKey: AccountRuntimeKey
  copyDisabled?: boolean
  copyKey: (
    account: DisplaySiteData,
    runtimeKey: AccountRuntimeKey,
  ) => Promise<void>
  handleEditKey: (
    runtimeKey: AccountRuntimeKey,
    intent?: AccountKeyResourceEditAction,
  ) => void
  handleDeleteKey: (runtimeKey: AccountRuntimeKey) => void
  account: DisplaySiteData
  onOpenDeeplinkExport?: (target: DeeplinkExportTarget) => void
  managedSiteStatus?: ManagedSiteTokenChannelStatus
  onManagedSiteImportSuccess?: (
    runtimeKey: AccountRuntimeKey,
  ) => void | Promise<void>
  guidedManagedSiteImportRequest?: string
}

/**
 * Renders action buttons for a runtimeKey (copy, export, edit/delete).
 * @param props Component props container.
 * @param props.actionPolicy Provider capability policy controlling available runtimeKey actions.
 * @param props.association Current API credential-library relationship.
 * @param props.runtimeKey Token being acted upon.
 * @param props.copyKey Clipboard copy handler.
 * @param props.copyDisabled Whether a key disclosure is already in progress.
 * @param props.handleEditKey Edit action callback.
 * @param props.pendingAction Native action awaiting confirmation.
 * @param props.handleDeleteKey Delete action callback.
 * @param props.account Account context for integrations.
 * @param props.managedSiteStatus Current managed-site status used to reuse duplicate-review results when available.
 * @param props.onOpenDeeplinkExport Optional deeplink export opener for a target destination.
 * @param props.onManagedSiteImportSuccess Optional managed-site import success callback.
 * @param props.guidedManagedSiteImportRequest Request key that highlights the managed-site import action.
 */
export function RuntimeKeyActionButtons({
  actionPolicy,
  runtimeKey,
  copyKey,
  copyDisabled,
  handleEditKey,
  pendingAction,
  handleDeleteKey,
  account,
  managedSiteStatus,
  onOpenDeeplinkExport,
  onManagedSiteImportSuccess,
  guidedManagedSiteImportRequest,
  association,
}: RuntimeKeyActionButtonsProps) {
  const { t } = useTranslation("keyManagement")
  const labels = getKeyResourcePresentationPolicy(account.siteType).actions
  const integrationActions = useRuntimeKeyIntegrationActions({
    account,
    enabled: actionPolicy.exportSecret,
    guidedManagedSiteImportRequest,
    managedSiteStatus,
    onManagedSiteImportSuccess,
    runtimeKey,
  })
  const {
    cliVerifyingProfile,
    closeCliVerification,
    closeVerification,
    handleVerifyApi,
    handleVerifyCliSupport,
    verifyingProfile,
  } = useRuntimeKeyVerificationActions({
    account,
    enabled: actionPolicy.verifySecret,
    runtimeKey,
  })

  const hasQuickActions = actionPolicy.copySecret
  const hasIntegrations = actionPolicy.exportSecret
  const hasIntegrationGroup = hasRuntimeKeyIntegrationActionGroup(
    actionPolicy,
    association,
  )
  const hasDiagnostics = actionPolicy.verifySecret

  return (
    <>
      <RuntimeKeyIntegrationDialogs
        account={account}
        controller={integrationActions}
        enabled={actionPolicy.exportSecret}
        runtimeKey={runtimeKey}
      />
      {actionPolicy.verifySecret ? (
        <>
          <VerifyApiCredentialProfileDialog
            isOpen={Boolean(verifyingProfile)}
            onClose={closeVerification}
            profile={verifyingProfile}
          />
          {cliVerifyingProfile ? (
            <VerifyCliSupportDialog
              isOpen={true}
              onClose={closeCliVerification}
              profile={cliVerifyingProfile}
            />
          ) : null}
        </>
      ) : null}
      <KeyResourceActionToolbar
        label={t("keyManagement:actionToolbar.label")}
        testId={KEY_MANAGEMENT_TEST_IDS.tokenRowActions}
      >
        {hasQuickActions ? (
          <KeyResourceActionGroup
            label={t("keyManagement:actionToolbar.quickActions")}
          >
            {actionPolicy.copySecret ? (
              <IconButton
                aria-label={t("common:actions.copyKey")}
                size="sm"
                variant="ghost"
                disabled={copyDisabled}
                onClick={() => void copyKey(account, runtimeKey)}
              >
                <Copy className="h-4 w-4 text-muted-foreground" />
              </IconButton>
            ) : null}
          </KeyResourceActionGroup>
        ) : null}
        <RuntimeKeyIntegrationActionGroup
          account={account}
          actionPolicy={actionPolicy}
          association={association}
          controller={integrationActions}
          onOpenDeeplinkExport={onOpenDeeplinkExport}
          runtimeKey={runtimeKey}
        />
        {actionPolicy.verifySecret ? (
          <KeyResourceActionGroup
            label={t("keyManagement:actionToolbar.diagnostics")}
            separated={hasQuickActions || hasIntegrationGroup}
          >
            <IconButton
              aria-label={t("keyManagement:actions.verifyApi")}
              size="sm"
              variant="ghost"
              data-testid={KEY_MANAGEMENT_TEST_IDS.verifyTokenApiButton}
              onClick={() => void handleVerifyApi()}
            >
              <Wrench className="h-4 w-4 text-link" />
            </IconButton>
            <IconButton
              aria-label={t("keyManagement:actions.verifyCliSupport")}
              tooltip={t(
                "aiApiVerification:verifyDialog.requestProfiles.shortcutTooltip",
              )}
              size="sm"
              variant="ghost"
              data-testid={KEY_MANAGEMENT_TEST_IDS.verifyTokenCliSupportButton}
              onClick={() => void handleVerifyCliSupport()}
            >
              <Terminal className="h-4 w-4 text-link" />
            </IconButton>
          </KeyResourceActionGroup>
        ) : null}
        {actionPolicy.edit ||
        actionPolicy.delete ||
        actionPolicy.enable ||
        actionPolicy.disable ? (
          <KeyResourceActionGroup
            label={t("keyManagement:actionToolbar.management")}
            separated={hasQuickActions || hasIntegrations || hasDiagnostics}
          >
            {actionPolicy.enable ? (
              <IconButton
                aria-label={t("keyManagement:native.actions.enable")}
                data-testid="key-management-native-enable-button"
                loading={pendingAction === editActions.Enable}
                size="sm"
                variant="ghost"
                onClick={() => handleEditKey(runtimeKey, editActions.Enable)}
              >
                <CircleCheck className="h-4 w-4 text-muted-foreground" />
              </IconButton>
            ) : null}
            {actionPolicy.disable ? (
              <IconButton
                aria-label={t("keyManagement:native.actions.disable")}
                data-testid="key-management-native-disable-button"
                loading={pendingAction === editActions.Disable}
                size="sm"
                variant="warningGhost"
                onClick={() => handleEditKey(runtimeKey, editActions.Disable)}
              >
                <Ban className="h-4 w-4" />
              </IconButton>
            ) : null}
            {actionPolicy.edit ? (
              labels?.editActions ? (
                labels.editActions.map(({ intent, label, icon: Icon }) => (
                  <IconButton
                    key={intent}
                    aria-label={label(t)}
                    size="sm"
                    variant="ghost"
                    onClick={() => handleEditKey(runtimeKey, intent)}
                  >
                    <Icon className="h-4 w-4 text-muted-foreground" />
                  </IconButton>
                ))
              ) : (
                <IconButton
                  aria-label={t("actions.editKey")}
                  size="sm"
                  variant="ghost"
                  onClick={() => handleEditKey(runtimeKey)}
                >
                  <Pencil className="h-4 w-4 text-theme-500 dark:text-theme-400" />
                </IconButton>
              )
            ) : null}
            {actionPolicy.delete ? (
              <IconButton
                aria-label={labels?.deleteLabel(t) ?? t("actions.deleteKey")}
                size="sm"
                variant="destructiveGhost"
                onClick={() => handleDeleteKey(runtimeKey)}
              >
                <Trash2 className="h-4 w-4" />
              </IconButton>
            ) : null}
          </KeyResourceActionGroup>
        ) : null}
      </KeyResourceActionToolbar>
    </>
  )
}
