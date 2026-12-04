import { ChevronDown, ChevronRight, Eye, EyeOff } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { Badge, IconButton } from "~/components/ui"
import { getCopyKeyDialogRuntimeKeyItemTestId } from "~/features/AccountManagement/testIds"
import type { DeeplinkExportTarget } from "~/features/CredentialExport/DeeplinkExportDialog"
import type { AccountRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { ACCOUNT_RUNTIME_KEY_STATUSES } from "~/services/accounts/keys/accountRuntimeKeys"
import type { CredentialExportSource } from "~/services/integrations/credentialExport"
import type { DisplaySiteData } from "~/types"
import { maskSecretForDisplay } from "~/utils/core/formatters"

import { RuntimeKeyActionControls } from "./RuntimeKeyActionControls"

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

/** Compact account key row with its common copy/export controls in view. */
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
  const [isSecretVisible, setIsSecretVisible] = useState(false)
  useEffect(() => {
    setIsSecretVisible(false)
  }, [account.id, runtimeKey.id])
  const isActive = runtimeKey.status === ACCOUNT_RUNTIME_KEY_STATUSES.Active
  const statusLabel = isActive
    ? t("keyManagement:native.status.enabled")
    : runtimeKey.status === ACCOUNT_RUNTIME_KEY_STATUSES.Inactive
      ? t("keyManagement:native.status.disabled")
      : t("keyManagement:native.status.unknown")
  const details = [
    runtimeKey.modelAccess.groups
      ? {
          label: t("keyManagement:copyKeyDialog.details.groups"),
          value: runtimeKey.modelAccess.groups.join(", "),
        }
      : null,
    runtimeKey.modelAccess.allowedModelIds
      ? {
          label: t("keyManagement:copyKeyDialog.details.allowedModels"),
          value: runtimeKey.modelAccess.allowedModelIds.join(", "),
        }
      : null,
    runtimeKey.modelAccess.deniedModelIds?.length
      ? {
          label: t("keyManagement:copyKeyDialog.details.excludedModels"),
          value: runtimeKey.modelAccess.deniedModelIds.join(", "),
        }
      : null,
    runtimeKey.notes
      ? {
          label: t("keyManagement:copyKeyDialog.details.notes"),
          value: runtimeKey.notes,
        }
      : null,
  ].filter((fact): fact is { label: string; value: string } => fact !== null)

  return (
    <div
      className="min-w-0 py-density-2 first:pt-0 last:pb-0"
      data-testid={getCopyKeyDialogRuntimeKeyItemTestId(runtimeKey.id)}
      data-status={isActive ? "enabled" : runtimeKey.status}
    >
      <div className="flex min-w-0 items-center gap-x-2">
        <button
          id={`runtime-key-${runtimeKey.id}-details`}
          type="button"
          className="flex min-w-0 flex-1 items-center gap-x-2 rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          aria-expanded={isExpanded}
          aria-label={t("keyManagement:actions.detailsFor", {
            name: runtimeKey.label,
          })}
          onClick={onToggle}
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${isActive ? "bg-success-indicator" : "bg-muted-foreground/50"}`}
            aria-hidden="true"
          />
          <span className="min-w-0 truncate text-sm font-medium text-foreground">
            {runtimeKey.label}
          </span>
          <Badge variant="outline" size="sm" className="shrink-0">
            {runtimeKey.source === "service_credential"
              ? t("keyManagement:copyKeyDialog.serviceCredentialGroup")
              : t("keyManagement:copyKeyDialog.defaultGroup")}
          </Badge>
        </button>
        <Badge
          variant={isActive ? "success" : "secondary"}
          size="sm"
          className={isActive ? "shrink-0" : "shrink-0 opacity-70"}
        >
          {statusLabel}
        </Badge>
        <IconButton
          type="button"
          variant="ghost"
          size="sm"
          aria-label={
            isExpanded ? t("ui:dialog.collapse") : t("ui:dialog.expand")
          }
          aria-expanded={isExpanded}
          onClick={onToggle}
        >
          {isExpanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </IconButton>
      </div>
      <div className="mt-density-1 ml-4 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-density-1">
        <code className="min-w-0 truncate font-mono text-xs text-muted-foreground">
          {isSecretVisible
            ? runtimeKey.secret
            : maskSecretForDisplay(runtimeKey.secret)}
        </code>
        <div className="flex shrink-0 items-center gap-x-0.5">
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            aria-label={
              isSecretVisible
                ? t("keyManagement:actions.hideKey")
                : t("keyManagement:actions.showKey")
            }
            onClick={() => setIsSecretVisible((visible) => !visible)}
          >
            {isSecretVisible ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </IconButton>
          <RuntimeKeyActionControls
            runtimeKey={runtimeKey}
            actionPolicy={{ copySecret: true, exportSecret: true }}
            copiedRuntimeKeyId={copiedRuntimeKeyId}
            onCopyKey={onCopyKey}
            account={account}
            onOpenDeeplinkExport={onOpenDeeplinkExport}
          />
        </div>
      </div>
      {isExpanded ? (
        <div
          role="region"
          aria-labelledby={`runtime-key-${runtimeKey.id}-details`}
          className="mt-density-2 ml-4 border-l-2 border-border-subtle pl-density-3 dark:border-border-strong"
        >
          {details.length > 0 ? (
            <dl className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-density-2 text-xs sm:grid-cols-2">
              {details.map((fact) => (
                <div key={fact.label} className="min-w-0">
                  <dt className="text-muted-foreground">{fact.label}</dt>
                  <dd className="break-words text-foreground">{fact.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t("keyManagement:details.empty")}
            </p>
          )}
        </div>
      ) : null}
    </div>
  )
}
