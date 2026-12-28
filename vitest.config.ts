import { fileURLToPath } from "node:url"
import path from "path"
import { configDefaults, defineConfig } from "vitest/config"

import { DurationBalancedSequencer } from "./vitest.shardSequencer.ts"

// Direct Vitest invocations, including related and staged runs, load this
// config without a package script. A bare interactive CLI defaults to watch.
const args = process.argv.slice(2)
if (
  process.env.VITEST &&
  (!configDefaults.watch ||
    args[0] === "run" ||
    // Leave explicit watch values and aliases to the preload's CLI check.
    args.some(
      (arg, i) =>
        (arg === "--run" && args[i + 1] !== "false") ||
        arg === "--run=true" ||
        /^(?:--no-watch|--watch|-w)(?:=|$)/u.test(arg),
    ))
) {
  await import("./scripts/schedule-check.mjs")
}

const rootDir = path.dirname(fileURLToPath(import.meta.url))
// Bundle dependency barrels once instead of loading their module graphs in each
// isolated test file. Application modules and test mocks still run through Vitest.
const optimizedTestDependencies = [
  "lodash-es",
  "@base-ui/react",
  "react-day-picker",
]
const domOnlyTsTests = [
  "entrypoints/content/index.test.ts",
  "entrypoints/content/redemptionAssist/index.test.ts",
  "entrypoints/content/messageHandlers/utils/capGuard.test.ts",
  "entrypoints/content/messageHandlers/utils/turnstileGuard.test.ts",
  "entrypoints/content/messageHandlers/utils/turnstileUserAssist.test.ts",
  "entrypoints/content/messageHandlers/handlers/nativeCheckinVerification.test.ts",
  "entrypoints/content/messageHandlers/handlers/signInCap.test.ts",
  "services/checkin/turnstile/pageApi.test.ts",
  "entrypoints/content/webAiApiCheck/index.test.ts",
  "entrypoints/content/messageHandlers/handlers/storage.test.ts",
  "entrypoints/content/messageHandlers/handlers/accountIdentityVerification.test.ts",
  "services/ldohSiteLookup.background.test.ts",
  "services/shareSnapshotExport.test.ts",
  "services/starPromotion/githubStarButton.test.ts",
  "utils/aiToolbox.test.ts",
  "utils/browserApi.test.ts",
  "utils/ccSwitch.test.ts",
  "utils/cherryStudio.test.ts",
  "utils/documentTitle.test.ts",
  "utils/importExportUtils.test.ts",
  "utils/navigation.test.ts",
  "utils/url.test.ts",
]

export default defineConfig({
  test: {
    dir: "tests",
    pool: "threads",
    ...(process.env.AAH_LOCAL_CHECK_WORKERS && !process.env.CI
      ? { maxWorkers: Number(process.env.AAH_LOCAL_CHECK_WORKERS) }
      : {}),

    // Persist transforms for CI iterations; every test and coverage probe still runs.
    fsModuleCache: process.env.VITEST_FS_MODULE_CACHE !== "0",

    deps: {
      optimizer: {
        client: { enabled: true, include: optimizedTestDependencies },
        ssr: { enabled: true, include: optimizedTestDependencies },
      },
    },

    // Shard by measured file cost instead of by file count; see vitest.shardSequencer.ts.
    // Only consulted when `--shard` is passed, so unsharded runs are unaffected.
    sequence: {
      sequencer: DurationBalancedSequencer,
    },

    testTimeout: 15_000,
    hookTimeout: 15_000,

    // Global test APIs (describe, it, expect, etc.)
    globals: true,

    projects: [
      {
        extends: true,
        test: {
          name: "dom",
          include: ["**/*.test.tsx", ...domOnlyTsTests],
          environment: "jsdom",
          setupFiles: [path.resolve(rootDir, "tests/setup.ts")],
        },
      },
      {
        extends: true,
        test: {
          name: "node",
          include: ["**/*.test.ts"],
          exclude: domOnlyTsTests,
          environment: "node",
          setupFiles: [path.resolve(rootDir, "tests/setup.node.ts")],
        },
      },
    ],

    // Coverage configuration
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html", "lcov"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "**/*.d.ts",
        "**/*.config.*",
        "**/node_modules/**",
        "**/.wxt/**",
        "**/dist/**",
        "**/.output/**",
        "**/e2e/**",
        "**/__tests__/**",
      ],
      // Coverage thresholds (can be adjusted - starting with lower targets)
      thresholds: {
        statements: 85,
        branches: 80,
        functions: 85,
        lines: 85,
      },
    },

    // Exclude patterns
    exclude: [
      "**/node_modules/**",
      "**/.wxt/**",
      "**/dist/**",
      "**/.output/**",
      "**/e2e/**",
      "**/diagnostics-results/**",
      "**/test-results/**",
      "**/*.config.*",
    ],
  },

  resolve: {
    alias: {
      // Mirror WXT/Vite path aliases
      "~": path.resolve(rootDir, "src"),
      "~~": path.resolve(rootDir, "."),
    },
  },
})
