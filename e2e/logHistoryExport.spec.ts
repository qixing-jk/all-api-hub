import { readFile } from "node:fs/promises"

import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  forceExtensionLanguage,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test("shows loading, read failure and empty log history with disabled exports", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedUserPreferences(await getServiceWorker(context), {
    logging: { consoleEnabled: false, level: "info" },
    themeMode: "system",
  })
  await page.goto(
    `chrome-extension://${extensionId}/options.html?tab=general&anchor=${SETTINGS_ANCHORS.LOGGING_HISTORY}#basic`,
  )
  await expect(
    page.getByRole("button", { name: "View logs", exact: true }),
  ).toBeVisible()
  // Hold only the log-history read. Other settings keep their native locks.
  await page.evaluate(
    async ({ historyKey, lockName }) => {
      await chrome.storage.local.set({
        [historyKey]: JSON.stringify({ version: 1, entries: [] }),
      })
      const request = navigator.locks.request.bind(navigator.locks)
      let readFails = false
      const fixtureWindow = window as Window & {
        failLogHistoryRead?: () => void
        restoreLogHistoryRead?: () => void
      }
      fixtureWindow.restoreLogHistoryRead = () => {
        Object.defineProperty(navigator.locks, "request", { value: request })
        delete fixtureWindow.failLogHistoryRead
        delete fixtureWindow.restoreLogHistoryRead
      }
      Object.defineProperty(navigator.locks, "request", {
        configurable: true,
        value: <T>(
          name: string,
          options: LockOptions,
          callback: LockGrantedCallback<T>,
        ) => {
          if (name !== lockName) return request(name, options, callback)
          if (readFails)
            return Promise.reject(new Error("Log history read unavailable"))
          return new Promise((_, reject) => {
            fixtureWindow.failLogHistoryRead = () => {
              readFails = true
              reject(new Error("Log history read unavailable"))
            }
          })
        },
      })
    },
    {
      historyKey: STORAGE_KEYS.LOG_HISTORY,
      lockName: STORAGE_LOCKS.LOG_HISTORY,
    },
  )
  await page.getByRole("button", { name: "View logs", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Recent logs" })
  const exportButton = dialog.getByRole("button", {
    name: "Export filtered logs",
  })
  const copyButton = dialog.getByRole("button", { name: "Copy filtered logs" })
  await expect(dialog.getByRole("status", { name: "Loading" })).toBeVisible()
  await expect(exportButton).toBeDisabled()
  await expect(copyButton).toBeDisabled()
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-loading-390",
  })

  await page.evaluate(() => {
    const fixtureWindow = window as Window & { failLogHistoryRead?: () => void }
    fixtureWindow.failLogHistoryRead!()
  })
  await expect(dialog.getByRole("alert")).toHaveText(
    "Failed to read logs. Previously displayed entries are retained. Please retry.",
  )
  await expect(exportButton).toBeDisabled()
  await expect(copyButton).toBeDisabled()
  await expect(dialog.getByRole("button", { name: "Refresh" })).toBeEnabled()
  await expect(
    dialog.getByText(
      "No matching logs. Enable logging, reproduce the issue, then return here.",
    ),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-read-failure-390",
  })

  await page.evaluate(() => {
    const fixtureWindow = window as Window & {
      restoreLogHistoryRead?: () => void
    }
    fixtureWindow.restoreLogHistoryRead!()
  })
  await dialog.getByRole("button", { name: "Refresh" }).click()
  await expect(dialog.getByRole("alert")).toHaveCount(0)
  await expect(
    dialog.getByText(
      "No matching logs. Enable logging, reproduce the issue, then return here.",
    ),
  ).toBeVisible()
  await expect(exportButton).toBeDisabled()
  await expect(copyButton).toBeDisabled()
  await expect(dialog.getByText("Showing 0 / 0")).toBeVisible()
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-empty-390",
  })
})

test("exports complete filtered log history as real JSON and CSV downloads", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const runId = new Date().toISOString().replaceAll(/[-:.TZ]/g, "")
  await page.setViewportSize({ width: 1280, height: 960 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedUserPreferences(await getServiceWorker(context), {
    logging: { consoleEnabled: true, level: "info" },
    themeMode: "system",
  })
  await page.goto(
    `chrome-extension://${extensionId}/options.html?tab=general&anchor=${SETTINGS_ANCHORS.LOGGING_HISTORY}#basic`,
  )

  const marker = `export-case-${runId}`
  const responses = await page.evaluate(
    async ({ action, marker }) => {
      const results = []
      for (let index = 0; index < 120; index++) {
        const message =
          index === 0
            ? `${marker}-match-0, localized 中文\nnext line with "quotes"`
            : index === 1
              ? `${marker}-match-1 =HYPERLINK("https://example.test")`
              : `${marker}-match-${index}`
        results.push(
          await chrome.runtime.sendMessage({
            action,
            logEntry: {
              id: `${marker}-${index}`,
              timestamp: Date.now() - index,
              level: "error",
              context: "Background",
              scope:
                index === 1
                  ? '=HYPERLINK("https://example.test")'
                  : "LogHistoryExportAcceptance",
              message,
              details: '{"quote":"say \\"hello\\""}',
            },
          }),
        )
      }
      return results
    },
    { action: "cloudflareGuardLog", marker },
  )
  expect(responses).toHaveLength(120)
  expect(responses.every((response) => response.success)).toBe(true)

  await page.getByRole("button", { name: "View logs", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Recent logs" })
  await expect(
    dialog
      .getByRole("textbox", { name: "Search message, scope or request ID" })
      .locator("xpath=..")
      .locator("svg.lucide-search"),
  ).toBeVisible()
  await expect(
    dialog
      .getByRole("combobox", { name: "Time range" })
      .locator("svg.lucide-calendar-days"),
  ).toBeVisible()
  await expect(
    dialog
      .getByRole("combobox", { name: "Log level" })
      .locator("svg.lucide-list-filter"),
  ).toBeVisible()
  await expect(
    dialog
      .getByRole("combobox", { name: "Source" })
      .locator("svg.lucide-layers"),
  ).toBeVisible()
  await expect(
    dialog.getByText(`${marker}-match-119`, { exact: true }),
  ).toBeVisible()
  await expect(
    dialog.getByText(`${marker}-match-0, localized 中文`, { exact: false }),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-desktop-live-toolbar",
  })
  await dialog.getByRole("button", { name: "Pause updates" }).click()
  await expect(
    dialog.getByRole("button", { name: "Resume live updates" }),
  ).toBeVisible()
  const showingText = await dialog.getByText(/Showing \d+ \/ \d+/).textContent()
  const retainedCount = Number(showingText?.match(/\/\s*(\d+)/)?.[1])
  expect(retainedCount).toBeGreaterThanOrEqual(120)
  await dialog
    .getByRole("textbox", { name: "Search message, scope or request ID" })
    .fill(`${marker}-match`)
  await dialog.getByRole("combobox", { name: "Log level" }).click()
  await page.getByRole("option", { name: "Error" }).click()
  await dialog.getByRole("combobox", { name: "Source" }).click()
  await page.getByRole("option", { name: "Background" }).click()
  await expect(
    dialog.getByText(`${marker}-match-119`, { exact: true }),
  ).toBeVisible()
  const exportButton = dialog.getByRole("button", {
    name: "Export filtered logs",
  })
  await expect(exportButton).toBeEnabled()
  const refreshButton = dialog.getByRole("button", { name: "Refresh" })
  const clearButton = dialog.getByRole("button", { name: "Clear" })
  const pauseButton = dialog.getByRole("button", {
    name: "Resume live updates",
  })
  const copyButton = dialog.getByRole("button", { name: "Copy filtered logs" })
  const searchInput = dialog.getByRole("textbox", {
    name: "Search message, scope or request ID",
  })
  const assertToolbarLayout = async (narrow: boolean) => {
    const boxes = await Promise.all([
      searchInput.boundingBox(),
      refreshButton.boundingBox(),
      clearButton.boundingBox(),
      pauseButton.boundingBox(),
      dialog.getByRole("combobox", { name: "Time range" }).boundingBox(),
      dialog.getByRole("combobox", { name: "Log level" }).boundingBox(),
      dialog.getByRole("combobox", { name: "Source" }).boundingBox(),
    ])
    const [search, refresh, clear, pause, period, level, source] = boxes
    if (
      !search ||
      !refresh ||
      !clear ||
      !pause ||
      !period ||
      !level ||
      !source
    ) {
      throw new Error("A log toolbar control has no rendered bounds")
    }
    const centers = [search, refresh, clear, pause].map(
      (box) => box.y + box.height / 2,
    )
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(2)
    expect(search.width).toBeGreaterThan(100)
    expect(search.x + search.width).toBeLessThanOrEqual(refresh.x)
    expect(period.y).toBeGreaterThanOrEqual(search.y + search.height)
    expect(Math.abs(level.y - source.y)).toBeLessThanOrEqual(2)
    if (narrow) {
      expect(level.y).toBeGreaterThanOrEqual(period.y + period.height)
    } else {
      expect(Math.abs(period.y - level.y)).toBeLessThanOrEqual(2)
    }
    expect(
      await exportButton
        .locator("svg.lucide-chevron-down")
        .evaluate(
          (element) => getComputedStyle(element.parentElement!).borderLeftWidth,
        ),
    ).toBe("1px")
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true)
  }
  await assertToolbarLayout(false)
  const showingCount = dialog.getByText(/Showing \d+ \/ \d+/)
  const [
    refreshBox,
    clearBox,
    pauseBox,
    copyBox,
    exportBox,
    countBox,
    dialogBox,
  ] = await Promise.all([
    refreshButton.boundingBox(),
    clearButton.boundingBox(),
    pauseButton.boundingBox(),
    copyButton.boundingBox(),
    exportButton.boundingBox(),
    showingCount.boundingBox(),
    dialog.boundingBox(),
  ])
  expect(refreshBox).not.toBeNull()
  expect(clearBox).not.toBeNull()
  expect(pauseBox).not.toBeNull()
  expect(copyBox).not.toBeNull()
  expect(exportBox).not.toBeNull()
  expect(countBox).not.toBeNull()
  expect(dialogBox).not.toBeNull()
  const actionCenters = [refreshBox, clearBox, pauseBox].map(
    (box) => box!.y + box!.height / 2,
  )
  expect(
    Math.max(...actionCenters) - Math.min(...actionCenters),
  ).toBeLessThanOrEqual(2)
  expect(copyBox!.y).toBeGreaterThan(pauseBox!.y)
  expect(
    Math.abs(
      copyBox!.y + copyBox!.height / 2 - (countBox!.y + countBox!.height / 2),
    ),
  ).toBeLessThanOrEqual(2)
  expect(
    Math.abs(
      exportBox!.x + exportBox!.width - (dialogBox!.x + dialogBox!.width - 16),
    ),
  ).toBeLessThanOrEqual(2)
  await expect
    .poll(() =>
      dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true)
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-desktop-closed",
  })
  // The chevron segment opens the same format menu as the labelled segment.
  await exportButton.click({
    position: { x: exportBox!.width - 8, y: exportBox!.height / 2 },
  })
  await expect(page.getByRole("menuitem", { name: /JSON file/ })).toBeVisible()
  await expect(page.getByText("Current filters")).toBeVisible()
  await expect(
    page.getByText(
      "Includes every matching log, including entries outside the visible list. JSON also includes the export time and filter details.",
    ),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-desktop-menu",
  })
  await page.emulateMedia({ colorScheme: "dark" })
  await expect(page.locator("html")).toHaveClass(/dark/)
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-desktop-dark-menu",
  })
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toBeHidden()
  await expect(exportButton).toBeFocused()
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-desktop-dark-closed",
  })
  await page.emulateMedia({ colorScheme: "light" })
  await expect(page.locator("html")).not.toHaveClass(/dark/)
  await exportButton.press("ArrowDown")
  await expect(page.getByRole("menuitem", { name: /JSON file/ })).toBeFocused()
  const jsonDownloadPromise = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: "JSON file" }).click()
  const jsonDownload = await jsonDownloadPromise
  expect(jsonDownload.suggestedFilename()).toMatch(
    /^all-api-hub-logs-\d{4}-\d{2}-\d{2}\.json$/,
  )
  const jsonPath = await jsonDownload.path()
  if (!jsonPath) throw new Error("JSON download did not produce a local file")
  const json = JSON.parse(await readFile(jsonPath, "utf8"))
  expect(json).toMatchObject({
    type: "all-api-hub-log-export",
    version: 1,
    scope: "filtered",
    filters: {
      search: `${marker}-match`,
      level: "error",
      context: "Background",
      period: "all",
    },
    counts: { exported: 120, retained: retainedCount },
  })
  expect(json.entries).toHaveLength(120)
  expect(
    json.entries.some((entry: { message: string }) =>
      entry.message.includes("match-119"),
    ),
  ).toBe(true)
  expect(
    json.entries.some((entry: { message: string }) =>
      entry.message.includes('localized 中文\nnext line with "quotes"'),
    ),
  ).toBe(true)
  expect(
    json.entries.some((entry: { message: string }) =>
      entry.message.includes("match-0, localized 中文"),
    ),
  ).toBe(true)

  await page.setViewportSize({ width: 390, height: 844 })
  await assertToolbarLayout(true)
  await page.mouse.move(0, 0)
  await expect(
    page.getByText("Started JSON file download for 120 logs"),
  ).toBeHidden()
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-mobile-closed",
  })
  await exportButton.click()
  await expect(page.getByRole("menuitem", { name: /CSV file/ })).toBeVisible()
  const copyBoxWithExportOpen = await page
    .locator("button")
    .filter({ hasText: "Copy filtered logs" })
    .boundingBox()
  const exportMenuBox = await page.getByRole("menu").boundingBox()
  expect(copyBoxWithExportOpen).not.toBeNull()
  expect(exportMenuBox).not.toBeNull()
  expect(
    copyBoxWithExportOpen!.x + copyBoxWithExportOpen!.width <=
      exportMenuBox!.x ||
      exportMenuBox!.x + exportMenuBox!.width <= copyBoxWithExportOpen!.x ||
      copyBoxWithExportOpen!.y + copyBoxWithExportOpen!.height <=
        exportMenuBox!.y ||
      exportMenuBox!.y + exportMenuBox!.height <= copyBoxWithExportOpen!.y,
  ).toBe(true)
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-mobile-menu",
  })
  await page.emulateMedia({ colorScheme: "dark" })
  await expect(page.locator("html")).toHaveClass(/dark/)
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-mobile-dark-menu",
  })
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toBeHidden()
  await expect(exportButton).toBeFocused()
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-mobile-dark-closed",
  })
  await page.emulateMedia({ colorScheme: "light" })
  await expect(page.locator("html")).not.toHaveClass(/dark/)
  await exportButton.press("ArrowDown")
  const csvDownloadPromise = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: "CSV file" }).click()
  const csvDownload = await csvDownloadPromise
  expect(csvDownload.suggestedFilename()).toMatch(
    /^all-api-hub-logs-\d{4}-\d{2}-\d{2}\.csv$/,
  )
  const csvPath = await csvDownload.path()
  if (!csvPath) throw new Error("CSV download did not produce a local file")
  const csv = await readFile(csvPath, "utf8")
  expect(csv).toMatch(
    /^\uFEFFtimestamp,id,level,context,scope,message,details\n/,
  )
  expect(csv.match(new RegExp(`${marker}-match-\\d+`, "g"))).toHaveLength(120)
  expect(csv).toContain(`,"${marker}-0","error","Background"`)
  expect(csv).toContain(
    `"${marker}-match-0, localized 中文\nnext line with ""quotes"""`,
  )
  expect(csv).toContain(`"'=HYPERLINK(""https://example.test/"")"`)
  await expect(
    page.getByText("Started CSV file download for 120 logs"),
  ).toBeHidden()
  await page.evaluate(() => {
    const pageWindow = window as Window & {
      logHistoryCreateObjectUrl?: typeof URL.createObjectURL
    }
    pageWindow.logHistoryCreateObjectUrl = URL.createObjectURL
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: () => {
        throw new Error("download blocked")
      },
    })
  })
  await exportButton.click()
  await page.getByRole("menuitem", { name: /JSON file/ }).click()
  const retry = page.getByRole("button", { name: "Retry download" })
  await expect(retry).toBeVisible()
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-mobile-download-failure",
  })
  await page.evaluate(() => {
    const pageWindow = window as Window & {
      logHistoryCreateObjectUrl?: typeof URL.createObjectURL
    }
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: pageWindow.logHistoryCreateObjectUrl,
    })
    delete pageWindow.logHistoryCreateObjectUrl
  })
  const retryDownloadPromise = page.waitForEvent("download")
  await retry.click()
  const retrySuccess = page
    .getByRole("status", { includeHidden: true })
    .filter({
      hasText: "Started JSON file download for 120 logs",
    })
  await expect(retrySuccess).toBeVisible()
  // Include the complete toast card, including its padding and close control.
  const successCard = retrySuccess.locator("..")
  const [successBounds, copyBounds] = await Promise.all([
    successCard.boundingBox(),
    copyButton.boundingBox(),
  ])
  await captureVisualViews({
    page,
    ready: dialog,
    extensionDir,
    id: "recent-logs-export-mobile-retry-success",
  })
  expect(successBounds).not.toBeNull()
  expect(copyBounds).not.toBeNull()
  expect(
    successBounds!.x + successBounds!.width <= copyBounds!.x ||
      copyBounds!.x + copyBounds!.width <= successBounds!.x ||
      successBounds!.y + successBounds!.height <= copyBounds!.y ||
      copyBounds!.y + copyBounds!.height <= successBounds!.y,
  ).toBe(true)
  const retryDownload = await retryDownloadPromise
  const retryPath = await retryDownload.path()
  if (!retryPath) throw new Error("Retry download did not produce a local file")
  expect(JSON.parse(await readFile(retryPath, "utf8")).entries).toHaveLength(
    120,
  )

  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true)

  await forceExtensionLanguage(page, "zh-CN")
  await page.reload()
  await page.getByRole("button", { name: "查看日志", exact: true }).click()
  const localizedDialog = page.getByRole("dialog", { name: "最近日志" })
  const localizedExportButton = localizedDialog.getByRole("button", {
    name: "导出筛选结果",
  })
  await expect(localizedExportButton).toBeEnabled()
  await localizedExportButton.click()
  await expect(page.getByRole("menuitem", { name: /JSON 文件/ })).toBeVisible()
  await captureVisualViews({
    page,
    ready: localizedDialog,
    extensionDir,
    id: "recent-logs-export-mobile-zh-cn-menu",
  })
})
