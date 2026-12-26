import { loadPlaywrightEnvFiles } from "../../e2e/utils/playwrightEnv"

loadPlaywrightEnvFiles()
export default {
  testDir: ".",
  testMatch: "**/lab.spec.ts",
  timeout: 240000,
  workers: 1,
  reporter: "list",
  retries: 0,
}
