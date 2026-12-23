import type { VerificationContext } from "~/services/browserLogin/verificationContexts"
import { getTab, updateTab } from "~/utils/browser/tabs"
import { updateWindow } from "~/utils/browser/windows"

/** Only the login owner may focus its window and extend a still-live wait. */
export async function focusVerificationWindow(
  context: VerificationContext,
  isCurrent: () => boolean,
) {
  const { authorization, tabId } = context
  const active = () =>
    !authorization || (Date.now() < authorization.deadline && isCurrent())
  const windowId = context.ownerWindowId ?? (await getTab(tabId))?.windowId
  if (typeof windowId === "number") {
    if (!active()) return
    await updateWindow(windowId, {
      state: "normal",
      focused: true,
      drawAttention: true,
    })
  }
  if (!active()) return
  await updateTab(tabId, { active: true })
  if (!active()) return
  context.onOpened?.()
  return { windowId: windowId ?? null }
}
