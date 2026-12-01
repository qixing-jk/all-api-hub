import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { openOptionsMenuItemInNewTab } from "~/utils/navigation/optionsPage"

import { DIRECTORY_SECTION_ID } from "./constants"
import { directoryImportChannel } from "./handoff"
import { isDirectoryHttpsUrl } from "./publicUrl"
import {
  directoryBridgeRequestSchema,
  directoryMessaging,
  type DirectoryBridgeResult,
} from "./runtime"
import { checkDirectoryGate, getDirectorySettings } from "./settings"

/** Trust browser sender metadata, never the origin claimed inside a page message. */
export async function handleDirectoryBridgeRequest(
  request: unknown,
  sender: browser.runtime.MessageSender,
): Promise<DirectoryBridgeResult> {
  let staged: string | undefined
  let windowId: number | undefined
  try {
    const { baseUrl, localOptIn } = await getDirectorySettings()
    if (
      !localOptIn ||
      !isDirectoryHttpsUrl(baseUrl) ||
      !sender.url ||
      new URL(sender.url).origin !== new URL(baseUrl).origin ||
      sender.frameId !== 0 ||
      !Number.isInteger(sender.tab?.windowId)
    )
      return { status: "rejected" }
    const parsed = directoryBridgeRequestSchema.safeParse(request)
    if (!parsed.success || !(await checkDirectoryGate(true)).webBridgeEnabled)
      return { status: "rejected" }
    windowId = sender.tab!.windowId!
    staged = await directoryImportChannel.prepare(
      { source: "ai-api-directory", site: parsed.data.site },
      windowId,
    )
    if (!(await directoryImportChannel.publish(staged, windowId))) {
      await directoryImportChannel.discard(staged)
      return { status: "rejected" }
    }
    await openOptionsMenuItemInNewTab(MENU_ITEM_IDS.IMPORT_EXPORT, {
      directoryRequest: staged,
      anchor: DIRECTORY_SECTION_ID,
    })
    return { status: "accepted" }
  } catch {
    if (staged && windowId !== undefined) {
      await directoryImportChannel.retract(staged, windowId).catch(() => {})
      await directoryImportChannel.discard(staged).catch(() => {})
    }
    return { status: "rejected" }
  }
}

/** Install through the existing typed messaging transport for Chrome/Firefox compatibility. */
export function setupDirectoryBridgeMessaging() {
  return directoryMessaging.onMessage(
    "aiApiDirectory:import",
    ({ data, sender }) => handleDirectoryBridgeRequest(data, sender),
  )
}
