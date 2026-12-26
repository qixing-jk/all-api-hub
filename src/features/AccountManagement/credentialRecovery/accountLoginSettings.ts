import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import type { AccountFormSectionId } from "~/features/AccountManagement/components/AccountDialog/form/accountFormSections"
import {
  ACCOUNT_LOGIN_SECTION_ID,
  ACCOUNT_MANAGEMENT_ROUTE_ACTIONS,
  ACCOUNT_MANAGEMENT_ROUTE_PARAMS,
} from "~/features/AccountManagement/routeParams"
import { openTargetedOptionsPage } from "~/utils/navigation/optionsPage"

/** Builds the options-page target for a specific account's login or credential section. */
export function buildAccountLoginSettingsTarget(
  accountId: string,
  section: AccountFormSectionId = ACCOUNT_LOGIN_SECTION_ID,
) {
  return {
    menuItemId: MENU_ITEM_IDS.ACCOUNT,
    params: {
      [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.Action]:
        ACCOUNT_MANAGEMENT_ROUTE_ACTIONS.Edit,
      [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.AccountId]: accountId,
      [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.FocusSection]: section,
    },
  }
}

/** Opens or focuses the account credential settings in the options page. */
export async function openAccountLoginSettings(
  accountId: string,
  section?: AccountFormSectionId,
) {
  const target = buildAccountLoginSettingsTarget(accountId, section)
  await openTargetedOptionsPage({
    targetHash: `#${target.menuItemId}`,
    inPageSearchParams: target.params,
    newTabSearchParams: target.params,
  })
}
