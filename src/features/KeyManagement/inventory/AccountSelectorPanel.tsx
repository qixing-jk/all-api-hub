import type { Ref } from "react"
import { useTranslation } from "react-i18next"

import { Heading3, SearchableSelect } from "~/components/ui"
import { KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE } from "~/features/KeyManagement/constants"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import type { DisplaySiteData } from "~/types"

interface AccountSelectorPanelProps {
  selectedAccount: string
  setSelectedAccount: (value: string) => void
  displayData: DisplaySiteData[]
  selectorOpen?: boolean
  onSelectorOpenChange?: (open: boolean) => void
  selectorTriggerRef?: Ref<HTMLButtonElement>
}

/**
 * AccountSelectorPanel block for selecting an account, filtering tokens, and summarizing counts.
 */
export function AccountSelectorPanel({
  selectedAccount,
  setSelectedAccount,
  displayData,
  selectorOpen,
  onSelectorOpenChange,
  selectorTriggerRef,
}: AccountSelectorPanelProps) {
  const { t } = useTranslation("keyManagement")

  return (
    <div className="mb-density-4 space-y-density-4">
      <div className="mb-density-2">
        <Heading3 className="mb-density-1">{t("selectAccount")}</Heading3>
        <SearchableSelect
          ref={selectorTriggerRef}
          data-testid={KEY_MANAGEMENT_TEST_IDS.accountScopeSelect}
          options={[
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
          ]}
          value={selectedAccount ?? ""}
          onChange={setSelectedAccount}
          open={selectorOpen}
          onOpenChange={onSelectorOpenChange}
          getOptionTestId={(option) =>
            option.value === KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE
              ? KEY_MANAGEMENT_TEST_IDS.accountScopeAllOption
              : undefined
          }
          placeholder={t("pleaseSelectAccount")}
        />
      </div>
    </div>
  )
}
