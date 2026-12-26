import { defineConfig } from "@playwright/test"

import { loadPlaywrightEnvFiles } from "../../e2e/utils/playwrightEnv"

loadPlaywrightEnvFiles()
const run = process.env.S1_RUN || `local-${Date.now()}`
if (!/^[a-z0-9_-]+$/i.test(run)) throw Error("Expected a run name")
export default defineConfig({
  testMatch: "profile.spec.js",
  testIgnore: "**/artifacts/**",
  workers: 1,
  timeout: 300000,
  use: { headless: true, actionTimeout: 8000, navigationTimeout: 30000 },
  outputDir: "artifacts/" + run,
})
