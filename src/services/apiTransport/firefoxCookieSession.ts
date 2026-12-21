import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  COOKIE_AUTH_HEADER_NAME,
  COOKIE_SESSION_OVERRIDE_HEADER_NAME,
  EXTENSION_HEADER_NAME,
} from "~/utils/browser/cookieHelper"
import { getFirefoxRequestHeaderEvent } from "~/utils/browser/requestHeaderApi"
import { getExtensionURL } from "~/utils/browser/runtime"
import { t } from "~/utils/i18n/core"

const requestHeader = "all-api-hub-request"

/** Report a missing or inactive listener without exposing the session. */
function unavailable() {
  return new ApiError(
    t("messages:cookieTransport.requestUnavailable"),
    undefined,
    undefined,
    API_ERROR_CODES.COOKIE_REQUEST_UNAVAILABLE,
  )
}

/** Bind a private Cookie to one extension or temporary tab fetch. */
export async function dispatchFirefoxCookieRequest<TResult>(
  url: URL,
  headers: Headers,
  cookieHeader: string,
  dispatch: (headers: Headers) => Promise<TResult>,
  tabRequest?: { tabId: number; method: string },
) {
  // The ordinary interceptor merges browser cookies. Keep this request out of
  // that path and carry only an opaque correlation ID until interception.
  headers.delete(EXTENSION_HEADER_NAME)
  headers.delete(COOKIE_AUTH_HEADER_NAME)
  headers.delete(COOKIE_SESSION_OVERRIDE_HEADER_NAME)
  headers.delete("cookie")
  const id = crypto.randomUUID()
  headers.set(requestHeader, id)
  const extensionRoot = getExtensionURL("")
  const event = getFirefoxRequestHeaderEvent()
  if (!event) throw unavailable()
  let applied = false
  url.hash = ""
  const intercept = (
    details: browser.webRequest._OnBeforeSendHeadersDetails,
  ) => {
    // Firefox MV2 can report tabId -1 and no origin for content fetches.
    // Only the intended tab received this request's random ID.
    if (
      details.url !== url.href ||
      (tabRequest
        ? (details.tabId !== -1 && details.tabId !== tabRequest.tabId) ||
          details.method !== tabRequest.method
        : !details.originUrl?.startsWith(extensionRoot)) ||
      !details.requestHeaders?.some(
        (header) =>
          header.name.toLowerCase() === requestHeader && header.value === id,
      )
    )
      return
    const requestHeaders = details.requestHeaders.filter((header) => {
      const name = header.name.toLowerCase()
      return name !== requestHeader && name !== "cookie"
    })
    requestHeaders.push({ name: "Cookie", value: cookieHeader })
    applied = true
    return { requestHeaders }
  }

  // Firefox match patterns omit the port. The listener checks the full URL.
  event.addListener(
    intercept,
    { urls: [`${url.protocol}//${url.hostname}/*`] },
    ["blocking", "requestHeaders"],
  )
  try {
    if (!event.hasListener(intercept)) throw unavailable()
    const response = await dispatch(headers)
    if (!applied) throw unavailable()
    return response
  } finally {
    event.removeListener(intercept)
  }
}
