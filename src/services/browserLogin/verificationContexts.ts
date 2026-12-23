import type { LoginVerificationReason } from "~/constants/browserLogin"
import { connectRuntime } from "~/utils/browser/runtime"
import { safeRandomUUID } from "~/utils/core/identifier"

const NOTICE_KEEP_ALIVE_INTERVAL_MS = 20_000
export const LOGIN_NOTICE_PORT = "login-authorization-notice"

export interface VerificationContext {
  tabId: number
  ownerWindowId?: number
  reason?: LoginVerificationReason
  authorization?: {
    site: string
    provider: string
    account: string
    checkIn: boolean
    deadline: number
  }
  /** A page-owned login confirms its deadline extension over the notice port. */
  onOpened?: () => void | Promise<boolean>
  disconnectNotice?: () => void
}
let clearNotice: ((requestId: string) => void) | undefined
/** Removes reminder UI when its login operation releases the context. */
export function setLoginVerificationNoticeCleanup(
  cleanup: (requestId: string) => void,
) {
  clearNotice = cleanup
}
/** Clear the provider reminder before the same window returns to the account site. */
export function clearAuthorizationNotice(requestId: string) {
  const context = contexts.get(requestId)
  if (!context?.authorization) return
  delete context.authorization
  context.disconnectNotice?.()
  clearNotice?.(requestId)
}
let presentNotice:
  ((requestId: string) => Promise<{ presented: boolean }>) | undefined
/** Connects login-owned contexts to the background's existing reminder delivery. */
export function setLoginVerificationPresenter(
  present: NonNullable<typeof presentNotice>,
) {
  presentNotice = present
}
/** Requests the user's configured reminder channels without focusing their window. */
export async function requestLoginVerificationAssist(requestId: string) {
  const context = contexts.get(requestId)
  if (presentNotice) {
    // A background login can outlive its provider. Late delivery and clicks
    // must only address that notice, never a later phase of the same login.
    let noticeId = requestId
    if (context?.authorization) {
      const { disconnectNotice, ...notice } = context
      disconnectNotice?.()
      noticeId = safeRandomUUID("oauth-notice")
      context.disconnectNotice = registerLoginVerificationContext(
        noticeId,
        notice,
      )
    }
    return (await presentNotice(noticeId))?.presented === true
  }
  if (!context?.authorization) return false

  // Extension pages own their login and deadline. Only reminder delivery lives
  // in the background, so closing the document also releases its notice.
  const { tabId, ownerWindowId, authorization } = context
  const port = connectRuntime(LOGIN_NOTICE_PORT)
  return new Promise<boolean>((resolve) => {
    let keepAlive: ReturnType<typeof setInterval> | undefined
    const release = () => {
      clearInterval(keepAlive)
      if (context.disconnectNotice !== disconnect) return
      delete context.disconnectNotice
      resolve(false)
    }
    const disconnect = () => {
      release()
      port.disconnect()
    }
    context.disconnectNotice = disconnect
    port.onDisconnect.addListener(release)
    port.onMessage.addListener(
      (message: { opened?: boolean; presented?: boolean }) => {
        if (context.disconnectNotice !== disconnect) return
        if (message.opened) {
          if (Date.now() >= authorization.deadline) return disconnect()
          context.onOpened?.()
          // Let the receiver close the port after consuming the acknowledgement.
          port.postMessage({ accepted: true })
          release()
          return
        }
        resolve(message.presented === true)
        if (!message.presented) return disconnect()
        // The tab poll runs in the page, so a long interactive wait also needs
        // traffic on the port to keep the background notification handler alive.
        keepAlive = setInterval(
          () => port.postMessage({ keepAlive: true }),
          NOTICE_KEEP_ALIVE_INTERVAL_MS,
        )
      },
    )
    port.postMessage({ tabId, ownerWindowId, authorization })
  })
}
const contexts = new Map<string, VerificationContext>()
/** Registers only the live browser window owned by this login operation. */
export function registerLoginVerificationContext(
  requestId: string,
  context: VerificationContext,
) {
  contexts.set(requestId, context)
  return () => {
    if (contexts.get(requestId) === context) {
      contexts.delete(requestId)
      context.disconnectNotice?.()
      clearNotice?.(requestId)
    }
  }
}
export const getLoginVerificationContext = (requestId: string) =>
  contexts.get(requestId)
export const hasLoginVerificationTab = (tabId: number) =>
  [...contexts.values()].some((context) => context.tabId === tabId)
