import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { runScenarioWithCleanup } from "../e2e/utils/scenarioErrors.ts"
import {
  getGptGodConsoleOrigin,
  GPTGOD_WEB_ORIGIN,
} from "../src/services/accountSiteDefinitions/identifiers.ts"
import { connectWorktreeExtension, defaultCdpUrl } from "./cdp/client.mjs"
import { applyIsolateFlag } from "./cdp/dev-profile.mjs"
import { runLiveSuites } from "./cdp/live-suites.mjs"
import { runGptGodCheckIn } from "./suites/gptgod/checkin.mjs"
import { runGptGodKeyLifecycle } from "./suites/gptgod/keys.mjs"
import {
  runGptGodDetection,
  runGptGodOnboarding,
} from "./suites/gptgod/onboarding.mjs"
import { runGptGodProbe } from "./suites/gptgod/probe.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

const SUITES = ["all", "probe", "detection", "onboarding", "keys", "checkin"]

/**
 * GPT-GOD live acceptance. Remote reads by default; `--mutate` exercises disposable
 * keys and `--execute` additionally
 * claims the current daily check-in once through the extension's own run.
 *
 * No paid request or account purchase is performed.
 * Keys and locally saved accounts created by a suite are removed by that suite;
 * a check-in grant cannot be rolled back and is recorded instead.
 */
export function parseArgs(args, env = process.env) {
  applyIsolateFlag(args)
  const value = (name, fallback) =>
    args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ??
    fallback
  const suite = value("suite", "all")
  if (!SUITES.includes(suite))
    throw new Error(`Invalid suite; use ${SUITES.join(", ")}`)
  const configuredOrigin = env.GPTGOD_CONSOLE_ORIGIN || GPTGOD_WEB_ORIGIN
  const consoleOrigin = getGptGodConsoleOrigin(configuredOrigin)
  if (!consoleOrigin || consoleOrigin !== configuredOrigin)
    throw new Error(
      "GPTGOD_CONSOLE_ORIGIN must be https://gptgod.online or https://gptgod.chat",
    )
  return {
    suite,
    consoleOrigin,
    execute: args.includes("--execute"),
    mutate: args.includes("--mutate"),
    // Optional local JSON of the console Cookie pair; never a checked-in secret.
    sessionFile: env.GPTGOD_SESSION_FILE || undefined,
    expectedUserId: env.GPTGOD_USER_ID || undefined,
    cdpUrl: value("cdp", env.CDP_URL || defaultCdpUrl()),
    extensionPath: path.resolve(value("extension-path", ".output/chrome-mv3")),
    evidenceDir: path.resolve(
      env.GPTGOD_EVIDENCE_DIR ||
        `.scratch/gptgod-adaptation/artifacts/live-${Date.now()}`,
    ),
  }
}

/** Import only the selected GPT-GOD console's session pair from a local file. */
async function seedSession(context, file, consoleOrigin) {
  if (!file) return false
  const imported = JSON.parse(await fs.readFile(file, "utf8"))
  const hostname = new URL(consoleOrigin).hostname
  assert.ok(
    Array.isArray(imported.cookies) &&
      imported.cookies.length > 0 &&
      imported.cookies.every(
        (cookie) =>
          ["EGG_SESS", "EGG_SESS.sig"].includes(cookie.name) &&
          typeof cookie.domain === "string" &&
          cookie.domain.replace(/^\./, "") === hostname,
      ),
    `Refusing to import anything but the ${hostname} session pair`,
  )
  await context.addCookies(imported.cookies)
  return true
}

export async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args)
  let dev
  let sessionSeeded = false
  const environment = {
    targetUrl: options.consoleOrigin,
    commit: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    dirty: !!execFileSync("git", ["status", "--porcelain"], {
      encoding: "utf8",
    }).trim(),
    extensionPath: options.extensionPath,
    execute: options.execute,
    mutate: options.mutate,
  }
  const runners = {
    probe: runGptGodProbe,
    detection: runGptGodDetection,
    onboarding: runGptGodOnboarding,
    keys: runGptGodKeyLifecycle,
    checkin: runGptGodCheckIn,
  }
  return runScenarioWithCleanup({
    run: () =>
      runLiveSuites({
        suite: options.suite,
        evidenceDir: options.evidenceDir,
        environment,
        suites: Object.entries(runners).map(([id, run]) => ({
          id,
          covers: [`gptgod.${id}`],
          run: async ({ evidenceDir }) => {
            // Every suite runs against this worktree's built extension; the
            // probe only needs the authenticated browser context.
            if (!dev) dev = await connectWorktreeExtension(options)
            environment.extensionId = dev.extensionId
            if (!sessionSeeded) {
              sessionSeeded = await seedSession(
                dev.context,
                options.sessionFile,
                options.consoleOrigin,
              )
              environment.sessionSeeded = sessionSeeded
            }
            const detail = await run({ ...options, ...dev, evidenceDir })
            if (Array.isArray(detail)) {
              const gaps = detail.filter((row) => row.status !== "passed")
              const reason = gaps
                .map(
                  (row) =>
                    `${row.name} (${row.status}): ${row.reason || "No passing evidence"}`,
                )
                .join(", ")
              if (gaps.some((row) => row.status === "failed"))
                throw new Error(reason)
              return { skipped: gaps.length > 0, reason }
            }
            return detail
          },
        })),
      }),
    finalizers: [
      async () => {
        if (dev) await dev.close()
      },
    ],
    cleanupMessage: "GPT-GOD browser detach failed",
    failureMessage: "GPT-GOD scenarios and cleanup failed",
  })
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.includes("--help")) {
    console.log(`GPT-GOD live acceptance:
  pnpm e2e:cdp:gptgod -- --isolate
  --suite=all|probe|detection|onboarding|keys|checkin
  --execute            claim today's daily check-in once through the extension
  --mutate             create, edit and delete disposable keys
  --extension-path=<abs build path>   (default .output/chrome-mv3)
  --cdp=<endpoint>                    (default: isolate-aware dev browser)
  GPTGOD_SESSION_FILE: local JSON {cookies:[EGG_SESS, EGG_SESS.sig]} to seed
  GPTGOD_CONSOLE_ORIGIN: https://gptgod.online (default) or https://gptgod.chat
  GPTGOD_USER_ID: optional expected console uid
  GPTGOD_EVIDENCE_DIR: private local evidence directory
  all includes EVERY suite; a missing console session blocks the affected
  scenarios and exits nonzero instead of reporting a full pass.
  Writes with --mutate: disposable native keys, removed by the keys suite; the owned
  account it saves is removed too. --execute changes the account's real
  check-in state and cannot be undone.`)
    process.exit(0)
  }
  await loadLocalEnv()
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
