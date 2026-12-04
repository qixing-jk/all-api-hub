import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
  connectDevBrowser,
  connectWorktreeExtension,
  defaultCdpUrl,
} from "./cdp/client.mjs"
import { applyIsolateFlag } from "./cdp/dev-profile.mjs"
import { runLiveSuites } from "./cdp/live-suites.mjs"
import { createCdpRunDirectory } from "./cdp/run-directory.mjs"
import {
  REFABLE_SESSION_STATUSES,
  REFABLE_SUITES,
} from "./suites/refable/constants.mjs"
import { runRefableProbe } from "./suites/refable/probe.mjs"
import {
  readConsoleSession,
  REFABLE_SITE_ORIGIN,
  sessionBlocker,
} from "./suites/refable/session.mjs"
import {
  runRefableKeyLifecycle,
  runRefableReadOnlyUi,
} from "./suites/refable/ui.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

/**
 * Refable account-site live verification.
 *
 * Refable's only console credential is a single-use, rotating refresh token in
 * the HttpOnly `tg_refable_refresh` cookie. The extension therefore saves a
 * browser Cookie session and mints its own short-lived access token per
 * operation, which these suites exercise against the real deployment.
 *
 * The session must already exist in the debug profile: copying the cookie out
 * of the daily browser is deliberately NOT supported, because consuming that
 * rotation would invalidate the website's own session (whichever jar refreshes
 * second loses the account). Sign in to refable.ai inside the debug profile
 * instead.
 *
 * Suites:
 *   probe     read-only protocol checks for every route the adapter reads
 *   read-only account card, invite copy and model catalog through the UI
 *   keys      native key create/edit/disable/enable/delete on a run-owned key
 *
 * Usage:
 *   pnpm e2e:cdp:refable -- --preflight-only
 *   pnpm e2e:cdp:refable -- --suite=keys --mutate --isolate
 */

/** Resolve CLI overrides and local environment defaults for a live run. */
export function parseArgs(args) {
  // Resolve the default port after the flag pass so `--isolate` is honored.
  applyIsolateFlag(args)
  const options = {
    suite: undefined,
    mutate: false,
    cdpUrl: undefined,
    extensionPath: path.resolve(".output/chrome-mv3-dev"),
    evidenceDir: undefined,
    expectedUserId: (process.env.REFABLE_USER_ID || "").trim(),
    groupId: undefined,
  }

  let preflightOnly = false
  for (const arg of args) {
    if (arg.startsWith("--suite=")) {
      options.suite = arg.slice("--suite=".length).toLowerCase()
    } else if (arg.startsWith("--cdp=")) {
      options.cdpUrl = arg.slice("--cdp=".length)
    } else if (arg.startsWith("--extension-path=")) {
      options.extensionPath = path.resolve(
        arg.slice("--extension-path=".length),
      )
    } else if (arg.startsWith("--evidence-dir=")) {
      options.evidenceDir = path.resolve(arg.slice("--evidence-dir=".length))
    } else if (arg.startsWith("--group-id=")) {
      options.groupId = arg.slice("--group-id=".length)
    } else if (arg === "--mutate") {
      options.mutate = true
    } else if (arg === "--preflight-only") {
      preflightOnly = true
    } else if (arg === "--isolate" || arg === "--shared" || arg === "--") {
      continue
    } else if (arg === "--help" || arg === "-h") {
      console.log(`
Refable 现场端到端测试运行器 (CDP & Protocol Probe)

用法:
  node scripts/test-refable-e2e-live.mjs [选项]
  pnpm e2e:cdp:refable -- [选项]

选项:
  --suite=<type>           probe (默认), read-only, keys, all
  --preflight-only         仅运行只读协议预检（优先于单独的 --mutate）
  --mutate                 显式允许密钥写入；未指定套件时运行 all
  --cdp=<url>              CDP 调试端口地址 (默认: 当前 worktree 的隔离端口)
  --extension-path=<path>  CDP 套件精确构建路径；默认 .output/chrome-mv3-dev
  --evidence-dir=<path>    运行目录的父路径（默认 .scratch/refable-adaptation/artifacts/）
  --group-id=<id>          创建临时密钥时选择的计费分组
  --isolate                使用当前 worktree 的隔离调试 profile
  --shared                 使用共享调试 profile
  --help, -h               显示帮助说明

说明: probe 与 read-only 套件不会写入站点；keys 套件只操作本次运行创建的一次性
密钥，并在结束时恢复库存。控制台会话必须已在所选调试 profile 中登录
(refable.ai)。缺少会话或跳过场景将使验收以非零状态退出，不算完整通过。
`)
      process.exit(0)
    } else throw new Error(`Unknown argument: ${arg}`)
  }

  if (preflightOnly && options.suite && options.suite !== REFABLE_SUITES.Probe)
    throw new Error("--preflight-only conflicts with the selected suite")
  options.suite ??=
    preflightOnly || !options.mutate ? REFABLE_SUITES.Probe : REFABLE_SUITES.All
  if (
    ![
      REFABLE_SUITES.All,
      REFABLE_SUITES.Probe,
      REFABLE_SUITES.ReadOnly,
      REFABLE_SUITES.Keys,
    ].includes(options.suite)
  )
    throw new Error("Invalid suite; use all, probe, read-only, or keys")
  if (
    [REFABLE_SUITES.All, REFABLE_SUITES.Keys].includes(options.suite) &&
    !options.mutate
  )
    throw new Error("Mutating suites require explicit --mutate authorization")
  options.cdpUrl ??= process.env.CDP_URL || defaultCdpUrl()
  return options
}

/** Validate configuration before executing the selected suites. */
export async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args)
  options.evidenceDir = await createCdpRunDirectory(
    "refable-adaptation",
    `cdp-${options.suite}`,
    {
      parent: options.evidenceDir,
    },
  )
  const environment = {
    targetUrl: REFABLE_SITE_ORIGIN,
    cdpUrl: options.cdpUrl,
    extensionPath: options.extensionPath,
  }
  let dev
  let browserOnly

  /** Attach the exact build under test, reusing one connection per run. */
  const connectExtension = async () => {
    dev ??= await connectWorktreeExtension(options)
    environment.extensionId = dev.extensionId
    return dev
  }

  /**
   * Attach the browser without requiring the worktree extension: the protocol
   * probe reads the console, so it must still run when the build is elsewhere.
   */
  const connectBrowser = async () => {
    browserOnly ??= await connectDevBrowser({ cdpUrl: options.cdpUrl })
    return browserOnly
  }

  /** Resolve the console session or fail with the exact prerequisite. */
  const requireSession = async () => {
    const browser = await connectBrowser()
    const session = await readConsoleSession(browser.context, {
      expectedUserId: options.expectedUserId || undefined,
    })
    if (session.status !== REFABLE_SESSION_STATUSES.Authenticated)
      throw new Error(sessionBlocker(session))
    return session
  }

  let report
  const errors = []
  try {
    report = await runLiveSuites({
      suite: options.suite,
      environment,
      outputDirectory: options.evidenceDir,
      suites: [
        {
          id: REFABLE_SUITES.Probe,
          covers: ["protocol.read"],
          run: async () => {
            const browser = await connectBrowser()
            return await runRefableProbe({
              context: browser.context,
              expectedUserId: options.expectedUserId || undefined,
            })
          },
        },
        {
          id: REFABLE_SUITES.ReadOnly,
          covers: ["ui.account-card", "ui.invite-copy", "ui.model-catalog"],
          run: async () => {
            const session = await requireSession()
            const connected = await connectExtension()
            return await runRefableReadOnlyUi({
              context: connected.context,
              extensionId: connected.extensionId,
              serviceWorker: connected.serviceWorker,
              identity: session.identity,
              evidenceDir: path.join(
                options.evidenceDir,
                REFABLE_SUITES.ReadOnly,
              ),
            })
          },
        },
        {
          id: REFABLE_SUITES.Keys,
          covers: [
            "ui.key-create",
            "ui.key-secret",
            "ui.key-edit",
            "ui.key-disable",
            "ui.key-enable",
            "ui.key-delete",
          ],
          run: async () => {
            const session = await requireSession()
            const connected = await connectExtension()
            return await runRefableKeyLifecycle({
              context: connected.context,
              extensionId: connected.extensionId,
              serviceWorker: connected.serviceWorker,
              identity: session.identity,
              groupId: options.groupId,
              evidenceDir: path.join(options.evidenceDir, REFABLE_SUITES.Keys),
            })
          },
        },
      ],
    })
  } catch (error) {
    errors.push(error)
  }
  for (const connection of new Set([dev, browserOnly].filter(Boolean))) {
    try {
      await connection.close()
    } catch (error) {
      errors.push(error)
    }
  }
  if (errors.length) {
    const messages = errors.map((error) =>
      error instanceof Error ? error.message : String(error),
    )
    await fs.writeFile(
      path.join(options.evidenceDir, "completion.json"),
      JSON.stringify({ ok: false, errors: messages }, null, 2),
    )
    throw new AggregateError(errors, messages.join("; "))
  }
  return report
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
