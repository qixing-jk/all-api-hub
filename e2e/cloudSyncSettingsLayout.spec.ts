import type { Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import {
  WEBDAV_AUTO_SYNC_TARGET_IDS,
  WEBDAV_TARGET_IDS,
} from "~/features/ImportExport/searchTargets"
import { USER_PREFERENCES_STORAGE_KEYS } from "~/services/core/storageKeys"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  getStoredUserPreferences,
} from "~~/e2e/utils/extensionState"
import {
  expectGroupedPasswordToFit,
  PASSWORD_STRENGTH_SAMPLES,
} from "~~/e2e/utils/groupedPasswordLayout"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 420, height: 900 },
  { width: 340, height: 900 },
]) {
  test(`saves cloud data scope from its configuration card at ${viewport.width}px`, async ({
    context,
    page,
    extensionId,
  }, testInfo) => {
    await page.setViewportSize(viewport)
    installExtensionPageGuards(page)
    await forceExtensionLanguage(page, "zh-CN")
    await stubLlmMetadataIndex(context)
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      language: "zh-CN",
      webdav: {
        url: "https://backup.example.invalid/backup.json",
        username: "demo",
        password: "demo-password",
        autoSync: false,
        syncData: {
          accounts: true,
          bookmarks: true,
          apiCredentialProfiles: true,
          preferences: true,
        },
      },
    })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=dataBackup#${MENU_ITEM_IDS.BASIC}`,
    )
    await waitForExtensionRoot(page)
    const configuration = page.getByRole("region", {
      name: "连接配置",
      exact: true,
    })
    const accounts = configuration.getByRole("checkbox", {
      name: "账号",
      exact: true,
    })
    await expect(accounts).toBeChecked()
    await accounts.uncheck()
    await expect
      .poll(async () => {
        const preferences = await getStoredUserPreferences(worker)
        return (preferences.webdav as { syncData?: { accounts?: boolean } })
          .syncData?.accounts
      })
      .toBe(false)
    const encryptionPassword = configuration.getByTitle("加密密码", {
      exact: true,
    })
    const encryption = configuration.locator(`#${WEBDAV_TARGET_IDS.encryption}`)
    const generate = encryption.getByRole("button", {
      name: "生成",
      exact: true,
    })
    await generate.scrollIntoViewIfNeeded()
    const scopePosition = () =>
      accounts.evaluate((element) => {
        const { left, top } = element.getBoundingClientRect()
        return [left + window.scrollX, top + window.scrollY]
      })
    if (viewport.width <= 420) {
      const instructions = encryption.getByText(/使用密码加密 WebDAV 备份/)
      expect(
        await instructions.evaluate((el) => el.clientWidth),
      ).toBeGreaterThanOrEqual(
        await encryptionPassword.evaluate((el) => el.clientWidth),
      )
    }
    const beforeGeneration = await scopePosition()
    await generate.click()
    await expect(encryption.getByText(/已生成并保存/)).toBeVisible()
    const message = (await encryption.getByRole("status").boundingBox())!
    const input = (await encryptionPassword.boundingBox())!
    expect(message.y - input.y - input.height).toBeLessThanOrEqual(12)
    const generated = await encryptionPassword.inputValue()
    expect(generated).toHaveLength(32)
    expect(await scopePosition()).toEqual(beforeGeneration)
    await generate.click()
    const confirm = page.getByRole("dialog", { name: "替换本机加密密码？" })
    await expect(confirm).toBeVisible()
    expect(await scopePosition()).toEqual(beforeGeneration)
    await confirm.getByRole("button", { name: "关闭", exact: true }).click()
    await expect(encryptionPassword).toHaveValue(generated)
    await encryptionPassword.fill("demo-backup-secret")
    await encryptionPassword.press("Tab")
    await expect
      .poll(
        async () =>
          (
            (await getStoredUserPreferences(worker)).webdav as {
              backupEncryptionPassword?: string
            }
          ).backupEncryptionPassword,
      )
      .toBe("demo-backup-secret")
    await expect
      .poll(async () => {
        const preferences = await getStoredUserPreferences(worker)
        return (preferences.webdav as { syncData?: { accounts?: boolean } })
          .syncData?.accounts
      })
      .toBe(false)
    await page.reload()
    await expect(accounts).not.toBeChecked()
    await expect(encryptionPassword).toHaveValue("demo-backup-secret")
    await expect(
      configuration.locator(`#${WEBDAV_TARGET_IDS.uploadBackup}`),
    ).toBeVisible()
    await expect(
      page.locator(`#${WEBDAV_AUTO_SYNC_TARGET_IDS.strategy}`),
    ).toBeVisible()
    await page.screenshot({
      fullPage: true,
      path: testInfo.outputPath("webdav.png"),
    })
    await configuration
      .getByRole("button", { name: "GitHub Secret Gist", exact: true })
      .click()
    await expect(encryptionPassword).toHaveValue("demo-backup-secret")
    await expect(
      configuration.getByText("始终加密", { exact: true }),
    ).toBeVisible()
    await expect(
      configuration.locator(`#${WEBDAV_TARGET_IDS.gistUpload}`),
    ).toBeVisible()
    await configuration
      .locator(`#${WEBDAV_TARGET_IDS.gistToken}`)
      .fill("demo-gist-token")
    await expect(
      configuration.locator(`#${WEBDAV_TARGET_IDS.gistId}`),
    ).toBeEmpty()
    await expect(
      configuration.locator(`#${WEBDAV_TARGET_IDS.uploadBackup}`),
    ).toBeEnabled()
    await expect(
      configuration.locator(`#${WEBDAV_TARGET_IDS.downloadImport}`),
    ).toBeDisabled()
    await expect(
      page.locator(`#${WEBDAV_AUTO_SYNC_TARGET_IDS.syncNow}`),
    ).toBeEnabled()
    await expect
      .poll(
        async () =>
          (
            (await getStoredUserPreferences(worker)).webdav as {
              provider?: string
            }
          ).provider,
      )
      .toBe("github_gist")
    await page.screenshot({
      fullPage: true,
      path: testInfo.outputPath("gist.png"),
    })
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true)
  })
}

for (const provider of ["WebDAV", "GitHub Secret Gist"]) {
  test(`the entire grouped backup password fits beside reveal and copy on narrow screens (${provider})`, async ({
    page,
    context,
    extensionId,
  }) => {
    await stubLlmMetadataIndex(context)
    await forceExtensionLanguage(page, "zh-CN")
    await page.setViewportSize({ width: 340, height: 900 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.IMPORT_EXPORT}`,
    )
    if (provider === "GitHub Secret Gist") {
      await page.getByRole("button", { name: provider, exact: true }).click()
      await expect(page.getByText("始终加密", { exact: true })).toBeVisible()
    }
    const encryption = page.locator(`#${WEBDAV_TARGET_IDS.encryption}`)
    await expectGroupedPasswordToFit(
      encryption,
      encryption.getByTitle("加密密码", { exact: true }),
    )
  })
}

for (const [language, title] of [
  ["en", "Encryption password"],
  ["de", "Verschlüsselungspasswort"],
] as const) {
  test(`password labels keep help close and the field still as strength changes (${language})`, async ({
    page,
    context,
    extensionId,
  }) => {
    await stubLlmMetadataIndex(context)
    await forceExtensionLanguage(page, language)
    await page.setViewportSize({ width: 375, height: 900 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.IMPORT_EXPORT}`,
    )
    await page.getByRole("button", { name: "GitHub Secret Gist" }).click()
    const panel = page.locator(`#${WEBDAV_TARGET_IDS.encryption}`)
    const password = panel.getByTitle(title, { exact: true })
    await password.waitFor()
    await page.evaluate(() => document.fonts.ready)
    const label = panel.locator("label").filter({ hasText: title })
    const geometry = () =>
      label.evaluate((el) => {
        const text = document
          .createTreeWalker(el, NodeFilter.SHOW_TEXT)
          .nextNode()!
        const range = document.createRange()
        range.selectNodeContents(text)
        const lines = Array.from(range.getClientRects())
        const help = el.querySelector("button")!.getBoundingClientRect()
        return { lines: lines.length, gap: help.left - lines.at(-1)!.right }
      })
    const initial = await geometry()
    expect.soft(initial.lines).toBe(1)
    expect.soft(initial.gap).toBeLessThanOrEqual(8)
    await page.evaluate(() => {
      document.documentElement.dataset.themeTextSize = "extra-large"
    })
    for (const width of [320, 340, 620]) {
      await page.setViewportSize({ width, height: 900 })
      await password.clear()
      const top = (await password.boundingBox())!.y
      const layout = await geometry()
      expect.soft(layout.lines).toBeLessThanOrEqual(2)
      expect.soft(layout.gap).toBeGreaterThanOrEqual(0)
      expect.soft(layout.gap).toBeLessThanOrEqual(8)
      for (const value of PASSWORD_STRENGTH_SAMPLES) {
        await password.fill(value)
        expect
          .soft(
            (await password.boundingBox())!.y,
            `${width}px, length ${value.length}`,
          )
          .toBe(top)
      }
    }
  })
}

test("long backup feedback keeps the scope still and all actions visible", async ({
  page,
  context,
  extensionId,
}) => {
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "de")
  await page.addInitScript((key) => {
    chrome.storage.local.set = new Proxy(chrome.storage.local.set, {
      apply(set, target, args) {
        if (sessionStorage.getItem("failReplacement") && key in args[0]) {
          if (typeof args.at(-1) === "function") throw new Error("denied")
          return Promise.reject(new Error("denied"))
        }
        return Reflect.apply(set, target, args)
      },
    })
  }, USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 340, height: 900 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.IMPORT_EXPORT}`,
  )
  const encryption = page.locator(`#${WEBDAV_TARGET_IDS.encryption}`)
  const generate = encryption.getByRole("button", {
    name: "Erzeugen",
    exact: true,
  })
  const password = encryption.locator("input[autocomplete=new-password]")
  await generate.waitFor()
  const height = () =>
    encryption.evaluate((el) => el.getBoundingClientRect().height)
  const empty = await height()
  await password.fill("demo")
  expect.soft(await height()).toEqual(empty)
  await password.clear()
  await generate.click()
  const enable = encryption.getByRole("button", {
    name: "Verschlüsselung aktivieren",
  })
  await expect(enable).toBeVisible()
  await encryption.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  )
  await expect.soft(enable).toBeInViewport({ ratio: 1, timeout: 1500 })
  expect.soft(await height()).toEqual(empty)
  const before = await syncDataOffset(page)
  await page.evaluate(() => sessionStorage.setItem("failReplacement", "1"))
  await generate.click()
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Neues Passwort erzeugen" })
    .click()
  const undo = encryption.getByRole("button", { name: /Vorheriges/ })
  const retry = encryption.getByRole("button", { name: /Erneut versuchen/ })
  await expect(retry).toBeVisible()
  const replacement = await password.inputValue()
  await expect(encryption.getByRole("switch")).not.toBeChecked()
  for (const action of [retry, undo, enable]) {
    await action.scrollIntoViewIfNeeded()
    await expect(action).toBeInViewport({ ratio: 1 })
  }
  expect.soft(await height()).toEqual(empty)
  expect.soft(await syncDataOffset(page)).toEqual(before)
  await page.evaluate(() => sessionStorage.removeItem("failReplacement"))
  await retry.click()
  await expect(encryption.getByText(/Lokal gespeichert/)).toBeVisible()
  await expect(password).toHaveValue(replacement)
  expect(await syncDataOffset(page)).toEqual(before)
  await expect(undo).toBeVisible()
  expect.soft(await height()).toEqual(empty)
  for (const width of [340, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await encryption.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    )
    await expect.soft(enable).toBeInViewport({ ratio: 1, timeout: 1500 })
    await expect.soft(undo).toBeInViewport({ ratio: 1, timeout: 1500 })
  }
})

test("direct copy denial for a weak backup password keeps sync data still", async ({
  page,
  context,
  extensionId,
}) => {
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 768, height: 900 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error("denied")
        },
      },
    })
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.IMPORT_EXPORT}`,
  )
  const encryption = page.locator(`#${WEBDAV_TARGET_IDS.encryption}`)
  const password = encryption.locator("input[autocomplete=new-password]")
  await password.fill("demo")
  const before = await syncDataOffset(page)
  await encryption
    .getByRole("button", { name: "Copy password", exact: true })
    .click()
  await expect(encryption.getByRole("alert")).toContainText("Copy failed")
  expect(await syncDataOffset(page)).toEqual(before)
})

/** Measure from the card top so scrolling to the action does not mask reflow. */
async function syncDataOffset(page: Page) {
  return page
    .locator(`#${WEBDAV_TARGET_IDS.syncDataAccounts}`)
    .evaluate(
      (accounts, id) =>
        accounts.getBoundingClientRect().top -
        document.getElementById(id)!.getBoundingClientRect().top,
      WEBDAV_TARGET_IDS.encryption,
    )
}
