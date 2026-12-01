import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import type { DirectorySite } from "~/services/integrations/aiApiDirectory/contracts"
import { directoryAccountChannel } from "~/services/integrations/aiApiDirectory/handoff"
import { createDirectoryAccountPrefill } from "~/services/integrations/aiApiDirectory/importDirectory"
import { getActiveTab } from "~/utils/browser/tabs"
import { openOptionsMenuItemInNewTab } from "~/utils/navigation/optionsPage"

/** Open the ordinary account editor with a one-use, credential-free directory draft. */
export async function openDirectoryAccount(site: DirectorySite) {
  const prefill = await createDirectoryAccountPrefill(site)
  const windowId = (await getActiveTab())?.windowId
  if (typeof windowId !== "number") throw new Error("directoryUnavailable")
  const id = await directoryAccountChannel.prepare(prefill, windowId)
  try {
    await openOptionsMenuItemInNewTab(MENU_ITEM_IDS.ACCOUNT, {
      directoryAccount: id,
    })
  } catch (error) {
    await directoryAccountChannel.discard(id)
    throw error
  }
}
