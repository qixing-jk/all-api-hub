// MidCode (midcode.cc) site-specific CDP acceptance against the current
// worktree's built extension. Runs in the dedicated dev profile and uses the
// ordinary UI onboarding to create a temporary account shared by its suites.
// Only disposable, run-owned accounts and keys are cleaned up.
//
// Suites are registered independently and aggregated by `runLiveSuites`:
// `--suite=all` selects every registered suite, a missing prerequisite is
// reported as blocked (not a pass), and any failed assertion exits non-zero.
//
// Usage:
//   pnpm e2e:cdp:midcode -- --isolate --prod
//   pnpm e2e:cdp:midcode -- --isolate --suite=keys
//   pnpm e2e:cdp:midcode -- --isolate --suite=onboarding
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { runScenarioWithCleanup } from "../e2e/utils/scenarioErrors.ts"
import { MIDCODE_WEB_ORIGIN } from "../src/services/accountSiteDefinitions/identifiers.ts"
import { connectWorktreeExtension, defaultCdpUrl } from "./cdp/client.mjs"
import { applyIsolateFlag } from "./cdp/dev-profile.mjs"
import { captureEvidenceProvenance } from "./cdp/evidence-provenance.mjs"
import { finalizeLiveSuiteReport, runLiveSuites } from "./cdp/live-suites.mjs"
import { createCdpRunDirectory } from "./cdp/run-directory.mjs"
import { runMidcodeActionsSuite } from "./suites/midcode/actions.mjs"
import {
  MIDCODE_ACTION_CASES,
  MIDCODE_KEY_CASES,
  MIDCODE_MODEL_CASES,
} from "./suites/midcode/coverage.mjs"
import { runMidcodeKeysSuite } from "./suites/midcode/keys.mjs"
import { runMidcodeModelsSuite } from "./suites/midcode/models.mjs"
import {
  ONBOARDING_CASES,
  runMidcodeDetectSuite,
  withMidcodeUiAccount,
} from "./suites/midcode/onboarding.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

export const SUITE_RUNNERS = {
  keys: {
    covers: Object.values(MIDCODE_KEY_CASES),
    run: runMidcodeKeysSuite,
  },
  actions: {
    covers: Object.values(MIDCODE_ACTION_CASES),
    run: runMidcodeActionsSuite,
  },
  models: {
    covers: Object.values(MIDCODE_MODEL_CASES),
    run: runMidcodeModelsSuite,
  },
  onboarding: {
    covers: ONBOARDING_CASES,
    run: runMidcodeDetectSuite,
  },
}

const VALUE_OPTION_PREFIXES = {
  Suite: "--suite=",
  ExtensionPath: "--extension-path=",
  Cdp: "--cdp=",
}

export function parseArgs(args) {
  for (const arg of args) {
    if (["--detect-only", "--guide-only"].includes(arg))
      throw new Error(
        `Unsupported legacy option ${arg}; use --suite=onboarding for checks without key writes`,
      )
    if (
      ![
        "--",
        "--isolate",
        "--shared",
        "--prod",
        "--dev",
        "--help",
        "-h",
      ].includes(arg) &&
      !Object.values(VALUE_OPTION_PREFIXES).some(
        (prefix) => arg.startsWith(prefix) && arg.length > prefix.length,
      )
    )
      throw new Error(`Unknown option: ${arg}`)
  }
  applyIsolateFlag(args)
  let suite = "all"
  let extensionPath = path.resolve(
    args.includes("--dev") ? ".output/chrome-mv3-dev" : ".output/chrome-mv3",
  )
  let cdpUrl = process.env.CDP_URL || defaultCdpUrl()
  for (const arg of args) {
    if (arg.startsWith(VALUE_OPTION_PREFIXES.Suite))
      suite = arg.slice(VALUE_OPTION_PREFIXES.Suite.length).toLowerCase()
    else if (arg.startsWith(VALUE_OPTION_PREFIXES.ExtensionPath))
      extensionPath = path.resolve(
        arg.slice(VALUE_OPTION_PREFIXES.ExtensionPath.length),
      )
    else if (arg.startsWith(VALUE_OPTION_PREFIXES.Cdp))
      cdpUrl = arg.slice(VALUE_OPTION_PREFIXES.Cdp.length)
    else if (arg === "--help" || arg === "-h") {
      console.log(`
MidCode (midcode.cc) live CDP acceptance

  pnpm e2e:cdp:midcode -- [--isolate|--shared] [--prod|--dev] [--suite=<id>]

  --suite=<id>   all (default) or ${Object.keys(SUITE_RUNNERS).join(", ")}
  --prod         mount .output/chrome-mv3 (default)
  --dev          mount .output/chrome-mv3-dev
  --isolate      use this worktree's isolated debug profile
  --shared       use the shared debug profile
  --cdp=<url>    CDP endpoint (default: isolated per worktree)
  --extension-path=<dir>  exact build directory

Exit codes: 0 all selected suites passed, 1 an assertion failed,
2 a selected suite was blocked by a missing prerequisite.
`)
      process.exit(0)
    }
  }
  if (suite !== "all" && !Object.hasOwn(SUITE_RUNNERS, suite))
    throw new Error(
      `Unknown suite: ${suite}. Use all or ${Object.keys(SUITE_RUNNERS).join(", ")}`,
    )
  return { suite, extensionPath, cdpUrl }
}

export async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args)
  let dev
  const environment = {
    targetUrl: MIDCODE_WEB_ORIGIN,
    cdpUrl: options.cdpUrl,
    extensionPath: options.extensionPath,
  }
  const evidenceParent = process.env.MIDCODE_EVIDENCE_DIR
  let runRoot
  let report
  const runSuites = (account, onboardingOutcome, setupError) =>
    runLiveSuites({
      deferCompletion: true,
      suite: options.suite,
      feature: "midcode-adaptation",
      evidenceDir: evidenceParent,
      outputDirectory: runRoot,
      environment,
      suites: Object.entries(SUITE_RUNNERS).map(([id, definition]) => ({
        id,
        covers: definition.covers,
        run: async ({ evidenceDir: suiteRunRoot }) => {
          if (setupError) throw setupError
          if (id !== "onboarding" && !account)
            return {
              skipped: true,
              reason:
                "Ordinary UI onboarding did not produce a verified account",
            }
          const evidenceDir = path.join(suiteRunRoot, id)
          await mkdir(evidenceDir, { recursive: true })
          const outcome = await definition.run({
            context: dev.context,
            extensionId: dev.extensionId,
            serviceWorker: dev.serviceWorker,
            evidenceDir,
            repoRoot: process.cwd(),
            accountId: account?.id,
            onboardingOutcome,
          })
          if (outcome?.skipped || outcome?.ok === false || outcome?.coverage)
            return outcome
          return { ...outcome, coverage: [] }
        },
      })),
    }).then((result) => {
      report = result
      return result
    })
  let lifecycleError
  try {
    await runScenarioWithCleanup({
      run: async () => {
        let dependentSuitesStarted = false
        try {
          runRoot = await createCdpRunDirectory(
            "midcode-adaptation",
            `cdp-${options.suite}`,
            { parent: evidenceParent },
          )
          environment.provenance = await captureEvidenceProvenance({
            extensionPath: options.extensionPath,
          })
          dev = await connectWorktreeExtension(options)
          environment.extensionId = dev.extensionId
          const evidenceDir = path.join(runRoot, "onboarding")
          await mkdir(evidenceDir, { recursive: true })
          return await withMidcodeUiAccount(
            {
              context: dev.context,
              extensionId: dev.extensionId,
              serviceWorker: dev.serviceWorker,
              evidenceDir,
            },
            async (account, outcome) => {
              dependentSuitesStarted = true
              return runSuites(account, outcome)
            },
          )
        } catch (error) {
          // Setup failures also need a durable report. Never replay onboarding
          // when its save or any dependent operation may already have run.
          if (dependentSuitesStarted) throw error
          await runSuites(undefined, undefined, error)
          throw error
        }
      },
      finalizers: [
        async () => {
          if (dev) await dev.close()
        },
      ],
      cleanupMessage: "MidCode live CDP connection cleanup failed",
      failureMessage: "MidCode live acceptance and cleanup failed",
    })
  } catch (error) {
    lifecycleError = error
  }
  if (!report)
    throw (
      lifecycleError ?? new Error("MidCode run ended without a suite report")
    )
  return finalizeLiveSuiteReport(report, lifecycleError)
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  loadLocalEnv()
  main().catch((error) => {
    console.error("\n❌ MidCode live acceptance failed:", error.message)
    // 2 = the requested coverage was not exercised (blocked prerequisite or
    // unselected suite); 1 = an executed assertion failed.
    process.exit(error?.incompleteOnly ? 2 : 1)
  })
}
