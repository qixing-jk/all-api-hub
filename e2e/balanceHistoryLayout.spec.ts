import type { Locator, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { CURRENCIES } from "~/constants/money"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { createBalanceHistoryPreview } from "~/features/BalanceHistory/data/createBalanceHistoryPreview"
import { BALANCE_ROLES } from "~/services/amounts/financialConstants"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  addDaysToDayKey,
  formatLocalDayKey,
  subtractDaysFromDayKey,
} from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { chartTooltip } from "~~/e2e/utils/chartTooltip"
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
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { comparisonPreview } from "~~/tests/test-utils/balanceHistoryComparison"

async function openHistory(
  page: Page,
  extensionId: string,
  {
    language = "en",
    large = false,
    series = 2,
    overlap = false,
    debt = false,
    nativeOnly = false,
    comparisonAccounts = 0,
    comparisonDays = 1,
  } = {},
) {
  installExtensionPageGuards(page)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page, language)
  await stubLlmMetadataIndex(page.context())
  const worker = await getServiceWorker(page.context())
  const { accounts, store } = comparisonAccounts
    ? comparisonPreview(comparisonAccounts, comparisonDays)
    : createBalanceHistoryPreview("mixed")
  if (nativeOnly) store.referenceSnapshotsByAccountId = {}
  if (debt) {
    for (const snapshot of store.financialSnapshotsByAccountId![
      accounts[0]!.id
    ]!) {
      snapshot.balance!.positions[0]!.role = BALANCE_ROLES.Debt
    }
  }
  if (overlap) {
    const id = accounts[0]!.id
    const archive = store.referenceSnapshotsByAccountId[id]!
    const lastArchived = Object.keys(archive).sort().at(-1)!
    const snapshot = archive[lastArchived]!
    for (let offset = 1; offset <= 3; offset++) {
      archive[addDaysToDayKey(lastArchived, offset)] = {
        ...snapshot,
        balanceUsd: 163 + offset,
        capturedAt: snapshot.capturedAt + offset * 86_400_000,
      }
    }
  }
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
  } else if (!large && !comparisonAccounts) {
    accounts[0]!.site_name = "Aster Gateway"
    accounts[3]!.site_name = "Dawn Gateway"
  }
  await seedStoredAccounts(worker, accounts)
  await seedUserPreferences(worker, {
    autoRefresh: false,
    currencyType: CURRENCIES.USD,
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

test("pairs duplicate accounts selected in reverse and toggles each source independently", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  await page.setViewportSize({ width: 900, height: 900 })
  await openHistory(page, extensionId, {
    language: "zh-CN",
    comparisonAccounts: 2,
  })
  const trend = page.getByRole("region", { name: "趋势", exact: true })
  const canvas = trend.locator("canvas")
  await expect(canvas).toBeVisible()
  await page.getByRole("button", { name: "筛选", exact: true }).click()
  const accounts = page
    .getByRole("dialog")
    .getByRole("button", { name: /Same · alice/ })
  await expect(accounts).toHaveCount(2)
  // Selected options move to the front of the list.
  await accounts.last().click()
  await accounts.last().click()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toBeHidden()
  const first = trend.getByRole("button", { name: /旧快照 · #1 Same/ })
  const tip = chartTooltip(trend, "146 USD")
  for (const hidden of [false, true]) {
    if (hidden) await first.click()
    await canvas.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await canvas.hover()
    await expect(tip).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: canvas,
      id: hidden ? "reverse-hidden" : "reverse",
      preserveHover: true,
    })
    await expect(tip).toContainText(/钱包 · #1 Same · alice\s*146 USD/)
    await expect(tip).toContainText(/旧快照 · #2 Same · alice\s*\$777\.00/)
    if (hidden) await expect(tip).not.toContainText("旧快照 · #1")
    else await expect(tip).toContainText(/旧快照 · #1 Same · alice\s*\$131\.00/)
  }
  await first.click()
  await expect(first).toHaveAttribute("aria-pressed", "true")
  // On wide screens the breakdown list renders the same duplicate pair.
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect(
    page.getByRole("region", { name: "账户分布" }).getByRole("listitem"),
  ).toHaveCount(2)
  await captureVisualViews({
    page,
    extensionDir,
    ready: canvas,
    id: "duplicate-wide",
  })
})

const narrowPlot = { width: 390, height: 570, block: "start" } as const
const widePlot = { width: 1440, height: 900, block: "center" } as const

for (const scenario of [
  { ...widePlot, path: "direct" },
  { ...narrowPlot, path: "direct" },
  { ...widePlot, path: "jitter" },
  { ...narrowPlot, path: "jitter" },
  { ...narrowPlot, path: "slow" },
  { ...narrowPlot, path: "edge", steps: 24 },
  { ...narrowPlot, path: "edge", steps: 27 },
  { ...narrowPlot, path: "paused-edge", steps: 24 },
] as const) {
  const { width, height, block, path } = scenario
  const edge = "steps" in scenario
  const route = edge ? `${path}-${scenario.steps}` : path
  test(`keeps the hovered day while entering and scrolling a multi-day tooltip from either end at ${width}px (${route})`, async ({
    page,
    extensionId,
    extensionDir,
  }) => {
    await page.setViewportSize({ width, height })
    await openHistory(page, extensionId, {
      language: "zh-CN",
      comparisonAccounts: 8,
      comparisonDays: 30,
    })
    const trend = page.getByRole("region", { name: "趋势", exact: true })
    const canvas = trend.locator("canvas")
    await canvas.evaluate(
      (el, align) => el.scrollIntoView({ block: align }),
      block,
    )
    const box = (await canvas.boundingBox())!
    const tooltip = chartTooltip(trend, "钱包 · Site 1")
    // Both axes have three-digit labels. Their width varies by platform, and
    // one day can be only seven pixels wide on the narrow plot.
    const axisInset = await canvas.evaluate((el) => {
      const measure = document.createElement("canvas").getContext("2d")!
      measure.font = `12px ${getComputedStyle(el).fontFamily}`
      return 16 + 8 + Math.ceil(measure.measureText("806").width)
    })
    const tick = (box.width - 2 * axisInset) / 30
    for (const [side, daysAgo, first, last] of [
      ["left", 28, "147 USD", "$139.00"],
      ["right", 1, "174 USD", "$166.00"],
    ] as const) {
      const day = subtractDaysFromDayKey(formatLocalDayKey(), daysAgo)
      // Second and penultimate ticks of the 30-day plot.
      const inset = axisInset + 1.5 * tick
      const startX = box.x + (side === "left" ? inset : box.width - inset)
      const wideJitter = width === widePlot.width && path === "jitter"
      const startY = box.y + box.height * (wideJitter ? 0.75 : 0.5)
      const x = edge ? Math.floor(startX) : startX
      const y = edge ? Math.floor(startY) : startY
      // Horizontal movement under the dock must still select adjacent days.
      const direction = side === "left" ? 1 : -1
      if (path === "paused-edge") {
        // Start toward the list, sweep one day inward, then pause to read.
        const fromX = x - direction * 7
        await page.mouse.move(fromX, y - 2)
        await expect(tooltip).toContainText(addDaysToDayKey(day, -direction))
        await page.mouse.move(fromX, y, { steps: 2 })
        await page.mouse.move(x, y, { steps: 4 })
        await page.waitForTimeout(2000)
      } else {
        await page.mouse.move(x + direction * tick, y)
        await expect(tooltip).toContainText(addDaysToDayKey(day, direction))
        await page.mouse.move(x, y)
      }
      await expect(tooltip).toContainText(day)
      await expect(tooltip.getByText(first, { exact: true })).toBeInViewport()
      const end = tooltip.getByText(last, { exact: true })
      await expect(end).not.toBeInViewport()
      const bounds = (await tooltip.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(0)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
      if (block === "center")
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(box.y)
      else expect(bounds.y).toBeGreaterThanOrEqual(box.y + box.height)
      const capture = (stage: string) =>
        captureVisualViews({
          page,
          extensionDir,
          ready: canvas,
          id: `multi-${width}-${route}-${side}-${stage}`,
          preserveHover: true,
        })
      await capture("start")
      const targetX = bounds.x + bounds.width / 2
      const targetY = bounds.y + bounds.height / 2
      const fraction = wideJitter ? 0.47 : 0.25
      // Keep the turn inside the next date column even when the tooltip is
      // narrower than on the development machine.
      const midX = wideJitter
        ? x + direction * tick * 0.75
        : x + (targetX - x) * fraction
      const midY = y + (targetY - y) * fraction
      if (edge) {
        // Rounding can make the first step as wide as it is tall, or wider.
        const edgeX = x + direction * 135
        const edgeY = y + 143
        expect(edgeX).toBeGreaterThan(bounds.x)
        expect(edgeX).toBeLessThan(bounds.x + bounds.width)
        expect(edgeY).toBeGreaterThan(bounds.y)
        expect(edgeY).toBeLessThan(bounds.y + bounds.height)
        await page.mouse.move(edgeX, edgeY, { steps: scenario.steps })
        expect(await tooltip.evaluate((el) => el.matches(":hover"))).toBe(true)
      } else if (path === "direct") {
        await page.mouse.move(targetX, targetY, { steps: 24 })
      } else {
        // Slow sampling produces equal or horizontal pixel steps even on a straight line.
        await page.mouse.move(midX, midY, { steps: path === "slow" ? 62 : 6 })
        if (path === "jitter") await page.mouse.move(midX + direction, midY)
        await expect.soft(tooltip).toContainText(day, { timeout: 500 })
        await page.mouse.move(targetX, targetY, { steps: 18 })
      }
      await capture("enter")
      await expect.soft(tooltip).toContainText(day, { timeout: 1000 })
      await expect
        .soft(tooltip.getByText(first, { exact: true }))
        .toBeInViewport({ timeout: 500 })
      await page.mouse.wheel(0, 600)
      await expect
        .soft(tooltip.getByText("旧快照 · Site 8", { exact: true }))
        .toBeInViewport({ timeout: 1500 })
      await capture("end")
      await expect.soft(end).toBeInViewport({ timeout: 1500 })
      // On an adjacent day the same dollar amount can belong to Site 7.
      await expect.soft(tooltip).toContainText(`旧快照 · Site 8${last}`, {
        timeout: 500,
      })
      await expect.soft(tooltip).toContainText(day, { timeout: 1000 })
      await page.mouse.move(0, 0)
      await expect(tooltip).toBeHidden()

      if (path === "jitter") {
        // Turn while still inside the path to the list, then leave mid-approach.
        for (const turn of ["horizontal", "shallow", "back", "leave"]) {
          await page.mouse.move(x, y)
          await expect(tooltip).toContainText(day)
          // Start the upward sweep lower so the final point stays inside the axes.
          const turnY = wideJitter && turn === "shallow" ? midY + 32 : midY
          await page.mouse.move(midX + direction, turnY, { steps: 6 })
          await expect(tooltip).toContainText(day)
          if (turn === "horizontal" || turn === "shallow") {
            // A deliberate sweep can still drift a pixel toward the dock every two pixels.
            const days = direction * 3
            const nextX = x + days * tick
            const distance = Math.abs(nextX - midX - direction)
            const drift = turn === "shallow" ? distance / 2 : 0
            await page.mouse.move(
              nextX,
              turnY + (wideJitter ? -drift : drift),
              {
                steps: Math.ceil(distance),
              },
            )
            await expect(tooltip, turn).toContainText(
              addDaysToDayKey(day, days),
              {
                timeout: 1000,
              },
            )
          } else if (turn === "back") {
            await page.mouse.move(
              midX + direction,
              midY + (wideJitter ? 8 : -8),
              { steps: 8 },
            )
            await expect(tooltip).toContainText(addDaysToDayKey(day, direction))
          }
          await page.mouse.move(0, 0)
          await expect(tooltip).toBeHidden()
        }
      }
    }
  })
}

test("can scroll a crowded tooltip with the wheel and dock it below a high plot", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  await page.setViewportSize({ width: 320, height: 900 })
  await openHistory(page, extensionId, {
    language: "zh-CN",
    comparisonAccounts: 8,
  })
  const trend = page.getByRole("region", { name: "趋势", exact: true })
  const canvas = trend.locator("canvas")
  await canvas.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await canvas.hover()
  const tooltip = chartTooltip(trend, "146 USD")
  await expect(tooltip).toBeVisible()
  const last = tooltip.getByText("$138.00", { exact: true })
  await expect(last).not.toBeInViewport()
  await canvas.hover({ position: { x: 100, y: 70 } })
  await tooltip.hover()
  await page.mouse.wheel(0, 300)
  await expect(last).toBeInViewport({ timeout: 2000 })
  await page.mouse.move(0, 0)
  await expect(tooltip).toBeHidden()
  await canvas.evaluate((el) => el.scrollIntoView({ block: "start" }))
  await canvas.hover()
  await expect(tooltip).toBeVisible()
  const plot = (await canvas.boundingBox())!
  expect((await tooltip.boundingBox())!.y).toBeGreaterThanOrEqual(
    plot.y + plot.height,
  )
  await expect(tooltip.getByText("146 USD", { exact: true })).toBeInViewport()
  await expect(last).toBeInViewport()
  await captureVisualViews({
    page,
    extensionDir,
    ready: canvas,
    id: "crowded-below",
    preserveHover: true,
  })
  await page.mouse.move(0, 0)
  await expect(tooltip).toBeHidden()
  await page.setViewportSize({ width: 320, height: 320 })
  await canvas.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await canvas.hover()
  await expect(tooltip).toBeVisible()
  const bounds = (await tooltip.boundingBox())!
  expect(bounds.y).toBeGreaterThanOrEqual(0)
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(320)
  await tooltip.hover()
  await page.mouse.wheel(0, 300)
  await expect(last).toBeInViewport()
  await captureVisualViews({
    page,
    extensionDir,
    ready: canvas,
    id: "crowded-short",
    preserveHover: true,
  })
})

test("keeps every reading reachable when neither side can fit the whole tooltip", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  await page.setViewportSize({ width: 320, height: 900 })
  const touch = await page.context().newCDPSession(page)
  await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true })
  await openHistory(page, extensionId, {
    language: "zh-CN",
    comparisonAccounts: 8,
  })
  const trend = page.getByRole("region", { name: "趋势", exact: true })
  const canvas = trend.locator("canvas")
  await expect(canvas).toBeVisible()
  await canvas.evaluate((el) => el.scrollIntoView({ block: "center" }))
  const box = (await canvas.boundingBox())!
  const xCenter = box.x + box.width / 2
  const yCenter = box.y + box.height / 2
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: xCenter, y: yCenter }],
  })
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  })

  const tooltip = chartTooltip(trend, "146 USD")
  await expect(tooltip).toBeVisible()
  const capture = (id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      ready: canvas,
      id,
      preserveHover: true,
    })
  await capture("crowded")
  const bounds = (await tooltip.boundingBox())!
  expect(bounds.y).toBeGreaterThanOrEqual(0)
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(900)
  expect(
    bounds.y + bounds.height <= box.y || bounds.y >= box.y + box.height,
  ).toBe(true)
  await expect(tooltip.getByText("146 USD", { exact: true })).toBeInViewport()
  const last = tooltip.getByText("$138.00", { exact: true })
  const x = bounds.x + bounds.width / 2
  const y = bounds.y + bounds.height - 12
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  })
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x, y: bounds.y + 12 }],
  })
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  })
  await expect(last).toBeInViewport()
  await capture("crowded-end")
  await touch.detach()
})

test("keeps debt separate from archived wallet comparisons", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openHistory(page, extensionId, { language: "zh-CN", debt: true })
  const trend = page.getByRole("region", { name: "趋势", exact: true })
  await expect(trend.getByRole("img")).toHaveAccessibleName(/欠款.*Aster/)
  await captureVisualViews({
    page,
    extensionDir,
    ready: trend.locator("canvas"),
    captureTarget: trend,
    id: "balance-debt",
  })
  await expect(trend.getByText(/钱包余额/)).toHaveCount(0)
})

for (const overlap of [false, true]) {
  test(`compares archived and wallet balances in one chart (overlap: ${overlap})`, async ({
    page,
    extensionId,
    extensionDir,
  }) => {
    // ZRender detects touch support at module load.
    const touch = await page.context().newCDPSession(page)
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true })
    await openHistory(page, extensionId, { language: "zh-CN", overlap })
    const trend = page.getByRole("region", { name: "趋势", exact: true })
    const canvas = trend.locator("canvas")
    const scenario = overlap ? "overlap" : "split"
    await captureVisualViews({
      page,
      extensionDir,
      id: `balance-${scenario}`,
      ready: canvas,
      captureTarget: trend,
      views: [
        { id: "desktop", width: 1440, height: 900, theme: "light" },
        { id: "mobile", width: 390, height: 900, theme: "light" },
        { id: "compact", width: 320, height: 900, theme: "dark" },
      ],
      assertView: async () => {
        await expect(canvas).toBeVisible()
        await expect
          .poll(() => trend.evaluate((el) => el.scrollWidth - el.clientWidth))
          .toBeLessThanOrEqual(1)
      },
    })
    await expect(trend.getByText(/左轴.*旧快照.*USD/)).toBeVisible()
    await expect(trend.getByText(/右轴.*钱包余额 CNY/)).toBeVisible()
    if (!overlap) {
      await page.setViewportSize({ width: 320, height: 900 })
      const series = trend.getByRole("button", {
        name: /旧快照 · Birch Gateway/,
      })
      await expect(series).toBeVisible()
      const legends = trend.getByRole("button", { name: /^(旧快照|钱包) · / })
      await expect(legends).toHaveCount(4)
      expect(
        await legends.evaluateAll((items) =>
          items.every(
            (el) =>
              el.scrollWidth <= el.clientWidth &&
              el.getBoundingClientRect().bottom <=
                el.parentElement!.getBoundingClientRect().bottom + 1,
          ),
        ),
      ).toBe(true)
      await series.click()
      await expect(series).toHaveAttribute("aria-pressed", "false")
      await canvas.hover()
      const tooltip = chartTooltip(trend, "Aster Gateway")
      await expect(tooltip).toBeVisible()
      await expect(tooltip).not.toContainText("Birch Gateway")
      await series.click()
      await expect(series).toHaveAttribute("aria-pressed", "true")
      await touch.detach()
      return
    }
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await expect
        .poll(async () => (await canvas.boundingBox())!.width)
        .toBeCloseTo((await trend.boundingBox())!.width, 0)
      await page.mouse.move(0, 0)
      await trend.evaluate((element) =>
        element.scrollIntoView({ block: "center" }),
      )
      const box = (await canvas.boundingBox())!
      // The middle overlap day is one quarter of the way across the 30-day plot.
      const x = box.x + 46 + (box.width - 92) / 4
      const y = box.y + box.height * 0.6
      if (width === 1440) await page.mouse.move(x, y)
      else {
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y }],
        })
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        })
      }
      const tooltip = chartTooltip(trend, "141 CNY")
      await expect(tooltip).toBeVisible({ timeout: 2000 })
      await expect(tooltip).toContainText("$165.00")
      await expect(tooltip).toContainText("钱包")
      await expect(tooltip).toContainText("旧快照")
      await captureVisualViews({
        page,
        extensionDir,
        ready: tooltip,
        captureTarget: trend,
        id: `balance-amounts-${width}`,
        preserveHover: true,
      })
      await expect(tooltip).toBeVisible({ timeout: 2000 })
      const bounds = (await tooltip.boundingBox())!
      if (width <= 390) {
        expect.soft(bounds.y + bounds.height).toBeLessThanOrEqual(box.y + 1)
      }
      expect(bounds.x).toBeGreaterThanOrEqual(box.x - 1)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(box.x + box.width + 1)
    }
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: false })
    await touch.detach()
    await page.setViewportSize({ width: 1440, height: 900 })
    await trend.getByRole("button", { name: /^趋势.*账面余额/ }).click()
    await page.getByRole("menuitemradio", { name: /^账面余额.*USD/ }).click()
    await expect(trend.getByText(/钱包余额 USD/)).toBeVisible()
    await expect
      .soft(trend.getByText(/同一刻度/))
      .toBeVisible({ timeout: 2000 })
    await captureVisualViews({
      page,
      extensionDir,
      ready: canvas,
      captureTarget: trend,
      id: "balance-usd",
    })
    await trend.getByRole("button", { name: "柱状", exact: true }).click()
    await expect(
      trend.getByRole("button", { name: "柱状", pressed: true }),
    ).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: canvas,
      captureTarget: trend,
      id: "balance-usd-bars",
    })
  })
}

test("shows both readings for one day and converts only the archived amount", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await openHistory(page, extensionId, { language: "zh-CN", overlap: true })
  await page.getByRole("button", { name: "筛选", exact: true }).click()
  const sheet = page.getByRole("dialog")
  await sheet.getByRole("button", { name: "人民币 (¥)" }).click()
  const start = sheet.getByLabel("开始时间")
  const end = sheet.getByLabel("结束时间")
  const date = subtractDaysFromDayKey(await end.inputValue(), 22)
  for (const input of [start, end]) {
    await input.fill(date)
    await input.press("Enter")
    await expect(input).toHaveValue(date)
  }
  await page.keyboard.press("Escape")
  const trend = page.getByRole("region", { name: "趋势", exact: true })
  await expect
    .soft(trend.getByText(/^旧快照.*按账户当前汇率/))
    .toBeVisible({ timeout: 2000 })
  await expect
    .soft(trend.getByRole("img"))
    .toHaveAccessibleName(
      /钱包.*Aster Gateway.*141 CNY.*Dawn Gateway.*-17 CNY.*旧快照.*Aster Gateway.*¥1188.00/,
      { timeout: 2000 },
    )
  const canvas = trend.locator("canvas")
  await captureVisualViews({
    page,
    extensionDir,
    ready: canvas,
    captureTarget: trend,
    id: "balance-one-day-rate",
  })
  await canvas.hover()
  const tooltip = chartTooltip(trend, "141 CNY")
  await expect(tooltip).toContainText("¥1188.00")
  await expect(tooltip).toContainText(date)
  const bounds = (await tooltip.boundingBox())!
  expect
    .soft(bounds.y + bounds.height)
    .toBeLessThanOrEqual((await canvas.boundingBox())!.y + 1)
  await captureVisualViews({
    page,
    extensionDir,
    ready: tooltip,
    captureTarget: trend,
    id: "balance-one-day",
    preserveHover: true,
  })
})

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
    await openHistory(page, extensionId, { series, large, nativeOnly: true })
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
