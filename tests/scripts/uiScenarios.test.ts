import { expect, it, vi } from "vitest"

import {
  runUiScenarios,
  summarizeUiSuite,
} from "~~/scripts/cdp/ui-scenarios.mjs"

it.each([false, true])(
  "keeps blocked coverage separate from assertion failure: %s",
  async (failed) => {
    const result = await runUiScenarios({
      selected: ["missing", "assertion"],
      scenarios: [
        {
          id: "missing",
          covers: [],
          prerequisite: () => "No write authorization",
          run: async () => {},
        },
        {
          id: "assertion",
          covers: [],
          run: async () => {
            if (failed) throw new Error("assertion failed")
          },
        },
      ],
    })
    expect(summarizeUiSuite(result)).toEqual(
      failed
        ? { ok: false }
        : { skipped: true, reason: "missing: No write authorization" },
    )
  },
)

it("does not hide a real assertion failure behind other skipped checks", async () => {
  const report = await runUiScenarios({
    selected: ["probe"],
    scenarios: [
      {
        id: "probe",
        covers: ["protocol"],
        run: async () => ({ ok: false, skipped: true }),
      },
    ],
  })
  expect(report.scenarios).toMatchObject([{ status: "failed" }])
})

it("does not accept fulfilled skipped scenarios as passes", async () => {
  const report = await runUiScenarios({
    selected: ["auth"],
    scenarios: [
      {
        id: "auth",
        covers: ["auth.read"],
        run: async () => ({
          ok: true,
          skipped: true,
          reason: "Missing credential",
        }),
      },
    ],
  })
  expect(report).toMatchObject({
    ok: false,
    scenarios: [
      { id: "auth", status: "blocked", reason: "Missing credential" },
    ],
  })
})

it("can continue independent suites without losing the initial failure", async () => {
  const later = vi.fn(async () => {})
  const report = await runUiScenarios({
    continueOnFailure: true,
    selected: ["probe", "ui"],
    scenarios: [
      {
        id: "probe",
        covers: ["protocol"],
        run: async () => {
          throw new Error("wire mismatch")
        },
      },
      { id: "ui", covers: ["render"], run: later },
    ],
  })
  expect(later).toHaveBeenCalledOnce()
  expect(report).toMatchObject({
    ok: false,
    scenarios: [{ status: "failed" }, { status: "passed" }],
  })
})

it("runs only the requested UI scenario and preserves the unselected coverage", async () => {
  const ran: string[] = []
  const report = await runUiScenarios({
    selected: ["editor"],
    scenarios: [
      {
        id: "account",
        covers: ["balance.display"],
        run: async () => {
          ran.push("account")
        },
      },
      {
        id: "editor",
        covers: ["keys.fields"],
        run: async () => {
          ran.push("editor")
        },
      },
    ],
  })
  expect(ran).toEqual(["editor"])
  expect(report).toMatchObject({
    ok: true,
    scenarios: [
      { id: "account", status: "not_selected", covers: ["balance.display"] },
      { id: "editor", status: "passed", covers: ["keys.fields"] },
    ],
  })
})

it("rejects unknown scenario IDs before executing any UI action", async () => {
  const run = vi.fn(async () => {})
  await expect(
    runUiScenarios({
      scenarios: [{ id: "editor", covers: ["keys.fields"], run }],
      selected: ["editor", "typo"],
    }),
  ).rejects.toThrow("Unknown UI scenario: typo")
  expect(run).not.toHaveBeenCalled()
})

it("retains a failed assertion and marks later selected scenarios as not run", async () => {
  const later = vi.fn(async () => {})
  const report = await runUiScenarios({
    scenarios: [
      {
        id: "editor",
        covers: ["keys.fields"],
        run: async () => {
          throw new Error("native field missing")
        },
      },
      { id: "model", covers: ["models.display"], run: later },
    ],
    selected: ["editor", "model"],
  })
  expect(report).toMatchObject({
    ok: false,
    scenarios: [
      { id: "editor", status: "failed", reason: "native field missing" },
      { id: "model", status: "not_run" },
    ],
  })
  expect(later).not.toHaveBeenCalled()
})

it("records missing prerequisites as incomplete while allowing independent scenarios", async () => {
  const unavailable = vi.fn(async () => {})
  const independent = vi.fn(async () => {})
  const report = await runUiScenarios({
    scenarios: [
      {
        id: "editor",
        covers: ["keys.fields"],
        prerequisite: () => "No target account",
        run: unavailable,
      },
      { id: "options", covers: ["options.render"], run: independent },
    ],
    selected: ["editor", "options"],
  })
  expect(report).toMatchObject({
    ok: false,
    scenarios: [
      { id: "editor", status: "blocked", reason: "No target account" },
      { id: "options", status: "passed" },
    ],
  })
  expect(unavailable).not.toHaveBeenCalled()
  expect(independent).toHaveBeenCalledOnce()
})

it("rejects an empty selection or duplicate scenario definitions", async () => {
  const scenario = {
    id: "editor",
    covers: ["keys.fields"],
    run: async () => {},
  }
  await expect(
    runUiScenarios({ scenarios: [scenario], selected: [] }),
  ).rejects.toThrow("at least one")
  await expect(
    runUiScenarios({ scenarios: [scenario, scenario], selected: ["editor"] }),
  ).rejects.toThrow("Duplicate")
})

it("does not treat an existing flow's fulfilled { ok: false } as a pass", async () => {
  const report = await runUiScenarios({
    selected: ["account"],
    scenarios: [
      {
        id: "account",
        covers: ["account.card"],
        run: async () => ({ ok: false }),
      },
    ],
  })
  expect(report).toMatchObject({
    ok: false,
    scenarios: [{ id: "account", status: "failed" }],
  })
})

it("preserves aggregate scenario and cleanup causes while excluding arbitrary error fields", async () => {
  const nested = Object.assign(
    new Error("readback failed", { cause: new Error("profile unavailable") }),
    { token: "do-not-persist" },
  )
  const aggregate = new AggregateError(
    [nested, new Error("cleanup failed")],
    "scenario failed",
  )
  ;(aggregate as any).cause = aggregate
  const report = await runUiScenarios({
    selected: ["ui"],
    scenarios: [
      {
        id: "ui",
        covers: ["ui"],
        run: async () => {
          throw aggregate
        },
      },
    ],
  })
  expect(report.scenarios[0]).toMatchObject({
    status: "failed",
    error: {
      message: "scenario failed",
      cause: { message: "[Circular error]" },
      errors: [
        {
          message: "readback failed",
          cause: { message: "profile unavailable" },
        },
        { message: "cleanup failed" },
      ],
    },
  })
  expect(report.scenarios[0]?.reason).toContain("cleanup failed")
  expect(JSON.stringify(report)).not.toContain("do-not-persist")
  expect(JSON.stringify(report)).not.toContain('"stack"')
})
