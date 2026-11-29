// Browser smoke checks and captures for the throwaway, synthetic-data preview.
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"
import { chromium } from "playwright"

import { createCdpRunDirectory } from "../../../scripts/cdp/run-directory.mjs"

const url = new URL("prototype.html", import.meta.url).href
const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width: 1600, height: 980 },
    deviceScaleFactor: 1.5,
  })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(url + "?variant=fork")
  const image = page.locator("#fork-shot")
  for (const shot of ["favorites", "catalog", "testing"]) {
    await page.locator(`[data-shot="${shot}"]`).click()
    await image.evaluate((element) => element.decode())
  }
  const out = await createCdpRunDirectory(
    "model-list-hub-enhancement",
    "prototype-preview",
  )
  await page.goto(url + "?variant=table")
  assert.equal(await page.locator("tbody tr").count(), 20)
  await page.screenshot({ path: path.join(out, "integrated-table.png") })
  await page.getByRole("textbox", { name: "搜索模型" }).fill("gpt-4o")
  assert.equal(await page.locator("tbody tr").count(), 10)
  await page.getByLabel("隐藏零余额").check()
  assert.equal(await page.locator("tbody tr").count(), 8)
  const firstBefore = await page.locator("tbody tr").first().innerText()
  await page.getByLabel("算费场景").selectOption("code")
  const firstAfter = await page.locator("tbody tr").first().innerText()
  assert.notEqual(firstBefore, firstAfter)
  await page
    .getByRole("checkbox", { name: "选择 云帆 API gpt-4o", exact: true })
    .check()
  await expect(
    page.getByRole("checkbox", { name: "选择 云帆 API gpt-4o", exact: true }),
  ).toBeFocused()
  await page.getByRole("button", { name: "导出所选 · 1", exact: true }).click()
  assert.equal(await page.getByRole("dialog").isVisible(), true)
  await page.screenshot({ path: path.join(out, "integrated-export.png") })
  await page.getByRole("button", { name: "关闭预览", exact: true }).click()
  await page
    .getByRole("button", { name: "建议：增强卡片", exact: true })
    .click()
  assert.equal(await page.locator(".offer-card").count(), 8)
  assert.equal(await page.getByLabel("算费场景").inputValue(), "code")
  await page.getByRole("button", { name: "☆ 只看收藏", exact: true }).click()
  assert.equal(await page.locator(".offer-card").count(), 4)
  await page.getByRole("textbox", { name: "搜索模型" }).fill("nothing-found")
  assert.equal(await page.locator(".offer-card").count(), 0)
  await page.getByRole("textbox", { name: "搜索模型" }).fill("")
  await page.getByRole("button", { name: "★ 只看收藏", exact: true }).click()
  await page.getByLabel("隐藏零余额").uncheck()
  await page.getByLabel("算费场景").selectOption("conversation")
  await page.screenshot({ path: path.join(out, "integrated-cards.png") })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: path.join(out, "integrated-mobile.png") })
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  )
  await page
    .getByRole("button", { name: "建议：紧凑表格", exact: true })
    .click()
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  )
  assert.equal(await page.locator("tbody tr").count(), 20)
  assert.deepEqual(errors, [])
  await fs.writeFile(
    path.join(out, "prototype-smoke.json"),
    JSON.stringify(
      {
        desktop: "1600x980",
        mobile: "390x844",
        rows: 20,
        errors,
        checks: [
          "all three pinned fork screenshots render",
          "search",
          "zero balance filter",
          "scenario changes ranking",
          "selection",
          "export preview",
          "layout preserves scenario and filters",
          "favorites filter",
          "empty state",
          "mobile width",
          "table horizontal scrolling",
        ],
      },
      null,
      2,
    ),
  )
  console.log(JSON.stringify({ status: "passed", errors, output: out }))
} finally {
  await browser.close()
}
