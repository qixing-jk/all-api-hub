import { Download, KeyRound } from "lucide-react"
import { useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Button, FormField, IconButton, Input } from "~/components/ui"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_CREDENTIAL_OPERATIONS,
  ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES,
  ACCOUNT_DIALOG_RECOVERY_ACTIONS,
  type AccountCredentialOperation,
  type AccountCredentialVerificationStatus,
} from "~/features/AccountManagement/components/AccountDialog/models"
import type { AccountRecoveryContinuation } from "~/features/AccountManagement/components/AccountDialog/recovery/useAccountDialogRecoveryHandoff"
import {
  isCanonicalTeamorouterUrl,
  TEAMO_ROUTER_API_KEYS_PATH,
} from "~/services/accountSiteDefinitions/identifiers"
import { createTab } from "~/utils/browser/tabs"

import { CONSOLE_API_KEY_CREDENTIAL_CODECS } from "./consoleApiKeyCredentialCodecs"

export interface ConsoleCredentialActions {
  onAcquireConsole: () => void
  isVerifying: boolean
  operation?: AccountCredentialOperation
  verification?: {
    status: AccountCredentialVerificationStatus
    message?: string
    accountLabel?: string
  }
  continuation?: AccountRecoveryContinuation
}

/** Plain credential fields preserve one another as the user edits them. */
export function ConsoleApiKeyCredentialGuide({
  siteType,
  siteUrl,
  credential,
  onCredentialChange,
  actions,
  onPrepareInput,
  children,
}: {
  siteType: typeof SITE_TYPES.NOVITA | typeof SITE_TYPES.TEAMO_ROUTER
  siteUrl?: string
  credential: string
  onCredentialChange: (credential: string) => void
  actions?: ConsoleCredentialActions
  onPrepareInput: () => void
  children: (keyManagementLink: ReactNode) => ReactNode
}) {
  const { t } = useTranslation("accountDialog")
  const consoleInputId = useId()
  const consoleHintId = useId()
  const consoleFeedbackId = useId()
  const [openFailed, setOpenFailed] = useState(false)
  const isTeamoRouter = siteType === SITE_TYPES.TEAMO_ROUTER
  const codec = CONSOLE_API_KEY_CREDENTIAL_CODECS[siteType]
  const credentials = codec.parse(credential)
  const copy = isTeamoRouter
    ? {
        console: t("teamoRouterCredentials.console"),
        consoleScope: t("teamoRouterCredentials.consoleScope"),
        apiKeyScope: t("teamoRouterCredentials.apiKeyScope"),
        showConsoleToken: t("teamoRouterCredentials.showConsoleToken"),
        hideConsoleToken: t("teamoRouterCredentials.hideConsoleToken"),
        detectSession: t("teamoRouterCredentials.detectSession"),
        consoleVerified: t("teamoRouterCredentials.consoleVerified", {
          account: actions?.verification?.accountLabel,
        }),
        openKeys: t("teamoRouterCredentials.openKeys"),
        openKeysShort: t("teamoRouterCredentials.openKeysShort"),
        openPageFailed: t("accessTokenVerification.teamorouter.openPageFailed"),
      }
    : {
        console: t("novitaCredentials.console"),
        consoleScope: t("novitaCredentials.consoleScope"),
        apiKeyScope: t("novitaCredentials.apiKeyScope"),
        showConsoleToken: t("novitaCredentials.showConsoleToken"),
        hideConsoleToken: t("novitaCredentials.hideConsoleToken"),
        detectSession: t("novitaCredentials.detectSession"),
        consoleVerified: t("novitaCredentials.consoleVerified", {
          account: actions?.verification?.accountLabel,
        }),
        openKeys: t("novitaCredentials.openKeys"),
        openKeysShort: t("novitaCredentials.openKeysShort"),
        openPageFailed: t("accessTokenVerification.novita.openPageFailed"),
      }
  const isConsoleOperation =
    actions?.operation === ACCOUNT_CREDENTIAL_OPERATIONS.Console
  const isAcquiring = actions?.isVerifying && isConsoleOperation
  const verification = isConsoleOperation ? actions?.verification : undefined
  const consoleError =
    verification?.status === ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES.Error
      ? verification.message
      : undefined
  const consoleFeedback =
    consoleError ||
    (verification?.status === ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES.Success
      ? copy.consoleVerified
      : undefined)
  const openKeys = async () => {
    if (isTeamoRouter && actions?.continuation) {
      if (actions.continuation.onRetry) actions.continuation.onRetry()
      else
        actions.continuation.onContinue(
          ACCOUNT_DIALOG_RECOVERY_ACTIONS.AccessTokenSite,
        )
      return
    }
    setOpenFailed(false)
    onPrepareInput()
    try {
      const keysUrl = isTeamoRouter
        ? siteUrl && isCanonicalTeamorouterUrl(siteUrl)
          ? new URL(TEAMO_ROUTER_API_KEYS_PATH, siteUrl).href
          : undefined
        : "https://novita.ai/settings/key-management"
      if (!keysUrl) throw new Error("Credential page unavailable")
      await createTab(keysUrl, true)
    } catch {
      setOpenFailed(true)
    }
  }
  return (
    <div className="col-span-full space-y-density-4">
      <FormField
        label={copy.console}
        htmlFor={consoleInputId}
        required={!credentials.apiKey}
      >
        <Input
          id={consoleInputId}
          type="password"
          revealable
          revealLabels={{
            show: copy.showConsoleToken,
            hide: copy.hideConsoleToken,
          }}
          value={credentials.consoleToken}
          onChange={(event) =>
            onCredentialChange(
              codec.encode({
                ...credentials,
                consoleToken: event.target.value,
              }),
            )
          }
          placeholder={copy.console}
          leftIcon={<KeyRound className="h-5 w-5" />}
          rightIcon={
            actions && (
              <IconButton
                type="button"
                size="sm"
                variant="ghost"
                aria-label={copy.detectSession}
                onClick={actions.onAcquireConsole}
                loading={isAcquiring}
                disabled={actions?.isVerifying}
              >
                <Download className="h-4 w-4" />
              </IconButton>
            )
          }
          aria-busy={isAcquiring || undefined}
          aria-invalid={Boolean(consoleError) || undefined}
          variant={
            consoleError
              ? "error"
              : verification?.status ===
                  ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES.Success
                ? "success"
                : undefined
          }
          aria-describedby={consoleFeedback ? consoleFeedbackId : consoleHintId}
          required={!credentials.apiKey}
        />
        {consoleFeedback && (
          <p
            id={consoleFeedbackId}
            role="status"
            className={
              consoleError
                ? "text-xs text-destructive-text"
                : "text-xs text-success-text"
            }
          >
            {consoleFeedback}
          </p>
        )}
        <p id={consoleHintId} className="text-xs text-muted-foreground">
          {copy.consoleScope}
        </p>
      </FormField>
      <div className="space-y-density-2">
        {children(
          <Button
            type="button"
            variant="link"
            size="sm"
            className="min-h-0 shrink-0 gap-1 p-0 text-xs font-normal text-muted-foreground hover:text-foreground has-[>svg]:px-0"
            aria-label={copy.openKeys}
            disabled={
              isTeamoRouter &&
              Boolean(
                actions?.continuation &&
                (actions.continuation.isPending ||
                  (actions.continuation.disabled &&
                    !actions.continuation.onRetry)),
              )
            }
            onClick={() => void openKeys()}
          >
            {copy.openKeysShort}
            <WorkflowTransitionIcon className="size-3" aria-hidden="true" />
          </Button>,
        )}
        <p className="text-xs text-muted-foreground">{copy.apiKeyScope}</p>
      </div>
      {actions?.continuation && (
        <div className="flex flex-wrap gap-density-2">
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={() => actions?.continuation?.onContinue()}
            disabled={
              actions?.continuation.disabled || actions?.continuation.isPending
            }
          >
            {actions?.continuation.sidePanelSupported
              ? t("accessTokenVerification.continueInSidePanel")
              : t("accessTokenVerification.continueInFullPage")}
          </Button>
        </div>
      )}
      {(openFailed || actions?.continuation?.errorMessage) && (
        <p role="alert">
          {actions?.continuation?.errorMessage || copy.openPageFailed}
        </p>
      )}
    </div>
  )
}
