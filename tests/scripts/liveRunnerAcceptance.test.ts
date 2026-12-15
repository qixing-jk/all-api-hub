import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { main as aiRouter } from "~~/scripts/test-ai-router-e2e-live.mjs"
import { main as bananarouter } from "~~/scripts/test-bananarouter-e2e-live.mjs"
import { main as gptLoad } from "~~/scripts/test-gpt-load-e2e-live.mjs"
import { main as grsai } from "~~/scripts/test-grsai-e2e-live.mjs"
import { main as kimi } from "~~/scripts/test-kimi-e2e-live.mjs"
import { main as omniRoute } from "~~/scripts/test-omniroute-e2e-live.mjs"
import { main as pmplan } from "~~/scripts/test-pmplan-e2e-live.mjs"
import { main as requesty } from "~~/scripts/test-requesty-e2e-live.mjs"
import { main as rix } from "~~/scripts/test-rix-api-e2e-live.mjs"

const mocks = vi.hoisted(() => ({
  probe: vi.fn(),
  ui: vi.fn(),
  upstream: vi.fn(),
  pricing: vi.fn(),
  connect: vi.fn(),
  close: vi.fn(),
  temporaryOutput: "",
}))
vi.mock("~~/scripts/cdp/run-directory.mjs", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~~/scripts/cdp/run-directory.mjs")>()
  return {
    createCdpRunDirectory: (
      ...[feature, scenario, overrides]: Parameters<
        typeof actual.createCdpRunDirectory
      >
    ) =>
      actual.createCdpRunDirectory(feature, scenario, {
        ...overrides,
        parent: overrides?.parent ?? mocks.temporaryOutput,
      }),
  }
})
vi.mock("~~/scripts/cdp/client.mjs", () => ({
  connectDevExtension: mocks.connect,
  connectExtensionById: mocks.connect,
  connectWorktreeExtension: mocks.connect,
  defaultCdpUrl: () => "http://localhost:9337",
}))
vi.mock("~~/scripts/suites/ai-router/probe.mjs", () => ({
  runAiRouterProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/ai-router/ui.mjs", () => ({
  runAiRouterUiTest: mocks.ui,
}))
vi.mock("~~/scripts/suites/rix/probe.mjs", () => ({ runRixProbe: mocks.probe }))
vi.mock("~~/scripts/suites/rix/ui.mjs", () => ({ runRixUiTest: mocks.ui }))
vi.mock("~~/scripts/suites/grsai/probe.mjs", () => ({
  runGrsaiProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/grsai/ui.mjs", () => ({ runGrsaiUiTest: mocks.ui }))
vi.mock("~~/scripts/suites/requesty/probe.mjs", () => ({
  runRequestyProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/requesty/ui.mjs", () => ({
  runRequestyUiTest: mocks.ui,
}))
vi.mock("~~/scripts/suites/kimi/probe.mjs", () => ({
  runKimiProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/kimi/ui.mjs", () => ({ runKimiUiTest: mocks.ui }))
vi.mock("~~/scripts/suites/gpt-load/probe.mjs", () => ({
  runGptLoadProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/gpt-load/ui.mjs", () => ({
  runGptLoadUiTest: mocks.ui,
}))
vi.mock("~~/scripts/suites/omniroute/probe.mjs", () => ({
  runOmniRouteProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/omniroute/ui.mjs", () => ({
  runOmniRouteUiTest: mocks.ui,
}))
vi.mock("~~/scripts/suites/pmplan/probe.mjs", () => ({
  runPmplanProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/pmplan/ui.mjs", () => ({ runPmplanUi: mocks.ui }))
vi.mock("~~/scripts/suites/pmplan/upstream.mjs", () => ({
  runPmplanUpstream: mocks.upstream,
}))
vi.mock("~~/scripts/suites/pmplan/pricing.mjs", () => ({
  runPmplanPricing: mocks.pricing,
}))
vi.mock("~~/scripts/suites/bananarouter/probe.mjs", () => ({
  runBananarouterProbe: mocks.probe,
}))
vi.mock("~~/scripts/suites/bananarouter/ui.mjs", () => ({
  runBananarouterUiTest: mocks.ui,
}))

const runners = [
  { name: "AI-Router", main: aiRouter, args: ["--token=test-session"] },
  { name: "Rix", main: rix, args: [] },
  { name: "Grsai", main: grsai, args: ["--token=test-session"] },
  { name: "Requesty", main: requesty, args: ["--key=test-key"] },
  { name: "Kimi", main: kimi, args: ["--token=test-session"] },
  {
    name: "gpt-load",
    main: gptLoad,
    args: ["--base-url=https://test.invalid", "--key=test-key"],
  },
  {
    name: "OmniRoute",
    main: omniRoute,
    args: ["--base-url=https://test.invalid", "--token=test-session"],
  },
  { name: "PM-Plan", main: pmplan, args: [], closeCount: 4 },
]
beforeEach(async () => {
  vi.resetAllMocks()
  mocks.temporaryOutput = await fs.mkdtemp(
    path.join(os.tmpdir(), "aah-live-runner-test-"),
  )
  vi.spyOn(console, "log").mockImplementation(() => {})
  mocks.connect.mockResolvedValue({
    close: mocks.close,
    extensionId: "test-extension",
  })
  vi.stubEnv("BANANAROUTER_EVIDENCE_DIR", mocks.temporaryOutput)
  mocks.probe.mockResolvedValue({ ok: true })
  mocks.upstream.mockResolvedValue({ ok: true })
  mocks.pricing.mockResolvedValue({ ok: true })
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  process.exitCode = 0
  await fs.rm(mocks.temporaryOutput, { recursive: true, force: true })
})

it("BananaRouter rejects an unknown suite before touching the browser", async () => {
  await expect(bananarouter(["--suite=typo"])).rejects.toThrow(/Invalid suite/)
  expect(mocks.probe).not.toHaveBeenCalled()
  expect(mocks.connect).not.toHaveBeenCalled()
})

it("BananaRouter retains a failed probe result and still runs the UI suite", async () => {
  mocks.probe.mockResolvedValue({ ok: false })
  bananaSession("fixture-session")
  mocks.ui.mockResolvedValue({ ok: true })
  await expect(bananarouter(["--suite=all"])).rejects.toMatchObject({
    report: {
      scenarios: [
        expect.objectContaining({ id: "probe", status: "failed" }),
        expect.objectContaining({ id: "ui", status: "passed" }),
      ],
    },
  })
  expect(mocks.probe).toHaveBeenCalledOnce()
  expect(mocks.ui).toHaveBeenCalledOnce()
  expect(mocks.close).toHaveBeenCalled()
})

it.each(runners)(
  "$name rejects unknown selection before protocol or browser access",
  async ({ main, args }) => {
    await expect(main([...args, "--suite=typo"])).rejects.toThrow()
    expect(mocks.probe).not.toHaveBeenCalled()
    expect(mocks.connect).not.toHaveBeenCalled()
  },
)

it.each(runners)(
  "$name retains a failed protocol result and still runs independent UI",
  async ({ main, args, closeCount }) => {
    mocks.probe.mockResolvedValue({ ok: false })
    await expect(main([...args, "--suite=all"])).rejects.toThrow(/probe/)
    expect(mocks.ui).toHaveBeenCalledOnce()
    expect(mocks.close).toHaveBeenCalledTimes(closeCount ?? 1)
  },
)

it("PM-Plan refuses native writes without an explicit isolated profile", async () => {
  await expect(pmplan(["--write", "--suite=ui"])).rejects.toThrow(/isolate/)
  expect(mocks.connect).not.toHaveBeenCalled()
})

it("PM-Plan isolates suite artifacts and repeated invocation evidence", async () => {
  const firstReport = await pmplan(["--suite=all"])
  const first = [mocks.ui, mocks.probe, mocks.upstream, mocks.pricing].map(
    (mock) => mock.mock.calls[0]![0].evidenceDir,
  )
  expect(new Set(first).size).toBe(4)
  expect(first.map((directory) => path.dirname(directory))).toEqual(
    Array(4).fill(path.dirname(firstReport!.reportFile)),
  )
  await pmplan(["--suite=all"])
  const second = [mocks.ui, mocks.probe, mocks.upstream, mocks.pricing].map(
    (mock) => mock.mock.calls[1]![0].evidenceDir,
  )
  expect(new Set([...first, ...second]).size).toBe(8)
})

it("Requesty keeps its exact screenshot override and gives repeated runs separate reports", async () => {
  const output = path.join(mocks.temporaryOutput, "explicit-requesty")
  const args = ["--key=test-key", "--suite=ui", `--evidence-dir=${output}`]
  const first = await requesty(args)
  const second = await requesty(args)
  expect(mocks.ui).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ evidenceDir: output }),
  )
  expect(mocks.ui).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ evidenceDir: output }),
  )
  expect(first.reportFile).not.toBe(second.reportFile)
  expect(first.reportFile).not.toBe(path.join(output, "report.json"))
  expect(second.reportFile).not.toBe(path.join(output, "report.json"))
  await expect(fs.readFile(first.reportFile, "utf8")).resolves.toContain(
    '"ok": true',
  )
  await expect(fs.readFile(second.reportFile, "utf8")).resolves.toContain(
    '"ok": true',
  )
})

it.each(runners)(
  "$name dispatches all suites and limits an explicit UI selection",
  async ({ name, main, args }) => {
    await main([...args, "--suite=all"])
    expect(mocks.probe).toHaveBeenCalledOnce()
    expect(mocks.ui).toHaveBeenCalledOnce()
    if (name === "PM-Plan") {
      expect(mocks.upstream).toHaveBeenCalledOnce()
      expect(mocks.pricing).toHaveBeenCalledOnce()
    }
    vi.clearAllMocks()
    await main([...args, "--suite=ui"])
    expect(mocks.probe).not.toHaveBeenCalled()
    expect(mocks.ui).toHaveBeenCalledOnce()
    expect(mocks.upstream).not.toHaveBeenCalled()
    expect(mocks.pricing).not.toHaveBeenCalled()
  },
)

it("PM-Plan pricing selection runs only read-only pricing acceptance and propagates failure", async () => {
  await pmplan(["--suite=pricing"])
  expect(mocks.pricing).toHaveBeenCalledOnce()
  expect(mocks.ui).not.toHaveBeenCalled()
  expect(mocks.upstream).not.toHaveBeenCalled()
  mocks.pricing.mockResolvedValue({ ok: false })
  await expect(pmplan(["--suite=pricing"])).rejects.toThrow(/pricing/)
})

it("PM-Plan reports incomplete upstream acceptance and keeps other suites independent", async () => {
  mocks.upstream.mockResolvedValue({ ok: false })
  await expect(pmplan(["--suite=all"])).rejects.toThrow(/upstream/)
  expect(mocks.upstream).toHaveBeenCalledOnce()
  expect(mocks.ui).toHaveBeenCalledOnce()
  expect(mocks.probe).toHaveBeenCalledOnce()
  expect(mocks.pricing).toHaveBeenCalledOnce()
  expect(mocks.close).toHaveBeenCalledTimes(4)
})

it.each(runners)(
  "$name retains both the UI failure and a connection cleanup failure",
  async ({ main, args }) => {
    mocks.ui.mockRejectedValue(new Error("UI assertion failed"))
    mocks.close.mockRejectedValue(new Error("detach failed"))
    await expect(main([...args, "--suite=ui"])).rejects.toThrow(
      /UI assertion failed.*detach failed/,
    )
  },
)

it.each([runners[2]!, runners[3]!])(
  "$name rejects a skipped protocol result",
  async ({ main, args }) => {
    mocks.probe.mockResolvedValue({ ok: true, skipped: true })
    await expect(main([...args, "--suite=probe"])).rejects.toThrow(/blocked/)
  },
)

it.each([runners[0]!, runners[2]!])(
  "$name cannot count credentialless fixture UI as full live acceptance",
  async ({ main }) => {
    await expect(main(["--suite=ui", "--token="])).rejects.toThrow(/blocked/)
  },
)

function bananaSession(token: string) {
  const page = {
    goto: vi.fn(),
    setViewportSize: vi.fn(),
    addInitScript: vi.fn(),
    emulateMedia: vi.fn(),
    getByTestId: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
    evaluate: vi
      .fn()
      .mockResolvedValueOnce(token)
      .mockResolvedValueOnce({ status: "authenticated", identity: "1" })
      .mockResolvedValueOnce("changed-session"),
  }
  mocks.connect.mockResolvedValue({
    close: mocks.close,
    extensionId: "test",
    context: { newPage: async () => page },
  })
  return page
}

it("uses the verified BananaRouter session once and keeps evidence beside its own report", async () => {
  const page = bananaSession("fixture-session")
  const report = await bananarouter(["--suite=probe"])
  expect(mocks.probe).toHaveBeenCalledWith({ consoleToken: "fixture-session" })
  expect(page.evaluate).toHaveBeenCalledTimes(2)
  expect(report.ok).toBe(true)
  expect(JSON.stringify(report)).not.toContain("fixture-session")
  await expect(
    fs.readFile(
      path.join(path.dirname(report.reportFile), "evidence.json"),
      "utf8",
    ),
  ).resolves.toContain("checkedAt")
})

it("reports a missing BananaRouter login as blocked", async () => {
  bananaSession("")
  await expect(bananarouter(["--suite=ui"])).rejects.toMatchObject({
    incompleteOnly: true,
    report: {
      scenarios: expect.arrayContaining([
        expect.objectContaining({ id: "ui", status: "blocked" }),
      ]),
    },
  })
  expect(mocks.ui).not.toHaveBeenCalled()
})

it("records page cleanup failure in the final BananaRouter report and still disconnects", async () => {
  bananaSession("fixture").close.mockRejectedValue(
    new Error("page close failed"),
  )
  await expect(bananarouter(["--suite=probe"])).rejects.toMatchObject({
    report: {
      ok: false,
      lifecycle: {
        status: "failed",
        reason: expect.stringContaining("page close failed"),
      },
    },
  })
  expect(mocks.close).toHaveBeenCalled()
})

it("does not publish a successful BananaRouter report when the evidence write failed", async () => {
  bananaSession("fixture")
  const write = fs.writeFile
  vi.spyOn(fs, "writeFile").mockImplementation(async (file, ...args) => {
    if (String(file).endsWith("evidence.json"))
      throw new Error("evidence disk full")
    return write(file, ...args)
  })
  await expect(bananarouter(["--suite=probe"])).rejects.toMatchObject({
    report: {
      ok: false,
      lifecycle: {
        status: "failed",
        reason: expect.stringContaining("evidence disk full"),
      },
    },
  })
})

it("keeps a BananaRouter profile outage distinct from a missing login in probe mode", async () => {
  const page = bananaSession("fixture-session")
  page.evaluate
    .mockReset()
    .mockResolvedValueOnce("fixture-session")
    .mockResolvedValueOnce({ status: "error", reason: "http-503" })
  mocks.probe.mockResolvedValue({
    ok: true,
    skipped: true,
    reason: "missing login",
  })
  await expect(bananarouter(["--suite=probe"])).rejects.toMatchObject({
    report: {
      scenarios: expect.arrayContaining([
        expect.objectContaining({
          id: "probe",
          status: "failed",
          reason: expect.stringContaining("http-503"),
        }),
      ]),
    },
  })
  expect(mocks.close).toHaveBeenCalled()
})

it("runs public checks but marks the BananaRouter probe blocked without a login", async () => {
  bananaSession("")
  mocks.probe.mockResolvedValue({
    ok: true,
    skipped: true,
    reason: "missing login",
  })
  await expect(bananarouter(["--suite=probe"])).rejects.toMatchObject({
    incompleteOnly: true,
    report: {
      scenarios: expect.arrayContaining([
        expect.objectContaining({ id: "probe", status: "blocked" }),
      ]),
    },
  })
  expect(mocks.probe).toHaveBeenCalledWith()
})
