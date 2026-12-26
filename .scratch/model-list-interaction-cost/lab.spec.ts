import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { gzipSync } from "node:zlib"
import { chromium, expect, test } from "@playwright/test"

import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubIsolatedPreviewNetwork,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { buildExtensionLaunchOptions } from "~~/e2e/utils/extensionLaunch"
import { getServiceWorker } from "~~/e2e/utils/extensionState"

const ext = path.resolve(process.env.EXT || ".output/chrome-mv3")
const baseOut = path.join(
  import.meta.dirname,
  "artifacts",
  process.env.RUN || "pilot",
)
const cpu = () =>
  os
    .cpus()
    .reduce(
      ([total, idle], { times }) => [
        total + Object.values(times).reduce((a, b) => a + b, 0),
        idle + times.idle,
      ],
      [0, 0],
    )
for (const [ix, plan] of (process.env.PLAN || "20x200:pilot")
  .split(";")
  .entries()) {
  const [size, mode, scenario] = plan.split(":")
  const [N, M] = size.split("x").map(Number)
  const label = String(ix).padStart(2, "0") + "-" + plan.replaceAll(":", "-")
  test(label, async () => {
    const out = path.join(baseOut, label)
    fs.mkdirSync(baseOut, { recursive: true })
    fs.mkdirSync(out)
    const opts = buildExtensionLaunchOptions({
      extensionDir: ext,
      headless: true,
    })
    opts.args.push(
      "--proxy-server=http://127.0.0.1:1",
      "--host-resolver-rules=MAP * ~NOTFOUND",
      "--disable-background-networking",
      "--disable-gpu",
    )
    const ctx = await chromium.launchPersistentContext("", {
      ...opts,
      timeout: 90000,
      viewport: { width: 1440, height: 1000 },
      locale: "en-US",
      reducedMotion: "reduce",
    })
    const log: any = {
      label,
      plan,
      N,
      M,
      mode,
      scenario,
      ext,
      revision: execFileSync("git", ["rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim(),
      version: ctx.browser()?.version(),
      host: os.cpus()[0].model,
      cores: os.cpus().length,
      requests: [],
      errors: [],
      steps: [],
      heaps: [],
      start: Date.now(),
    }
    const save = () =>
      fs.writeFileSync(
        path.join(out, "data.json"),
        JSON.stringify(log, null, 2),
      )
    const deferred = Promise.withResolvers<void>()
    try {
      log.blocked = await stubIsolatedPreviewNetwork(ctx)
      const worker = await getServiceWorker(ctx)
      const base =
        "chrome-extension://" + new URL(worker.url()).host + "/options.html#"
      log.worker = worker.url()
      await seedUserPreferences(worker, {
        refreshOnOpen: false,
        autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
        balanceHistory: { estimatedTodayIncome: { enabled: false } },
      })
      const site = (i: number) => "https://s" + i + ".example.test"
      await seedStoredAccounts(
        worker,
        Array.from({ length: N }, (_, i) =>
          createStoredAccount({
            id: "perf-" + i,
            site_name: "Performance Account " + i,
            site_url: site(i),
            account_info: { id: String(i + 1), username: "perf-" + i },
          }),
        ),
      )
      const models = Array.from(
        { length: M },
        (_, i) => "perf-model-" + String(i).padStart(4, "0"),
      )
      const target = models.at(-1)!
      for (let i = 0; i < N; i++)
        await stubNewApiSiteRoutes(ctx, {
          baseUrl: site(i),
          models,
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
      const byRequest = new Map()
      const required = new Set([
        "/api/token/",
        "/api/pricing",
        "/api/user/self",
      ])
      const barrier = Promise.withResolvers<void>()
      const peers = scenario?.startsWith("both")
      const hold = Number(scenario?.match(/hold(\d+)/)?.[1] || 0)
      await ctx.route(/^https:\/\/s\d+\.example\.test\//, async (route) => {
        const req = route.request(),
          u = new URL(req.url()),
          i = Number(u.hostname.slice(1).split(".")[0])
        const r: any = { i, path: u.pathname, start: Date.now() }
        log.requests.push(r)
        byRequest.set(req, r)
        if (peers) {
          required.delete(u.pathname)
          if (!required.size && !log.barrier) {
            log.barrier = Date.now()
            barrier.resolve()
          }
          await barrier.promise
        }
        r.service = Date.now()
        await sleep(80 + (i % 10) * 30)
        if (hold && i >= hold && u.pathname === "/api/pricing") {
          r.held = Date.now()
          await deferred.promise
        }
        r.release = Date.now()
        await route.fallback()
      })
      ctx.on("response", (resp) => {
        const r = byRequest.get(resp.request())
        if (r) {
          r.response = Date.now()
          r.status = resp.status()
        }
      })
      ctx.on("requestfinished", (req) => {
        const r = byRequest.get(req)
        if (r) r.end = Date.now()
      })
      ctx.on("requestfailed", (req) => {
        const r = byRequest.get(req)
        if (r) r.fail = Date.now()
      })
      async function tab() {
        const p = await ctx.newPage()
        await forceExtensionLanguage(p)
        p.on("pageerror", (e) => log.errors.push(e.message))
        return p
      }
      const bal = peers ? await tab() : null,
        keys = peers ? await tab() : null
      if (bal) {
        await bal.goto(base + MENU_ITEM_IDS.BALANCE_HISTORY)
        await bal
          .getByRole("button", { name: "Refresh all accounts" })
          .waitFor()
      }
      const p = await tab()
      p.setDefaultTimeout(12000)
      const cdp = await ctx.newCDPSession(p)
      await cdp.send("Performance.enable")
      const metrics = async () =>
        Object.fromEntries(
          (await cdp.send("Performance.getMetrics")).metrics.map((m) => [
            m.name,
            m.value,
          ]),
        )
      const shot = async (name: string) =>
        p.screenshot({
          path: path.join(out, name + ".png"),
          animations: "disabled",
        })
      const root = p.getByTestId("model-list-page")
      const rows = root.locator("[data-model-row-key]")
      const search = p.getByRole("textbox", { name: "Search models" })
      const expand = p.getByTestId("model-list-model-expand-button").first()
      const compare = p.getByTestId("model-list-header-price-comparison-button")

      await p.addInitScript(() => {
        const w = window as any
        const t = (w.lab = {
          visible: [[performance.now(), document.visibilityState]],
          events: [],
          long: [],
          timeline: [],
          frames: [],
          timings: [],
          origin: performance.timeOrigin,
        })
        document.addEventListener("visibilitychange", () =>
          t.visible.push([performance.now(), document.visibilityState]),
        )
        const now = () => Math.round(performance.now() * 10) / 10
        const state = () => {
          const r = document.querySelector("[data-testid=model-list-page]")
          const counter = r?.querySelector(
            '[aria-label*="Jump to search results"]',
          )
          const list = r?.querySelector("[data-testid=model-list-display]")
          const first = list?.querySelector("[data-model-row-key]")
          return [
            counter?.textContent,
            first?.getAttribute("data-model-row-key"),
            list?.querySelectorAll("[data-model-row-key]").length,
            r?.hasAttribute("aria-busy"),
            first
              ?.querySelector(
                "[aria-expanded][data-testid=model-list-model-expand-button]",
              )
              ?.getAttribute("aria-expanded"),
            list?.querySelectorAll("section").length,
          ]
        }
        let prev = ""
        const check = () => {
          const a = state(),
            s = JSON.stringify(a)
          if (s !== prev) {
            t.timeline.push([now(), ...a])
            prev = s
          }
        }
        new MutationObserver(check).observe(document, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: ["aria-busy", "aria-expanded", "data-model-row-key"],
        })
        for (const type of [
          "input",
          "pointerdown",
          "click",
          "keydown",
          "scroll",
          "wheel",
        ])
          document.addEventListener(
            type,
            (e: any) => {
              t.events.push([
                now(),
                e.type,
                e.target.value ?? e.target.textContent?.slice(0, 35),
                scrollY,
                e.isTrusted,
              ])
            },
            { capture: true, passive: true },
          )
        new PerformanceObserver((l) =>
          l.getEntries().forEach((e) => t.long.push([e.startTime, e.duration])),
        ).observe({ type: "longtask" })
        new PerformanceObserver((l) =>
          l
            .getEntries()
            .forEach((e: any) =>
              t.timings.push([
                e.startTime,
                e.name,
                e.duration,
                e.processingStart,
                e.processingEnd,
                e.interactionId,
              ]),
            ),
        ).observe({ type: "event", durationThreshold: 16 } as any)
        function frame() {
          const item = document.querySelector("[data-model-row-key]")
          t.frames.push([
            now(),
            item?.getAttribute("data-model-row-key"),
            scrollY,
          ])
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      })
      const other = Promise.all([
        keys?.goto(base + "keys?accountId=all"),
        bal?.getByRole("button", { name: "Refresh all accounts" }).click(),
      ])
      log.goto = Date.now()
      await p.goto(base + "models?accountId=all")
      await p.bringToFront()
      const count = (n: number, k: number) =>
        new RegExp("^" + n + " models? · " + k + " offers?")
      const checkCount = (n: number, k: number) =>
        root
          .getByRole("button", { name: count(n, k) })
          .waitFor({ timeout: 45000 })
      const first = async (name: string) =>
        await expect(rows.first()).toHaveAttribute(
          "data-model-row-key",
          new RegExp(":" + name + "$"),
          { timeout: 30000 },
        )
      const ready = async () => {
        await expect(root).not.toHaveAttribute("aria-busy", "true", {
          timeout: 60000,
        })
        await other
      }
      const done = async () => {
        await ready()
        for (const [url, num] of [
          ["/api/pricing", N],
          ["/api/user/self", N],
          ["/api/token/", 2 * N],
        ] as const) {
          if (!peers && url !== "/api/pricing") continue
          await expect
            .poll(
              () =>
                log.requests.filter(
                  (r: any) => r.path === url && r.end && r.status === 200,
                ).length,
              { timeout: 30000 },
            )
            .toBe(num)
        }
      }
      const begin = cpu()
      const coverage = mode === "calls",
        profile = mode === "profile"
      const dump = (name: string, x: any) =>
        fs.writeFileSync(
          path.join(out, name + ".json.gz"),
          gzipSync(JSON.stringify(x)),
        )
      if (coverage || profile) await cdp.send("Profiler.enable")
      if (coverage)
        await cdp.send("Profiler.startPreciseCoverage", {
          callCount: true,
          detailed: false,
        })
      if (profile)
        await cdp.send("Profiler.setSamplingInterval", { interval: 250 })
      const mark = () => p.evaluate(() => performance.now())
      const step = async (
        name: string,
        action: () => Promise<any>,
        check?: () => Promise<any>,
        tail = 320,
      ) => {
        if (coverage) await cdp.send("Profiler.takePreciseCoverage")
        if (profile) await cdp.send("Profiler.start")
        const before = await metrics(),
          start = await mark()
        await action()
        await check?.()
        await sleep(tail)
        const end = await mark(),
          after = await metrics()
        if (profile) dump(name, (await cdp.send("Profiler.stop")).profile)
        if (coverage)
          dump(name, (await cdp.send("Profiler.takePreciseCoverage")).result)
        const text = (await root.innerText()).slice(0, 550)
        const mounted = await rows.count()
        log.steps.push({ name, start, end, before, after, text, mounted })
        console.log(
          name,
          Math.round((after.ThreadTime - before.ThreadTime) * 1000),
          mounted,
          text.match(/\d+ models? · \d+ offers?/)?.[0],
        )
      }
      const heap = async (name: string) => {
        await cdp.send("HeapProfiler.collectGarbage")
        log.heaps.push({
          name,
          metrics: await metrics(),
          dom: await cdp.send("Memory.getDOMCounters"),
        })
      }
      const exact = async () => {
        await first(target)
        await expect(rows.last()).toHaveAttribute(
          "data-model-row-key",
          new RegExp(":" + target + "$"),
        )
      }
      const full = async () => {
        await checkCount(M, N * M)
        await first(models[0])
      }
      try {
        await rows.first().waitFor({ timeout: 60000 })
        if (scenario) {
          if (hold) {
            await checkCount(M, hold * M)
            if (scenario.includes("quiet")) {
              await expect
                .poll(
                  () =>
                    log.requests.filter(
                      (r: any) => r.path !== "/api/pricing" && r.end,
                    ).length,
                  { timeout: 30000 },
                )
                .toBeGreaterThanOrEqual(3 * N)
              await expect
                .poll(
                  () =>
                    Date.now() -
                    Math.max(
                      ...log.requests
                        .filter((r: any) => r.path !== "/api/pricing")
                        .map((r: any) => r.end ?? Date.now()),
                    ),
                  { timeout: 30000 },
                )
                .toBeGreaterThan(1000)
              await sleep(Math.max(1000, log.barrier + 5500 - Date.now()))
            } else await sleep(200)
          }
          await step(
            "during",
            () => search.fill(target),
            async () => {
              await exact()
              await p.waitForFunction(
                (target) =>
                  window.lab.frames.at(-1)?.[1]?.endsWith(":" + target),
                target,
              )
            },
            0,
          )
          log.unhold = Date.now()
          deferred.resolve()
          await done()
          await checkCount(1, N)
          await exact()
          if (peers)
            await expect
              .poll(
                () =>
                  Date.now() -
                  Math.max(
                    ...log.requests.map((r: any) => r.end ?? Date.now()),
                  ),
                { timeout: 30000 },
              )
              .toBeGreaterThan(950)
          await sleep(400)
        } else {
          await done()
          await full()
          await sleep(1000)
          if (mode === "heap" || mode === "shots") await heap("loaded")
          if (mode === "shots") await shot("loaded")
          await step("idle", async () => {})
          await step("paste", () => search.fill(target), exact)
          if (mode === "shots") await shot("paste")
          await step("clear", () => search.clear(), full)
          if (mode === "heap") {
            for (let i = 1; i <= 6; i++) {
              await step("paste" + i, () => search.fill(target), exact)
              await step("clear" + i, () => search.clear(), full)
              await heap("cycle" + i)
            }
          } else {
            await step("same", () => search.fill("p"), full)
            await step(
              "type",
              () => search.pressSequentially("erf", { delay: 65 }),
              full,
            )
            await expect(search).toHaveValue("perf")
            await step("sameClear", () => search.clear(), full)
            await step(
              "expand",
              () => expand.click(),
              () => expect(expand).toHaveAttribute("aria-expanded", "true"),
            )
            if (mode === "shots") await shot("expanded")
            await step(
              "collapse",
              () => expand.click(),
              () => expect(expand).toHaveAttribute("aria-expanded", "false"),
            )
            await p.mouse.move(1030, 840)
            const wheel = async () => {
              for (let i = 0; i < 6; i++) {
                await p.mouse.wheel(0, 660)
                await sleep(50)
              }
            }
            const moved = () => p.waitForFunction(() => scrollY > 3000)
            const top = async () => {
              await p.keyboard.press("Home")
              await p.waitForFunction(() => scrollY === 0)
              await first(models[0])
              await sleep(350)
            }
            await step("scroll", wheel, moved, 600)
            await top()
            const account = rows.first().getByRole("button", {
              name: "Performance Account 0",
              exact: true,
            })
            await step(
              "account",
              () => account.click(),
              () => checkCount(M, M),
            )
            await p.mouse.move(1260, 148)
            await step(
              "restore",
              () => root.getByText("Reset", { exact: true }).first().click(),
              full,
            )
            const sort = p.getByRole("combobox", { name: "Sort By" })
            await sort.click()
            const desc = "Price: High to Low"
            await step(
              "sort",
              () => p.getByRole("option", { name: desc, exact: true }).click(),
              () => expect(sort).toHaveText(desc),
              550,
            )
            await sort.click()
            await step(
              "default",
              () =>
                p
                  .getByRole("option", { name: "Default Order", exact: true })
                  .click(),
              full,
              500,
            )
            await step(
              "compare",
              () => compare.click(),
              async () => {
                await expect(sort).toHaveText("Cheapest First Per Model")
                await expect(rows.nth(N - 1)).toHaveAttribute(
                  "data-model-row-key",
                  /:perf-model-0000$/,
                )
              },
              950,
            )
            if (mode === "shots") {
              await shot("comparison")
              await heap("comparison")
            }
            await step("compareScroll", wheel, moved, 700)
            await step(
              "cross",
              wheel,
              () => p.waitForFunction(() => scrollY > 6800),
              700,
            )
            await top()
            await step("comparePaste", () => search.fill(target), exact, 500)
            if (mode === "shots") await shot("comparison-target")
            await step("compareClear", () => search.clear(), full, 950)
          }
        }
        expect(log.errors).toEqual([])
        log.success = true
      } finally {
        log.t = await p.evaluate(() => window.lab)
        const end = cpu()
        log.hostBusy = Math.round(
          100 * (1 - (end[1] - begin[1]) / (end[0] - begin[0])),
        )
        if (!log.success) {
          console.log((await root.innerText()).slice(0, 420))
          await shot("failure")
        }
      }
    } finally {
      deferred.resolve()
      save()
      await ctx.close()
    }
  })
}
