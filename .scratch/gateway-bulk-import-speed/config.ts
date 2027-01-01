import { defineConfig } from "@playwright/test"

import { loadPlaywrightEnvFiles } from "../../e2e/utils/playwrightEnv"

loadPlaywrightEnvFiles()
export default defineConfig({
  testMatch: "*flow.spec.js",
  testIgnore: "**/artifacts/**",
  timeout: 1500000,
  workers: 1,
  expect: { timeout: 60000 },
  use: {
    headless: true,
    actionTimeout: 60000,
    viewport: { width: 1280, height: 900 },
  },
  outputDir: "artifacts/ui-" + Date.now(),
})
