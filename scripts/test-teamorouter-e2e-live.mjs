/**
 * TeamoRouter site-specific acceptance against the current worktree's built
 * extension.
 *
 * Suites are independent and selectable:
 *   probe      read-only protocol probation on the live deployment
 *   onboarding ordinary detection → save → reopen → refresh path
 *   handoff    popup detection → persistent credential draft and native API Keys page
 *   keys       native key lifecycle, invite copy and the announcement feed
 *   models     model catalog and structured pricing rendering
 *   telemetry  saved API credential balance and usage refresh (no console login)
 *
 * `all` derives its selection from this registration; a missing prerequisite
 * (no saved account, no console session) leaves that suite incomplete instead
 * of producing an unqualified pass. The console session comes from the isolated
 * dev profile's own storage — the runner never logs it and never writes it into
 * account storage by hand.
 */
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { runScenarioWithCleanup } from "../e2e/utils/scenarioErrors.ts"
import { connectWorktreeExtension, defaultCdpUrl } from "./cdp/client.mjs"
import { applyIsolateFlag } from "./cdp/dev-profile.mjs"
import { runLiveSuites } from "./cdp/live-suites.mjs"
import { MissingTeamorouterConsoleSession } from "./suites/teamorouter/console.mjs"
import { runTeamorouterPopupHandoff } from "./suites/teamorouter/handoff.mjs"
import {
  cleanupTeamorouterKeys,
  runTeamorouterKeys,
} from "./suites/teamorouter/keys.mjs"
import { runTeamorouterModels } from "./suites/teamorouter/models.mjs"
import { runTeamorouterOnboarding } from "./suites/teamorouter/onboarding.mjs"
import { runTeamorouterProbe } from "./suites/teamorouter/probe.mjs"
import { runTeamorouterTelemetry } from "./suites/teamorouter/telemetry.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

const ALL_SUITES = "all"
const KEYS_SUITE = "keys"

function isMissingConsoleSession(error) {
  return (
    error instanceof MissingTeamorouterConsoleSession ||
    (error instanceof AggregateError &&
      error.errors.length > 0 &&
      error.errors.every(isMissingConsoleSession))
  )
}

/** One registration owns selection, coverage, dispatch and execution order. */
const SUITES = {
  probe: {
    covers: () => ["teamorouter.protocol"],
    run: runTeamorouterProbe,
  },
  onboarding: {
    covers: () => ["teamorouter.onboarding"],
    run: runTeamorouterOnboarding,
  },
  handoff: {
    covers: () => ["teamorouter.popup-credential-handoff"],
    run: runTeamorouterPopupHandoff,
  },
  [KEYS_SUITE]: {
    covers: ({ simulateReadbackFailure }) => [
      "teamorouter.keys",
      "teamorouter.invite",
      "teamorouter.announcements",
      "teamorouter.credential-profile-cleanup",
      ...(simulateReadbackFailure
        ? [
            "teamorouter.one-time-secret-after-readback-failure",
            "teamorouter.unattributed-secret-without-fabricated-link",
          ]
        : [
            "teamorouter.manual-api-key-onboarding",
            "teamorouter.dual-credential-preservation",
            "teamorouter.paired-credential-read-fallback",
            "teamorouter.unchanged-credential-note-save",
            "teamorouter.key-identity-candidate",
            "teamorouter.linked-key-disclosure",
            "teamorouter.current-credential-revoke-warning",
          ]),
    ],
    run: (environment, { simulateReadbackFailure }) => {
      const keyName = `aah-cdp-${randomUUID()}`
      const ownership = {}
      return runScenarioWithCleanup({
        run: () =>
          runTeamorouterKeys({
            ...environment,
            keyName,
            ownership,
            simulateReadbackFailure,
          }),
        finalizers: [
          () =>
            cleanupTeamorouterKeys({
              ...environment,
              ownedKeyNames: [keyName],
              ownership,
            }),
        ],
        cleanupMessage: "TeamoRouter run-owned key cleanup failed",
        failureMessage: "TeamoRouter key acceptance and cleanup failed",
      })
    },
  },
  telemetry: {
    covers: () => [
      "teamorouter.credential-telemetry-refresh",
      "teamorouter.credential-telemetry-persistence",
    ],
    run: runTeamorouterTelemetry,
  },
  models: {
    covers: () => ["teamorouter.models", "teamorouter.pricing"],
    run: runTeamorouterModels,
  },
}

export function parseArgs(args) {
  applyIsolateFlag(args)
  const options = {
    suite: ALL_SUITES,
    extensionPath: path.resolve(".output/chrome-mv3"),
    cdpUrl: process.env.CDP_URL || defaultCdpUrl(),
    evidenceDir: process.env.TEAMOROUTER_EVIDENCE_DIR || "",
    simulateReadbackFailure: false,
  }
  for (const arg of args) {
    if (arg === "--" || arg === "--isolate") continue
    if (arg.startsWith("--extension-path="))
      options.extensionPath = path.resolve(arg.slice(17))
    else if (arg.startsWith("--cdp=")) options.cdpUrl = arg.slice(6)
    else if (arg.startsWith("--suite="))
      options.suite = arg.slice(8).toLowerCase()
    else if (arg.startsWith("--evidence-dir="))
      options.evidenceDir = path.resolve(arg.slice(15))
    else if (arg === "--dev")
      options.extensionPath = path.resolve(".output/chrome-mv3-dev")
    else if (arg === "--simulate-key-readback-failure")
      options.simulateReadbackFailure = true
    else if (arg === "--help" || arg === "-h") {
      console.log(`
TeamoRouter 现场验收运行器 (CDP)

用法:
  pnpm e2e:cdp:teamorouter -- --isolate [选项]

选项:
  --suite=<${[...Object.keys(SUITES), ALL_SUITES].join("|")}>  默认 all（由套件注册表派生）
  --extension-path=<p> 精确构建路径，默认 .output/chrome-mv3
  --dev               使用 .output/chrome-mv3-dev
  --simulate-key-readback-failure  仅拦截测试页创建后的列表 GET；POST 与撤销仍为真实请求
  --cdp=<url>          CDP 地址（默认按 profile 解析）
  --evidence-dir=<p>   证据目录（默认 .scratch/teamorouter-adaptation/evidence/cdp-<ts>）
  --help, -h           显示帮助

前置: 隔离 profile 内已登录 teamorouter.com 控制台（会话只从该 profile 读取）。
telemetry 只需要已保存的 TeamoRouter API 凭据；可用 TEAMOROUTER_CREDENTIAL_NAME 指定名称。
跳过或缺少前置不会算作通过；报告保留 blocked/failed/unselected 行。
`)
      process.exit(0)
    } else throw new Error(`Unknown option: ${arg.split("=")[0]}`)
  }
  if (options.suite !== ALL_SUITES && !Object.hasOwn(SUITES, options.suite))
    throw new Error(`Unknown suite: ${options.suite}`)
  if (
    options.simulateReadbackFailure &&
    ![ALL_SUITES, KEYS_SUITE].includes(options.suite)
  )
    throw new Error("Key readback fault injection requires --suite=keys or all")
  return options
}

export async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args)
  let dev
  const evidenceDir =
    options.evidenceDir ||
    path.resolve(`.scratch/teamorouter-adaptation/evidence/cdp-${Date.now()}`)
  const environment = {
    targetUrl: "https://teamorouter.com",
    cdpUrl: options.cdpUrl,
    extensionPath: options.extensionPath,
    keyReadbackFailureInjected: options.simulateReadbackFailure,
  }

  const ensureExtension = async () => {
    dev ??= await connectWorktreeExtension(options)
    environment.extensionId = dev.extensionId
    return dev
  }

  const suites = Object.entries(SUITES).map(([id, { covers, run }]) => ({
    id,
    covers: covers(options),
    run: async ({ evidenceDir }) => {
      const connection = await ensureExtension()
      try {
        return await run(
          { ...environment, ...connection, evidenceDir },
          options,
        )
      } catch (error) {
        if (!isMissingConsoleSession(error)) throw error
        return {
          skipped: true,
          reason: new MissingTeamorouterConsoleSession().message,
        }
      }
    },
  }))

  return runScenarioWithCleanup({
    run: () =>
      runLiveSuites({
        suite: options.suite,
        suites,
        evidenceDir,
        prepareRunDirectory: async (runDirectory) => {
          const worktree = await fs.realpath(
            fileURLToPath(new URL("../", import.meta.url)),
          )
          const resolved = await fs.realpath(runDirectory)
          const relative = path.relative(worktree, resolved)
          if (
            relative !== ".." &&
            !relative.startsWith(`..${path.sep}`) &&
            !path.isAbsolute(relative)
          ) {
            try {
              execFileSync("git", [
                "-C",
                worktree,
                "check-ignore",
                "-q",
                "--",
                `${relative}/`,
              ])
            } catch {
              throw new Error("Run evidence directory must be ignored by Git")
            }
          }
          environment.evidenceDir = runDirectory
        },
        environment,
      }),
    finalizers: [
      async () => {
        if (dev) await dev.close()
      },
    ],
    cleanupMessage: "Live CDP connection cleanup failed",
    failureMessage: "Live suites and cleanup failed",
  })
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  loadLocalEnv()
  main().catch((error) => {
    console.error("\n❌ 测试运行失败:", error.message)
    process.exit(1)
  })
}
