import { defineConfig } from "@playwright/test"

import { loadPlaywrightEnvFiles } from "../../e2e/utils/playwrightEnv"

loadPlaywrightEnvFiles()
const run = process.env.S1_RUN || "local"
if (!/^[a-z0-9_-]+$/i.test(run)) throw Error("Expected a run name")
export default defineConfig({
  testIgnore: "**/artifacts/**",
  testMatch: "profile.spec.js",
  workers: 1,
  timeout: 450000,
  use: { headless: true, actionTimeout: 8000, navigationTimeout: 30000 },
  outputDir: "artifacts/" + run,
})
