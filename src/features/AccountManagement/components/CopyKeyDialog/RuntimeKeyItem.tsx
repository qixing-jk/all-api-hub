import { ChevronDown, ChevronRight, UsersRound } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Badge, Card, CardContent, IconButton } from "~/components/ui"
import { getCopyKeyDialogRuntimeKeyItemTestId } from "~/features/AccountManagement/testIds"
import type { DeeplinkExportTarget } from "~/features/CredentialExport/DeeplinkExportDialog"
import {
  ACCOUNT_RUNTIME_KEY_STATUSES,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import type { CredentialExportSource } from "~/services/integrations/credentialExport"
import type { DisplaySiteData } from "~/types"

import { RuntimeKeyDetails } from "./RuntimeKeyDetails"

interface RuntimeKeyItemProps {
  runtimeKey: AccountRuntimeKey
  isExpanded: boolean
  copiedRuntimeKeyId: string | null
  onToggle: () => void
  onCopyKey: (runtimeKey: AccountRuntimeKey) => void
  account: DisplaySiteData
  onOpenDeeplinkExport?: (
    target: DeeplinkExportTarget,
    source: CredentialExportSource,
  ) => void
}

/**
 * Collapsible card for a single runtime key showing group, status, and expanded details.
 */
export function RuntimeKeyItem({
  runtimeKey,
  isExpanded,
  copiedRuntimeKeyId,
  onToggle,
  onCopyKey,
  account,
  onOpenDeeplinkExport,
}: RuntimeKeyItemProps) {
  const { t } = useTranslation(["keyManagement", "ui"])

  const isActive = runtimeKey.status === ACCOUNT_RUNTIME_KEY_STATUSES.Active

  return (
    <Card variant="interactive" padding="none">
      <CardContent
        padding="sm"
        data-expanded={isExpanded}
        className="cursor-pointer rounded-[var(--corner-inner-radius)] transition-colors hover:bg-surface-subtle data-[expanded=true]:rounded-b-none dark:hover:bg-secondary"
        onClick={onToggle}
        data-testid={getCopyKeyDialogRuntimeKeyItemTestId(runtimeKey.id)}
      >
        <div className="flex items-center justify-between">
          <div className="min-w-0 flex-1 space-y-density-1-5">
            <h4 className="truncate text-sm font-medium text-foreground">
              {runtimeKey.label}
            </h4>
            <div className="flex items-center space-x-1.5">
              <UsersRound className="h-3 w-3 text-faint-foreground" />
              <Badge variant="secondary" size="sm">
                {t("keyManagement:copyKeyDialog.defaultGroup")}
              </Badge>
            </div>
          </div>

          <div className="ml-3 flex items-center space-x-2">
            <Badge variant={isActive ? "success" : "secondary"} size="sm">
              {isActive
                ? t("keyManagement:copyKeyDialog.enabled")
                : t("keyManagement:copyKeyDialog.disabled")}
            </Badge>

            <IconButton
              variant="ghost"
              size="sm"
              aria-label={
                isExpanded ? t("ui:dialog.collapse") : t("ui:dialog.expand")
              }
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </IconButton>
          </div>
        </div>
      </CardContent>

      {isExpanded && (
        <RuntimeKeyDetails
          runtimeKey={runtimeKey}
          copiedRuntimeKeyId={copiedRuntimeKeyId}
          onCopyKey={onCopyKey}
          account={account}
          onOpenDeeplinkExport={onOpenDeeplinkExport}
        />
      )}
    </Card>
  )
}
