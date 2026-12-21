/** Firefox may omit webRequest until the optional host permissions are granted. */
export function getFirefoxRequestHeaderEvent() {
  return browser.webRequest?.onBeforeSendHeaders
}

/** Chromium APIs used to coordinate scoped User-Agent, Origin and Cookie rules. */
export function getChromiumRequestHeaderApi() {
  const chromeApi = (
    globalThis as typeof globalThis & { chrome?: typeof browser }
  ).chrome
  if (!chromeApi?.runtime?.id) return undefined
  return {
    runtime: chromeApi.runtime,
    permissions: chromeApi.permissions,
    declarativeNetRequest: chromeApi.declarativeNetRequest,
  }
}
