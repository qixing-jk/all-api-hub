import { Cpu, Plus, RefreshCw, ShieldCheck, Wrench } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "~/components/ActionMenu"
import { AccountKeyIcon } from "~/components/icons/productIcons"
import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { PageActions } from "~/components/PageActions"
import { PageHeader } from "~/components/PageHeader"
import Tooltip from "~/components/Tooltip"
import { Button, IconButton } from "~/components/ui"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { useAccountKeyProvisioningActions } from "~/features/TokenProvisioning/creation/AccountKeyProvisioningScopeItems"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { AccountKeyAutoProvisionMode } from "~/types/accountKeyAutoProvisioning"

interface HeaderProps {
  selectedAccount: string
  onAddToken: () => void
  onProvisionKeys?: (mode: AccountKeyAutoProvisionMode) => void
  isProvisioningKeys?: boolean
  onRepairMissingKeys?: () => void
  onRefresh: () => void
  onOpenSelectedAccountModels?: () => void
  keyConsoleUrl?: string | null
  onOpenSelectedAccountConsole?: () => void
  onRefreshManagedSiteStatus?: () => void
  managedSiteStatusHint?: string
  isLoading: boolean
  isManagedSiteStatusRefreshing?: boolean
  isAddTokenDisabled: boolean
  addTokenDisabledReason?: string
  isRepairDisabled: boolean
  isManagedSiteStatusRefreshDisabled?: boolean
}

/**
 * Page header summarizing the key management section with actions.
 */
export function Header({
  onAddToken,
  onProvisionKeys,
  isProvisioningKeys = false,
  onRepairMissingKeys,
  onRefresh,
  onOpenSelectedAccountModels,
  keyConsoleUrl,
  onOpenSelectedAccountConsole,
  onRefreshManagedSiteStatus,
  managedSiteStatusHint,
  isLoading,
  isManagedSiteStatusRefreshing = false,
  selectedAccount,
  isAddTokenDisabled,
  addTokenDisabledReason,
  isRepairDisabled,
  isManagedSiteStatusRefreshDisabled = false,
}: HeaderProps) {
  const { t } = useTranslation(["keyManagement", "common"])
  const [isManualRefreshLoading, setIsManualRefreshLoading] = useState(false)
  const provisioningActions = useAccountKeyProvisioningActions(
    onProvisionKeys,
    isLoading || isProvisioningKeys,
  )
  const bridgeDescription = (
    <span className="mt-density-1 block">
      {t("unifiedApiGuidance.headerBridge")}
    </span>
  )
  let description: ReactNode = (
    <>
      <span className="block">{t("description")}</span>
      {bridgeDescription}
    </>
  )

  const handleRefresh = async () => {
    setIsManualRefreshLoading(true)
    try {
      await onRefresh()
    } finally {
      setIsManualRefreshLoading(false)
    }
  }

  const addTokenButton = (
    <Button
      onClick={onAddToken}
      disabled={isAddTokenDisabled}
      size="sm"
      variant="default"
      leftIcon={<Plus className="h-4 w-4" />}
      data-testid={KEY_MANAGEMENT_TEST_IDS.addTokenButton}
    >
      {t("dialog.addToken")}
    </Button>
  )

  if (managedSiteStatusHint) {
    description = (
      <>
        <span className="block">{t("description")}</span>
        {bridgeDescription}
        <span className="mt-density-1 block font-medium text-warning-text">
          {managedSiteStatusHint}
        </span>
      </>
    )
  }

  return (
    <div>
      <ProductAnalyticsScope
        entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
        featureId={PRODUCT_ANALYTICS_FEATURE_IDS.KeyManagement}
        surfaceId={PRODUCT_ANALYTICS_SURFACE_IDS.OptionsKeyManagementHeader}
      >
        <PageHeader
          icon={AccountKeyIcon}
          title={t("title")}
          titleActionsTestId={KEY_MANAGEMENT_TEST_IDS.titleActions}
          titleActions={
            onOpenSelectedAccountModels ? (
              <Tooltip content={t("actions.openSelectedAccountModels")}>
                <IconButton
                  type="button"
                  onClick={onOpenSelectedAccountModels}
                  size="sm"
                  variant="outline"
                  aria-label={t("actions.openSelectedAccountModels")}
                  data-testid={
                    KEY_MANAGEMENT_TEST_IDS.openSelectedAccountModelsButton
                  }
                  analyticsAction={
                    PRODUCT_ANALYTICS_ACTION_IDS.OpenAccountModelListFromKeyManagement
                  }
                >
                  <Cpu className="h-4 w-4" />
                </IconButton>
              </Tooltip>
            ) : undefined
          }
          description={description}
          showDescriptionOnMobile
          actions={
            <PageActions
              primary={
                addTokenDisabledReason ? (
                  <Tooltip content={addTokenDisabledReason} anchorAsChild>
                    <span
                      className="inline-flex"
                      role="group"
                      tabIndex={0}
                      aria-disabled="true"
                      aria-label={t("dialog.addToken")}
                    >
                      {addTokenButton}
                    </span>
                  </Tooltip>
                ) : (
                  addTokenButton
                )
              }
            >
              {keyConsoleUrl ? (
                <Button size="sm" variant="outline" asChild>
                  <a
                    href={keyConsoleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <WorkflowTransitionIcon className="h-4 w-4" />
                    {t("modelList:status.openApiKeyConsole")}
                  </a>
                </Button>
              ) : null}
              {onOpenSelectedAccountConsole ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onOpenSelectedAccountConsole}
                  leftIcon={<WorkflowTransitionIcon className="h-4 w-4" />}
                >
                  {t("native.editor.vercelAiGateway.openConsole")}
                </Button>
              ) : null}
              <ActionMenu
                label={t("keyManagement:tools.title")}
                icon={Wrench}
                groups={[
                  {
                    id: "check",
                    actions: onRepairMissingKeys
                      ? [
                          {
                            id: "check",
                            label: t("keyManagement:repairMissingKeys.action"),
                            icon: ShieldCheck,
                            disabled: isRepairDisabled,
                            onSelect: onRepairMissingKeys,
                          },
                        ]
                      : [],
                  },
                  {
                    id: "provision",
                    label: t("keyManagement:provisioning.actions.hint"),
                    actions: provisioningActions,
                  },
                ]}
              />
              {onRefreshManagedSiteStatus ? (
                <Button
                  onClick={onRefreshManagedSiteStatus}
                  disabled={isManagedSiteStatusRefreshDisabled}
                  size="sm"
                  variant="outline"
                  loading={isManagedSiteStatusRefreshing}
                  leftIcon={<RefreshCw className="h-4 w-4" />}
                >
                  {isManagedSiteStatusRefreshing
                    ? t("managedSiteStatus.actions.refreshing")
                    : t("managedSiteStatus.actions.refresh")}
                </Button>
              ) : null}
              <Button
                onClick={() => void handleRefresh()}
                disabled={!selectedAccount || isLoading}
                loading={isManualRefreshLoading}
                size="sm"
                variant="outline"
              >
                {isManualRefreshLoading
                  ? t("common:status.refreshing")
                  : t("refreshTokenList")}
              </Button>
            </PageActions>
          }
        />
      </ProductAnalyticsScope>
    </div>
  )
}
