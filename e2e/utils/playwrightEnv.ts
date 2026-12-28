// Node config loaders (including Knip) do not resolve tsconfig path aliases.
import {
  loadLocalEnv,
  type LocalEnvOptions,
} from "../../scripts/utils/local-env.mjs"

// All repository configs, including the single-worker profiling suites,
// import this adapter. Only the test command should acquire a slot. Workers
// reload the config, as do tools that only inspect it.
if (process.argv[2] === "test") {
  await import("../../scripts/schedule-check.mjs")
}

/**
 * Load Playwright's local Node configuration using the shared worktree policy.
 * Existing shell/CI values win over checkout files and primary local defaults.
 * @param options Checkout and environment to load.
 */
export function loadPlaywrightEnvFiles(options: LocalEnvOptions = {}) {
  return loadLocalEnv(options)
}
