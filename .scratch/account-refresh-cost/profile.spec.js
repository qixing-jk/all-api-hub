import { appendFileSync } from "node:fs"
import { cpus } from "node:os"

import { expect, test } from "../../e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "../../e2e/utils/commonUserFlows"
import { getServiceWorker } from "../../e2e/utils/extensionState"

const modes = {
  baseline: "baseline",
  probe: "probe",
  control: "control",
  race: "race",
}
const preferences = {
  refreshOnOpen: false,
  autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  balanceHistory: { estimatedTodayIncome: { enabled: false } },
}

test.use({
  isolatedProfile: true,
  extensionDir: process.env.S1_BUILD || process.cwd() + "/.output/chrome-mv3",
})
for (const count of [10, 100])
  test("profile " + count, async ({ context, extensionId }, info) => {
    const mode = process.env.S1_MODE || modes.baseline
    if (!Object.values(modes).includes(mode)) throw Error("Unknown mode")
    const instrument = mode === modes.probe || mode === modes.control
    const worker = await getServiceWorker(context)
    const site = "https://performance.example.com"
    const sites =
      process.env.S1_DISTRIBUTED === "1"
        ? Array.from(
            { length: count },
            (_, i) => "https://perf-" + i + ".example.com",
          )
        : [site]
    await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
    await seedUserPreferences(worker, preferences)
    await seedStoredAccounts(
      worker,
      Array.from({ length: count }, (_, i) =>
        createStoredAccount({
          disabled: mode === modes.control && i >= 10,
          id: "perf-" + i,
          site_name: "Performance Account " + i,
          site_url: sites[i % sites.length],
          account_info: { id: String(i + 1), username: "perf-" + i },
        }),
      ),
    )
    for (const baseUrl of sites)
      await stubNewApiSiteRoutes(context, {
        baseUrl,
        initialTokens: [
          {
            id: 1,
            user_id: 1,
            key: "perf-secret",
            name: "Performance Key",
            status: 1,
            created_time: 0,
            accessed_time: 0,
            expired_time: -1,
            remain_quota: 0,
            unlimited_quota: true,
            model_limits_enabled: false,
            model_limits: "",
            allow_ips: "",
            used_quota: 0,
            group: "default",
          },
        ],
      })
    const net = []
    context.on("request", (r) => {
      if (sites.includes(new URL(r.url()).origin))
        net.push(new URL(r.url()).pathname)
    })
    console.log(context.browser()?.version(), cpus()[0].model)
    const errors = []
    context.on("weberror", (e) => errors.push(e.error().message))
    const cpu = () =>
      cpus().reduce(
        ([idle, total], { times: t }) => [
          idle + t.idle,
          total + Object.values(t).reduce((a, b) => a + b),
        ],
        [0, 0],
      )
    const log = (row) => {
      console.log(JSON.stringify(row))
      appendFileSync(
        info.outputPath("samples.jsonl"),
        JSON.stringify({ count, repeat: info.repeatEachIndex, ...row }) + "\n",
      )
    }
    async function create(route) {
      const p = await context.newPage()
      if (!route.includes("options"))
        await p.setViewportSize({ width: 400, height: 600 })
      await forceExtensionLanguage(p, "en")
      installExtensionPageGuards(
        p,
        mode === modes.race
          ? {
              ignoreConsoleErrorPatterns: [
                /AccountRefresh.*accountId: perf-[12],/,
                /AccountMutations.*Account perf-2 does not exist/,
              ],
            }
          : {},
      )
      const c = await context.newCDPSession(p)
      await c.send("Performance.enable")
      if (instrument)
        await p.addInitScript((size) => {
          // Count work on the full synthetic envelope only. Do not retain values.
          const stats = (window.stats = {
            parse: 0,
            chars: 0,
            stringify: 0,
            clone: 0,
            get: 0,
            set: 0,
          })
          for (const [owner, method] of [
            [JSON, "parse"],
            [JSON, "stringify"],
            [window, "structuredClone"],
          ]) {
            const original = owner[method]
            owner[method] = function (...args) {
              const result = original.apply(this, args)
              const obj = method === "parse" ? result : args[0]
              if (
                obj?.accounts?.length === size &&
                obj.accounts[0]?.id === "perf-0"
              ) {
                if (method === "parse") stats.chars += args[0].length
                stats[method === "structuredClone" ? "clone" : method]++
              }
              return result
            }
          }
          for (const method of ["get", "set"]) {
            const area = chrome.storage.local,
              original = area[method]
            area[method] = function (...args) {
              const key = args[0]
              if (
                key === "site_accounts" ||
                key?.site_accounts !== undefined ||
                (Array.isArray(key) && key.includes("site_accounts"))
              )
                stats[method]++
              return original.apply(this, args)
            }
          }
        }, count)
      await p.addInitScript(() => {
        window.times = []
        new PerformanceObserver((list) =>
          window.times.push(
            ...list.getEntries().map((e) => [e.startTime, e.duration]),
          ),
        ).observe({ type: "longtask", buffered: true })
      })
      const metrics = async () =>
        Object.fromEntries(
          (await c.send("Performance.getMetrics")).metrics.map((x) => [
            x.name,
            x.value,
          ]),
        )
      async function measure(name, fn) {
        // Counters are page-local. A navigation creates a new counter set.
        const prev =
          mode === modes.probe || mode === modes.control
            ? await p.evaluate(() => window.stats)
            : null
        const start = await metrics(),
          ni = net.length
        const mark = await p.evaluate(() => performance.now())
        const [i, t] = cpu()
        const t0 = Date.now()
        await fn()
        const state = await p.evaluate(
          async (since) => {
            await new Promise((r) =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            )
            return {
              dom: document.getElementsByTagName("*").length,
              long: window.times.filter(([s]) => s >= since).map((x) => x[1]),
            }
          },
          name.endsWith("open") ? 0 : mark,
        )
        const wall = Date.now() - t0
        const m = await metrics(),
          [j, u] = cpu()
        const delta = (k) => Math.round((m[k] - start[k]) * 1000)
        const probe =
          mode === modes.probe || mode === modes.control
            ? await p.evaluate(() => window.stats)
            : null
        if (probe && prev)
          for (const k of Object.keys(probe)) probe[k] -= prev[k]
        log({
          probe,
          name,
          wall,
          t0,
          task: delta("TaskDuration"),
          js: delta("ScriptDuration"),
          layout: delta("LayoutDuration"),
          heap: Math.round(m.JSHeapUsedSize / 1048576),
          busy: Math.round(100 * (1 - (j - i) / (u - t))),
          ...state,
          requests: net.slice(ni).reduce((a, k) => {
            a[k] = (a[k] || 0) + 1
            return a
          }, {}),
        })
      }
      const open = () =>
        p.goto("chrome-extension://" + extensionId + "/" + route)
      return { p, measure, open }
    }
    const a = await create("options.html#account")
    await a.open()
    await a.p.waitForFunction(() =>
      document.body.innerText.includes("Performance Account 0"),
    )
    await a.p.waitForTimeout(450)
    if (mode === modes.race) {
      expect(sites.length).toBe(10)
      const other = await create("sidepanel.html")
      await other.open()
      await other.p
        .getByText("Performance Account 0", { exact: true })
        .first()
        .waitFor({ state: "visible" })
      const gate = Promise.withResolvers()
      const started = new Set()
      await a.p.route("**/api/user/self", async (route) => {
        started.add(new URL(route.request().url()).origin)
        await gate.promise
        await route.fallback()
      })
      try {
        await a.p.getByRole("button", { name: "Refresh", exact: true }).click()
        await expect.poll(() => started.size, { timeout: 30000 }).toBe(10)
        await a.p.screenshot({
          path: info.outputPath("pending.png"),
          animations: "disabled",
        })
        // Model a second writer inside the extension's cross-context lock.
        await other.p.evaluate(async () => {
          await navigator.locks.request(
            "all-api-hub:account-storage",
            async () => {
              const config = JSON.parse(
                (await chrome.storage.local.get("site_accounts")).site_accounts,
              )
              config.accounts[0].notes = "Edited while refreshing"
              config.accounts[1].disabled = true
              config.accounts.splice(2, 1)
              await chrome.storage.local.set({
                site_accounts: JSON.stringify(config),
              })
            },
          )
        })
      } finally {
        gate.resolve()
      }
      await expect(
        a.p.getByText("Refresh complete: 9 success, 1 failed"),
      ).toBeVisible({
        timeout: 30000,
      })
      await a.p.screenshot({
        path: info.outputPath("partial.png"),
        animations: "disabled",
      })
      const result = await other.p.evaluate(async () => {
        const data = await chrome.storage.local.get([
          "site_accounts",
          "dailyBalanceHistory_store",
        ])
        const { accounts } = JSON.parse(data.site_accounts)
        return {
          ids: accounts.map((a) => a.id),
          notes: accounts[0].notes,
          disabled: accounts[1].disabled,
          history: Object.keys(
            JSON.parse(data.dailyBalanceHistory_store)
              .financialSnapshotsByAccountId,
          ),
        }
      })
      console.log(
        result,
        await a.p
          .getByText("Refresh complete: 9 success, 1 failed")
          .innerText(),
      )
      expect(result.notes).toBe("Edited while refreshing")
      expect(result.disabled).toBe(true)
      expect(result.ids).not.toContain("perf-2")
      expect(result.history).toContain("perf-0")
      expect(result.history).not.toContain("perf-2")
      expect(errors).toEqual([])
      return
    }
    if (mode === modes.probe)
      await a.p.screenshot({
        path: info.outputPath("ready.png"),
        animations: "disabled",
      })
    await a.measure("accounts.refresh", async () => {
      await a.p.getByRole("button", { name: "Refresh", exact: true }).click()
      await a.p.waitForFunction(
        () =>
          /Refresh complete|All accounts refreshed/.test(
            document.body.innerText,
          ),
        null,
        { timeout: 400000, polling: 100 },
      )
    })
    await expect(
      a.p.getByText("All accounts refreshed successfully!", { exact: true }),
    ).toBeVisible()
    if (mode === modes.probe)
      await a.p.screenshot({
        path: info.outputPath("success.png"),
        animations: "disabled",
      })
    expect(net.filter((k) => k === "/api/user/self")).toHaveLength(
      mode === modes.control ? 10 : count,
    )
    expect(errors).toEqual([])
  })

test("queued disable precedes late refresh", async ({
  context,
  extensionId,
}, info) => {
  const worker = await getServiceWorker(context)
  await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
  await seedUserPreferences(worker, preferences)
  const first = createStoredAccount({ id: "first", site_name: "First fixture" })
  const late = createStoredAccount({
    id: "late",
    site_name: "Late fixture",
    site_url: "https://late.example",
    site_type: "sub2api",
    sub2apiAuth: { refreshToken: "fixture-refresh" },
  })
  await seedStoredAccounts(worker, [first, late])
  await stubNewApiSiteRoutes(context)
  const requests = []
  await context.route("https://late.example/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    requests.push(path)
    await route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: path.endsWith("/me")
          ? { id: 1, username: "e2e-user", balance: 2 }
          : {},
      },
    })
  })
  const open = async () => {
    const p = await context.newPage()
    await forceExtensionLanguage(p, "en")
    await p.goto("chrome-extension://" + extensionId + "/options.html#account")
    await p.getByRole("button", { name: "Late fixture", exact: true }).waitFor()
    return p
  }
  const a = await open(),
    b = await open()
  const store = "all-api-hub:account-storage",
    single = "all-api-hub:sub2api-refresh:late"
  // Hold both Web Locks to model concurrent writes and a slower second account.
  await b.evaluate(
    async (names) => {
      window.gates = {}
      await Promise.all(
        names.map(
          (name) =>
            new Promise((ready) => {
              void navigator.locks.request(
                name,
                () =>
                  new Promise((release) => {
                    window.gates[name] = release
                    ready()
                  }),
              )
            }),
        ),
      )
    },
    [store, single],
  )
  const pending = (name) =>
    b.evaluate(
      async (n) =>
        (await navigator.locks.query()).pending.filter((l) => l.name === n)
          .length,
      name,
    )
  const release = (name) => b.evaluate((n) => window.gates[n](), name)
  try {
    await a.getByRole("button", { name: "Refresh", exact: true }).click()
    await expect.poll(() => pending(store)).toBe(1)
    await expect.poll(() => pending(single)).toBe(1)
    const row = b.getByTestId("account-management-account-list-item-late")
    await row.hover()
    await row.getByTestId("account-management-row-more-actions-button").click()
    await b
      .getByTestId("account-management-row-disable-toggle-menu-item")
      .click()
    await expect.poll(() => pending(store)).toBe(2)
    // Let the late account finish its preference read before unblocking writes.
    await a.evaluate(() => {
      const area = chrome.storage.local,
        get = area.get
      window.readDone = false
      area.get = function (...args) {
        const res = get.apply(this, args)
        if (JSON.stringify(args[0])?.includes("user_preferences")) {
          Promise.resolve(res).then(() => {
            window.readDone = true
          })
        }
        return res
      }
    })
    await release(single)
    await a.waitForFunction(() => window.readDone, null, { timeout: 5000 })
    expect(await pending(store)).toBe(2)
  } finally {
    await release(single)
    await release(store)
  }
  const toast = a.getByText(/Refresh complete|All accounts refreshed/)
  await expect(toast).toBeVisible({ timeout: 20000 })
  const message = await toast.innerText()
  await a.screenshot({
    path: info.outputPath("order.png"),
    animations: "disabled",
  })
  const state = await worker.evaluate(async () => {
    const data = await chrome.storage.local.get([
      "site_accounts",
      "dailyBalanceHistory_store",
    ])
    const accounts = JSON.parse(data.site_accounts).accounts
    const second = accounts.find((x) => x.id === "late")
    return {
      disabled: second.disabled,
      generation: second.balanceRefreshGeneration,
      sync: second.last_sync_time,
      history: Object.keys(
        JSON.parse(data.dailyBalanceHistory_store)
          .financialSnapshotsByAccountId,
      ),
    }
  })
  console.log({ message, requests, ...state, original: late.last_sync_time })
  expect(requests).toEqual([])
  expect(state.disabled).toBe(true)
  expect(state.generation).toBe(late.balanceRefreshGeneration)
  expect(state.sync).toBe(late.last_sync_time)
  expect(state.history).toEqual(["first"])
  expect(message).toBe("Refresh complete: 1 success, 1 skipped")
})
