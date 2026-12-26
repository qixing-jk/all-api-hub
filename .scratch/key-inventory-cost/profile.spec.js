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

test.use({
  isolatedProfile: true,
  extensionDir: process.env.S1_BUILD || process.cwd() + "/.output/chrome-mv3",
})
for (const count of [10, 100])
  test("profile " + count, async ({ context, extensionId }, info) => {
    const mode = process.env.S1_MODE || "baseline"
    if (!["baseline", "probe"].includes(mode)) throw Error("Unknown mode")
    const probeEnabled = mode === "probe"
    const worker = await getServiceWorker(context)
    const site = "https://performance.example.com"
    await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
      balanceHistory: { estimatedTodayIncome: { enabled: false } },
    })
    await seedStoredAccounts(
      worker,
      Array.from({ length: count }, (_, i) =>
        createStoredAccount({
          id: "perf-" + i,
          site_name: "Performance Account " + i,
          site_url: site,
          account_info: { id: String(i + 1), username: "perf-" + i },
        }),
      ),
    )
    await stubNewApiSiteRoutes(context, {
      baseUrl: site,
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
      if (r.url().startsWith(site)) net.push(new URL(r.url()).pathname)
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
      if (probeEnabled) await p.emulateMedia({ reducedMotion: "reduce" })
      await forceExtensionLanguage(p, "en")
      installExtensionPageGuards(p)
      const c = await context.newCDPSession(p)
      await c.send("Performance.enable")
      if (probeEnabled)
        await p.addInitScript((size) => {
          const stats = (window.stats = {
            maps: {},
            mounted: 0,
            peak: 0,
            first: 0,
          })
          const selector = '[role="group"][aria-label^="Performance Account "]'
          new MutationObserver((records) => {
            for (const r of records)
              for (const node of r.addedNodes) {
                if (node.nodeType !== 1) continue
                stats.mounted +=
                  Number(node.matches(selector)) +
                  node.querySelectorAll(selector).length
              }
            const n = document.querySelectorAll(selector).length
            if (n && !stats.first) stats.first = performance.now()
            stats.peak = Math.max(stats.peak, n)
          }).observe(document, { childList: true, subtree: true })
          const flat = Array.prototype.flatMap
          Array.prototype.flatMap = function (...args) {
            const out = flat.apply(this, args)
            if (this.length === size && this[0]?.id === "perf-0") {
              const source = args[0].toString().slice(0, 110)
              ;(stats.maps[source] ??= []).push(out.length)
            }
            return out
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
        if (probeEnabled && !name.endsWith("open"))
          await p.evaluate(() =>
            Object.assign(window.stats, { mounted: 0, peak: 0, maps: {} }),
          )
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
        const probe = probeEnabled ? await p.evaluate(() => window.stats) : null
        if (!name.endsWith("open")) expect(net.length).toBe(ni)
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

    const { p, measure, open } = await create("options.html#keys?accountId=all")
    await measure("keys.open", async () => {
      await open()
      await p.waitForFunction(
        (n) => document.body.innerText.includes("Total " + n + " keys"),
        count,
        { timeout: 220000, polling: 90 },
      )
    })
    expect(net.filter((k) => k.startsWith("/api/token"))).toHaveLength(
      count * 2,
    )
    const capture = async (label) => {
      if (!probeEnabled) return
      await p.evaluate(() => document.fonts.ready)
      await p.screenshot({
        animations: "disabled",
        path: info.outputPath(label + ".png"),
      })
    }
    await expect(
      p.getByRole("button", { name: "Expand all", exact: true }),
    ).toBeVisible()
    await capture("loaded")
    await measure("keys.expand", async () => {
      await p.getByRole("button", { name: "Expand all", exact: true }).click()
      await p.waitForFunction(() =>
        document.body.innerText.includes("Performance Key"),
      )
    })
    await capture("expanded")
    const search = p.getByPlaceholder(
      "Search names, full keys, or key fragments…",
    )
    await measure("keys.miss", async () => {
      await search.fill("does-not-exist")
      await p.waitForFunction(
        () => !document.body.innerText.includes("Performance Key"),
      )
    })
    if (probeEnabled)
      await expect(
        p.getByText("No matching keys found", { exact: true }),
      ).toBeVisible()
    await capture("empty")
    await measure("keys.clear", async () => {
      await search.fill("")
      await p.waitForFunction(() =>
        document.body.innerText.includes("Performance Key"),
      )
    })
    await capture("restored")
    if (probeEnabled && count === 100) {
      const measured = await p.evaluate(() => {
        const groups = document.querySelectorAll(
          '[role="group"][aria-label^="Performance Account "]',
        )
        return {
          mounted: window.stats.mounted,
          remaining: groups.length,
          height: groups[0]?.parentElement?.offsetHeight,
        }
      })
      console.log("restoration", measured)
      // At this viewport, avoid constructing whole expanded cards only to drop
      // them as soon as the virtualizer learns their measured height.
      expect.soft(measured.mounted).toBeLessThanOrEqual(measured.remaining + 1)
    }
    if (probeEnabled) {
      const first = p.getByRole("group", {
        name: "Performance Account 0",
        exact: true,
      })
      await expect(
        first.getByText("Performance Key", { exact: true }),
      ).toBeVisible()
      await first.getByRole("checkbox").first().check()
      const selected = p.getByText("1/" + count + " eligible keys selected", {
        exact: true,
      })
      await expect(selected).toBeVisible()
      await search.fill("does-not-exist")
      await expect(first).toHaveCount(0)
      await search.fill("")
      await expect(selected).toBeVisible()
      await expect(first.getByRole("checkbox").first()).toBeChecked()
      await first.scrollIntoViewIfNeeded()
      await capture("selected")
      const last = p.getByRole("group", {
        name: "Performance Account " + (count - 1),
        exact: true,
      })
      await expect(async () => {
        await p.evaluate(() =>
          window.scrollTo(0, document.documentElement.scrollHeight),
        )
        await expect(
          last.getByText("Performance Key", { exact: true }),
        ).toBeInViewport({ timeout: 500 })
      }).toPass({ timeout: 15000 })
      await capture("last")
    }
    await p.close()
    expect(errors).toEqual([])
  })
