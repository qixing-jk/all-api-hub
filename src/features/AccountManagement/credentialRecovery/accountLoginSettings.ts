import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import {
  ACCOUNT_LOGIN_SECTION_ID,
  ACCOUNT_MANAGEMENT_ROUTE_ACTIONS,
  ACCOUNT_MANAGEMENT_ROUTE_PARAMS,
} from "~/features/AccountManagement/routeParams"
import { openTargetedOptionsPage } from "~/utils/navigation/optionsPage"

/** Builds the options-page target for a specific account's login section. */
export function buildAccountLoginSettingsTarget(accountId: string) {
  return {
    menuItemId: MENU_ITEM_IDS.ACCOUNT,
    params: {
      [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.Action]:
        ACCOUNT_MANAGEMENT_ROUTE_ACTIONS.Edit,
      [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.AccountId]: accountId,
      [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.FocusSection]: ACCOUNT_LOGIN_SECTION_ID,
    },
  }
}

/** Opens or focuses the account login settings in the options page. */
export async function openAccountLoginSettings(accountId: string) {
  const target = buildAccountLoginSettingsTarget(accountId)
  await openTargetedOptionsPage({
    targetHash: `#${target.menuItemId}`,
    inPageSearchParams: target.params,
    newTabSearchParams: target.params,
  })
}
