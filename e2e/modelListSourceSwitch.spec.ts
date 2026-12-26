import path from "node:path"
import { setTimeout as delay } from "node:timers/promises"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageRawValue,
  getServiceWorker,
  normalizePlasmoStorageJsonValue,
} from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { createDeferred } from "~~/tests/test-utils/deferred"

test.use({ isolatedProfile: true, viewport: { width: 1440, height: 900 } })
// Test builds disable site throttling. Point this benchmark at a separately
// built production extension to include real queueing and dispatch costs.
const productionBuild = process.env.AAH_MODEL_SWITCH_BUILD
if (productionBuild) test.use({ extensionDir: path.resolve(productionBuild) })

const baseUrl = "https://switch.example.invalid"
const users = Array.from({ length: 8 }, (_, i) => String(i + 1))
const secondSite = "https://second-switch.example.invalid"

const scenarios = {
  normal: "normal",
  quick: "quick",
  dispatched: "dispatched",
  twoSites: "two sites",
  offline: "offline",
  slow: "slow",
} as const
const slotsPerSite = 2
const responseDelayMs = { normal: 100, slow: 1500 } as const
const allAccounts = "All accounts"

for (const scenario of Object.values(scenarios)) {
  const quick =
    scenario === scenarios.quick || scenario === scenarios.dispatched
  const offline = scenario === scenarios.offline
  const target = scenario === scenarios.dispatched ? "1" : "8"
  const sites =
    scenario === scenarios.twoSites ? [baseUrl, secondSite] : [baseUrl]

  test(`measures model source switching (${scenario})`, async ({
    context,
    extensionDir,
    extensionId,
    page,
  }, testInfo) => {
    const worker = await getServiceWorker(context)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await forceExtensionLanguage(page)
    await stubLlmMetadataIndex(context)
    await seedStoredAccounts(
      worker,
      users.map((id) =>
        createStoredAccount({
          id: `account-${id}`,
          site_name: `Source ${id}`,
          site_url: sites[Number(id) > 4 ? sites.length - 1 : 0]!,
          account_info: {
            id,
            username: `user-${id}`,
            access_token: `fixture-${id}`,
          },
        }),
      ),
    )
    for (const site of sites)
      await stubNewApiSiteRoutes(context, {
        baseUrl: site,
        models: ["fixture"],
      })
    const requests: { id: string; at: number; version: number }[] = []
    const gate = createDeferred<void>()
    let version = 1
    await context.route(
      (url) => sites.includes(url.origin) && url.pathname === "/api/pricing",
      async (route) => {
        const id = route.request().headers()["new-api-user"]!
        const request = { id, at: Date.now(), version }
        requests.push(request)
        const slow =
          scenario === scenarios.slow && requests.length <= slotsPerSite
        // Hold both active network slots until selection. Later responses use
        // the same simulated service latency on every build.
        await gate.promise
        await delay(slow ? responseDelayMs.slow : responseDelayMs.normal)
        await route.fulfill({
          json: {
            success: true,
            group_ratio: { default: 1 },
            usable_group: { default: "Default" },
            data: [
              {
                model_name: `fixture-${id}-v${request.version}`,
                quota_type: 0,
                model_ratio: request.version,
                model_price: 0,
                completion_ratio: 1,
                enable_groups: ["default"],
                supported_endpoint_types: ["chat_completions"],
              },
            ],
          },
        })
      },
    )
    const optionsUrl = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=all#`
    if (offline) {
      await page.goto(optionsUrl + MENU_ITEM_IDS.BALANCE_HISTORY)
      await page.getByRole("button", { name: "Refresh all accounts" }).waitFor()
      await context.setOffline(true)
      await page.waitForFunction(() => !navigator.onLine)
    }
    await page.goto(optionsUrl + MENU_ITEM_IDS.MODELS)
    await page.bringToFront()
    const selector = page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
    const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
    const refresh = page.getByRole("button", {
      name: "Refresh Data",
      exact: true,
    })
    const select = async (name: string) => {
      await selector.click()
      const option = page.getByRole("option", { name, exact: true })
      await option.waitFor({ state: "visible" })
      // Time the real click in Chromium, excluding automation actionability
      // checks. Record both source feedback and completion with visible data.
      await option.evaluate((node, pageId) => {
        const root = document.querySelector(`[data-testid="${pageId}"]`)!
        const previous = root.getAttribute("data-model-source")
        node.addEventListener(
          "pointerdown",
          () => {
            performance.mark("switch-click")
            const observer = new MutationObserver(() => {
              if (root.getAttribute("data-model-source") === previous) return
              if (!performance.getEntriesByName("selection").length)
                performance.measure("selection", "switch-click")
              if (
                !root.hasAttribute("aria-busy") &&
                root.querySelector("[data-model-row-key]")
              ) {
                performance.measure("ready", "switch-click")
                observer.disconnect()
              }
            })
            observer.observe(root, {
              attributes: true,
              childList: true,
              subtree: true,
            })
          },
          { capture: true, once: true },
        )
      }, MODEL_LIST_TEST_IDS.page)
      await option.click()
      await expect(selector).toContainText(name)
      return page.evaluate(() =>
        Math.round(
          performance.timeOrigin +
            performance.getEntriesByName("switch-click").at(-1)!.startTime,
        ),
      )
    }
    const initialCount = productionBuild
      ? slotsPerSite * sites.length
      : users.length
    if (offline) {
      await expect(selector).toContainText(allAccounts)
      expect(requests).toHaveLength(0)
    } else {
      await expect.poll(() => requests.length).toBe(initialCount)
      if (scenario === scenarios.dispatched)
        expect(requests.map((row) => row.id)).toContain(target)
      else if (productionBuild)
        expect(requests.map((row) => row.id)).not.toContain(target)
    }
    const selectedAt = await select(`Source ${target}`)
    if (offline) {
      expect(requests).toHaveLength(0)
      await context.setOffline(false)
    }
    const released = Date.now()
    let beforeReturn: number | undefined
    if (!quick) {
      gate.resolve()
      await display
        .getByText(`fixture-${target}-v1`, { exact: true })
        .first()
        .waitFor({ state: "visible" })
      beforeReturn = requests.length
      version = 2
      await refresh.click()
      await display
        .getByText(`fixture-${target}-v2`, { exact: true })
        .first()
        .waitFor({ state: "visible" })
    }
    const returnedAt = await select(allAccounts)
    gate.resolve()
    // Start the next action on the first ready frame. Locator assertions
    // alone can add hundreds of milliseconds of polling to a short switch.
    await page.waitForFunction(
      (count) => performance.getEntriesByName("ready").length >= count,
      quick ? 1 : 2,
    )
    await expect(
      page.getByTestId(MODEL_LIST_TEST_IDS.page),
    ).not.toHaveAttribute("aria-busy", "true")
    await expect(refresh).toBeEnabled()
    await display.getByRole("heading").first().waitFor({ state: "visible" })
    const timing = await page.evaluate(() => ({
      visibility: document.visibilityState,
      selectionMs: Math.round(
        performance.getEntriesByName("selection")[0]!.duration,
      ),
      readyMs: performance
        .getEntriesByName("ready")
        .map((entry) => Math.round(entry.duration)),
    }))
    const search = page.getByRole("textbox", { name: "Search models" })
    await search.evaluate((node) =>
      node.addEventListener("input", () => performance.mark("search-input"), {
        once: true,
      }),
    )
    await search.fill(`fixture-${target}-`)
    const result = await page.waitForFunction(
      ({ id, name }) => {
        const list = document.querySelector(`[data-testid="${id}"]`)
        const rows = list?.querySelectorAll("[data-model-row-key]")
        if (rows?.length !== 1 || !rows[0]?.textContent?.includes(name))
          return false
        const input = performance.getEntriesByName("search-input")[0]!
        const now = performance.now()
        return {
          searchedAt: Math.round(performance.timeOrigin + now),
          searchMs: Math.round(now - input.startTime),
        }
      },
      { id: MODEL_LIST_TEST_IDS.modelDisplay, name: `fixture-${target}-` },
    )
    const searchTiming = await result.jsonValue()
    if (!searchTiming) throw new Error("Missing search timing")
    const { searchedAt, searchMs } = searchTiming
    await expect(display).toContainText(`fixture-${target}-`)
    await expect(display).not.toContainText("fixture-3-")
    const stored = normalizePlasmoStorageJsonValue<
      Record<string, { pricing: { data: { model_name: string }[] } }>
    >(await getPlasmoStorageRawValue(worker, "modelCatalog_cache_v2"))
    const persisted = Object.values(stored ?? {}).map(
      (entry) => entry.pricing.data[0]?.model_name,
    )
    const rendered = (await display.innerText()).match(/fixture-\d+-v\d+/u)?.[0]
    const metrics = {
      scenario,
      target,
      roundTripMs: returnedAt - selectedAt + timing.readyMs.at(-1)!,
      throughSearchMs: searchedAt - selectedAt,
      searchMs,
      build: productionBuild,
      quick,
      ...timing,
      releaseMs: quick ? undefined : released - selectedAt,
      beforeReturn,
      returnAt: returnedAt - selectedAt,
      rendered,
      persisted,
      requests: requests.map((req) => ({ ...req, at: req.at - selectedAt })),
    }
    const report = JSON.stringify(metrics)
    console.log("model-switch", report)
    await testInfo.attach("model-switch", {
      body: report,
      contentType: "application/json",
    })
    // Production benchmarks also capture stale baseline rows before the price
    // assertion. These builds lack the test runner's visual capture metadata.
    if (productionBuild) {
      await page.screenshot({
        path: testInfo.outputPath("returned.png"),
        animations: "disabled",
      })
    } else {
      await captureVisualViews({
        page,
        extensionDir,
        ready: display,
        id: `model-switch-${scenario.replaceAll(" ", "-")}`,
      })
    }
    const expectedTarget = `fixture-${target}-v${version}`
    const targetRequests = quick ? 1 : 2
    expect(persisted).toHaveLength(users.length)
    expect(timing.readyMs).toHaveLength(quick ? 1 : 2)
    expect(persisted).toContain(expectedTarget)
    expect(rendered).toBe(expectedTarget)
    await expect(display).toContainText(quick ? "$2.00/M" : "$4.00/M")
    expect(requests.filter((row) => row.id === target)).toHaveLength(
      targetRequests,
    )
    // With both slots stalled, yield one to the selected account.
    const preempted = scenario === scenarios.slow && productionBuild ? 1 : 0
    expect(requests).toHaveLength(users.length - 1 + targetRequests + preempted)
    if (!quick)
      expect(beforeReturn).toBe(
        offline ? 1 : Math.min(users.length, initialCount + 1),
      )
  })
}
