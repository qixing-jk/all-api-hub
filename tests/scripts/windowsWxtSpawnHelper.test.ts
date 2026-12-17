import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

describe("Windows WXT spawn helper", () => {
  it.each(["pwsh", "powershell"])(
    "returns a failing status and preserves diagnostics when Start-Process fails in %s",
    (executable) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "aah-wxt-spawn-test-"))
      try {
        const helper = path.resolve("scripts/spawn-browser-windows.ps1")
        const config = JSON.stringify({
          command: path.join(root, "missing-node.exe"),
          args: ["--version"],
          cwd: root,
          hidden: true,
          stdoutFile: path.join(root, "wxt.log"),
          stderrFile: path.join(root, "wxt.stderr.log"),
        })
        const result = spawnSync(
          executable,
          ["-NoProfile", "-File", helper, "-ConfigJson", config],
          { encoding: "utf8" },
        )

        // Use the real invocation as the availability check to avoid a second shell startup.
        if (result.error) {
          if ("code" in result.error && result.error.code === "ENOENT") return
          throw result.error
        }
        expect(result.status).not.toBe(0)
        expect(`${result.stderr}${result.stdout}`).toMatch(
          /Start-Process|missing-node|cannot find (the )?file/i,
        )
        expect(result.stdout.trim()).toBe("")
      } finally {
        fs.rmSync(root, { recursive: true, force: true })
      }
    },
  )
})
