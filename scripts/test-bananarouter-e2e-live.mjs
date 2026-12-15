import { createHash } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { runScenarioWithCleanup } from "../e2e/utils/scenarioErrors.ts"
import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "../src/features/AccountManagement/testIds.ts"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "../src/features/TokenProvisioning/testIds.ts"
import { connectWorktreeExtension, defaultCdpUrl } from "./cdp/client.mjs"
import { applyIsolateFlag } from "./cdp/dev-profile.mjs"
import { finalizeLiveSuiteReport, runLiveSuites } from "./cdp/live-suites.mjs"
import { getAccounts, withUiCreatedAccount } from "./cdp/sandbox.mjs"
import { preflightSession } from "./cdp/session-preflight.mjs"
import { configureExtensionPage, createUiCapture } from "./cdp/ui-driver.mjs"
import { runBananarouterProbe } from "./suites/bananarouter/probe.mjs"
import { runBananarouterUiTest } from "./suites/bananarouter/ui.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

const CONSOLE_ORIGIN = "https://bananarouter.com"
const SUITE_IDS = ["probe", "ui"]

export function parseArgs(args) {
  let suite = "all"
  let extensionPath = path.resolve(
    args.includes("--prod") ? ".output/chrome-mv3" : ".output/chrome-mv3-dev",
  )
  // Resolve the default port after the flag pass so `--isolate` is honored.
  applyIsolateFlag(args)
  let cdpUrl = process.env.CDP_URL || defaultCdpUrl()

  for (const arg of args) {
    if (arg === "--list") {
      console.log(SUITE_IDS.join("\n"))
      process.exit(0)
    }
    if (arg.startsWith("--suite=")) suite = arg.slice(8).toLowerCase()
    else if (arg.startsWith("--extension-path="))
      extensionPath = path.resolve(arg.slice(17))
    else if (arg.startsWith("--cdp=")) cdpUrl = arg.slice(6)
    else if (arg === "--help" || arg === "-h") {
      console.log(`
BananaRouter 现场验收运行器 (CDP & Protocol Probe)

用法:
  pnpm e2e:cdp:bananarouter -- --isolate [--suite=<id>]
  pnpm e2e:cdp:bananarouter -- --list

套件:
  probe  只读协议：公开模型目录、非 New API 家族、Bearer-only 鉴权
  ui     依赖链式 UI 验收：普通添加账号 → 自动识别 → 校验 → 保存 → 刷新 →
         密钥清单/创建/重开/编辑保留/启用禁用/取消/删除 → 模型目录与价格
  all    全部已注册套件（默认）

说明:
  密钥阶段会创建并删除一次性令牌，结束后用服务商清单核对无残留。缺少控制台
  会话时 ui 套件标记为 blocked 并以非零退出，不会退化为其他认证方式。
  报告与证据保存在 .scratch/bananarouter-adaptation/artifacts/。
`)
      process.exit(0)
    }
  }

  if (![...SUITE_IDS, "all"].includes(suite))
    throw new Error(`Invalid suite; use all, ${SUITE_IDS.join(", ")}`)
  return { suite, cdpUrl, extensionPath }
}

/** Resolve console cookies in the selected dev profile, reusing an existing login. */
async function ensureConsoleSession(dev, createdPages) {
  const site = await dev.context.newPage()
  createdPages.push(site)
  await site.goto(`${CONSOLE_ORIGIN}/console/dashboard`, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  })
  const readConsoleToken = () =>
    site.evaluate(() => {
      const match = document.cookie.match(/(?:^|; )nbp_access_token=([^;]+)/)
      return match ? decodeURIComponent(match[1]) : ""
    })
  let verifiedToken
  const probe = async () => {
    const token = await readConsoleToken()
    if (!token) return { status: "unauthenticated" }
    const result = await site.evaluate(async (bearer) => {
      const response = await fetch("/api/user/profile", {
        headers: { Authorization: `Bearer ${bearer}` },
        signal: AbortSignal.timeout(10_000),
        redirect: "error",
      })
      if (response.status === 401) return { status: "unauthenticated" }
      if (!response.ok)
        return { status: "error", reason: `http-${response.status}` }
      const body = await response.json()
      return typeof body.id === "number"
        ? { status: "authenticated", identity: String(body.id) }
        : { status: "error", reason: "invalid-identity" }
    }, token)
    if (result.status === "authenticated") verifiedToken = token
    return result
  }

  const readiness = await preflightSession({ probeTarget: probe })
  if (readiness.target.status === "unauthenticated") return null
  if (readiness.target.status === "error")
    throw new Error(
      `BananaRouter profile preflight failed: ${readiness.target.reason}`,
    )
  if (readiness.status !== "ready" || !verifiedToken)
    throw new Error(`BananaRouter session is not ready: ${readiness.status}`)
  return {
    site,
    userId: readiness.target.identity,
    consoleToken: verifiedToken,
  }
}

/** Hash the built manifest so the report identifies the exact extension build. */
async function buildIdentity(extensionPath) {
  try {
    const manifest = await fs.readFile(
      path.join(extensionPath, "manifest.json"),
      "utf8",
    )
    return {
      extensionPath,
      manifestSha256: createHash("sha256").update(manifest).digest("hex"),
    }
  } catch {
    return { extensionPath, manifestSha256: null }
  }
}

export async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args)
  const evidenceDir = path.resolve(
    process.env.BANANAROUTER_EVIDENCE_DIR ||
      `.scratch/bananarouter-adaptation/artifacts/cdp-${Date.now()}`,
  )
  const evidence = {
    worktree: process.cwd(),
    checkedAt: new Date().toISOString(),
    checks: [],
  }
  const check = (name, detail) => {
    evidence.checks.push({ name, ...(detail ? { detail } : {}) })
    console.log(`+ ${name}`)
  }

  let dev
  const createdPages = []
  const environment = {
    targetUrl: CONSOLE_ORIGIN,
    cdpUrl: options.cdpUrl,
    ...(await buildIdentity(options.extensionPath)),
  }

  let sessionPromise
  const session = () =>
    (sessionPromise ??= (async () => {
      dev = await connectWorktreeExtension({
        cdpUrl: options.cdpUrl,
        extensionPath: options.extensionPath,
      })
      environment.extensionId = dev.extensionId
      return ensureConsoleSession(dev, createdPages)
    })())

  let report
  let lifecycleError
  try {
    await runScenarioWithCleanup({
      run: async () => {
        report = await runLiveSuites({
          deferCompletion: true,
          suite: options.suite,
          evidenceDir,
          environment,
          suites: [
            {
              id: "probe",
              covers: ["bananarouter.protocol"],
              run: async () => {
                const prepared = await session()
                if (!prepared) return runBananarouterProbe()
                return runBananarouterProbe({
                  consoleToken: prepared.consoleToken,
                })
              },
            },
            {
              id: "ui",
              covers: [
                "bananarouter.onboarding",
                "bananarouter.keys",
                "bananarouter.catalog",
              ],
              run: async ({ evidenceDir }) => {
                const prepared = await session()
                if (!prepared)
                  return {
                    skipped: true,
                    reason: "BananaRouter console sign-in required",
                  }
                const { site, userId, consoleToken } = prepared
                // A pre-existing saved account for this identity would let the
                // UI checks reuse it instead of proving ordinary onboarding.
                const ensureNoSavedAccount = async () => {
                  const existing = (
                    await getAccounts(dev.serviceWorker)
                  ).filter(
                    (account) =>
                      account.site_type === "bananarouter" &&
                      new URL(account.site_url).origin === CONSOLE_ORIGIN &&
                      String(account.account_info?.id) === userId,
                  )
                  if (existing.length)
                    throw new Error(
                      "bananarouter acceptance needs a profile without a saved account for this identity",
                    )
                }
                const ui = await dev.context.newPage()
                createdPages.push(ui)
                await configureExtensionPage(ui, {
                  language: "en",
                  viewport: { width: 1600, height: 1000 },
                })
                await ui.emulateMedia({ reducedMotion: "reduce" })
                const capture = createUiCapture({
                  page: ui,
                  directory: evidenceDir,
                  bringToFront: true,
                  mask: [
                    ui.getByTestId(accounts.accessTokenInput),
                    ui.getByTestId(provisioning.oneTimeKeyInput),
                  ],
                })
                return runBananarouterUiTest({
                  ...dev,
                  ui,
                  site,
                  userId,
                  consoleToken,
                  ensureNoSavedAccount,
                  evidenceDir,
                  capture,
                  check,
                  withAccount: (dialog, work) =>
                    withUiCreatedAccount(
                      dev.serviceWorker,
                      async (name) => {
                        await dialog
                          .getByTestId(accounts.siteNameInput)
                          .fill(name)
                        await dialog
                          .getByTestId(accounts.confirmAddButton)
                          .click()
                      },
                      work,
                    ),
                })
              },
            },
          ],
        })
      },
      finalizers: [
        async () => {
          if (!report) return
          const evidenceDir = path.dirname(report.reportFile)
          const extensionId = environment.extensionId ?? null
          await fs.writeFile(
            path.join(evidenceDir, "evidence.json"),
            JSON.stringify({ ...evidence, extensionId }, null, 2),
          )
          console.log(`Evidence: ${evidenceDir}`)
        },
        async () => {
          const results = await Promise.allSettled(
            createdPages.reverse().map(async (page) => page.close()),
          )
          const failures = results.flatMap((result) =>
            result.status === "rejected" ? [result.reason] : [],
          )
          if (failures.length)
            throw new AggregateError(failures, "BananaRouter page close failed")
        },
        async () => {
          if (dev) await dev.close()
        },
      ],
      cleanupMessage: "Live CDP connection cleanup failed",
      failureMessage: "Live suites and cleanup failed",
    })
  } catch (error) {
    lifecycleError = error
  }
  if (!report)
    throw (
      lifecycleError ??
      new Error("BananaRouter run ended without a suite report")
    )
  return finalizeLiveSuiteReport(report, lifecycleError)
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  loadLocalEnv()
  main().catch((err) => {
    console.error("\n❌ 测试运行失败:", err.message)
    process.exit(1)
  })
}
