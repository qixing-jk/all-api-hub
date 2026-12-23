import type { VerificationContext } from "~/services/browserLogin/verificationContexts"
import { getTab, updateTab } from "~/utils/browser/tabs"
import { updateWindow } from "~/utils/browser/windows"

/** Only the login owner may focus its window and extend a still-live wait. */
export async function focusVerificationWindow(
  context: VerificationContext,
  isCurrent: () => boolean,
) {
  const { authorization, tabId } = context
  let deadline = authorization?.deadline
  const active = () =>
    isCurrent() && (deadline === undefined || Date.now() < deadline)
  if (authorization) {
    if (!active()) return
    // A live Open grants one bounded wait even if the browser is slow or
    // refuses focus. Only successful focus earns an acknowledgement.
    deadline = Math.max(
      authorization.deadline,
      context.reserveManualWait?.() ?? 0,
    )
  }
  try {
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
    if (!authorization) context.reserveManualWait?.()
    return { windowId: windowId ?? null }
  } catch (error) {
    if (deadline === undefined || !authorization) throw error
    if (!active()) return
    // Retry only the presentation. The first Open still owns the deadline.
    authorization.deadline = deadline
    return { refused: true as const }
  }
}
