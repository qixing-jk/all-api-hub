/**
 * GPT-GOD suites read the console through the HttpOnly `EGG_SESS` cookie pair,
 * which needs the optional `cookies` permission. The onboarding flow grants it
 * through its banner; suites that drive an existing saved account must ensure it
 * too, or every console read fails with a permission error that looks like an
 * expired session.
 */
export async function ensureCookiePermission(page) {
  const state = await page.evaluate(async () => {
    const chromeApi = globalThis.chrome
    if (!chromeApi?.permissions)
      throw new Error("chrome.permissions is unavailable")
    const granted = await chromeApi.permissions.contains({
      permissions: ["cookies"],
    })
    if (granted) return { granted: true, requested: false }
    const requested = await chromeApi.permissions.request({
      permissions: ["cookies"],
    })
    return { granted: requested, requested: true }
  })
  if (!state.granted)
    throw new Error(
      "The optional cookies permission was not granted; the console session cannot be read",
    )
  return state
}
