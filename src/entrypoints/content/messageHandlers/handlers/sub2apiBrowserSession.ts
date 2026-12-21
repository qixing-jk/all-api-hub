import { RuntimeActionIds } from "~/constants/runtimeActions"
import { getSub2ApiDocumentCookieBearerSession } from "~/services/apiService/sub2api/auth/browserSession"
import { getExtensionURL, getRuntimeId } from "~/utils/browser/runtime"
import { isRecord } from "~/utils/core/object"

const OPAQUE_ORIGIN = "null"

/** Only accept extension messages in the top-level session document. */
export function isSub2ApiSessionSender(
  sender: browser.runtime.MessageSender & { origin?: string },
) {
  if (window.top !== window) return false
  if (sender.url !== undefined)
    return sender.url.startsWith(getExtensionURL(""))

  // Chrome 114–122 omit the worker URL. Chrome 114 also reports an opaque origin.
  return (
    !!sender.id &&
    sender.id === getRuntimeId() &&
    sender.tab === undefined &&
    sender.frameId === undefined &&
    (sender.origin === OPAQUE_ORIGIN ||
      `${sender.origin}/` === getExtensionURL(""))
  )
}

/** Admit connection only from the extension in the expected top-level document. */
export function handleSub2ApiBrowserSession(
  request: unknown,
  sender: browser.runtime.MessageSender,
  sendResponse: (result: unknown) => void,
) {
  if (
    !isRecord(request) ||
    !isSub2ApiSessionSender(sender) ||
    request.origin !== location.origin ||
    (request.checkInLeaseId !== undefined &&
      typeof request.checkInLeaseId !== "string") ||
    (request.expectedUserId !== undefined &&
      typeof request.expectedUserId !== "string")
  ) {
    sendResponse(null)
    return
  }
  const session = getSub2ApiDocumentCookieBearerSession()
  const expectedUserId =
    typeof request.expectedUserId === "string"
      ? request.expectedUserId
      : undefined
  if (request.action !== RuntimeActionIds.ContentConnectSub2ApiBrowserSession) {
    sendResponse({ session: session?.describe(expectedUserId) })
    return
  }
  let limit: { rateLimited: true; retryAfter?: string } | undefined
  void session
    ?.connect(
      expectedUserId,
      (retryAfter) => {
        limit = { rateLimited: true, retryAfter }
      },
      request.checkInLeaseId,
    )
    .then(
      (connected) => sendResponse({ session: connected, ...limit }),
      () => sendResponse(null),
    )
  if (!session) {
    sendResponse(null)
    return
  }
  return true
}
