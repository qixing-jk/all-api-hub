import { writeFileSync } from "node:fs"

import { expect as baseExpect, test } from "../../e2e/fixtures/extensionTest"
import { KEY_MANAGEMENT_TEST_IDS as ids } from "../../src/features/KeyManagement/testIds"
import { seedPreview } from "./previewFixture"

const expect = baseExpect.configure({
  timeout: Number(process.env.S0_N) > 24 ? 180000 : 8000,
})
const count = Number(process.env.S0_N || 24)
const next = "https://second.example.invalid"
test.use({
  isolatedProfile: true,
  extensionDir: process.cwd() + "/.output/chrome-mv3-test",
  actionTimeout: 8000,
})
test.setTimeout(90000)

// Keep the same inputs across orders. A release only permits a response.
// Assertions use Chromium's own requestfinished/requestfailed events.
function scenario(title, run) {
  test(title, async ({ page, context, extensionId }, info) => {
    await exercise({ page, context, extensionId }, info, run)
  })
}

async function exercise({ page, context, extensionId }, info, scenario) {
  const { gateway, tokens, accounts } = await seedPreview({
    context,
    page,
    n: count,
    sites: 1,
    preferences: {
      doneHub: { baseUrl: next, userId: "9", adminToken: "synthetic-second" },
    },
  })
  const events = [],
    channels = [],
    writes = [],
    errors = [],
    gates = new Map(),
    active = new Map()
  const log = (event, details = {}) =>
    events.push({ event, ms: Math.round(performance.now()), ...details })
  let reads = 0
  const state = {
    rejectLateRead: false,
    candidate: false,
    rejectCode: false,
    failSearch: false,
    rejectName: null,
    failRead: false,
  }
  const dialog = page
    .getByRole("dialog")
    .filter({ hasText: "Batch import to self-hosted AI gateway" })
  const start = page.getByTestId(ids.managedSiteBatchExportStartButton)
  const cancel = page.getByTestId(ids.managedSiteBatchExportCancelButton)
  const target = page.getByTestId(ids.managedSiteBatchExportTargetSwitcher)
  const scroller = dialog.getByTestId("virtuoso-scroller")
  const row = (i) =>
    dialog.getByRole("checkbox", {
      name: "Source 0 / Synthetic " + i,
      exact: true,
    })
  const card = (i) =>
    scroller.locator("[data-index]").filter({
      has: page.getByRole("checkbox", {
        name: "Source 0 / Synthetic " + i,
        exact: true,
      }),
    })
  const open = page.getByRole("button", {
    name: "Batch import to New API (" + count + ")",
    exact: true,
  })
  const capture = async (name) => {
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    log(name, {
      target: await target.allTextContents(),
      panels: await page.getByRole("dialog").allInnerTexts(),
      writes: writes.length,
      startEnabled: await start.isEnabled({ timeout: 300 }).catch(() => null),
      openLabel: await open.allTextContents(),
    })
    await page.screenshot({ path: info.outputPath(name + ".png") })
  }
  const gate = (name) => {
    const { promise, resolve } = Promise.withResolvers()
    const g = {
      name,
      promise,
      release() {
        g.released = true
        log("release", { name })
        resolve()
      },
      requests: [],
    }
    gates.set(name, g)
    return g
  }
  const hold = async (name, request) => {
    const g = gates.get(name)
    if (!g || g.released) return
    const record = active.get(request)
    record.gate = name
    g.requests.push(record)
    log("held", { name, id: record.id })
    await g.promise
  }
  const pending = async (g) => {
    await expect.poll(() => g.requests.length).toBeGreaterThan(0)
  }
  const finish = async (g) => {
    g.release()
    await expect
      .poll(() => g.requests.every((r) => r.end === "requestfinished"))
      .toBe(true)
  }
  page.on("pageerror", (e) => errors.push(e.message))
  context.on("request", (request) => {
    const url = new URL(request.url())
    if (!url.hostname.endsWith(".example.invalid")) return
    const record = {
      id: events.length,
      origin: url.origin,
      path: url.pathname,
      method: request.method(),
    }
    active.set(request, record)
    log("request", record)
  })
  context.on("response", (response) => {
    const rec = active.get(response.request())
    if (rec) log("response", { id: rec.id, status: response.status() })
  })
  for (const end of ["requestfinished", "requestfailed"])
    context.on(end, (request) => {
      const rec = active.get(request)
      if (!rec) return
      rec.end = end
      log(end, { ...rec, error: request.failure()?.errorText })
    })
  await context.route(next + "/**", async (route) => {
    const request = route.request()
    if (
      request.method() === "GET" &&
      new URL(request.url()).pathname === "/api/channel/"
    ) {
      await hold("new", request)
      return route.fulfill({
        json: {
          success: true,
          message: "ok",
          data: { data: [], page: 1, size: 100, total_count: 0 },
        },
      })
    }
    errors.push(
      "unexpected DoneHub " +
        request.method() +
        " " +
        new URL(request.url()).pathname,
    )
    return route.abort()
  })
  const candidate = {
    id: 7,
    name: "Existing fixture",
    type: 1,
    key: "",
    base_url: accounts[0].site_url,
    models: "gpt-4o-mini,gpt-4.1-mini",
    group: "default",
    status: 1,
    priority: 0,
    weight: 0,
    channel_info: { is_multi_key: false },
  }
  await context.route(gateway + "/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname
    const ok = (data) =>
      route.fulfill({ json: { success: true, message: "ok", data } })
    const reject = (message) =>
      route.fulfill({ json: { success: false, message } })
    if (path === "/api/channel/search") {
      await hold("search", request)
      if (state.failSearch)
        return route.fulfill({
          status: 503,
          json: { success: false, message: "fixture unavailable" },
        })
      const items = state.candidate ? [candidate] : []
      return ok({ items, total: items.length, type_counts: {} })
    }
    if (path === "/api/user/2fa/status") {
      await hold("status", request)
      return ok({ enabled: true })
    }
    if (path === "/api/user/passkey") return ok({ enabled: false })
    if (path === "/api/verify") {
      log("verification", { rejected: state.rejectCode })
      return state.rejectCode
        ? reject("Fixture verification rejected")
        : ok({ expires_at: Math.floor(Date.now() / 1000) + 300 })
    }
    if (path === "/api/channel/7/key") {
      reads++
      await hold("old", request)
      if (state.rejectLateRead) {
        log("reject old verification")
        return reject("Late error")
      }
      return state.failRead && reads === 2
        ? reject("Fixture read failed")
        : ok({ key: tokens[0].key })
    }
    if (path === "/api/channel/" && request.method() === "GET")
      return ok({ items: channels, total: channels.length, type_counts: {} })
    if (path === "/api/channel/" && request.method() === "POST") {
      const { key, ...fields } = request.postDataJSON().channel
      const rejected = fields.name.includes(state.rejectName ?? "never-match")
      const entry = {
        name: fields.name,
        models: fields.models,
        rejected,
        token: tokens.findIndex(
          (t) => t.key.replace(/^sk-/, "") === key.replace(/^sk-/, ""),
        ),
      }
      writes.push(entry)
      log("create", entry)
      if (rejected) return reject("Fixture creation rejected")
      channels.push({
        ...fields,
        id: channels.length + 1,
        status: 1,
        priority: 0,
        weight: 0,
        channel_info: { is_multi_key: false },
      })
      return ok()
    }
    if (/^\/api\/channel\/\d+$/.test(path))
      return ok(channels[Number(path.split("/").pop()) - 1])
    if (path === "/api/group") return ok(["default"])
    if (path === "/api/user/self/groups")
      return ok({ default: { ratio: 1, desc: "Default" } })
    errors.push("unexpected New API " + request.method() + " " + path)
    return route.abort()
  })
  const ready = async (origin = gateway) => {
    await expect(start).toBeEnabled()
    await expect(dialog).toContainText(origin)
    await expect(dialog).toContainText(
      "Preview: 24 ready, 0 flagged, 0 skipped, 0 blocked, 24 total.",
    )
  }
  const recycle = async () => {
    await scroller.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(row(23)).toBeVisible()
    await expect(row(0)).toHaveCount(0)
    log("first row unmounted")
    await scroller.evaluate((el) => {
      el.scrollTop = 0
    })
    await expect(row(0)).toBeVisible()
    log("first row remounted")
  }
  const verify = (i) =>
    card(i).getByTestId(ids.managedSiteBatchExportVerifyButton)
  const submit = page.getByRole("button", { name: "Submit verification code" })
  const code = page.getByLabel("Verification code", { exact: true })
  const verified = async (rejectFirst) => {
    state.candidate = true
    await open.click()
    await expect(verify(0)).toBeEnabled()
    await verify(0).click()
    await expect(code).toBeVisible()
    if (rejectFirst) {
      state.rejectCode = true
      await code.fill("000000")
      await submit.click()
      await expect(
        page
          .getByText("Fixture verification rejected", { exact: false })
          .first(),
      ).toBeVisible()
      await capture("rejected-code")
      state.rejectCode = false
    }
    await code.fill("123456")
    await submit.click()
    await expect(card(0)).toContainText(
      "An exact channel already exists: Existing fixture",
    )
    await expect(row(0)).toBeDisabled()
    await expect(code).toHaveCount(0)
    await capture("verified")
  }
  const retryVerification = async () => {
    state.failRead = true
    await verified(false)
    await expect(verify(1)).toBeEnabled()
    await expect(dialog).toContainText("Fixture read failed")
    const old = gate("old")
    await verify(1).click()
    await pending(old)
    return old
  }
  try {
    await page.goto(
      "chrome-extension://" + extensionId + "/options.html#keys?accountId=all",
    )
    await page
      .getByText("0/" + count + " eligible keys selected", { exact: true })
      .click()
    await expect(open).toBeEnabled()
    log("selected", { count })
    await scenario({
      retryVerification,
      page,
      context,
      open,
      ready,
      verify,
      verified,
      row,
      card,
      scroller,
      dialog,
      target,
      start,
      cancel,
      capture,
      recycle,
      gate,
      pending,
      finish,
      log,
      state,
      writes,
      channels,
      events,
      gateway,
    })
    expect(errors).toEqual([])
  } catch (error) {
    await capture("failure").catch(() => {})
    throw error
  } finally {
    for (const g of gates.values()) if (!g.released) g.release()
    writeFileSync(
      info.outputPath("events.json"),
      JSON.stringify(
        {
          title: info.title,
          browser: context.browser()?.version(),
          count,
          errors,
          writes,
          events,
        },
        null,
        2,
      ),
    )
  }
}

scenario(
  "verification button retains focus through row recycling",
  async ({ page, open, verify, row, scroller, state, capture, log }) => {
    state.candidate = true
    await open.click()
    await expect(verify(0)).toBeEnabled()
    await verify(0).focus()
    const verifyTestId = await verify(0).getAttribute("data-testid")
    const verifyLabel = await verify(0).getAttribute("aria-label")
    await scroller.evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
    await expect(row(0)).toHaveCount(0)
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.activeElement?.getAttribute("data-testid"),
        ),
      )
      .toBe("virtuoso-scroller")
    log("verify focus moved to scroller after row unmount")
    await capture("verify-focus-at-bottom")
    await scroller.evaluate((element) => {
      element.scrollTop = 0
    })
    await expect(row(0)).toBeVisible()
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.activeElement?.getAttribute("data-testid"),
        ),
      )
      .toBe(verifyTestId)
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      )
      .toBe(verifyLabel)
    await capture("verify-focus-returned")
  },
)

scenario(
  "verification rejection and recovery",
  async ({
    verified,
    recycle,
    card,
    verify,
    row,
    writes,
    state,
    capture,
    dialog,
  }) => {
    state.failRead = true
    await verified(true)
    await expect(verify(1)).toBeEnabled()
    await recycle()
    await expect(card(0)).toContainText("Skipped")
    await expect(row(0)).toBeDisabled()

    await expect(dialog).toContainText("Fixture read failed")
    await capture("read-error")
    state.failRead = false
    await verify(1).click()
    await expect(verify(1)).toHaveCount(0)
    await expect(row(1)).toBeEnabled()
    await expect(card(1)).toContainText("Key no match")
    await expect(dialog).not.toContainText("Fixture read failed")
    await expect(dialog).toContainText("23 flagged, 1 skipped, 0 blocked")
    await capture("read-recovered")
    expect(writes).toEqual([])
  },
)

for (const source of ["verification", "verification-error", "preview"]) {
  for (const order of ["old-first", "new-first"]) {
    scenario(
      "switch " + source + " " + order,
      async ({
        open,
        retryVerification,
        cancel,
        target,
        gate,
        pending,
        finish,
        ready,
        row,
        dialog,
        capture,
        log,
        writes,
        state,
        events,
        start,
        page,
      }) => {
        let old
        if (source === "preview") {
          // The picker is unavailable during initial loading. Close and reopen
          // with the same selection, leaving the original status probe in flight.
          state.candidate = true
          old = gate("status")
          await open.click()
          await pending(old)
          await expect(start).toBeDisabled()
          await expect(target).toHaveCount(0)
          await capture("original-loading")
          log("click cancel")
          await cancel.click()
          await expect(dialog).toHaveCount(0)
          state.candidate = false
          await open.click()
          await ready()
        } else {
          old = await retryVerification()
          state.rejectLateRead = source === "verification-error"
        }
        const newer = gate("new")
        await expect(target).toBeEnabled()
        await target.click()
        await page
          .getByRole("option", { name: "Done Hub", exact: true })
          .click()
        log("switch requested")
        await pending(newer)
        await expect(start).toBeDisabled()
        await capture("overlap")
        if (order === "old-first") {
          await finish(old)
          await expect(start).toBeDisabled()
          await expect(dialog).toContainText("Preparing channel preview...")
          await capture("old-finished")
          await finish(newer)
        } else {
          await finish(newer)
          await ready(next)
          await capture("new-finished")
          await finish(old)
        }
        await ready(next)
        await expect(target).toContainText("Done Hub")
        await expect(row(0)).toBeChecked()
        await expect(row(1)).toBeChecked()
        await expect(dialog).toContainText("24/24 selected")
        await expect(dialog).not.toContainText(
          /Existing fixture|Fixture read failed|Late error|Keys:|New API verification failed/,
        )
        await capture("current-target")
        const completion = events
          .filter((e) => e.event === "requestfinished" && e.gate)
          .map((e) => e.gate)
        expect([...new Set(completion)]).toEqual(
          order === "old-first" ? [old.name, "new"] : ["new", old.name],
        )
        expect(writes).toEqual([])
      },
    )
  }
}

for (const order of ["before", "after"]) {
  scenario(
    "cancel " + order + " verification result",
    async ({
      retryVerification,
      cancel,
      open,
      ready,
      dialog,
      verify,
      capture,
      state,
      finish,
      log,
      writes,
    }) => {
      const old = await retryVerification()
      if (order === "after") {
        await finish(old)
        await expect(verify(1)).toHaveCount(0)
        await expect(dialog).not.toContainText("Fixture read failed")
        await capture("verified-before-close")
      }
      log("click cancel")
      await cancel.click()
      await expect(dialog).toHaveCount(0)
      await expect(open).toBeEnabled()
      log("closed")
      state.candidate = false
      await open.click()
      await ready()
      if (order === "before") await finish(old)
      await capture("reopened")
      await ready()
      await expect(dialog).toContainText("24/24 selected")
      await expect(dialog).not.toContainText(
        /Existing fixture|Fixture read failed|Keys:/,
      )
      expect(writes).toEqual([])
    },
  )
}
scenario(
  "model edit and retry receipts",
  async ({
    page,
    open,
    ready,
    row,
    card,
    dialog,
    capture,
    recycle,
    writes,
    channels,
    state,
    start,
    gateway,
  }) => {
    await open.click()
    await ready()
    const editor = page.getByLabel("Edit models for Source 0 / Synthetic 0", {
      exact: true,
    })
    await editor.fill("fixture-model")
    await editor.press("Enter")
    await editor.press("Escape")
    await expect(card(0)).toContainText("fixture-model")
    await dialog.getByRole("checkbox", { name: "24/24 selected" }).uncheck()
    await row(0).check()
    await row(1).check()
    await recycle()
    await expect(row(0)).toBeChecked()
    await expect(row(1)).toBeChecked()
    await expect(row(2)).not.toBeChecked()
    await expect(card(0)).toContainText("fixture-model")
    await expect(card(1)).not.toContainText("fixture-model")
    await capture("edited")
    const run = async () => {
      await start.click()
      const confirm = page.getByRole("dialog", { name: "Import selected keys" })
      await expect(confirm).toContainText(gateway)
      await confirm.getByRole("button", { name: "Start import" }).click()
    }
    state.rejectName = "Synthetic 1 (auto)"
    await run()
    const retry = page.getByTestId(ids.managedSiteBatchExportRetryButton)
    await expect(retry).toBeEnabled()
    await expect(dialog).toContainText(
      "Keys: 1 imported, 1 failed, 0 uncertain, 0 skipped.",
    )
    await expect(dialog).toContainText(gateway)
    await recycle()
    await expect(card(0)).toContainText("Imported")
    await expect(card(1)).toContainText("Failed")
    await capture("partial")
    state.rejectName = null
    await retry.click()
    await expect(start).toBeEnabled()
    await expect(row(0)).toBeDisabled()
    await expect(row(1)).toBeChecked()
    await expect(card(0)).toContainText("Imported")
    await expect(dialog).toContainText("1/1 selected")
    await expect(dialog).toContainText(gateway)
    await capture("retry-preview")
    await run()
    await expect(dialog).toContainText(
      "Keys: 2 imported, 0 failed, 0 uncertain, 0 skipped.",
    )
    await expect(dialog).toContainText(gateway)
    await expect(retry).toHaveCount(0)
    await recycle()
    for (const i of [0, 1]) await expect(card(i)).toContainText("Imported")
    await capture("cumulative")
    expect(writes.map((w) => [w.token, w.rejected])).toEqual([
      [0, false],
      [1, true],
      [1, false],
    ])
    expect(writes[0].models).toContain("fixture-model")
    expect(writes[1].models).not.toContain("fixture-model")
    expect(channels).toHaveLength(2)
  },
)

scenario(
  "search error and refresh",
  async ({
    open,
    ready,
    card,
    dialog,
    capture,
    recycle,
    state,
    writes,
    events,
  }) => {
    state.failSearch = true
    await open.click()
    await expect(card(0)).toContainText(
      "Duplicate check could not reach the target backend.",
    )
    await recycle()
    await expect(card(0)).toContainText(
      "Duplicate check could not reach the target backend.",
    )
    await capture("search-unavailable")
    state.failSearch = false
    await dialog.getByRole("button", { name: "Refresh preview" }).click()
    await ready()
    await expect(card(0)).toContainText("Ready")
    await expect(dialog).not.toContainText("Duplicate check could not reach")
    await capture("refreshed")
    expect(events.some((e) => e.status === 503)).toBe(true)
    expect(writes).toEqual([])
  },
)

for (const order of ["before", "after"]) {
  scenario(
    "close " + order + " response",
    async ({
      open,
      ready,
      cancel,
      dialog,
      capture,
      gate,
      pending,
      finish,
      writes,
      log,
      start,
      events,
    }) => {
      const search = gate("search")
      await open.click()
      await pending(search)
      await expect(start).toBeDisabled()
      await capture("pending")
      if (order === "after") {
        await finish(search)
        await ready()
        await capture("ready")
      }
      log("click cancel")
      await cancel.click()
      await expect(dialog).toHaveCount(0)
      log("closed")
      if (order === "before") {
        search.release()
        await expect.poll(() => search.requests[0].end).toBe("requestfailed")
        expect(
          events.some(
            (e) =>
              e.id === search.requests[0].id && e.error === "net::ERR_ABORTED",
          ),
        ).toBe(true)
      }
      await expect(open).toBeEnabled()
      await capture("closed-with-selection")
      await expect(dialog).toHaveCount(0)
      await open.click()
      await ready()
      await capture("reopened")
      expect(writes).toEqual([])
    },
  )
}

for (const order of ["before", "after"]) {
  scenario(
    "edit " + order + " refresh completion",
    async ({
      page,
      open,
      ready,
      gate,
      pending,
      finish,
      card,
      row,
      recycle,
      capture,
      dialog,
      writes,
      start,
      log,
    }) => {
      await open.click()
      await ready()
      const refresh = gate("search")
      await dialog.getByRole("button", { name: "Refresh preview" }).click()
      await pending(refresh)
      await expect(start).toBeDisabled()
      if (order === "after") {
        await finish(refresh)
        await ready()
      }
      const editor = page.getByLabel("Edit models for Source 0 / Synthetic 0", {
        exact: true,
      })
      await editor.fill("fixture-model")
      await editor.press("Enter")
      await editor.press("Escape")
      await expect(card(0)).toContainText("fixture-model")
      log("edited")
      await row(1).uncheck()
      if (order === "before") {
        await capture("while-refreshing")
        await finish(refresh)
      }
      await ready()
      await recycle()
      await expect(card(0)).toContainText("fixture-model")
      await expect(card(1)).not.toContainText("fixture-model")
      await expect(row(0)).toBeChecked()
      await expect(row(1)).not.toBeChecked()
      await expect(dialog).toContainText("23/24 selected")
      await capture("after-refresh")
      expect(writes).toEqual([])
    },
  )
}
