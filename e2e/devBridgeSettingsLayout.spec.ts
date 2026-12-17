import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { DEV_UNLOCK_KEY } from "~/services/devBridge/contracts"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  forceExtensionLanguage,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"

test.beforeEach(async ({ context, page }) => {
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript((key) => {
    localStorage.setItem(key, "true")
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error("denied")
        },
      },
    })
    // Keep this UI fixture independent of native messaging and actual credentials.
    chrome.runtime.sendMessage = new Proxy(chrome.runtime.sendMessage, {
      apply(send, target, args) {
        const [request] = args
        if (request?.action !== "devBridge")
          return Reflect.apply(send, target, args)
        const response =
          request.operation === "rawAccounts"
            ? {
                success: true,
                selectionIdentity: "stable",
                accounts: Array.from({ length: 12 }, (_, i) => ({
                  ref: i + 1,
                  accountId: String(i),
                  siteName: "Example",
                  username: "user-" + i,
                  disabled: i === 2,
                  missingCredential: i === 2,
                })),
              }
            : {
                success: true,
                state: {
                  enabled: true,
                  scopes: ["accounts"],
                  generation: 1,
                  redaction: "redacted",
                },
                hasAccessPassword: true,
                hostConnected: true,
              }
        const callback = args.at(-1)
        if (typeof callback === "function") return callback(response)
        return Promise.resolve(response)
      },
    })
  }, DEV_UNLOCK_KEY)
})

test("short raw picker keeps rows, review and grant controls reachable", async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 667, height: 375 })
  await forceExtensionLanguage(page, "zh-CN")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  await page.getByRole("button", { name: "明文访问的账号" }).click()
  const dialog = page.getByRole("dialog")
  const row = dialog.locator("label").filter({ hasText: "user-0" })
  const first = row.getByRole("checkbox")
  await expect(first).not.toBeChecked()
  await row.click()
  await expect(first).toBeChecked()
  const remove = dialog.getByRole("button", { name: "移除" })
  await remove.click()
  await expect(first).not.toBeChecked()
  await dialog.getByRole("checkbox", { name: /全部当前/ }).click()
  await expect(remove).toHaveCount(12)
  await expect(dialog.getByRole("combobox")).toBeInViewport({ ratio: 1 })
  await dialog
    .getByRole("button", { name: /允许读取全部/ })
    .click({ trial: true })
})

test("long translations keep password and authorization controls still", async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 340, height: 640 })
  await forceExtensionLanguage(page, "ru")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  const dialog = page.getByRole("dialog")
  await page.getByRole("button", { name: "Account for raw access" }).click()
  const boxes = dialog.getByRole("checkbox")
  await expect(boxes).toHaveCount(13)
  const duration = dialog.getByRole("combobox")
  const grant = dialog.getByRole("button", { name: /^Разрешить/ })
  const positions = () =>
    Promise.all([duration.boundingBox(), grant.boundingBox()])
  const initial = await positions()
  await boxes.nth(1).click()
  expect.soft(await positions()).toEqual(initial)
  await boxes.first().click()
  await expect(grant).toContainText("12")
  expect.soft(await positions()).toEqual(initial)
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Change password" }).click()
  const generate = dialog.getByRole("button", { name: "Создать", exact: true })
  const before = await generate.boundingBox()
  await dialog.locator("input").fill("demo")
  expect.soft(await generate.boundingBox()).toEqual(before)
  await generate.click()
  expect.soft(await generate.boundingBox()).toEqual(before)
  await dialog.getByRole("button", { name: "Скопировать и сохранить" }).click()
  await expect(dialog.getByRole("alert")).toBeVisible()
  expect(await generate.boundingBox()).toEqual(before)
})

test("short wide picker allows removing hidden selections beside account warnings", async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 780, height: 350 })
  await forceExtensionLanguage(page, "ru")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  await page.getByRole("button", { name: "Account for raw access" }).click()
  const dialog = page.getByRole("dialog")
  const boxes = dialog.getByRole("checkbox")
  const remove = dialog.getByRole("button", { name: "Удалить" })
  const grant = dialog.getByRole("button", { name: /^Разрешить/ })
  const duration = dialog.getByRole("combobox")
  await expect(boxes).toHaveCount(13)
  const positions = () =>
    Promise.all([duration.boundingBox(), grant.boundingBox()])
  const before = await positions()
  await boxes.nth(1).click()
  await boxes.nth(3).click()
  await dialog.getByRole("searchbox").fill("#3")
  await expect(boxes).toHaveCount(2)
  await expect(remove).toHaveCount(2)
  expect(await positions()).toEqual(before)
  await remove.first().scrollIntoViewIfNeeded()
  await expect(remove.first()).toBeInViewport({ ratio: 1, timeout: 1500 })
  await remove.first().click()
  await expect(remove).toHaveCount(1)
  await expect(boxes.last()).toBeChecked()
  await boxes.first().click()
  await expect(remove).toHaveCount(12)
  expect(await positions()).toEqual(before)
  await remove.last().click()
  await expect(remove).toHaveCount(11)
  await grant.click({ trial: true })
})

test("direct copy denial for a weak password keeps generation still", async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 340, height: 800 })
  await forceExtensionLanguage(page, "zh-CN")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  await page.getByRole("button", { name: "更改口令" }).click()
  const dialog = page.getByRole("dialog")
  const generate = dialog.getByRole("button", { name: "生成", exact: true })
  const password = dialog.locator("input")
  const before = await generate.boundingBox()
  await password.fill("123456789012")
  expect(await generate.boundingBox()).toEqual(before)
  await dialog.getByRole("button", { name: "复制密码", exact: true }).click()
  await expect(dialog.getByRole("alert")).toContainText("复制失败")
  await expect(password).toHaveValue("123456789012")
  expect(await generate.boundingBox()).toEqual(before)
})
