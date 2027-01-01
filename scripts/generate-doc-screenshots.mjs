/**
 * Tool for generating high-fidelity UI documentation screenshots.
 *
 * Low-level capture runner. `pnpm docs:screenshots` prepares the builds and
 * retains before/after evidence before invoking this runner.
 * Uses Playwright Chromium with the compiled Chrome MV3 extension (.output/chrome-mv3).
 * Injects authentic, localized mock data covering all core extension features.
 *
 * Usage:
 *   pnpm run docs:screenshots
 *   node scripts/generate-doc-screenshots.mjs --lang=zh
 *   node scripts/generate-doc-screenshots.mjs --lang=en
 *   node scripts/generate-doc-screenshots.mjs --lang=ja
 *   node scripts/generate-doc-screenshots.mjs --pages=account,models,keys
 *
 * Captures normally use an 1185x840 content viewport. Account Management and
 * Balance History use 1185x1020; key management and price comparison use
 * 1185x1080 so their representative states fit in the frame.
 *
 * Pages registered in DOC_SCREENSHOT_E2E_SPECS use the Playwright extension
 * fixture and need the E2E build (`pnpm build:e2e`).
 */

import { spawn } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"

import {
  DOC_SCREENSHOT_E2E_SPECS,
  DOC_SCREENSHOT_LANGUAGE_ALIASES,
  DOC_SCREENSHOT_PAGES,
  DOC_SCREENSHOT_LOCALES as LOCALES,
} from "./doc-screenshot-config.mjs"
import {
  createTranslator,
  getMockAccounts,
  getMockApiCredentialProfiles,
  getMockAutoCheckinStatus,
  getMockBalanceHistory,
  getMockBookmarks,
  getMockModelPricingCache,
  getMockModelSyncLastExecution,
  getMockTags,
  getMockUsageHistory,
} from "./doc-screenshot-data.mjs"
import {
  scrollDocPageToAnchor,
  waitForDocPageReady,
  waitForDocVisuals,
} from "./doc-screenshot-readiness.mjs"
import { setupRoutes } from "./doc-screenshot-routes.mjs"

const root = fileURLToPath(new URL("../", import.meta.url))
const extensionDir = path.resolve(root, ".output/chrome-mv3")
let screenshotOutputRoot = path.resolve(root, "docs/docs/static/image")

/** Store serialized fixture data in the extension's actual local-storage context. */
async function setServiceWorkerStorage(serviceWorker, key, value) {
  const serialized = JSON.stringify(value)
  await serviceWorker.evaluate(
    ({ storageKey, storageValue }) =>
      new Promise((resolve, reject) => {
        globalThis.chrome.storage.local.set(
          { [storageKey]: storageValue },
          () => {
            if (globalThis.chrome.runtime.lastError)
              reject(globalThis.chrome.runtime.lastError)
            else resolve()
          },
        )
      }),
    { storageKey: key, storageValue: serialized },
  )
}

/** Render selected localized pages from seeded extension data and required anchors. */
async function renderOptionsBatch(localeKey, requestedPages) {
  const locale = LOCALES[localeKey]
  const t = createTranslator(localeKey)

  console.log(
    `\n=================== Rendering ${locale.ui} screenshots ===================`,
  )
  const userDataDir = await fs.mkdtemp(
    path.join(os.tmpdir(), `wxt-ui-${localeKey}-`),
  )

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      `--lang=${locale.chrome}`,
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
    ],
  })

  try {
    await setupRoutes(context, t)

    let serviceWorker = context.serviceWorkers()[0]
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent("serviceworker", {
        timeout: 15000,
      })
    }
    const extensionId = new URL(serviceWorker.url()).host
    console.log("Connected to extension ID:", extensionId)

    // A populated demo represents a profile that has completed onboarding.
    await setServiceWorkerStorage(serviceWorker, "featureGuidance_state_v1", {
      schemaVersion: 1,
      productTour: {
        expanded: {
          handledVersion: 1,
          outcome: "completed",
          handledAt: Date.now(),
        },
      },
      gatewayGuidance: {
        onboardingStartedAt: Date.now(),
        onboardingCompletedAt: Date.now(),
        dismissedAtBySurface: {
          account: Date.now(),
          apiCredentialProfiles: Date.now(),
        },
      },
    })

    // Seed data
    console.log("Seeding storage data...")
    const accounts = getMockAccounts()
    const bookmarks = getMockBookmarks(t)
    const tags = getMockTags(t)
    const profiles = getMockApiCredentialProfiles(t)
    const autoCheckin = getMockAutoCheckinStatus(t)
    const usageHistory = getMockUsageHistory(t)
    const balanceHistory = getMockBalanceHistory()
    const modelSyncExecution = getMockModelSyncLastExecution(t)

    const seedAccounts = (selection) =>
      setServiceWorkerStorage(serviceWorker, "site_accounts", {
        version: 1,
        accounts: selection,
        bookmarks,
        orderedAccountIds: selection.map((account) => account.id),
        pinnedAccountIds: [],
      })
    await seedAccounts(accounts)
    await setServiceWorkerStorage(serviceWorker, "global_tag_store", tags)
    await setServiceWorkerStorage(
      serviceWorker,
      "modelCatalog_cache_v2",
      getMockModelPricingCache(),
    )
    await setServiceWorkerStorage(serviceWorker, "api_credential_profiles", {
      version: 8,
      links: [],
      linkTombstones: [],
      profiles,
      lastUpdated: Date.now(),
    })
    await setServiceWorkerStorage(
      serviceWorker,
      "autoCheckin_status",
      autoCheckin,
    )
    await setServiceWorkerStorage(
      serviceWorker,
      "usageHistory_store",
      usageHistory,
    )
    await setServiceWorkerStorage(
      serviceWorker,
      "dailyBalanceHistory_store",
      balanceHistory,
    )
    await setServiceWorkerStorage(
      serviceWorker,
      "managedSiteModelSync_lastExecution",
      modelSyncExecution,
    )
    await setServiceWorkerStorage(serviceWorker, "user_preferences", {
      sortField: null,
      themeMode: "light",
      language: locale.ui,
      managedSiteType: "new-api",
      newApi: {
        baseUrl: "https://managed.example.invalid",
        adminToken: "fixture-admin-token",
        userId: "1",
        username: "admin",
        password: "",
        totpSecret: "",
      },
      veloera: {
        baseUrl: "https://migration-target.example.invalid",
        adminToken: "fixture-target-admin-token",
        userId: "1",
      },
      showTodayCashflow: true,
      autoCheckin: {
        globalEnabled: true,
        pretriggerDailyOnUiOpen: false,
      },
      balanceHistory: {
        enabled: true,
        endOfDayCapture: { enabled: true, time: "23:55" },
        estimatedTodayIncome: { enabled: true },
        retentionDays: 90,
      },
      usageHistory: {
        enabled: true,
        retentionDays: 30,
        scheduleMode: "afterRefresh",
        syncIntervalMinutes: 360,
      },
    })

    const outputBase = path.resolve(screenshotOutputRoot, locale.output)

    await fs.mkdir(outputBase, { recursive: true })

    // Standard width 1440 gives a 1185px content column (1440 - 240 sidebar - 15 scrollbar)
    const STANDARD_WIDTH = 1440
    const STANDARD_HEIGHT = 900
    const SIDEBAR_WIDTH = 240
    const HEADER_HEIGHT = 60
    // Standard frame for feature pages; the expanded account catalog is taller.
    const FRAME_WIDTH = STANDARD_WIDTH - SIDEBAR_WIDTH - 15
    const FRAME_HEIGHT = STANDARD_HEIGHT - HEADER_HEIGHT

    const capturePage = async (
      key,
      hash,
      filename,
      { beforeScreenshot, scrollToSelector, frameHeight, clipHeight } = {},
    ) => {
      if (!requestedPages.has(key)) return

      console.log(`Rendering [${key}] #${hash} -> ${filename}...`)
      // Open fresh tab for each page to prevent Framer Motion exit animation race conditions
      const p = await context.newPage()
      if (key === "models") await p.route(/^https?:/u, (route) => route.abort())
      const captureHeight =
        frameHeight ?? (key === "account" ? 1020 : FRAME_HEIGHT)
      await p.setViewportSize({
        width: STANDARD_WIDTH,
        height: captureHeight + HEADER_HEIGHT,
      })
      await p.emulateMedia({ reducedMotion: "reduce" })

      // Force language in localStorage
      await p.addInitScript((uiLocale) => {
        window.localStorage.setItem("all-api-hub-i18nextLng", uiLocale)
        window.localStorage.setItem("all-api-hub-language", uiLocale)
        window.localStorage.setItem("i18nextLng", uiLocale)
      }, locale.ui)

      const targetUrl = `chrome-extension://${extensionId}/options.html#${hash}`
      await p.goto(targetUrl, { waitUntil: "domcontentloaded" })

      // Wait for content card
      const card = p.locator('[data-testid="options-content-card"]')
      await card.waitFor({ state: "attached", timeout: 15000 })

      await waitForDocPageReady(p)

      if (beforeScreenshot) {
        await beforeScreenshot(p)
      }
      await p.evaluate(() => document.activeElement?.blur?.())
      await p.mouse.move(0, 0)

      const visibleText = await p.locator("body").innerText()
      if (
        /PackyCode|发生未知错误|Unknown error|autoCheckin:provider/.test(
          visibleText,
        )
      ) {
        throw new Error(`Inconsistent documentation content on ${key}`)
      }
      const savePath = path.join(outputBase, filename)

      await waitForDocPageReady(p)
      if (scrollToSelector) await scrollDocPageToAnchor(p, scrollToSelector)
      await waitForDocVisuals(p)

      if (key === "export-menu") {
        await captureExportMenu(p, savePath, locale.ui)
      } else if (key === "latency") {
        // Scrolling to the last section is clamped by the bottom of the page.
        await p
          .locator(scrollToSelector)
          .screenshot({ path: savePath, animations: "disabled" })
      } else {
        // Exclude the sidebar and header; include every account in the catalog.
        await p.screenshot({
          path: savePath,
          animations: "disabled",
          clip: {
            x: SIDEBAR_WIDTH,
            y: HEADER_HEIGHT,
            width: FRAME_WIDTH,
            height: clipHeight ?? captureHeight,
          },
        })
      }
      console.log(`Saved (no sidebar): ${savePath}`)
      await p.close()
    }

    // 1. Overview Dashboard
    await capturePage(
      "overview",
      "overview",
      DOC_SCREENSHOT_PAGES.overview[0],
      { clipHeight: 705 },
    )

    // 2. Account Management
    await capturePage("account", "account", DOC_SCREENSHOT_PAGES.account[0], {
      beforeScreenshot: async (p) => {
        await p.waitForSelector("[data-testid*='account-row'], table, .grid", {
          timeout: 8000,
        })
      },
    })

    // 3. Model List. Personalized catalogs bypass the seeded public cache.
    if (requestedPages.has("models")) {
      await seedAccounts(
        accounts.filter(
          (account) => !["openrouter", "kimi"].includes(account.site_type),
        ),
      )
    }
    await capturePage(
      "models",
      "models?accountId=acc-my-newapi",
      DOC_SCREENSHOT_PAGES.models[0],
      {
        frameHeight: 1080,
        clipHeight: 963,
        scrollToSelector: '[data-testid="model-list-page"]',
        beforeScreenshot: async (p) => {
          const copy = JSON.parse(
            await fs.readFile(
              path.join(root, "src/locales", locale.ui, "modelList.json"),
              "utf8",
            ),
          )
          await p
            .getByTestId("model-list-header-price-comparison-button")
            .click()
          await p
            .getByRole("textbox", { name: copy.searchModels, exact: true })
            .fill("deepseek-chat")
          await p
            .getByRole("button", { name: copy.viewActions, exact: true })
            .click()
          const editor = p.getByRole("dialog", { name: copy.viewActions })
          const endpoints = editor
            .getByText(copy.endpointTypes, { exact: true })
            .locator("..")
            .getByRole("switch")
          if ((await endpoints.getAttribute("aria-checked")) === "true")
            await endpoints.click()
          await p.keyboard.press("Escape")
          await editor.waitFor({ state: "hidden" })
          const compared = p
            .getByRole("list", {
              name: copy.priceComparison.results.comparable,
              exact: true,
            })
            .first()
          await compared.waitFor({ state: "visible" })
          await p.waitForFunction(() => {
            const groups = document.querySelectorAll(
              '[id^="model-price-comparison-group-"]',
            )
            return Array.from(groups).some(
              (group) =>
                group.closest("section")?.querySelectorAll("ul > li").length >=
                9,
            )
          })
          await p.waitForFunction(
            () => !document.querySelector("[data-options-page-pending]"),
          )
          await p.waitForFunction(
            (loading) =>
              !Array.from(
                document.querySelectorAll('[data-testid="model-list-page"] *'),
              ).some(
                (node) =>
                  node.children.length === 0 && node.textContent === loading,
              ),
            copy.accountSummary.loading,
          )
          await p
            .getByText(copy.status.dataLoaded, { exact: true })
            .waitFor({ state: "hidden" })
          if ((await compared.locator(":scope > li").count()) !== 9)
            throw new Error("Expected nine complete cross-site quotes")
          if (
            (await p
              .getByText(copy.accountSummary.partialLoadFailed, {
                exact: true,
              })
              .count()) > 0 ||
            (await p
              .getByText(copy.accountSummary.loadFailed, { exact: true })
              .count()) > 0
          ) {
            throw new Error(
              "Every documentation model source must load successfully",
            )
          }
        },
      },
    )

    if (requestedPages.has("models")) await seedAccounts(accounts)

    // 4. API Key List
    await capturePage(
      "keys",
      "keys?accountId=acc-my-newapi",
      DOC_SCREENSHOT_PAGES.keys[0],
      {
        frameHeight: 1290,
        clipHeight: localeKey === "zh" ? 1180 : 1225,
        beforeScreenshot: async (p) => {
          // Wait until pending state clears
          await p.waitForFunction(
            () => !document.querySelector("[data-options-page-pending]"),
            undefined,
            { timeout: 10000 },
          )
          const copy = await readKeyManagementCopy(locale.ui)
          await p
            .getByText(copy.managedSiteStatus.badges.added, { exact: true })
            .first()
            .waitFor({ state: "visible" })
          await p
            .getByText(copy.managedSiteStatus.badges.notAdded, { exact: true })
            .first()
            .waitFor({ state: "visible" })
          await p.waitForFunction(
            (checking) =>
              !Array.from(
                document.querySelectorAll(
                  '[data-testid="managed-site-status-details"]',
                ),
              ).some((node) => node.textContent?.includes(checking)),
            copy.managedSiteStatus.badges.checking,
            { timeout: 30000 },
          )
          if (
            (await p
              .getByText(copy.managedSiteStatus.badges.added, { exact: true })
              .count()) !== 1
          ) {
            throw new Error(
              "Expected a confirmed imported key in documentation",
            )
          }
          await openExportMenu(p, "key-management-export-menu-button")
        },
      },
    )

    // 5. API Credential Profiles
    await capturePage(
      "profiles",
      "apiCredentialProfiles",
      DOC_SCREENSHOT_PAGES.profiles[0],
      {
        beforeScreenshot: async (p) => {
          await p.getByText("api.kimi.com/coding", { exact: true }).click()
          const toggle = p
            .getByTestId("api-credential-telemetry-toggle")
            .first()
          if ((await toggle.getAttribute("aria-expanded")) === "false")
            await toggle.click()
          await p
            .getByTestId("api-credential-telemetry-quota")
            .first()
            .waitFor({ state: "visible" })
        },
      },
    )

    await capturePage(
      "export-menu",
      "apiCredentialProfiles",
      DOC_SCREENSHOT_PAGES["export-menu"][0],
      { frameHeight: 1200 },
    )

    // 6. Auto Check-in
    await capturePage(
      "checkin",
      "autoCheckin",
      DOC_SCREENSHOT_PAGES.checkin[0],
      {
        beforeScreenshot: async (p) => {
          await p.waitForSelector("table, [role='table'], tr", {
            timeout: 10000,
          })
        },
      },
    )

    // 7. Usage Analytics (Tokens / Consumption)
    await capturePage(
      "usage",
      "usageAnalytics",
      DOC_SCREENSHOT_PAGES.usage[0],
      {
        frameHeight: 1180,
        clipHeight: 1005,
        scrollToSelector: '[data-testid="usage-analytics-charts-section"]',
        beforeScreenshot: async (p) => {
          await p.waitForSelector("canvas, .echarts-for-react", {
            timeout: 10000,
          })
        },
      },
    )

    // 8. Latency Analytics (anchored to the latency cards, not a fixed offset)
    await capturePage(
      "latency",
      "usageAnalytics",
      DOC_SCREENSHOT_PAGES.latency[0],
      {
        scrollToSelector: '[data-testid="usage-analytics-latency-section"]',
        beforeScreenshot: async (p) => {
          await p.waitForSelector(
            '[data-testid="usage-analytics-latency-section"]',
            {
              timeout: 10000,
            },
          )
          await p.waitForSelector("canvas, .echarts-for-react", {
            timeout: 10000,
          })
        },
      },
    )

    // 9. Balance History
    await capturePage(
      "balance",
      "balanceHistory",
      DOC_SCREENSHOT_PAGES.balance[0],
      {
        frameHeight: 1020,
        clipHeight: 640,
        scrollToSelector: '[data-testid="balance-history-overview"]',
        beforeScreenshot: async (p) => {
          const copy = JSON.parse(
            await fs.readFile(
              path.join(root, "src/locales", locale.ui, "balanceHistory.json"),
              "utf8",
            ),
          )
          await p
            .getByRole("button", { name: copy.filters.title, exact: true })
            .click()
          const filters = p.getByRole("dialog", { name: copy.filters.title })
          await filters
            .getByRole("button", {
              name: copy.filters.quickRanges["7d"],
              exact: true,
            })
            .click()
          // Match account order to descending balances so both chart legends agree.
          for (const name of ["OpenRouter", "AIHubMix", "Sub2API"]) {
            await filters.getByRole("button", { name, exact: true }).click()
          }
          await p.keyboard.press("Escape")
          await filters.waitFor({ state: "hidden" })
          await p
            .getByTestId("balance-history-overview")
            .waitFor({ state: "visible" })
          const trend = p.getByRole("region", { name: copy.trend.title })
          await trend
            .locator("canvas, [_echarts_instance_] svg")
            .first()
            .waitFor({ state: "visible" })
          const breakdown = p.getByRole("region", {
            name: copy.breakdown.title,
          })
          await breakdown
            .getByRole("button", {
              name: copy.breakdown.chartTypes.pie,
              exact: true,
            })
            .click()
          await breakdown
            .locator("canvas, [_echarts_instance_] svg")
            .first()
            .waitFor({ state: "visible" })
        },
      },
    )

    // 10. Bookmark Management
    await capturePage(
      "bookmark",
      "bookmark",
      DOC_SCREENSHOT_PAGES.bookmark[0],
      {
        beforeScreenshot: async (p) => {
          await p.waitForSelector(
            "[data-testid*='bookmarks-list-item'], [data-testid='bookmarks-list-view']",
            undefined,
            { timeout: 10000 },
          )
        },
      },
    )

    // 11. Managed Site Channels
    await capturePage(
      "channels",
      "managedSiteChannels",
      DOC_SCREENSHOT_PAGES.channels[0],
      {
        beforeScreenshot: async (p) => {
          await p
            .getByTestId("managed-site-channels-migration-mode-button")
            .waitFor({ state: "visible" })
          await p.waitForSelector("table, [role='table'], tr", {
            timeout: 8000,
          })
          const settings = JSON.parse(
            await fs.readFile(
              path.join(root, "src/locales", locale.ui, "settings.json"),
              "utf8",
            ),
          )
          await p
            .getByRole("combobox", {
              name: settings.managedSite.siteTypeLabel,
              exact: true,
            })
            .click()
          await p.getByRole("listbox").waitFor({ state: "visible" })
        },
      },
    )

    // 12. Managed Site Model Sync
    await capturePage(
      "sync",
      "managedSiteModelSync",
      DOC_SCREENSHOT_PAGES.sync[0],
      {
        frameHeight: 1200,
        beforeScreenshot: async (p) => {
          await p.waitForSelector("table, [role='table'], tr", {
            timeout: 8000,
          })
        },
      },
    )
  } finally {
    await context.close()
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {})
  }
}

/** Read the same localized labels used by both export entry points. */
async function readKeyManagementCopy(language) {
  return JSON.parse(
    await fs.readFile(
      path.join(root, "src/locales", language, "keyManagement.json"),
      "utf8",
    ),
  )
}

/** Both the key list and the credential library expose the same destinations. */
async function openExportMenu(page, testId) {
  const trigger = page.getByTestId(testId).first()
  await trigger.click()
  const menu = page.getByRole("menu")
  await menu.waitFor({ state: "visible" })
  if ((await menu.getByRole("menuitem").count()) !== 7) {
    throw new Error("Expected all seven documentation export destinations")
  }
  return { trigger, menu }
}

/** Keep the credential card's export icon and the entire dropdown in one crop. */
async function captureExportMenu(page, savePath, language) {
  const { trigger, menu } = await openExportMenu(
    page,
    "api-credential-profile-export-menu-button",
  )
  await waitForDocVisuals(page)
  const copy = await readKeyManagementCopy(language)
  const cherry = menu.getByRole("menuitem", {
    name: copy.actions.useInCherry,
    exact: true,
  })
  if (!(await menu.getByRole("menuitem").first().and(cherry).isVisible())) {
    throw new Error("Expected Cherry Studio first in the localized export menu")
  }
  const button = await trigger.boundingBox()
  const dropdown = await menu.boundingBox()
  if (!button || !dropdown || dropdown.y < button.y + button.height) {
    throw new Error("Expected the full export menu below its trigger")
  }
  // Render this detail at 2x without changing the batch's device scale.
  const session = await page.context().newCDPSession(page)
  const { data } = await session.send("Page.captureScreenshot", {
    clip: {
      // Leave the toolbar separator to the right of the export button out.
      x: dropdown.x - 12,
      y: button.y - 10,
      width: dropdown.width + 20,
      height: dropdown.y + dropdown.height - button.y + 44,
      scale: 2,
    },
  })
  await fs.mkdir(path.dirname(savePath), { recursive: true })
  await fs.writeFile(savePath, Buffer.from(data, "base64"))
}

/** Run a doc-capture spec and collect its registered images. */
async function captureE2eScreenshots(pageName, spec, localeKey, outputBase) {
  const shotDir = await fs.mkdtemp(
    path.join(os.tmpdir(), `wxt-doc-shot-${localeKey}-`),
  )

  console.log(`\nRendering [${pageName}] (${localeKey}) via E2E harness...`)

  try {
    await runCommand(
      process.execPath,
      [
        path.join(root, "node_modules/@playwright/test/cli.js"),
        "test",
        spec,
        "--project=chromium",
        "--no-deps",
        "--reporter=line",
      ],
      {
        env: {
          ...process.env,
          AAH_DOC_SHOT_DIR: shotDir,
          AAH_DOC_SHOT_LOCALE: localeKey,
        },
      },
    )

    const names = DOC_SCREENSHOT_PAGES[pageName]
    const produced = new Set(await fs.readdir(shotDir))
    const missing = names.filter((name) => !produced.has(name))
    if (missing.length)
      throw new Error(`${pageName} capture is missing: ${missing.join(", ")}`)

    await fs.mkdir(outputBase, { recursive: true })
    for (const name of names) {
      await fs.copyFile(path.join(shotDir, name), path.join(outputBase, name))
      console.log(`  wrote ${name}`)
    }
  } finally {
    await fs.rm(shotDir, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * Run a child process and reject with its stderr tail when it exits non-zero.
 */
function runCommand(command, args, { env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    })

    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk
      process.stdout.write(chunk)
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk
      process.stderr.write(chunk)
    })

    child.on("error", reject)
    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout)
        return
      }
      reject(
        new Error(
          `${command} ${args.join(" ")} exited with ${code}\n${stderr.slice(-2000)}`,
        ),
      )
    })
  })
}

/** Validate capture selections before launching the requested locale batches. */
async function main() {
  const args = process.argv.slice(2)
  let langArg = "all"
  let pagesArg = null

  for (const arg of args) {
    if (arg.startsWith("--output=")) {
      screenshotOutputRoot = path.resolve(root, arg.slice("--output=".length))
    } else if (arg.startsWith("--lang=")) {
      langArg = arg.split("=")[1].toLowerCase()
    } else if (arg.startsWith("--pages=")) {
      pagesArg = new Set(
        arg
          .split("=")[1]
          .split(",")
          .map((s) => s.trim().toLowerCase()),
      )
    }
  }

  if (
    pagesArg &&
    [...pagesArg].some((page) => !Object.hasOwn(DOC_SCREENSHOT_PAGES, page))
  ) {
    throw new Error(
      "Unknown page; expected one of " +
        Object.keys(DOC_SCREENSHOT_PAGES).join(", "),
    )
  }

  const selected =
    langArg === "all"
      ? Object.keys(LOCALES)
      : [
          DOC_SCREENSHOT_LANGUAGE_ALIASES[langArg] ??
            (Object.hasOwn(LOCALES, langArg) ? langArg : undefined),
        ]
  const pages = [...(pagesArg ?? Object.keys(DOC_SCREENSHOT_PAGES))]
  const optionsPages = new Set(
    pages.filter((page) => !DOC_SCREENSHOT_E2E_SPECS.has(page)),
  )

  for (const localeKey of selected) {
    if (!localeKey) {
      throw new Error(
        `Unsupported --lang=${langArg}; expected one of all, zh, en, ja`,
      )
    }
    if (optionsPages.size) await renderOptionsBatch(localeKey, optionsPages)
    const outputBase = path.join(
      screenshotOutputRoot,
      LOCALES[localeKey].output,
    )
    for (const page of pages) {
      const spec = DOC_SCREENSHOT_E2E_SPECS.get(page)
      if (spec) await captureE2eScreenshots(page, spec, localeKey, outputBase)
    }
  }

  console.log("\n✅ All screenshots generated successfully.")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
