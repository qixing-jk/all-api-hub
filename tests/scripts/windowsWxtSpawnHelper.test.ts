import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

describe("Windows WXT spawn helper", () => {
  it.each(["pwsh", "powershell"])(
    "returns a failing status and preserves diagnostics when Start-Process fails in %s",
    (executable) => {
      const availability = spawnSync(executable, [
        "-NoProfile",
        "-Command",
        "exit 0",
      ])
      if (availability.status !== 0) return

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
