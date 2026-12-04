import { spawn } from "node:child_process"
import { describe, expect, it } from "vitest"

import { launchWindowsHelper } from "../../scripts/windows-wxt-launch.mjs"

describe("Windows WXT helper launch", () => {
  it("returns the helper PID after exit while a descendant keeps its pipes open", async () => {
    const helperScript = `
      const { spawn } = require("node:child_process")
      spawn(process.execPath, ["-e", "setTimeout(() => {}, 2500)"], {
        stdio: "inherit",
      }).unref()
      process.stdout.write("12345\\n")
    `
    const startedAt = Date.now()

    await expect(
      launchWindowsHelper(process.execPath, ["-e", helperScript], spawn),
    ).resolves.toBe(12345)

    expect(Date.now() - startedAt).toBeLessThan(2000)
  })
})
