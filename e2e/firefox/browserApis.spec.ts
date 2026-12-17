import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { POPUP_TEST_IDS } from "~/entrypoints/popup/testIds"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import { SHIELD_SETTINGS_TARGET_IDS } from "~/features/BasicSettings/components/tabs/Refresh/searchTargets"
import { BASIC_SETTINGS_TEST_IDS } from "~/features/BasicSettings/testIds"
import { OPTIONS_OVERVIEW_TEST_IDS } from "~/features/OptionsOverview/testIds"
import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { DEV_UNLOCK_KEY } from "~/services/devBridge/contracts"
import { API_CREDENTIAL_PROFILES_CONFIG_VERSION } from "~/types/apiCredentialProfiles"
import { createStoredApiCredentialProfile } from "~~/e2e/utils/commonUserFlows"

import { expect, test } from "./extensionTest"

test("Firefox checks an interactive document while a subresource is pending", async ({
  firefoxExtension,
}) => {
  const server = createServer((request, response) => {
    if (request.url === "/pending.js") {
      response.writeHead(200, { "content-type": "application/javascript" })
      response.flushHeaders()
      return
    }
    response.end(
      '<title>Temporary page</title><script async src="/pending.js"></script>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  try {
    await firefoxExtension.driver.executeScript("Services.io.offline = false")
    const options = firefoxExtension.page("options.html")
    await options.openInTab("#overview")
    const tabId = await options.evaluateAsync<number>(
      `browser.tabs.create({url: ${JSON.stringify(url)}, active: false}).then(tab => tab.id)`,
    )
    const actions = [
      RuntimeActionIds.ContentGetDocumentState,
      RuntimeActionIds.ContentCheckCapGuard,
      RuntimeActionIds.ContentCheckCloudflareGuard,
      RuntimeActionIds.ContentCheckAliyunGuard,
    ]
    try {
      await expect
        .poll(
          () =>
            options.evaluateAsync(`(async () => {
        const id = ${tabId}
        const { status } = await browser.tabs.get(id)
        const replies = await Promise.all(${JSON.stringify(actions)}.map(action =>
          browser.tabs.sendMessage(id, { action }).catch(() => null)
        ))
        return { status, replies }
      })()`),
          { timeout: 10_000 },
        )
        .toMatchObject({
          status: "loading",
          replies: [
            { url, readyState: "interactive" },
            { success: true, passed: true },
            { success: true, passed: true },
            { success: true, passed: true },
          ],
        })
    } finally {
      await options.evaluateAsync(`browser.tabs.remove(${tabId})`)
    }
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test("Firefox enables Turnstile notifications after granting permission", async ({
  firefoxExtension,
}, testInfo) => {
  const options = firefoxExtension.page("options.html")
  const sectionId = SHIELD_SETTINGS_TARGET_IDS.turnstileAssist
  await options.openInTab(
    `?tab=${BASIC_SETTINGS_TAB_IDS.Refresh}&anchor=${sectionId}#${MENU_ITEM_IDS.BASIC}`,
  )
  const toggle = `#${sectionId} [role="switch"][aria-label="Browser notifications"]`
  const status = `#${sectionId} [role="status"]`
  const checked = () =>
    options.evaluate<string | null>(
      `document.querySelector(${JSON.stringify(toggle)})?.getAttribute('aria-checked') ?? null`,
    )
  const granted = () =>
    options.evaluateAsync<boolean>(
      "browser.permissions.contains({permissions: ['notifications']})",
    )
  const statusText = () =>
    options.evaluate<string | null>(
      `document.querySelector(${JSON.stringify(status)})?.textContent?.trim() ?? null`,
    )
  const permissionDialogOpen = () =>
    options.evaluate<boolean>(
      "Boolean(document.querySelector('[role=dialog]'))",
    )
  const expectNotificationsEnabled = async () => {
    await expect.poll(checked).toBe("true")
    await expect.poll(permissionDialogOpen).toBe(false)
    await expect
      .poll(statusText)
      .toContain("System notifications: permission granted.")
  }

  expect(await granted()).toBe(false)
  await expect.poll(checked).toBe("false")
  await options.clickSelector(toggle)
  await options.nativeClickSelector(
    `[data-testid="${BASIC_SETTINGS_TEST_IDS.turnstileNotificationPermissionConfirmButton}"]`,
  )
  await options.respondToPermissionPrompt(true)
  await expect.poll(granted).toBe(true)
  await expectNotificationsEnabled()
  await options.evaluate(
    `document.getElementById(${JSON.stringify(sectionId)}).scrollIntoView({block: 'center', behavior: 'instant'}) ?? null`,
  )
  await options.screenshot(
    testInfo.outputPath("turnstile-notification-grant.png"),
  )

  await options.clickSelector(toggle)
  await expect.poll(checked).toBe("false")
  expect(await granted()).toBe(true)
  await options.clickSelector(toggle)
  await expectNotificationsEnabled()
})

test("Firefox grants all onboarding permissions after denial and retry", async ({
  firefoxExtension,
}) => {
  const options = firefoxExtension.page("options.html")
  await options.openInTab("?onboarding=permissions#overview")
  const grantAll = `button:has(+ [data-testid="${OPTIONS_OVERVIEW_TEST_IDS.permissionOnboardingDeferButton}"])`
  const granted = () =>
    options.evaluateAsync<boolean>(
      "browser.permissions.contains({permissions: browser.runtime.getManifest().optional_permissions.filter((permission) => permission !== 'nativeMessaging')})",
    )

  expect(await granted()).toBe(false)
  await options.nativeClickSelector(grantAll)
  await options.respondToPermissionPrompt(false)
  expect(await granted()).toBe(false)
  await options.nativeClickSelector(`${grantAll}:not(:disabled)`)
  await options.respondToPermissionPrompt(true)
  await expect.poll(granted).toBe(true)
  await expect
    .poll(() =>
      options.evaluate<boolean>(
        "document.body.innerText.includes('All recommended permissions granted')",
      ),
    )
    .toBe(true)
})

test("Firefox clipboard permission can be denied, granted on retry, and revoked", async ({
  firefoxExtension,
}, testInfo) => {
  const options = firefoxExtension.page("options.html")
  await options.openInTab("?tab=permissions#basic")
  const granted = () =>
    options.evaluateAsync<boolean>(
      "browser.permissions.contains({permissions: ['clipboardRead']})",
    )
  const action = () =>
    options.evaluate<string>(
      "document.querySelector('#clipboardRead button')?.textContent.trim() ?? ''",
    )
  expect(await granted()).toBe(false)
  await expect.poll(action).toBe("Allow (recommended)")
  await options.nativeClickSelector("#clipboardRead button")
  await options.respondToPermissionPrompt(false)
  await expect.poll(action).toBe("Allow (recommended)")
  expect(await granted()).toBe(false)
  await options.nativeClickSelector("#clipboardRead button")
  await options.respondToPermissionPrompt(true)
  await expect.poll(granted).toBe(true)
  await expect.poll(action).toBe("Revoke")
  await options.screenshot(
    testInfo.outputPath("clipboard-permission-granted.png"),
  )
  await options.nativeClickSelector("#clipboardRead button")
  await expect.poll(granted).toBe(false)
  await expect.poll(action).toBe("Allow (recommended)")
})

test("Firefox copies a credential with native activation and recovers from clipboard rejection", async ({
  firefoxExtension: popup,
}, testInfo) => {
  const options = popup.page("options.html")
  await options.openInTab("?tab=permissions#basic")
  await options.nativeClickSelector("#clipboardRead button:not(:disabled)")
  await options.respondToPermissionPrompt(true)
  await expect
    .poll(() =>
      options.evaluateAsync<boolean>(
        "browser.permissions.contains({permissions: ['clipboardRead']})",
      ),
    )
    .toBe(true)
  const config = {
    version: API_CREDENTIAL_PROFILES_CONFIG_VERSION,
    profiles: [
      createStoredApiCredentialProfile({ apiKey: "sk-firefox-synthetic-copy" }),
    ],
    lastUpdated: Date.now(),
  }
  await options.evaluateAsync(`navigator.locks.request(${JSON.stringify(STORAGE_LOCKS.API_CREDENTIAL_PROFILES)}, () => browser.storage.local.set({
    [${JSON.stringify(STORAGE_KEYS.API_CREDENTIAL_PROFILES)}]: ${JSON.stringify(JSON.stringify(config))}
  }))`)
  await popup.openPopup()
  await popup.click(POPUP_TEST_IDS.apiCredentialProfilesTab)
  const copyButton = `[data-testid="${API_CREDENTIAL_PROFILES_TEST_IDS.copyApiKeyButton}"]`
  await popup.nativeClickSelector(copyButton)
  await expect
    .poll(() => popup.evaluateAsync<string>("navigator.clipboard.readText()"))
    .toBe("sk-firefox-synthetic-copy")
  await expect
    .poll(() =>
      popup.evaluate<boolean>(
        "document.body.innerText.includes('API key copied')",
      ),
    )
    .toBe(true)
  // Toasts can overlap the copy button near the bottom of the native popup.
  // Wait for dismissal before issuing the next pointer click.
  await expect
    .poll(() =>
      popup.evaluate<boolean>(
        "document.body.innerText.includes('API key copied')",
      ),
    )
    .toBe(false)
  // A rejected platform write must show failure and leave the existing value intact.
  await popup.evaluate(`(() => {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard)
    navigator.clipboard.writeText = () => {
      navigator.clipboard.writeText = write
      return Promise.reject(new DOMException('E2E clipboard denied', 'NotAllowedError'))
    }
    return true
  })()`)
  await popup.nativeClickSelector(copyButton)
  await expect
    .poll(() =>
      popup.evaluate<boolean>(
        "document.body.innerText.includes('Copy failed')",
      ),
    )
    .toBe(true)
  await expect
    .poll(() => popup.evaluateAsync<string>("navigator.clipboard.readText()"))
    .toBe("sk-firefox-synthetic-copy")
  await popup.screenshot(testInfo.outputPath("clipboard-rejection.png"))
  await expect
    .poll(() =>
      popup.evaluate<boolean>(
        "document.body.innerText.includes('Copy failed')",
      ),
    )
    .toBe(false)
  // Firefox headless keeps its clipboard in memory. Replace the value so a
  // successful retry cannot pass by reading the earlier successful copy.
  // Read both the browser-owned sentinel and the retry from the privileged
  // context. A popup read after the sentinel can require a new activation on
  // Linux, independently of whether the real native copy succeeded.
  const readClipboard = () =>
    popup.driver.executeScript<string>(`
      const transferable = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable)
      transferable.init(null)
      transferable.addDataFlavor('text/plain')
      Services.clipboard.getData(transferable, Ci.nsIClipboard.kGlobalClipboard)
      const data = {}
      transferable.getTransferData('text/plain', data)
      return data.value.QueryInterface(Ci.nsISupportsString).data
    `)
  await popup.driver.executeScript(`
    Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper)
      .copyString('Firefox clipboard retry sentinel')
  `)
  expect(await readClipboard()).toBe("Firefox clipboard retry sentinel")
  await popup.nativeClickSelector(copyButton)
  await expect.poll(readClipboard).toBe("sk-firefox-synthetic-copy")
})

test("Firefox bridge setup uses the installed Gecko ID and requests permission only on connect", async ({
  firefoxExtension: popup,
}, testInfo) => {
  await popup.openPopup()
  await popup.evaluate(
    `(localStorage.setItem("${DEV_UNLOCK_KEY}", "true"), true)`,
  )
  await popup.closePopup()
  const options = popup.page("options.html")
  await options.openInTab("?tab=general#basic")
  const panel = "#" + SETTINGS_ANCHORS.DEV_BRIDGE
  const granted = () =>
    options.evaluateAsync<boolean>(
      "browser.permissions.contains({permissions:['nativeMessaging']})",
    )
  await options.nativeClickSelector(panel + ' button[aria-haspopup="dialog"]')
  await expect
    .poll(() =>
      options.evaluate<string>(
        `Array.from(document.querySelectorAll('[role="dialog"] code[aria-hidden="false"]'))
          .find(code => code.checkVisibility() && code.textContent.includes("dev:bridge:register"))?.textContent ?? ""`,
      ),
    )
    .toContain(`--browser firefox --extension-id "${popup.extensionId}"`)
  expect(await granted()).toBe(false)
  await options.evaluateAsync(
    `Promise.all(document.querySelector('[role="dialog"]').getAnimations().map(animation=>animation.finished)).then(()=>true)`,
  )
  await options.screenshot(testInfo.outputPath("firefox-setup.png"))
  await options.nativeClickSelector(
    '[role="dialog"] button[data-variant="default"]',
  )
  await options.respondToPermissionPrompt(false)
  await expect
    .poll(() =>
      options.evaluate<string>(
        `document.querySelector('${panel} [role="alert"]')?.textContent ?? ""`,
      ),
    )
    .toContain("Request permission")
  expect(await granted()).toBe(false)
  await options.evaluate(
    `(document.querySelector('${panel}').scrollIntoView({block:"center",behavior:"instant"}), true)`,
  )
  await options.evaluateAsync(
    `Promise.all(document.querySelector('${panel}').getAnimations({subtree:true}).map(animation=>animation.finished)).then(()=>true)`,
  )
  await options.screenshot(testInfo.outputPath("firefox-denied.png"))
})
