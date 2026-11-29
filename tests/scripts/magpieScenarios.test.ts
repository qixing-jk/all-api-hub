import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { runMagpieScenarios } from "~~/scripts/suites/magpie/scenarios.mjs"

let evidenceParent: string
beforeEach(async () => {
  evidenceParent = await fs.mkdtemp(path.join(os.tmpdir(), "aah-magpie-test-"))
})
afterEach(async () => {
  await fs.rm(evidenceParent, { recursive: true, force: true })
})

it("marks missing model-sync prerequisites incomplete while executing other independent tasks", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  const run = vi.fn(async (_id: string) => {})
  try {
    await expect(
      runMagpieScenarios({
        suite: "all",
        hasUpstream: false,
        run,
        evidenceParent,
      }),
    ).rejects.toThrow(/model-sync \(blocked\)/)
    expect(run.mock.calls.map(([id]) => id)).toEqual([
      "management",
      "imports",
      "key-pool",
    ])
  } finally {
    vi.restoreAllMocks()
  }
})

it("key-pool selection does not require or run model synchronization", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  const run = vi.fn(async (_id: string) => {})
  try {
    const report = await runMagpieScenarios({
      suite: "key-pool",
      evidenceParent,
      hasUpstream: false,
      run,
    })
    expect(run).toHaveBeenCalledExactlyOnceWith("key-pool")
    expect(report.allSelected).toBe(false)
  } finally {
    vi.restoreAllMocks()
  }
})
