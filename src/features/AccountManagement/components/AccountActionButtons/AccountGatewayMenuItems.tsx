import { Cpu, List, Search, Wrench } from "lucide-react"
import { useTranslation } from "react-i18next"

import { AccountKeyIcon } from "~/components/icons/productIcons"
import { DropdownMenuSeparator } from "~/components/ui/dropdown-menu"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { AccountKeyProvisioningScopeItems } from "~/features/TokenProvisioning/creation/AccountKeyProvisioningScopeItems"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
} from "~/services/productAnalytics/contracts"

import { AccountActionMenuItem } from "./AccountActionMenuItem"
import { AccountActionSubmenu } from "./AccountActionSubmenu"
import type {
  ActionButtonsProps,
  useAccountRowActions,
} from "./useAccountRowActions"

/** Keep key, model and channel actions together, including their menu separator. */
export function AccountGatewayMenuItems({
  site,
  actions,
}: {
  site: ActionButtonsProps["site"]
  actions: ReturnType<typeof useAccountRowActions>
}) {
  const { t } = useTranslation(["account", "keyManagement"])
  const {
    keyProvisioning,
    setIsMoreActionsOpen,
    suppressMoreActionsFocusRestoreRef,
    canProvisionKeys,
    canLocateManagedSiteChannel,
    isManagedSiteChannelLookupSupported,
    handleNavigateToKeyManagement,
    handleNavigateToModelManagement,
    handleLocateManagedSiteChannel,
    handleOpenKeyList,
  } = actions
  return (
    <>
      <AccountActionMenuItem
        onClick={handleOpenKeyList}
        icon={List}
        label={t("actions.keyList")}
        analyticsAction={PRODUCT_ANALYTICS_ACTION_IDS.OpenKeyList}
      />
      <AccountActionMenuItem
        onClick={handleNavigateToKeyManagement}
        icon={AccountKeyIcon}
        label={t("actions.keyManagement")}
        testId={ACCOUNT_MANAGEMENT_TEST_IDS.rowKeyManagementMenuItem}
        analyticsAction={PRODUCT_ANALYTICS_ACTION_IDS.OpenKeyManagement}
      />
      {canProvisionKeys && !keyProvisioning.isRunning ? (
        <AccountActionSubmenu
          icon={Wrench}
          label={t("keyManagement:provisioning.actions.title")}
        >
          <AccountKeyProvisioningScopeItems
            onSelect={(mode) => {
              suppressMoreActionsFocusRestoreRef.current = true
              setIsMoreActionsOpen(false)
              keyProvisioning.open(site, mode)
            }}
          />
        </AccountActionSubmenu>
      ) : null}
      <ProductAnalyticsScope
        featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
      >
        <AccountActionMenuItem
          onClick={handleNavigateToModelManagement}
          icon={Cpu}
          label={t("actions.modelManagement")}
          testId={ACCOUNT_MANAGEMENT_TEST_IDS.rowModelManagementMenuItem}
          analyticsAction={PRODUCT_ANALYTICS_ACTION_IDS.OpenModelManagement}
        />
      </ProductAnalyticsScope>
      {canLocateManagedSiteChannel && (
        <ProductAnalyticsScope
          featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteChannels}
        >
          <AccountActionMenuItem
            onClick={handleLocateManagedSiteChannel}
            icon={Search}
            label={t("actions.locateManagedSiteChannel")}
            hint={
              !isManagedSiteChannelLookupSupported
                ? t("actions.locateManagedSiteChannelUnsupportedHint")
                : undefined
            }
            description={
              !isManagedSiteChannelLookupSupported
                ? t("actions.locateManagedSiteChannelUnsupported")
                : undefined
            }
            disabled={!isManagedSiteChannelLookupSupported}
            analyticsAction={
              PRODUCT_ANALYTICS_ACTION_IDS.LocateManagedSiteChannel
            }
          />
        </ProductAnalyticsScope>
      )}
      <DropdownMenuSeparator className="my-density-1 bg-secondary" />
    </>
  )
}
