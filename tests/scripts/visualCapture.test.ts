import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import type { Locator, Page } from "@playwright/test"
import { PNG } from "pngjs"
import { expect, it, vi } from "vitest"

import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const cli = path.resolve("scripts/visual-capture.mjs")

it("checks every view and restores the viewport without saving screenshots", async () => {
  const original = { width: 800, height: 600 }
  const page = {
    viewportSize: () => original,
    setViewportSize: vi.fn(),
    evaluate: vi.fn().mockResolvedValue(false),
    screenshot: vi.fn(),
  } as unknown as Page
  const assertView = vi.fn(async () => {})
  const beforeCapture = vi.fn(async () => {})
  await captureVisualViews({
    page,
    ready: {} as Locator,
    directory: "",
    extensionDir: "",
    id: "ordinary",
    useConfiguredViews: false,
    views: [
      { id: "desktop", width: 1280, height: 800, theme: "light" },
      { id: "compact", width: 340, height: 780, theme: "dark" },
    ],
    assertView,
    beforeCapture,
  })
  expect(assertView).toHaveBeenCalledTimes(2)
  expect(page.setViewportSize).toHaveBeenNthCalledWith(2, {
    width: 340,
    height: 780,
  })
  expect(page.setViewportSize).toHaveBeenLastCalledWith(original)
  expect(beforeCapture).not.toHaveBeenCalled()
  expect(page.screenshot).not.toHaveBeenCalled()
})

it("records a viewport and a focused artifact for each distinct view without collision", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capture-context-"))
  vi.stubEnv("AAH_VISUAL_CAPTURE_CONTEXT", "1")
  vi.stubEnv("AAH_VISUAL_CAPTURE_VIEWS", "")
  try {
    writeFileSync(path.join(directory, ".aah-e2e-build.json"), "{}")
    const captureTarget = {
      waitFor: vi.fn(),
      scrollIntoViewIfNeeded: vi.fn(),
      screenshot: vi.fn().mockResolvedValue(Buffer.from("element")),
    } as unknown as Locator
    const page = {
      viewportSize: vi.fn().mockReturnValue({ width: 800, height: 600 }),
      setViewportSize: vi.fn(),
      mouse: { move: vi.fn() },
      evaluate: vi.fn().mockResolvedValue({ language: "en", theme: "light" }),
      context: vi.fn().mockReturnValue({ browser: () => null }),
      screenshot: vi.fn().mockResolvedValue(Buffer.from("viewport")),
    } as unknown as Page
    const output = path.join(directory, "images")
    await captureVisualViews({
      page,
      ready: captureTarget,
      captureTarget,
      directory: output,
      extensionDir: directory,
      id: "pricing",
      views: [
        { id: "desktop", width: 800, height: 600, theme: "light" },
        { id: "desktop-context", width: 400, height: 800, theme: "dark" },
      ],
    })
    const records = readdirSync(output)
      .filter((filename) => filename.endsWith(".json"))
      .map((filename) =>
        JSON.parse(readFileSync(path.join(output, filename), "utf8")),
      )
    expect(records).toHaveLength(4)
    expect(new Set(records.map(({ image }) => image)).size).toBe(4)
    for (const { image, capture } of records) {
      expect(readFileSync(path.join(output, image), "utf8")).toBe(capture)
    }
  } finally {
    vi.unstubAllEnvs()
    rmSync(directory, { recursive: true, force: true })
  }
})

it("advertises generic workflow capture without requiring scenario discovery", () => {
  const help = execFileSync(process.execPath, [cli, "--help"], {
    encoding: "utf8",
  })
  expect(help).toContain("--spec")
  expect(help).toContain("--view")
  expect(help).toContain("captureVisualViews")
})

it("lists maintained capture scenarios without starting a browser", () => {
  const scenarios = JSON.parse(
    execFileSync(process.execPath, [cli, "--list"], { encoding: "utf8" }),
  )
  expect(scenarios).toContainEqual(
    expect.objectContaining({
      id: "api-key-hint",
      checkpoints: ["hint-light-380", "hint-dark-320"],
    }),
  )
})

it("rejects unknown scenarios before running any browser workflow", () => {
  const result = spawnSync(process.execPath, [cli, "--scenario", "unknown"], {
    encoding: "utf8",
  })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain("Unknown capture scenario")
})

it("validates explicitly selected build variants before launching a browser", () => {
  const result = spawnSync(
    process.execPath,
    [cli, "--scenario", "api-key-hint", "--variant", "unknown"],
    { encoding: "utf8" },
  )
  expect(result.status).toBe(1)
  expect(result.stderr).toContain("Unsupported AAH_E2E_BUILD_VARIANT 'unknown'")
})

it("rejects a baseline from another build variant before acquiring the browser lock", (context) => {
  const parent = path.resolve(".scratch/visual-captures")
  mkdirSync(parent, { recursive: true })
  const lock = path.join(parent, "active.lock")
  if (existsSync(lock)) {
    context.skip()
    return
  }
  const directory = mkdtempSync(path.join(tmpdir(), "capture-variant-"))
  const fd = openSync(lock, "wx")
  try {
    const bytes = PNG.sync.write(new PNG({ width: 1, height: 1 }))
    const checkpoints = ["hint-light-380", "hint-dark-320"].map((id) => {
      writeFileSync(path.join(directory, `${id}.png`), bytes)
      return {
        id,
        image: `${id}.png`,
        environment: {},
        source: {
          inputHash: "baseline",
          gitHead: "baseline",
          buildVariant: "default",
        },
        sha256: createHash("sha256").update(bytes).digest("hex"),
      }
    })
    writeFileSync(
      path.join(directory, "capture.json"),
      JSON.stringify({
        version: 1,
        status: "captured",
        scenario: "api-key-hint",
        fixture: "mounted-sponsor-api-credential-v1",
        checkpoints,
      }),
    )
    const result = spawnSync(
      process.execPath,
      [
        cli,
        "--scenario",
        "api-key-hint",
        "--variant",
        "dnr-required",
        "--baseline",
        directory,
      ],
      { encoding: "utf8" },
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("Baseline build variant differs")
  } finally {
    closeSync(fd)
    unlinkSync(lock)
    rmSync(directory, { recursive: true, force: true })
  }
})

it("accepts custom workflows without registry entries and validates their baseline identity", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capture-workflow-"))
  try {
    writeFileSync(
      path.join(directory, "capture.json"),
      JSON.stringify({
        version: 1,
        status: "captured",
        scenario: "different-workflow",
        fixture: "test-v1",
        checkpoints: [],
      }),
    )
    const result = spawnSync(
      process.execPath,
      [
        cli,
        "--spec",
        "e2e/sidepanelUserFlows.spec.ts",
        "--grep",
        "my workflow",
        "--fixture",
        "test-v1",
        "--baseline",
        directory,
      ],
      { encoding: "utf8" },
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("Incompatible baseline capture")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it("rejects incompatible baseline captures before starting a browser", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capture-baseline-"))
  try {
    writeFileSync(
      path.join(directory, "capture.json"),
      JSON.stringify({
        version: 1,
        status: "captured",
        scenario: "other",
        fixture: "other",
        checkpoints: [],
      }),
    )
    const result = spawnSync(
      process.execPath,
      [cli, "--scenario", "api-key-hint", "--baseline", directory],
      { encoding: "utf8" },
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("Incompatible baseline capture")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it("accepts generated context checkpoint IDs in custom workflow baselines", () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), "capture-context-baseline-"),
  )
  try {
    const spec = "e2e/modelListQuotaBilling.spec.ts"
    const grep = "shows native quota rates with token-based billing"
    const id = "pricing-desktop.context"
    const workflowId = createHash("sha256")
      .update(JSON.stringify([spec, grep]))
      .digest("hex")
      .slice(0, 16)
    const image = `${id}.png`
    const bytes = PNG.sync.write(new PNG({ width: 1, height: 1 }))
    writeFileSync(path.join(directory, image), bytes)
    writeFileSync(
      path.join(directory, "capture.json"),
      JSON.stringify({
        version: 1,
        status: "captured",
        scenario: `workflow-${workflowId}`,
        fixture: "context-test",
        checkpoints: [
          {
            id,
            image,
            environment: {},
            source: {
              gitHead: "baseline",
              inputHash: "baseline",
              buildVariant: "default",
            },
            sha256: createHash("sha256").update(bytes).digest("hex"),
          },
        ],
      }),
    )
    const args = [
      cli,
      "--spec",
      spec,
      "--grep",
      grep,
      "--fixture",
      "context-test",
      "--baseline",
      directory,
      "--variant",
      "dnr-required",
    ]
    const result = spawnSync(process.execPath, args, { encoding: "utf8" })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("Baseline build variant differs")
    const incomplete = spawnSync(
      process.execPath,
      [
        ...args,
        "--expect-checkpoint",
        "pricing-desktop.context",
        "--expect-checkpoint",
        "pricing-narrow",
        "--expect-checkpoint",
        "pricing-narrow.context",
      ],
      { encoding: "utf8" },
    )
    expect(incomplete.status).toBe(1)
    expect(incomplete.stderr).toContain(
      "Missing expected checkpoints: pricing-narrow, pricing-narrow.context.",
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it("rejects invalid view dimensions before launching a custom workflow", () => {
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "--spec",
      "e2e/sidepanelUserFlows.spec.ts",
      "--grep",
      "apiCredential",
      "--fixture",
      "test-v1",
      "--view",
      "dark:0x700",
    ],
    { encoding: "utf8" },
  )
  expect(result.status).toBe(1)
  expect(result.stderr).toContain(
    "--view must be light:WIDTHxHEIGHT or dark:WIDTHxHEIGHT with positive integer dimensions",
  )
})

it("rejects altered baseline images rather than silently pairing them", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capture-tamper-"))
  try {
    writeFileSync(path.join(directory, "hint-light-380.png"), "altered bytes")
    writeFileSync(
      path.join(directory, "capture.json"),
      JSON.stringify({
        version: 1,
        status: "captured",
        scenario: "api-key-hint",
        fixture: "mounted-sponsor-api-credential-v1",
        checkpoints: [
          {
            id: "hint-light-380",
            image: "hint-light-380.png",
            source: { gitHead: "old", inputHash: "old" },
            environment: {},
            sha256: "original",
          },
          { id: "hint-dark-320" },
        ],
      }),
    )
    const result = spawnSync(
      process.execPath,
      [cli, "--scenario", "api-key-hint", "--baseline", directory],
      { encoding: "utf8" },
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("Baseline image hash mismatch")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it("respects an active capture in the same worktree without replacing its lock", (context) => {
  const parent = path.resolve(".scratch/visual-captures")
  mkdirSync(parent, { recursive: true })
  const lock = path.join(parent, "active.lock")
  if (existsSync(lock)) {
    context.skip()
    return
  }
  const fd = openSync(lock, "wx")
  try {
    writeFileSync(fd, "existing capture")
    const result = spawnSync(
      process.execPath,
      [cli, "--scenario", "api-key-hint"],
      { encoding: "utf8" },
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("Capture already active")
    expect(readFileSync(lock, "utf8")).toBe("existing capture")
  } finally {
    closeSync(fd)
    unlinkSync(lock)
  }
})

it.runIf(process.env.AAH_VISUAL_CAPTURE_INTEGRATION === "1")(
  "fails a first capture that omits a declared checkpoint",
  () => {
    const result = spawnSync(
      process.execPath,
      [
        cli,
        "--spec",
        "e2e/sidepanelUserFlows.spec.ts",
        "--grep",
        "sidepanel receives apiCredential sponsor setup while already mounted$",
        "--fixture",
        "generic-api-hint-missing-v1",
        "--view",
        "light:360x640",
        "--expect-checkpoint",
        "hint-light-360x640",
        "--expect-checkpoint",
        "hint-dark-320x700",
      ],
      { encoding: "utf8", timeout: 180_000 },
    )
    expect(result.status, result.stderr).toBe(1)
    expect(result.stderr).toContain(
      "Missing expected checkpoints: hint-dark-320x700.",
    )
    const directory = /Evidence directory: ([^\r\n]+)/u.exec(result.stderr)?.[1]
    expect(directory).toBeDefined()
    expect(existsSync(path.join(directory!, "hint-light-360x640.png"))).toBe(
      true,
    )
    expect(existsSync(path.join(directory!, "capture.json"))).toBe(false)
    expect(
      JSON.parse(readFileSync(path.join(directory!, "failure.json"), "utf8")),
    ).toMatchObject({ status: "failed" })
  },
  200_000,
)

it.runIf(process.env.AAH_VISUAL_CAPTURE_INTEGRATION === "1")(
  "captures asserted real extension states with reproducible metadata",
  () => {
    const result = JSON.parse(
      execFileSync(
        process.execPath,
        [
          cli,
          "--spec",
          "e2e/sidepanelUserFlows.spec.ts",
          "--grep",
          "sidepanel receives apiCredential sponsor setup while already mounted$",
          "--fixture",
          "generic-api-hint-v1",
          "--view",
          "dark:410x720",
          "--view",
          "light:360x640",
          "--expect-checkpoint",
          "hint-dark-410x720",
          "--expect-checkpoint",
          "hint-light-360x640",
        ],
        {
          encoding: "utf8",
          timeout: 180_000,
        },
      ),
    )
    const capture = JSON.parse(
      readFileSync(path.join(result.directory, "capture.json"), "utf8"),
    )
    expect(capture).toMatchObject({
      status: "captured",
      fixture: "generic-api-hint-v1",
      workflow: {
        expectedCheckpoints: ["hint-dark-410x720", "hint-light-360x640"],
      },
    })
    expect(capture.checkpoints).toHaveLength(2)
    const preview = readFileSync(result.report, "utf8")
    expect(preview).not.toMatch(/<details\b/i)
    for (const state of capture.checkpoints) {
      expect(preview).toContain(`![${state.id}](${state.image})`)
      expect(preview).toContain(`[After original](${state.image})`)
    }
    for (const state of capture.checkpoints) {
      expect(state.source.inputHash).toMatch(/^[a-f0-9]{64}$/)
      expect(state.source.gitHead).toMatch(/^[a-f0-9]{40}$/)
      expect(state.environment.deviceScaleFactor).toBe(1)
      expect(state.environment.theme).toBe(
        state.id.includes("dark") ? "dark" : "light",
      )
      const png = PNG.sync.read(
        readFileSync(path.join(result.directory, state.image)),
      )
      expect([png.width, png.height]).toEqual(
        state.id.includes("dark") ? [410, 720] : [360, 640],
      )
    }
    const after = JSON.parse(
      execFileSync(
        process.execPath,
        [
          cli,
          "--spec",
          "e2e/sidepanelUserFlows.spec.ts",
          "--grep",
          "sidepanel receives apiCredential sponsor setup while already mounted$",
          "--fixture",
          "generic-api-hint-v1",
          "--view",
          "dark:410x720",
          "--view",
          "light:360x640",
          "--baseline",
          result.directory,
          "--diff",
        ],
        { encoding: "utf8", timeout: 180_000 },
      ),
    )
    expect(after.comparisons).toHaveLength(2)
    const comparisonPreview = readFileSync(after.report, "utf8")
    expect(comparisonPreview).not.toMatch(/<details\b/i)
    for (const [index, comparison] of after.comparisons.entries()) {
      const checkpointId = capture.checkpoints[index].id
      const section = comparisonPreview
        .split(`## ${checkpointId}\n\n`)[1]
        ?.split("\n\n## ")[0]
      expect(section).toBeDefined()
      const imagePath = path
        .relative(
          after.directory,
          path.join(comparison.directory, "comparison.png"),
        )
        .split(path.sep)
        .join("/")
      expect(section).toContain(
        `![${capture.checkpoints[index].id}: Before | After](${imagePath})`,
      )
      expect(section).toContain(`Status: ${comparison.status}`)
      const comparisonImage = PNG.sync.read(
        readFileSync(path.join(after.directory, imagePath)),
      )
      expect(comparisonImage.width).toBeGreaterThan(0)
      expect(comparisonImage.height).toBeGreaterThan(0)
    }
    for (const comparison of after.comparisons) {
      const report = JSON.parse(
        readFileSync(
          comparison.report.replace(/report\.md$/, "report.json"),
          "utf8",
        ),
      )
      expect(report).toMatchObject({
        status: "same-dimensions",
        agentReviewTarget: "after",
      })
      expect(report.before.path).toContain(result.directory)
      expect(report.after.path).toContain(after.directory)
    }
  },
  200_000,
)
