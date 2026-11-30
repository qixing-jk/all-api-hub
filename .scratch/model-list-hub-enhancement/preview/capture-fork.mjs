// Render the unmodified fork UI in a disposable browser with synthetic sources.
import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { chromium } from "playwright"

import { createCdpRunDirectory } from "../../../scripts/cdp/run-directory.mjs"

const [forkCheckout, ...extra] = process.argv.slice(2)
if (!forkCheckout || extra.length)
  throw new Error("Usage: node capture-fork.mjs <built fork checkout>")
const root = path.resolve(forkCheckout)
const expectedRevision = "12b2a72b22bf5753545b6664d41ddea0289414dd"
const out = await createCdpRunDirectory(
  "model-list-hub-enhancement",
  "fork-preview",
)
const reportFile = path.join(out, "fork-capture.json")
const baseReport = {
  fork: "kim2020112/all-api-hub",
  sha: expectedRevision,
  output: out,
  startedAt: new Date().toISOString(),
  status: "pending",
  screenshots: [],
}
await fs.writeFile(reportFile, JSON.stringify(baseReport, null, 2), {
  flag: "wx",
})
const git = (...args) =>
  execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim()
const extension = path.join(root, ".output", "chrome-mv3")
let profile
let context
let stage = "validate fork checkout"
try {
  if (
    git("rev-parse", "HEAD") !== expectedRevision ||
    git("status", "--porcelain", "--untracked-files=no")
  ) {
    throw new Error(
      `Build a clean copy of the fork at ${expectedRevision} first`,
    )
  }
  await fs.access(path.join(extension, "manifest.json"))
  stage = "launch browser"
  profile = await fs.mkdtemp(path.join(os.tmpdir(), "modelhub-demo-"))
  context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    locale: "zh-CN",
    viewport: { width: 1600, height: 980 },
    deviceScaleFactor: 1.5,
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
    ignoreDefaultArgs: ["--disable-extensions"],
  })
  await context.route(/^https?:/, (route) => route.abort())
  const worker =
    context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))
  const id = new URL(worker.url()).host
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(`chrome-extension://${id}/options.html#overview`)
  await page.waitForTimeout(1800)
  stage = "capture fork favorites"
  const now = Date.now()
  const models = [
    "gpt-4o",
    "claude-3-5-sonnet",
    "gemini-1.5-pro",
    "gpt-4o-mini",
  ]
  const definitions = [
    ["demo-north", "北辰 API（演示）", "default", 0.12, 0, 0.38, 800, 63],
    ["demo-star", "星桥 API（演示）", "standard", 0.2, 42.1, 0.64, 620, 71],
    ["demo-cloud", "云帆 API（演示）", "premium", 0.3, 18.5, 0.96, 480, 86],
    ["demo-mountain", "远山 API（演示）", "default", 0.25, 8.3, 0.8, 1450, 38],
    ["demo-sail", "青帆 API（演示）", "default", 0.18, null, 0.58, null, null],
  ]
  const manual = {}
  const benchmarks = {}
  const groups = {}
  for (const [
    sourceId,
    name,
    group,
    ratio,
    balance,
    price,
    first,
    speed,
  ] of definitions) {
    manual[sourceId] = {
      id: sourceId,
      profileId: `${sourceId}-profile`,
      name,
      normalizedBaseUrl: `https://${sourceId}.example.invalid`,
      groupName: group,
      groupRatio: ratio,
      ...(balance !== null ? { balanceUsd: balance } : {}),
      models: models.map((modelName, i) => ({
        modelName,
        normalizedName: modelName,
        type: "text",
        priceUsd: Number((price * [1, 1.7, 0.6, 0.1][i]).toFixed(4)),
        billingUnit: "token-million",
      })),
      createdAt: now,
      updatedAt: now,
    }
    for (const model of models) {
      if (first !== null)
        benchmarks[`manual:${sourceId}:${group}:${model}`] = {
          status: "success",
          testedAt: now,
          firstTokenMs: first,
          overallTokensPerSecond: speed,
          generationTokensPerSecond: speed + 8,
          completionTokens: 128,
          tokenCountSource: "usage",
          totalDurationMs: Math.round((128 / speed) * 1000),
        }
    }
    const groupId = `manual:${sourceId}:${group}`
    groups[groupId] = {
      id: groupId,
      sourceType: "manual",
      sourceId,
      profileId: `${sourceId}-profile`,
      providerName: name,
      baseUrl: manual[sourceId].normalizedBaseUrl,
      groupName: group,
      groupRatio: ratio,
      priceUsd: price,
      balanceUsd: balance,
      selectedModel: "gpt-4o",
      models: models.map((modelName) => ({
        modelName,
        normalizedName: modelName,
        type: "text",
        enabled: true,
      })),
      order: Object.keys(groups).length,
      updatedAt: now,
      lastConnectivity: {
        status: first === null ? "unknown" : "reachable",
        checkedAt: now,
        modelCount: 4,
      },
    }
    if (first !== null)
      benchmarks[`test:${encodeURIComponent(groupId)}:gpt-4o`] =
        benchmarks[`manual:${sourceId}:${group}:gpt-4o`]
  }
  await page.evaluate(
    async ({ manual, benchmarks, groups, models }) => {
      const { chrome } = globalThis
      await navigator.locks.request("all-api-hub:model-hub", async () => {
        await chrome.storage.local.set(
          Object.fromEntries(
            Object.entries({
              model_hub_preferences: {
                identityVersion: 3,
                viewMode: "favorites",
                sortMode: "price-asc",
                favoriteModels: models.map((modelName) => ({
                  modelName,
                  normalizedName: modelName,
                  type: "text",
                })),
                excludedSourceUrls: [],
                selectedTokenIds: {},
              },
              model_hub_manual_sources_v1: manual,
              model_hub_benchmark_results_v3: benchmarks,
              model_hub_test_groups_v3: groups,
            }).map(([key, value]) => [key, JSON.stringify(value)]),
          ),
        )
      })
      await navigator.locks.request(
        "all-api-hub:user-preferences",
        async () => {
          const raw = (await chrome.storage.local.get("user_preferences"))
            .user_preferences
          const prefs = typeof raw === "string" ? JSON.parse(raw) : (raw ?? {})
          await chrome.storage.local.set({
            user_preferences: JSON.stringify({
              ...prefs,
              language: "zh-CN",
              themeMode: "dark",
              openChangelogOnUpdate: false,
              autoRefresh: false,
            }),
          })
        },
      )
      localStorage.setItem("i18nextLng", "zh-CN")
    },
    { manual, benchmarks, groups, models },
  )
  await page.goto(`chrome-extension://${id}/options.html#modelHub`)
  await page.reload()
  await page
    .getByRole("heading", { name: "模型筛选", exact: true })
    .waitFor({ timeout: 30000 })
  await page.getByText("星桥 API（演示）", { exact: true }).first().waitFor()
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await page.evaluate(() => {
    const banner = document.createElement("div")
    banner.textContent =
      "原 Fork 源码实跑 · 12b2a72b · 全部为演示来源 / 示例价格 / 预置测速记录，并非真实测量"
    banner.style.cssText =
      "position:fixed;bottom:12px;left:50%;transform:translateX(-50%);z-index:9999;background:#fff7db;color:#735215;padding:9px 18px;border:1px solid #dab970;border-radius:8px;font:13px system-ui;white-space:nowrap;pointer-events:none"
    document.body.appendChild(banner)
  })
  await page.screenshot({ path: path.join(out, "fork-favorites.png") })
  stage = "capture fork catalog"
  await page.getByRole("button", { name: "全部模型", exact: true }).click()
  await page.getByText("模型目录", { exact: true }).waitFor()
  await page.screenshot({ path: path.join(out, "fork-catalog.png") })
  stage = "capture fork testing"
  await page.getByRole("button", { name: /^模型测试/ }).click()
  await page.getByText("星桥 API（演示）", { exact: true }).first().waitFor()
  await page.screenshot({ path: path.join(out, "fork-testing.png") })
  stage = "write capture report"
  await fs.writeFile(
    reportFile,
    JSON.stringify(
      {
        ...baseReport,
        status: "passed",
        finishedAt: new Date().toISOString(),
        fork: "kim2020112/all-api-hub",
        sha: expectedRevision,
        sourceUiUnmodified: true,
        syntheticData: true,
        networkBlocked: true,
        errors,
        screenshots: [
          "fork-favorites.png",
          "fork-catalog.png",
          "fork-testing.png",
        ],
      },
      null,
      2,
    ),
  )
  console.log(JSON.stringify({ screenshots: 3, errors, output: out }))
} catch (error) {
  await fs.writeFile(
    reportFile,
    JSON.stringify(
      {
        ...baseReport,
        status: "failed",
        failedStage: stage,
        finishedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : String(error),
      },
      null,
      2,
    ),
  )
  throw error
} finally {
  try {
    await context?.close()
  } finally {
    if (profile) await fs.rm(profile, { recursive: true, force: true })
  }
}
