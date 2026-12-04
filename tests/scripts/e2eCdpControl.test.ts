import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

it("tells contributors where to find the CDP report within their worktree", () => {
  const script = fileURLToPath(
    new URL("../../scripts/e2e-cdp-control.mjs", import.meta.url),
  )
  const help = execFileSync(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", script, "--help"],
    {
      encoding: "utf8",
    },
  )

  expect(help).toContain(".scratch/e2e-cdp/artifacts/")
  expect(help).toContain("--shared selects the global profile")
})
