import path from "node:path"
import { fileURLToPath } from "node:url"

import { runScenarioWithCleanup } from "../e2e/utils/scenarioErrors.ts"
import {
  connectDevExtension,
  connectExtensionById,
  defaultCdpUrl,
} from "./cdp/client.mjs"
import { applyIsolateFlag } from "./cdp/dev-profile.mjs"
import { runLiveSuites } from "./cdp/live-suites.mjs"
import { runOmniRouteProbe } from "./suites/omniroute/probe.mjs"
import { runOmniRouteUiTest } from "./suites/omniroute/ui.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

/**
 * Resolve CLI overrides and local environment defaults for a live run.
 * @param args Command-line options supplied by the operator.
 * @returns Connection settings and the files available for recovery guidance.
 */
export function parseArgs(args) {
  // Resolve the default port after the flag pass so `--isolate` is honored.
  applyIsolateFlag(args)
  const options = {
    suite: "all",
    cdpUrl: undefined,
    allowWrite: false,
    envFile: undefined,
    baseUrl: undefined,
    token: undefined,
  }

  for (const arg of args) {
    if (arg.startsWith("--base-url=")) {
      options.baseUrl = arg.slice("--base-url=".length)
    } else if (arg.startsWith("--token=")) {
      options.token = arg.slice("--token=".length)
    } else if (arg.startsWith("--suite=")) {
      options.suite = arg.slice("--suite=".length).toLowerCase()
    } else if (arg.startsWith("--cdp=")) {
      options.cdpUrl = arg.slice("--cdp=".length)
    } else if (arg.startsWith("--extension-id=")) {
      options.extensionId = arg.slice("--extension-id=".length)
    } else if (arg.startsWith("--env-file=")) {
      options.envFile = path.resolve(arg.slice("--env-file=".length))
    } else if (arg === "--write") {
      options.allowWrite = true
    } else if (arg === "--help" || arg === "-h") {
      console.log(`
OmniRoute 现场端到端测试运行器 (CDP & Protocol Probe)

用法:
  node scripts/test-omniroute-e2e-live.mjs [选项]
  pnpm e2e:cdp:omniroute -- [选项]

选项:
  --env-file=<path> 从指定 .env 文件读取 AAH_E2E_OMNIROUTE_* (默认: 统一 worktree 配置)
  --base-url=<url>  覆盖部署地址 (默认读 AAH_E2E_OMNIROUTE_BASE_URL)
  --token=<token>   覆盖 admin 作用域令牌 (默认读 AAH_E2E_OMNIROUTE_ADMIN_TOKEN)
  --suite=<type>    运行套件: 'all' (默认), 'probe' (纯协议), 'ui' (纯界面)
  --cdp=<url>       CDP 调试端口地址 (默认: 共享模式 9222，隔离模式按 worktree 偏移)
  --extension-id=<id> 指定要驱动的扩展 ID (默认按当前 worktree 自动发现)
  --write           协议探测额外执行 创建→回读→删除 的写入轮 (默认只读)
  --help, -h        显示帮助说明

注意: UI 套件会真实创建/删除一个 AAH E2E 前缀的渠道，并在结束时复原共享
dev profile 的扩展设置；协议探测默认完全只读。
`)
      process.exit(0)
    }
  }

  if (!["all", "probe", "ui"].includes(options.suite))
    throw new Error("Invalid suite; use all, probe, or ui")

  const { files } = loadLocalEnv({ envFile: options.envFile })
  options.envSources = files
  options.cdpUrl ??= process.env.CDP_URL || defaultCdpUrl()
  options.baseUrl =
    options.baseUrl ||
    process.env.OMNIROUTE_BASE_URL ||
    process.env.AAH_E2E_OMNIROUTE_BASE_URL
  options.token =
    options.token ||
    process.env.OMNIROUTE_ADMIN_TOKEN ||
    process.env.AAH_E2E_OMNIROUTE_ADMIN_TOKEN

  return options
}

/**
 * Connect to the live extension, retrying discovery while the browser boots.
 *
 * A freshly started debug browser needs a moment before its extension's service
 * worker registers, and a single discovery pass races that startup. The
 * documented flow (`pnpm browser:cdp` against an already-running browser) leaves
 * the worker awake, so this only matters when a browser was just launched.
 */
async function connectLiveExtension(cdpUrl, extensionId) {
  const attempts = 6
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return extensionId
        ? await connectExtensionById({ cdpUrl, extensionId })
        : await connectDevExtension({ cdpUrl })
    } catch (error) {
      lastError = error
      if (attempt === attempts) break
      process.stdout.write(`\r等待扩展就绪… (${attempt}/${attempts})`)
      await new Promise((resolve) => setTimeout(resolve, 3000))
    }
  }
  throw lastError
}

/** Validate configuration before executing the selected protocol and UI suites. */
export async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args)
  const { suite, cdpUrl, baseUrl, token, allowWrite } = options
  console.log("========================================================")
  console.log("  OmniRoute 真实部署端到端实测 (协议 + 扩展 UI)")
  console.log("========================================================")
  console.log(`执行模式: [${suite.toUpperCase()}]`)
  console.log(`目标部署: ${baseUrl ?? "(未配置)"}`)

  if (!baseUrl || !token) {
    const configSource =
      options.envFile ??
      (options.envSources.join(", ") || ".env.local（共享或当前 worktree）")
    console.error(
      `\n❌ 缺少 OmniRoute 连接参数。请在 ${configSource} 中配置 AAH_E2E_OMNIROUTE_BASE_URL 与 AAH_E2E_OMNIROUTE_ADMIN_TOKEN，或用 --base-url/--token 传入。`,
    )
    process.exit(1)
  }

  const environment = { cdpUrl, targetUrl: baseUrl }
  return runLiveSuites({
    feature: "omniroute-adaptation",
    suite,
    environment,
    suites: [
      {
        id: "probe",
        covers: ["protocol.contract"],
        run: () => runOmniRouteProbe({ baseUrl, token, allowWrite }),
      },
      {
        id: "ui",
        covers: ["extension.ui"],
        run: async () => {
          const dev = await connectLiveExtension(cdpUrl, options.extensionId)
          environment.extensionId = dev.extensionId
          return runScenarioWithCleanup({
            run: () => runOmniRouteUiTest({ ...dev, baseUrl, token }),
            finalizers: [() => dev.close()],
            cleanupMessage: "Live UI connection cleanup failed",
            failureMessage: "Live UI execution and cleanup failed",
          })
        },
      },
    ],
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
