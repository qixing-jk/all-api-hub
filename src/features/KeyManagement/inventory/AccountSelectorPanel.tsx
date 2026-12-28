import type { Ref } from "react"
import { useTranslation } from "react-i18next"

import { AccountScopeBar } from "~/components/AccountScopeBar"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE } from "~/features/KeyManagement/constants"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import type { DisplaySiteData } from "~/types"

interface AccountSelectorPanelProps {
  selectedAccount: string
  setSelectedAccount: (value: string) => void
  displayData: DisplaySiteData[]
  onOpenModels?: () => void
  selectorOpen?: boolean
  onSelectorOpenChange?: (open: boolean) => void
  selectorTriggerRef?: Ref<HTMLButtonElement>
}

/**
 * Keep the key inventory selector controlled so its empty state can open it.
 */
export function AccountSelectorPanel({
  selectedAccount,
  setSelectedAccount,
  displayData,
  onOpenModels,
  selectorOpen,
  onSelectorOpenChange,
  selectorTriggerRef,
}: AccountSelectorPanelProps) {
  const { t } = useTranslation("keyManagement")

  return (
    <div className="mb-density-4">
      <AccountScopeBar
        view={MENU_ITEM_IDS.KEYS}
        label={t("selectAccount")}
        switchTestId={KEY_MANAGEMENT_TEST_IDS.openSelectedAccountModelsButton}
        onSwitchView={onOpenModels}
        siteUrl={
          displayData.find((account) => account.id === selectedAccount)?.baseUrl
        }
        selector={{
          ref: selectorTriggerRef,
          "data-testid": KEY_MANAGEMENT_TEST_IDS.accountScopeSelect,
          options: [
            ...(displayData.length > 0
              ? [
                  {
                    value: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
                    label: t("allAccounts"),
                  },
                ]
              : []),
            ...displayData.map((account) => ({
              value: account.id,
              label: account.name,
            })),
          ],
          value: selectedAccount ?? "",
          onChange: setSelectedAccount,
          open: selectorOpen,
          onOpenChange: onSelectorOpenChange,
          getOptionTestId: (option) =>
            option.value === KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE
              ? KEY_MANAGEMENT_TEST_IDS.accountScopeAllOption
              : undefined,
          placeholder: t("pleaseSelectAccount"),
        }}
      />
    </div>
  )
}
