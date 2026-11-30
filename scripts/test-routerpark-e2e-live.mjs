import { randomUUID } from "node:crypto"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { runScenarioWithCleanup } from "../e2e/utils/scenarioErrors.ts"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accountTestIds,
  getAccountManagementListItemTestId,
} from "../src/features/AccountManagement/testIds.ts"
import {
  ROUTERPARK_WEB_ORIGIN,
  SITE_TYPES,
} from "../src/services/accountSiteDefinitions/identifiers.ts"
import { connectWorktreeExtension } from "./cdp/client.mjs"
import { applyIsolateFlag } from "./cdp/dev-profile.mjs"
import { finalizeLiveSuiteReport, runLiveSuites } from "./cdp/live-suites.mjs"
import { getAccounts } from "./cdp/sandbox.mjs"
import { dismissModals, openExtensionPage } from "./cdp/ui-driver.mjs"
import { UI_SCENARIO_STATUSES } from "./cdp/ui-scenarios.mjs"
import { runRouterParkCheckIn } from "./suites/routerpark/checkin.mjs"
import { runRouterParkKeys } from "./suites/routerpark/keys.mjs"
import { runRouterParkOnboarding } from "./suites/routerpark/onboarding.mjs"
import { runRouterParkProbe } from "./suites/routerpark/protocol.mjs"
import { runRouterParkAccountSurfaces } from "./suites/routerpark/surfaces.mjs"

const CHECKIN_COVERAGE_CASES = [
  "checkin.discovery",
  "checkin.status",
  "checkin.grant",
  "checkin.grant.reward",
  "checkin.grant.readback",
]

const HELP = `
Router Park 现场验收运行器 (CDP)

用法:
  pnpm e2e:cdp:routerpark -- [选项]
  node scripts/test-routerpark-e2e-live.mjs [选项]

选项:
  --suite=<id>         all (默认) | protocol | onboarding | surfaces | keys | checkin
  --isolate            使用当前 worktree 的隔离调试浏览器 profile
  --mutate             允许一次性密钥的创建/编辑/删除
  --execute            允许提交当天签到（不可撤销的一次性发放）
  --extension-path=<p> 精确构建路径 (默认 .output/chrome-mv3)
  --cdp=<url>          CDP 调试端口 (默认按 --isolate 解析)
  --evidence-dir=<p>   运行目录的父路径（默认 .scratch/routerpark-adaptation/artifacts/）
  --help, -h           显示帮助

每个套件的每个分支都会登记为 passed / failed / blocked / not_run / not_selected。
缺少前提（未登录控制台、未传 --mutate/--execute）显示为 blocked 并以非零状态退出，
不会汇总成"全部通过"。密钥创建的资源在套件结束时删除并回读清单。
当天已签到时记录状态校验结果，当日新领取的覆盖记为 not_run。
`

export function parseArgs(args) {
  applyIsolateFlag(args)
  const options = {
    suite: "all",
    mutate: false,
    execute: false,
    extensionPath: path.resolve(".output/chrome-mv3"),
    evidenceDir: process.env.ROUTERPARK_EVIDENCE_DIR || undefined,
  }
  for (const arg of args) {
    if (arg.startsWith("--suite=")) options.suite = arg.slice(8).toLowerCase()
    else if (arg === "--mutate") options.mutate = true
    else if (arg === "--execute") options.execute = true
    else if (arg.startsWith("--extension-path="))
      options.extensionPath = path.resolve(arg.slice(17))
    else if (arg.startsWith("--evidence-dir="))
      options.evidenceDir = arg.slice(15)
    else if (arg.startsWith("--cdp=")) options.cdp = arg.slice(6)
    else if (arg === "--help" || arg === "-h") {
      console.log(HELP)
      process.exit(0)
    }
  }
  const suites = [
    "all",
    "protocol",
    "onboarding",
    "surfaces",
    "keys",
    "checkin",
  ]
  if (!suites.includes(options.suite))
    throw new Error(`Invalid suite; use ${suites.join(", ")}`)
  return options
}

/** Console identity through the real session route, before any UI stage. */
async function readConsoleIdentity(site) {
  return site.evaluate(async () => {
    const response = await fetch("/api/auth/session", {
      credentials: "include",
      cache: "no-store",
    })
    const body = await response.json()
    return body?.user?.id ? String(body.user.id) : null
  })
}

export async function main(args = process.argv.slice(2)) {
  const config = parseArgs(args)
  const run = {
    dev: null,
    site: null,
    accountId: null,
    identity: null,
    page: null,
    accountName: null,
    connectError: undefined,
  }
  const environment = {
    targetUrl: ROUTERPARK_WEB_ORIGIN,
    extensionPath: config.extensionPath,
    mutate: config.mutate,
    execute: config.execute,
  }
  const captureFor = (evidenceDir, label) => async (name, page) => {
    if (!page) return
    const file = path.resolve(evidenceDir, `${label}-${name}.png`)
    await page.screenshot({ path: file, animations: "disabled" })
    return file
  }
  // The run owns only the account matching all four fields, including its
  // unique name. This also works if the save persisted before the UI failed.
  const readOwnedAccounts = async () =>
    run.accountName
      ? (await getAccounts(run.dev.serviceWorker)).filter(
          (account) =>
            account.site_name === run.accountName &&
            account.site_type === SITE_TYPES.ROUTERPARK &&
            account.site_url === ROUTERPARK_WEB_ORIGIN &&
            String(account.account_info?.id) === run.identity,
        )
      : []
  const connect = async () => {
    if (run.connectError) throw run.connectError
    if (run.dev) return run.dev
    run.dev = await connectWorktreeExtension({
      cdpUrl: config.cdp,
      extensionPath: config.extensionPath,
    })
    run.dev.context.setDefaultTimeout(30000)
    run.dev.context.setDefaultNavigationTimeout(60000)
    environment.extensionId = run.dev.extensionId
    run.site = await run.dev.context.newPage()
    await run.site.goto(ROUTERPARK_WEB_ORIGIN, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    })
    run.identity = await readConsoleIdentity(run.site)
    if (!run.identity)
      throw new Error(
        "Router Park console session required in the selected profile; sign in at https://routerpark.com",
      )
    return run.dev
  }
  // Prerequisites are evaluated before any suite runs, so the session state has
  // to be established here: a missing console login then stays visible as
  // `blocked` for every suite instead of failing the run without a report.
  try {
    await connect()
  } catch (error) {
    run.connectError = error
  }
  const sessionPrerequisite = () =>
    run.identity
      ? undefined
      : (run.connectError?.message ??
        "Router Park console session in the selected profile")
  const provisionAccount = async ({
    evidenceDir,
    captureOnboarding = false,
  }) => {
    await connect()
    const page = await openExtensionPage({
      context: run.dev.context,
      extensionId: run.dev.extensionId,
      route: "options.html#account",
      language: "en",
      viewport: { width: 1440, height: 1000 },
      dismissUpdateLog: true,
    })
    run.page = page
    const capturePage = captureFor(evidenceDir, "onboarding")
    const capture = captureOnboarding
      ? (name) => capturePage(name, page)
      : undefined
    await capture?.("before")
    run.accountName = `AAH RouterPark acceptance ${randomUUID()}`
    const outcome = await runRouterParkOnboarding({
      page,
      extensionId: run.dev.extensionId,
      serviceWorker: run.dev.serviceWorker,
      origin: ROUTERPARK_WEB_ORIGIN,
      identity: run.identity,
      accountName: run.accountName,
      readSavedAccount: async () => (await readOwnedAccounts())[0],
      site: run.site,
      capture,
      allowAutomaticExecution:
        config.execute && ["all", "checkin"].includes(config.suite),
      verifyWithoutTab: captureOnboarding,
    })
    run.accountId = outcome.accountId
    return outcome.rows
  }

  const requireAccount = async (evidenceDir) => {
    if (run.accountId) return undefined
    if (config.suite === "all") return "Onboarding did not save an account"
    await provisionAccount({ evidenceDir })
  }

  const suites = [
    {
      id: "protocol",
      covers: ["routerpark.protocol"],
      prerequisite: sessionPrerequisite,
      run: async ({ evidenceDir }) => {
        await connect()
        return runRouterParkProbe({
          site: run.site,
          evidenceDir,
        })
      },
    },
    {
      id: "onboarding",
      covers: ["routerpark.onboarding", "routerpark.detection"],
      prerequisite: sessionPrerequisite,
      run: (context) =>
        provisionAccount({ ...context, captureOnboarding: true }),
    },
    {
      id: "surfaces",
      covers: [
        "routerpark.balance",
        "routerpark.usage",
        "routerpark.invite",
        "routerpark.models",
      ],
      prerequisite: sessionPrerequisite,
      run: async ({ evidenceDir }) => {
        const accountBlocked = await requireAccount(evidenceDir)
        if (accountBlocked) return { blocked: accountBlocked }
        return runRouterParkAccountSurfaces({
          context: run.dev.context,
          extensionId: run.dev.extensionId,
          serviceWorker: run.dev.serviceWorker,
          accountId: run.accountId,
          identity: run.identity,
          origin: ROUTERPARK_WEB_ORIGIN,
          site: run.site,
          capture: captureFor(evidenceDir, "surfaces"),
        })
      },
    },
    {
      id: "keys",
      covers: ["routerpark.keys"],
      prerequisite: sessionPrerequisite,
      run: async ({ evidenceDir }) => {
        if (!config.mutate && config.suite !== "all")
          return {
            blocked:
              "Pass --mutate to exercise disposable key create/edit/delete",
          }
        const accountBlocked = await requireAccount(evidenceDir)
        if (accountBlocked) return { blocked: accountBlocked }
        return runRouterParkKeys({
          config,
          context: run.dev.context,
          extensionId: run.dev.extensionId,
          accountId: run.accountId,
          site: run.site,
          runName: `AAH RouterPark ${Date.now().toString(36)}`,
          inventory: async () =>
            run.site.evaluate(async () => {
              const response = await fetch("/api/user/api-keys", {
                credentials: "include",
                cache: "no-store",
              })
              return response.json()
            }),
          capture: captureFor(evidenceDir, "keys"),
        })
      },
    },
    {
      id: "checkin",
      covers: CHECKIN_COVERAGE_CASES,
      prerequisite: sessionPrerequisite,
      run: async ({ evidenceDir }) => {
        const accountBlocked = await requireAccount(evidenceDir)
        if (accountBlocked) return { blocked: accountBlocked }
        const rows = await runRouterParkCheckIn({
          config,
          context: run.dev.context,
          extensionId: run.dev.extensionId,
          serviceWorker: run.dev.serviceWorker,
          accountId: run.accountId,
          site: run.site,
          capture: captureFor(evidenceDir, "checkin"),
        })
        if (rows.noGrant) environment.checkinGrant = "already-checked-today"
        const reason = rows.noGrant
          ? "Already checked in today. Fresh grant was not exercised."
          : rows.blocked
        return {
          coverage: CHECKIN_COVERAGE_CASES.flatMap((id) => {
            if (rows[id]) return [{ id, status: rows[id] }]
            return reason
              ? [{ id, status: UI_SCENARIO_STATUSES.NotRun, reason }]
              : []
          }),
        }
      },
    },
  ]

  /** Removes the account this run created; keeps any pre-existing one. */
  const removeOwnedAccount = async () => {
    for (const account of await readOwnedAccounts()) {
      const page = await openExtensionPage({
        context: run.dev.context,
        extensionId: run.dev.extensionId,
        route: "options.html#account",
        language: "en",
        viewport: { width: 1440, height: 1000 },
        dismissUpdateLog: true,
      })
      try {
        await page.reload()
        await dismissModals(page)
        const row = page.getByTestId(
          getAccountManagementListItemTestId(account.id),
        )
        await row.waitFor({ state: "visible", timeout: 60000 })
        await row.hover()
        await row.getByTestId(accountTestIds.rowMoreActionsButton).click()
        await page.getByTestId(accountTestIds.rowDeleteMenuItem).click()
        await page.getByTestId(accountTestIds.deleteConfirmButton).click()
        const deadline = Date.now() + 60000
        while (
          (await getAccounts(run.dev.serviceWorker)).some(
            (candidate) => candidate.id === account.id,
          )
        ) {
          if (Date.now() > deadline)
            throw new Error(`owned account was not removed: ${account.id}`)
          await page.waitForTimeout(500)
        }
      } finally {
        await page.close().catch(() => {})
      }
    }
  }

  let report
  let lifecycleError
  try {
    await runScenarioWithCleanup({
      run: async () => {
        report = await runLiveSuites({
          deferCompletion: true,
          suite: config.suite,
          environment,
          feature: "routerpark-adaptation",
          evidenceDir: config.evidenceDir,
          suites: suites.map((suite) => ({
            ...suite,
            run: async (context) => {
              const outcome = await suite.run(context)
              return outcome?.coverage ? outcome : flattenRows(outcome)
            },
          })),
        })
      },
      finalizers: [
        removeOwnedAccount,
        async () => {
          await run.page?.close().catch(() => {})
          await run.site?.close().catch(() => {})
          if (run.dev) await run.dev.close()
        },
      ],
      cleanupMessage: "Router Park acceptance cleanup failed",
      failureMessage: "Router Park acceptance and cleanup failed",
    })
  } catch (error) {
    lifecycleError = error
  }
  if (!report)
    throw (
      lifecycleError ??
      new Error("Router Park run ended without a suite report")
    )
  return finalizeLiveSuiteReport(report, lifecycleError)
}

/** Only explicit row statuses count; suite summaries carry observed facts. */
const ROW_STATUSES = new Set([
  "passed",
  "failed",
  "blocked",
  "not_run",
  "not_applicable",
])

/**
 * Suite callbacks return one summary object; a `blocked` reason becomes an
 * incomplete result, and any row that is not `passed` is reported by the
 * aggregator. A whole-suite exception is still a failure.
 */
function flattenRows(result) {
  if (!result) return undefined
  const blocked = []
  if (typeof result.blocked === "string") blocked.push(result.blocked)
  const incomplete = Object.entries(result)
    .filter(([key, status]) => key !== "blocked" && ROW_STATUSES.has(status))
    // An excluded branch with contract evidence is not a gap.
    .filter(([, status]) => !["passed", "not_applicable"].includes(status))
    .map(([name, status]) => `${name} (${status})`)
  blocked.push(...incomplete)
  return blocked.length
    ? { skipped: true, reason: blocked.join(", ") }
    : undefined
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { loadLocalEnv } = await import("./utils/local-env.mjs")
  loadLocalEnv()
  main().catch((error) => {
    console.error("\n❌ Router Park acceptance failed:", error.message)
    process.exit(1)
  })
}
