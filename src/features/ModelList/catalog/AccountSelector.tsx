import { useState } from "react"
import { useTranslation } from "react-i18next"

import { AccountScopeBar } from "~/components/AccountScopeBar"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { isProfileSourceValue } from "~/features/ModelList/catalog/modelManagementSources"
import { AllAccountsGroupFilterMenu } from "~/features/ModelList/groups/AllAccountsGroupFilterMenu"
import type { AccountGroupOption } from "~/features/ModelList/presentation/modelListItems"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import type { DisplaySiteData } from "~/types"

import {
  useModelSourceSelect,
  type ModelSourceSelectProps,
} from "./ModelSourceSelect"

interface AccountSelectorProps extends ModelSourceSelectProps {
  onOpenKeys?: () => void
  siteUrl?: string
  accounts: DisplaySiteData[]
  showAllAccountsGroupFilter?: boolean
  availableAccountGroupsByAccountId?: Record<string, string[]>
  availableAccountGroupOptionsByAccountId?: Record<string, AccountGroupOption[]>
  allAccountsExcludedGroupsByAccountId?: Record<string, string[]>
  setAllAccountsExcludedGroupsByAccountId?: (
    next: Record<string, string[]>,
  ) => void
}

/**
 * Dropdown selector for choosing which source's models to view.
 * @param props Component props.
 * @param props.onOpenKeys Open the keys for the current account scope.
 * @param props.selectedSourceValue Currently selected source value.
 * @param props.setSelectedSourceValue Setter to update the selected source.
 * @param props.accounts Available accounts to display.
 * @param props.profiles Available API credential profiles to display.
 * @param props.showAllAccountsGroupFilter Whether to show the all-accounts group filter menu.
 * @param props.availableAccountGroupsByAccountId Available group names keyed by account id for all-accounts mode.
 * @param props.availableAccountGroupOptionsByAccountId Available group metadata keyed by account id for all-accounts mode.
 * @param props.allAccountsExcludedGroupsByAccountId Currently excluded group names keyed by account id.
 * @param props.setAllAccountsExcludedGroupsByAccountId Setter for all-accounts excluded group names.
 * @returns Source picker with optional account and group actions.
 */
export function AccountSelector({
  onOpenKeys,
  selectedSourceValue,
  siteUrl,
  setSelectedSourceValue,
  accounts,
  profiles,
  showAllAccountsGroupFilter = false,
  availableAccountGroupsByAccountId = {},
  availableAccountGroupOptionsByAccountId = {},
  allAccountsExcludedGroupsByAccountId = {},
  setAllAccountsExcludedGroupsByAccountId,
}: AccountSelectorProps) {
  const { t } = useTranslation("modelList")
  const [isAccountGroupFilterOpen, setIsAccountGroupFilterOpen] =
    useState(false)
  const selector = useModelSourceSelect({
    accounts,
    profiles,
    selectedSourceValue,
    setSelectedSourceValue,
  })

  return (
    <AccountScopeBar
      view={MENU_ITEM_IDS.MODELS}
      label={t("selectSource")}
      switchTestId={MODEL_LIST_TEST_IDS.openSelectedAccountKeysButton}
      onSwitchView={onOpenKeys}
      keysDisabledReason={
        isProfileSourceValue(selector.value)
          ? t("common:accountViews.profileHint")
          : undefined
      }
      siteUrl={siteUrl}
      selector={selector}
    >
      {showAllAccountsGroupFilter &&
        setAllAccountsExcludedGroupsByAccountId && (
          <AllAccountsGroupFilterMenu
            accounts={accounts}
            availableAccountGroupsByAccountId={
              availableAccountGroupsByAccountId
            }
            availableAccountGroupOptionsByAccountId={
              availableAccountGroupOptionsByAccountId
            }
            excludedGroupsByAccountId={allAccountsExcludedGroupsByAccountId}
            onExcludedGroupsChange={setAllAccountsExcludedGroupsByAccountId}
            open={isAccountGroupFilterOpen}
            onOpenChange={setIsAccountGroupFilterOpen}
          />
        )}
    </AccountScopeBar>
  )
}
