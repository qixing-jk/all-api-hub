import { RuntimeActionIds } from "~/constants/runtimeActions"
import { getSub2ApiDocumentCookieBearerSession } from "~/services/apiService/sub2api/auth/browserSession"
import { getExtensionURL } from "~/utils/browser/runtime"
import { isRecord } from "~/utils/core/object"

/** Admit connection only from the extension in the expected top-level document. */
export function handleSub2ApiBrowserSession(
  request: unknown,
  sender: browser.runtime.MessageSender,
  sendResponse: (result: unknown) => void,
) {
  if (
    !isRecord(request) ||
    !sender.url?.startsWith(getExtensionURL("")) ||
    window.top !== window ||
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
