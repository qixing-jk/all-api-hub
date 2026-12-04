import { useTranslation } from "react-i18next"

import { Alert, Button } from "~/components/ui"
import { AccountCredentialRecoveryGuidance } from "~/features/AccountManagement/credentialRecovery/AccountCredentialRecoveryGuidance"
import { supportsAccountCredentialRecovery } from "~/features/AccountManagement/credentialRecovery/guidance"
import type { DisplaySiteData } from "~/types"

interface ErrorDisplayProps {
  error: string
  onRetry: () => void
  account?: DisplaySiteData | null
  authenticationFailed?: boolean
  onNavigate?: () => void
  onEditCredentials?: () => void
}

/**
 * Renders error state within copy key dialog, showing failure message and retry action.
 */
export function ErrorDisplay({
  error,
  onRetry,
  account,
  authenticationFailed,
  onNavigate,
  onEditCredentials,
}: ErrorDisplayProps) {
  const { t } = useTranslation("keyManagement")
  const canRecoverCredentials = supportsAccountCredentialRecovery(account)

  return (
    <Alert
      variant="destructive"
      title={t("keyManagement:copyKeyDialog.getFailed")}
      description={error}
    >
      <Button onClick={onRetry} variant="outline" size="sm">
        {t("common:actions.retry")}
      </Button>
      {account &&
        authenticationFailed &&
        (canRecoverCredentials ? (
          <AccountCredentialRecoveryGuidance
            account={account}
            failure
            onNavigate={onNavigate}
          />
        ) : (
          <div className="space-y-density-2">
            <p className="text-sm text-muted-foreground">
              {t("keyManagement:native.editor.feedback.authenticationFailed")}
            </p>
            {onEditCredentials ? (
              <Button onClick={onEditCredentials} variant="outline" size="sm">
                {t("accountDialog:title.edit")}
              </Button>
            ) : null}
          </div>
        ))}
    </Alert>
  )
}
