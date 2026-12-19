import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { DEV_UNLOCK_KEY } from "~/services/devBridge/contracts"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  forceExtensionLanguage,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectGroupedPasswordToFit,
  PASSWORD_STRENGTH_SAMPLES,
} from "~~/e2e/utils/groupedPasswordLayout"

test.beforeEach(async ({ context, page }) => {
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript((key) => {
    localStorage.setItem(key, "true")
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          if (sessionStorage.getItem("fixtureHandoff"))
            return sessionStorage.setItem("copiedCommand", text)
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
                ...(sessionStorage.getItem("fixtureHandoff") && {
                  installationId: "580b894b-b01e-4ad7-9cba-1469f10cb28d",
                  accounts: [
                    {
                      ref: 3,
                      accountId: "fixture-id",
                      siteName: "Example",
                      username: "demo",
                      siteType: "new-api",
                    },
                  ],
                  rawAccess: {
                    accountIds: ["fixture-id"],
                    rawGrantId: "8d37f671-040b-4a42-8a90-871447a4454e",
                    session: true,
                    expiresAt: null,
                  },
                }),
                hasAccessPassword: !sessionStorage.getItem("fixtureNoPassword"),
                hostConnected: true,
              }
        const callback = args.at(-1)
        if (typeof callback === "function") return callback(response)
        return Promise.resolve(response)
      },
    })
  }, DEV_UNLOCK_KEY)
})

test("unconfigured snapshot only shows its close footer on wider screens", async ({
  page,
  extensionId,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("fixtureNoPassword", "1"),
  )
  await page.setViewportSize({ width: 479, height: 844 })
  await forceExtensionLanguage(page, "en")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  await page.getByRole("button", { name: "Configure snapshot" }).click()
  const dialog = page.getByRole("dialog")
  const footer = dialog.locator('[data-slot="dialog-footer"]')
  await expect(dialog).toBeVisible()
  await expect(footer).toBeHidden()
  await expect(
    dialog.getByRole("button", { name: "Close", exact: true }),
  ).toBeVisible()
  await page.setViewportSize({ width: 480, height: 844 })
  await footer.getByRole("button", { name: "Close" }).click()
  await expect(dialog).toBeHidden()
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
  const all = dialog.getByRole("checkbox", { name: /全部当前/ })
  expect((await first.boundingBox())!.x).toEqual((await all.boundingBox())!.x)
  await expect(dialog).toHaveAttribute("data-side", "bottom")
  const header = dialog.locator('[data-slot="sheet-header"]')
  const insets = await header.evaluate((element) => {
    const style = getComputedStyle(element)
    return [style.paddingLeft, style.paddingRight]
  })
  expect(insets).toEqual(["24px", "24px"])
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

for (const [lang, width, height, remove, clear, grant] of [
  ["en", 568, 320, "Remove", "Clear selection", "Allow raw access"],
  ["ru", 640, 320, "Удалить", "Снять выбор", "Разрешить исходные данные"],
  ["de", 667, 350, "Entfernen", "Auswahl aufheben", "Rohdatenzugriff erlauben"],
] as const) {
  test(`short ${lang} sheet lets users review and clear all selections`, async ({
    page,
    extensionId,
  }) => {
    await page.setViewportSize({ width, height })
    await forceExtensionLanguage(page, lang)
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
    )
    await page.getByRole("button", { name: "Account for raw access" }).click()
    const dialog = page.getByRole("dialog")
    const all = dialog.getByRole("checkbox").first()
    const buttons = dialog.getByRole("button", { name: remove, exact: true })
    await all.click()
    await expect(buttons).toHaveCount(12)
    await dialog.getByRole("combobox").click({ trial: true })
    await buttons.last().click({ timeout: 3000 })
    await expect(buttons).toHaveCount(11)
    await dialog.getByRole("button", { name: clear }).click({ timeout: 3000 })
    await expect(buttons).toHaveCount(0)
    await expect(dialog.getByRole("button", { name: grant })).toBeDisabled()
  })
}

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

test("extra-large password guidance keeps the dialog input still", async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 620, height: 900 })
  await forceExtensionLanguage(page, "es-419")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  await page.getByRole("button", { name: "Change password" }).click()
  const input = page.getByRole("dialog").locator("input")
  await input.waitFor()
  await page.evaluate(() => {
    document.documentElement.dataset.themeTextSize = "extra-large"
    return document.fonts.ready
  })
  const initial = await input.boundingBox()
  for (const value of PASSWORD_STRENGTH_SAMPLES) {
    await input.fill(value)
    expect.soft(await input.boundingBox()).toEqual(initial)
  }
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

test("each handoff format copies the grant without horizontal overflow on a narrow screen", async ({
  page,
  extensionId,
}) => {
  await page.addInitScript(() => sessionStorage.setItem("fixtureHandoff", "1"))
  await page.setViewportSize({ width: 340, height: 800 })
  await forceExtensionLanguage(page, "zh-CN")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  await page.getByRole("button", { name: "交接命令" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  await dialog.evaluate(() => document.fonts.ready)
  for (const format of ["PowerShell", "Bash", "Agent JSON"]) {
    await dialog.getByRole("button", { name: format, exact: true }).click()
    const snippet = dialog.locator("pre")
    await expect(snippet).toContainText("580b894b-b01e-4ad7-9cba-1469f10cb28d")
    const grantId = "8d37f671-040b-4a42-8a90-871447a4454e"
    await expect(snippet).toContainText(
      format === "Agent JSON"
        ? `"grantId": "${grantId}"`
        : `--account-ref 3 --grant-id ${grantId}`,
    )
    await dialog.getByRole("button", { name: "复制命令", exact: true }).click()
    expect(
      await page.evaluate(() => sessionStorage.getItem("copiedCommand")),
    ).toEqual(await snippet.textContent())
    expect(
      await snippet.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBe(0)
  }
})

test("the entire grouped bridge password fits beside reveal and copy on narrow screens", async ({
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
  await expectGroupedPasswordToFit(dialog, dialog.locator("input"))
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

test("bridge guide keeps the main switch and registration controls stable on narrow screens", async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 340, height: 640 })
  await forceExtensionLanguage(page, "zh-CN")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  const panel = page.locator("#" + SETTINGS_ANCHORS.DEV_BRIDGE)
  // Radix hides the background from the accessibility tree while the guide is open.
  const toggle = panel.getByRole("switch", { includeHidden: true })
  await expect(toggle).toBeChecked()
  const open = panel.getByRole("button", { name: "使用指南" })
  await open.evaluate((element) =>
    element.scrollIntoView({ block: "center", behavior: "instant" }),
  )
  const before = await toggle.boundingBox()
  await open.click()
  const guide = page.getByRole("dialog")
  await expect(guide).toBeVisible()
  await expect(guide.getByRole("listitem").nth(1)).toContainText(
    "已连接本机桥接程序",
  )
  expect(await toggle.boundingBox()).toEqual(before)
  await expect(guide.getByRole("button", { name: /立即启用/ })).toHaveCount(0)
  const docs = guide.getByRole("link", { name: /在线文档/ })
  expect((await docs.boundingBox())!.width).toBeGreaterThan(
    (await guide.boundingBox())!.width * 0.85,
  )
  const copy = guide.getByRole("button", { name: "复制命令", exact: true })
  const command = guide.locator('code[aria-hidden="false"]:visible')
  await expect(command).toHaveText(
    `pnpm dev:bridge:register -- --browser chrome --extension-id ${extensionId}`,
  )
  const header = guide.getByRole("heading").first()
  const description = guide.locator('[data-slot="dialog-description"]')
  expect((await description.boundingBox())!.x).toEqual(
    (await header.boundingBox())!.x,
  )
  const rect = await command.boundingBox()
  await guide.getByRole("button", { name: "仅 Node.js" }).click()
  await expect(command).toHaveText(
    `node scripts/dev-bridge/register.mjs --browser chrome --extension-id ${extensionId}`,
  )
  expect(await command.boundingBox()).toEqual(rect)
  const copyPosition = await copy.boundingBox()
  await copy.click()
  await expect(guide.getByRole("status")).toContainText("复制失败")
  expect((await copy.boundingBox())!.x).toBe(copyPosition!.x)
  expect(
    await guide.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBe(0)
  await page.keyboard.press("Escape")
  await expect(guide).toHaveCount(0)
  await expect(open).toBeFocused()
  expect(await toggle.boundingBox()).toEqual(before)
})

test("bridge guide keeps copy controls aligned when a desktop copy fails", async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 1280, height: 940 })
  await forceExtensionLanguage(page, "zh-CN")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  const panel = page.locator("#" + SETTINGS_ANCHORS.DEV_BRIDGE)
  await panel.getByRole("button", { name: "使用指南" }).click()
  const guide = page.getByRole("dialog")
  await guide.locator("summary").click()
  const gap = await guide
    .locator("summary")
    .evaluate(
      (summary) =>
        summary.nextElementSibling!.getBoundingClientRect().top -
        summary.getBoundingClientRect().bottom,
    )
  expect(gap).toBeGreaterThanOrEqual(6)
  for (const [index, name] of [/^复制命令$/, /^Git · 复制命令$/].entries()) {
    const copy = guide.getByRole("button", { name })
    const before = await copy.boundingBox()
    await copy.click()
    await expect(
      guide.getByRole("status").filter({ hasText: "复制失败" }),
    ).toHaveCount(index + 1)
    expect((await copy.boundingBox())!.x).toBe(before!.x)
  }
})

test("desktop bridge actions fit their labels and share the switch right edge", async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 1280, height: 940 })
  await forceExtensionLanguage(page, "en")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=general#${MENU_ITEM_IDS.BASIC}`,
  )
  const panel = page.locator("#" + SETTINGS_ANCHORS.DEV_BRIDGE)
  const actions = panel.locator('[data-slot="card-item-control"] > button')
  await expect(actions).toHaveCount(5)
  const rects = await actions.evaluateAll((buttons) =>
    buttons.map((button) => {
      const { right, width } = button.getBoundingClientRect()
      return { right, width }
    }),
  )
  expect(new Set(rects.map(({ right }) => right)).size).toBe(1)
  expect(rects[1]!.width).not.toBe(rects[2]!.width)
  await actions.nth(1).click()
  const dialog = page.getByRole("dialog")
  const group = dialog.locator('[data-slot="input-group"]')
  const generate = group.getByRole("button", { name: "Generate", exact: true })
  await expect(generate.getByText("Generate")).toBeVisible()
  await expect(group.getByRole("button", { name: /Random/ })).toBeVisible()
})
