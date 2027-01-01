import { writeFileSync } from "node:fs"

import { expect, test } from "../../e2e/fixtures/extensionTest"
import { seedPreview } from "./previewFixture"

const prod = process.env.S0_PROD === "1",
  n = Number(process.env.S0_N || 12),
  sites = Number(process.env.S0_SITES || 1),
  grouped = process.env.S0_GROUP === "1"
test.use({
  isolatedProfile: true,
  extensionDir: process.cwd() + "/.output/chrome-mv3" + (prod ? "" : "-test"),
})
test("manual keys to New API", async ({ context, extensionId, page }, info) => {
  const { gateway, tokens } = await seedPreview({ context, page, n, sites })
  const posted = new Set()
  const events = [],
    marks = {},
    channels = [],
    unexpected = [],
    browserErrors = []
  let phase = "setup"
  let previewDom = null
  let interactionEvidence = null
  const byRequest = new WeakMap()
  const cdp = await context.newCDPSession(page)
  await cdp.send("Performance.enable")
  const cpu = {}
  const measure = async (name) => {
    const { metrics } = await cdp.send("Performance.getMetrics")
    cpu[name] = Object.fromEntries(
      metrics
        .filter((m) =>
          [
            "TaskDuration",
            "ScriptDuration",
            "LayoutDuration",
            "Nodes",
          ].includes(m.name),
        )
        .map((m) => [m.name, m.value]),
    )
  }
  page.on("pageerror", (e) => browserErrors.push(e.name))
  const now = () => Math.round(performance.now())
  const mark = (name) => {
    marks[name] = now()
    console.log(name, marks[name], events.length)
  }
  context.on("request", (r) => {
    const u = new URL(r.url())
    if (!u.hostname.endsWith(".example.invalid")) return
    const e = [
      now(),
      phase,
      u.hostname,
      r.method(),
      u.pathname,
      Number(u.searchParams.get("p")),
      null,
    ]
    byRequest.set(r, e)
    events.push(e)
  })
  context.on("requestfinished", (r) => {
    const e = byRequest.get(r)
    if (e) e[6] = now()
  })
  await context.route(gateway + "/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      p = url.pathname
    const ok = (data) =>
      route.fulfill({ json: { success: true, message: "ok", data } })
    if (p === "/api/channel/search")
      return ok({ items: [], total: 0, type_counts: {} })
    if (p === "/api/channel/" && req.method() === "GET") {
      const size = Number(url.searchParams.get("page_size")),
        start = (Number(url.searchParams.get("p")) - 1) * size
      return ok({
        items: channels.slice(start, start + size),
        total: channels.length,
        type_counts: {},
      })
    }
    if (p === "/api/channel/" && req.method() === "POST") {
      const payload = req.postDataJSON(),
        { key, ...fields } = payload.channel
      const size = key.split("\n").length
      for (const part of key.split("\n")) posted.add(part.replace(/^sk-/, ""))
      if ((channels.length + 1) % 200 === 0)
        mark("post" + (channels.length + 1))
      channels.push({
        ...fields,
        id: channels.length + 1,
        priority: 0,
        weight: 0,
        status: 1,
        channel_info: {
          is_multi_key: size > 1,
          multi_key_size: size,
          multi_key_mode: "random",
        },
      })
      return ok(undefined)
    }
    if (/^\/api\/channel\/\d+$/.test(p))
      return ok(channels[Number(p.split("/").pop()) - 1])
    if (p === "/api/group") return ok(["default"])
    if (p === "/api/user/self/groups")
      return ok({ default: { ratio: 1, desc: "Default" } })
    unexpected.push(p)
    return route.fulfill({ status: 404, json: { success: false } })
  })
  const frames = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(1))),
        ),
    )
  const shot = (name) =>
    page.screenshot({ path: info.outputPath(name + ".png") })
  try {
    await page.goto(
      "chrome-extension://" + extensionId + "/options.html#keys?accountId=all",
    )
    await page
      .getByText("0/" + n + " eligible keys selected", { exact: true })
      .click()
    const open = page.getByRole("button", {
      name: "Batch import to New API (" + n + ")",
      exact: true,
    })
    await expect(open).toBeEnabled()
    const start = page.getByTestId(
      "key-management-managed-site-batch-export-start-button",
    )
    await measure("beforePreview")
    phase = "preview"
    mark("click")
    await open.click()
    if (process.env.S0_CAPTURE_LOADING === "1") {
      await expect(
        page.getByText("Preparing channel preview...", { exact: true }),
      ).toBeVisible()
      await shot("loading")
    }
    await expect(start).toBeEnabled({ timeout: 180000 })
    await frames()
    mark("preview")
    await measure("afterPreview")
    const dialog = page
      .getByRole("dialog")
      .filter({ hasText: "Batch import to self-hosted AI gateway" })
    await expect(dialog).toContainText("Preview: " + n + " ready")
    if (grouped) {
      await dialog
        .getByText("Create one new channel per key", { exact: true })
        .click()
      const groupedOption = page.getByText(
        "Combine same-site keys into one new channel",
        { exact: true },
      )
      await groupedOption.waitFor({ state: "visible", timeout: 10000 })
      await groupedOption.click()
      await expect(dialog).toContainText(
        sites + " new channels will be created",
      )
    }
    previewDom = await page.evaluate(() => ({
      nodes: document.querySelectorAll("*").length,
      previewRows: document.querySelectorAll(
        '[data-testid^="key-management-managed-site-batch-export-row-select-checkbox-"]',
      ).length,
      dialogText: document
        .querySelector('[role="dialog"]')
        ?.textContent?.slice(0, 600),
      activeTag: document.activeElement?.tagName ?? null,
      activeTestId: document.activeElement?.getAttribute("data-testid") ?? null,
      scrollTop: document.querySelector('[role="dialog"]')?.scrollTop ?? null,
      scrollAncestors: (() => {
        const row = document.querySelector(
          '[data-testid^="key-management-managed-site-batch-export-row-select-checkbox-"]',
        )
        const result = []
        let element = row?.parentElement
        while (element) {
          if (element.scrollHeight > element.clientHeight + 1) {
            result.push({
              tag: element.tagName,
              className: String(element.className),
              testId: element.getAttribute("data-testid"),
              clientHeight: element.clientHeight,
              scrollHeight: element.scrollHeight,
              scrollTop: element.scrollTop,
            })
          }
          element = element.parentElement
        }
        return result
      })(),
    }))
    await shot("preview")
    if (process.env.S0_EXERCISE === "1") {
      const rowSelector =
        '[data-testid^="key-management-managed-site-batch-export-row-select-checkbox-"]'
      const allRows = dialog.getByRole("checkbox").first()
      const visibleRows = page.locator(rowSelector)
      await allRows.uncheck()
      await expect(visibleRows.first()).not.toBeChecked()
      await visibleRows.first().check()
      await expect(visibleRows.first()).toBeChecked()
      await allRows.check()
      const scroller = page.getByTestId("virtuoso-scroller").last()
      await visibleRows.first().focus()
      const focusedBeforeScroll = await visibleRows
        .first()
        .evaluate((element) => document.activeElement === element)
      await scroller.evaluate((element) => {
        element.scrollTop = element.scrollHeight
      })
      await expect
        .poll(async () => visibleRows.last().getAttribute("aria-label"))
        .toContain("Synthetic 1781")
      const activeAtBottom = await page.evaluate(() => ({
        tag: document.activeElement?.tagName ?? null,
        testId: document.activeElement?.getAttribute("data-testid") ?? null,
      }))
      const bottomSnapshot = {
        mountedRows: await visibleRows.count(),
        lastVisibleLabel: await visibleRows.last().getAttribute("aria-label"),
        scrollTop: await scroller.evaluate((element) => element.scrollTop),
        scrollHeight: await scroller.evaluate(
          (element) => element.scrollHeight,
        ),
      }
      await shot("focus-at-bottom")
      await scroller.evaluate((element) => {
        element.scrollTop = 0
      })
      await expect.poll(async () => visibleRows.first().isVisible()).toBe(true)
      await expect
        .poll(() =>
          page.evaluate(() =>
            document.activeElement?.getAttribute("data-testid"),
          ),
        )
        .toBe(await visibleRows.first().getAttribute("data-testid"))
      await shot("focus-returned")
      interactionEvidence = {
        selectedAllCheckbox: await allRows.getAttribute("aria-checked"),
        ...bottomSnapshot,
        focusedBeforeScroll,
        activeElementAtBottom: activeAtBottom,
        activeElementAfterScrollBack: await page.evaluate(() => ({
          tag: document.activeElement?.tagName ?? null,
          testId: document.activeElement?.getAttribute("data-testid") ?? null,
          label: document.activeElement?.getAttribute("aria-label") ?? null,
        })),
      }
      const firstRow = page.locator("[data-preview-item-id]").first()
      const modelControl = firstRow.getByRole("combobox").first()
      await expect(modelControl).toBeVisible()
      await modelControl.focus()
      const modelControlLabel = await modelControl.getAttribute("aria-label")
      const modelFocusedBeforeScroll = await modelControl.evaluate(
        (element) => document.activeElement === element,
      )
      await scroller.evaluate((element) => {
        element.scrollTop = element.scrollHeight
      })
      await expect
        .poll(() =>
          page.evaluate(() =>
            document.activeElement?.getAttribute("data-testid"),
          ),
        )
        .toBe("virtuoso-scroller")
      const modelFocusAtBottom = await page.evaluate(() => ({
        tag: document.activeElement?.tagName ?? null,
        testId: document.activeElement?.getAttribute("data-testid") ?? null,
      }))
      await scroller.evaluate((element) => {
        element.scrollTop = 0
      })
      await expect
        .poll(() =>
          page.evaluate(() =>
            document.activeElement?.getAttribute("aria-label"),
          ),
        )
        .toBe(modelControlLabel)
      interactionEvidence.modelEditorFocus = {
        label: modelControlLabel,
        focusedBeforeScroll: modelFocusedBeforeScroll,
        activeElementAtBottom: modelFocusAtBottom,
        activeElementAfterScrollBack: await page.evaluate(() => ({
          tag: document.activeElement?.tagName ?? null,
          testId: document.activeElement?.getAttribute("data-testid") ?? null,
          label: document.activeElement?.getAttribute("aria-label") ?? null,
        })),
      }
    }
    if (process.env.S0_PREVIEW_ONLY === "1") return
    mark("start")
    await start.press("Enter", { timeout: 180000 })
    const confirm = page
      .getByRole("dialog", { name: "Import selected keys" })
      .getByRole("button", { name: "Start import" })
    await expect(confirm).toBeVisible()
    await frames()
    await measure("beforeExecute")
    mark("confirm")
    phase = "execute"
    await confirm.press("Enter", { timeout: 180000 })
    await expect(
      page.getByTestId("key-management-managed-site-batch-export-close-button"),
    ).toBeVisible({ timeout: 360000 })
    await frames()
    mark("result")
    await measure("afterExecute")
    phase = "after"
    await shot("result")
    await expect(dialog).toContainText(
      "Keys: " + n + " imported, 0 failed, 0 uncertain, 0 skipped.",
    )
    expect(channels).toHaveLength(grouped ? sites : n)
    expect(posted.size).toBe(n)
    expect(tokens.every((t) => posted.has(t.key.replace(/^sk-/, "")))).toBe(
      true,
    )
    expect(unexpected).toEqual([])
    expect(browserErrors).toEqual([])
  } finally {
    const counts = {}
    for (const [, step, h, m, p] of events) {
      const k = step + " " + m + " " + p.replace(/\d+/g, "#")
      counts[k] = (counts[k] || 0) + 1
    }
    const data = {
      prod,
      n,
      sites,
      grouped,
      version: context.browser()?.version(),
      marks,
      counts,
      cpu,
      channels: channels.length,
      posted: posted.size,
      unexpected,
      browserErrors,
      previewDom,
      interactionEvidence,
      requestOrigins: Object.fromEntries(
        Object.entries(
          events
            .filter(([, step]) => step === "preview")
            .reduce((counts, [, , host]) => {
              counts[host] = (counts[host] || 0) + 1
              return counts
            }, {}),
        ),
      ),
    }
    console.log(JSON.stringify(data))
    writeFileSync(
      info.outputPath("events.json"),
      JSON.stringify({ ...data, events }),
    )
    if (!marks.result) await shot("debug").catch(() => {})
  }
})
