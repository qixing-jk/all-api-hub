import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const root = fileURLToPath(new URL("../../", import.meta.url))
export default defineConfig({
  root,
  resolve: { alias: { "~": root + "src", "~~": root } },
  test: {
    include: [".scratch/batch-import-create-speed/*.test.ts"],
    environment: "node",
    setupFiles: [root + "tests/setup.node.ts"],
  },
})
