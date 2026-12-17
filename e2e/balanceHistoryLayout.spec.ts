import type { Locator, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { createBalanceHistoryPreview } from "~/features/BalanceHistory/data/createBalanceHistoryPreview"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { subtractDaysFromDayKey } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"

async function openHistory(
  page: Page,
  extensionId: string,
  { language = "en", large = false, series = 2 } = {},
) {
  installExtensionPageGuards(page)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page, language)
  await stubLlmMetadataIndex(page.context())
  const worker = await getServiceWorker(page.context())
  const { accounts, store } = createBalanceHistoryPreview("mixed")
  if (series === 4) {
    // Project all four accounts onto the same ledger, retaining individual scopes and gaps.
    const history = store.financialSnapshotsByAccountId!
    const ledger = history[accounts[0]!.id]![0]!.balance!.positions[0]!
    for (const snapshots of Object.values(history)) {
      for (const { balance } of snapshots) {
        const { scope, amount } = balance!.positions[0]!
        balance!.positions[0] = { ...ledger, scope, amount }
      }
    }
  } else if (!large) {
    accounts[0]!.site_name = "Aster Gateway"
    accounts[3]!.site_name = "Dawn Gateway"
  }
  await seedStoredAccounts(worker, accounts)
  await seedUserPreferences(worker, {
    autoRefresh: false,
    appearance: { textSize: large ? "extra-large" : "default" },
  })
  await setPlasmoStorageValue(
    worker,
    STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE,
    store,
  )
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.BALANCE_HISTORY}`,
  )
}

async function lineCount(label: Locator) {
  return label.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getClientRects().length
  })
}

for (const { series, large } of [
  { series: 2, large: false },
  { series: 4, large: false },
  { series: 2, large: true },
]) {
  test(`keeps ${series} account legends clear of chart notes at ${large ? "large" : "default"} text size`, async ({
    page,
    extensionId,
  }) => {
    await page.setViewportSize({ width: 340, height: 960 })
    await openHistory(page, extensionId, { series, large })
    const trend = page.getByRole("region", { name: "Trend", exact: true })
    await expect(trend.getByRole("img")).toHaveAccessibleName(
      series === 4
        ? /Birch Gateway.*Cedar Tokens/
        : large
          ? /Dawn API/
          : /Dawn Gateway/,
    )
    const note = trend.getByText("Gaps = no value", { exact: true })
    for (const width of [340, 390, 1536, 1280, 340]) {
      await page.setViewportSize({ width, height: 960 })
      await expect(note).toBeVisible()
      // Scroll arrows and names are painted on canvas. DOM overflow misses collisions.
      await expect
        .poll(
          () =>
            note.evaluate((el) => {
              const canvas = el.closest("section")!.querySelector("canvas")!
              const bounds = canvas.getBoundingClientRect()
              if (
                Math.abs(bounds.width - el.closest("section")!.clientWidth) > 1
              )
                return false
              const scale = canvas.width / bounds.width
              const pixels = canvas
                .getContext("2d")!
                .getImageData(0, 0, canvas.width, Math.round(24 * scale)).data
              let right = -1
              for (let i = 3; i < pixels.length; i += 4) {
                if (pixels[i])
                  right = Math.max(right, Math.floor(i / 4) % canvas.width)
              }
              const notes = el.parentElement!.getBoundingClientRect()
              return (
                right > 0 &&
                (notes.bottom <= bounds.top ||
                  notes.top >= bounds.top + 24 ||
                  bounds.left + right / scale < notes.left)
              )
            }),
          { timeout: 2500, message: `painted legend at ${width}px` },
        )
        .toBe(true)
    }
  })
}

for (const [language, title] of [
  ["de", "Kontoaufschlüsselung"],
  ["ja", "アカウント内訳"],
  ["zh-CN", "账户分布"],
  ["en", "Account breakdown"],
] as const) {
  test(`keeps ${language} chart headings readable`, async ({
    page,
    extensionId,
  }) => {
    await page.setViewportSize({ width: 1280, height: 960 })
    await openHistory(page, extensionId, { language, large: language === "en" })
    const heading = page.getByRole("heading", { name: title, exact: true })
    await expect(heading).toBeVisible()
    const sizes = await heading.evaluate((el) =>
      Array.from(
        el.closest("[data-slot=card]")!.querySelectorAll("section h3"),
        (h) => getComputedStyle(h).fontSize,
      ),
    )
    expect.soft(sizes).toEqual([sizes[0], sizes[0]])
    expect
      .soft(await lineCount(heading))
      .toBeLessThanOrEqual(language === "en" ? 2 : 1)
    await page.setViewportSize({ width: 340, height: 960 })
    const tab = page.getByRole("tab", { name: title })
    await tab.click()
    expect.soft(await lineCount(tab)).toBe(1)
  })
}

test("keeps large reference dates and validation readable across chart layouts", async ({
  page,
  extensionId,
}) => {
  await openHistory(page, extensionId, { large: true })
  const panel = page.getByRole("region", {
    name: "Account breakdown",
    exact: true,
  })
  const input = panel.getByRole("textbox", { name: "Reference" })
  for (const width of [1280, 340, 320]) {
    await page.setViewportSize({ width, height: 960 })
    if (width < 1200)
      await page.getByRole("tab", { name: "Account breakdown" }).click()
    const today = await input.inputValue()
    expect
      .soft(await input.evaluate((el) => el.scrollWidth <= el.clientWidth))
      .toBe(true)
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    )
    const switcher = panel.getByRole("group", { name: "Chart type" })
    const field = (await input.boundingBox())!
    expect(field.x + field.width).toBeLessThan(
      (await switcher.boundingBox())!.x,
    )
    const coverage = panel.getByText(/accounts with data/)
    const offset = async () =>
      (await coverage.boundingBox())!.y - (await input.boundingBox())!.y
    const before = await offset()
    for (const value of ["abc", "2020-01-01"]) {
      await input.fill(value)
      await input.press("Enter")
      await expect(input).toHaveAttribute("aria-invalid", "true")
      const feedback = panel.locator("p[aria-live=polite]")
      await expect(feedback).toBeVisible()
      expect.soft((await feedback.boundingBox())!.width).toBeGreaterThan(200)
      if (width >= 1200) expect.soft(await offset()).toBeCloseTo(before)
    }
    await input.fill(subtractDaysFromDayKey(today, 1))
    await input.press("Enter")
    await expect(input).toHaveAttribute("aria-invalid", "false")
    await input.fill(today)
    await input.press("Enter")
    await expect(panel.getByText("-12 CNY", { exact: true })).toBeVisible()
  }
})
