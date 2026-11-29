import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ git: vi.fn(), launch: vi.fn() }))
const output = vi.hoisted(() => ({ directory: "" }))
vi.mock("node:child_process", () => ({ execFileSync: mocks.git }))
vi.mock("playwright", () => ({
  chromium: { launchPersistentContext: mocks.launch },
}))
vi.mock("~~/scripts/cdp/run-directory.mjs", () => ({
  createCdpRunDirectory: vi.fn(async () => output.directory),
}))

it("loads the pinned fork build from the supplied checkout", async () => {
  const fork = await fs.mkdtemp(path.join(os.tmpdir(), "aah-model-fork-test-"))
  const profile = path.join(fork, "profile")
  output.directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "aah-model-fork-output-"),
  )
  const build = path.join(fork, ".output", "chrome-mv3")
  const previousArgv = process.argv
  const entry = ".scratch/model-list-hub-enhancement/preview/capture-fork.mjs"
  process.argv = [previousArgv[0]!, entry, fork]
  await fs.mkdir(build, { recursive: true })
  await fs.mkdir(profile)
  await fs.writeFile(path.join(build, "manifest.json"), "{}")
  vi.spyOn(fs, "mkdtemp").mockResolvedValue(profile)
  mocks.git.mockImplementation((_command, args: string[]) =>
    args.includes("rev-parse")
      ? "12b2a72b22bf5753545b6664d41ddea0289414dd\n"
      : "",
  )
  mocks.launch.mockRejectedValue(
    new Error("fixture stops before browser start"),
  )
  try {
    const run =
      // @ts-expect-error The capture CLI executes at import time and has no typed exports.
      import("~~/.scratch/model-list-hub-enhancement/preview/capture-fork.mjs")
    await expect(run).rejects.toThrow("fixture stops before browser start")
    expect(mocks.git).toHaveBeenCalledWith(
      "git",
      ["-C", fork, "rev-parse", "HEAD"],
      expect.anything(),
    )
    expect(mocks.launch).toHaveBeenCalledWith(
      profile,
      expect.objectContaining({
        args: expect.arrayContaining([`--load-extension=${build}`]),
      }),
    )
    await expect(fs.stat(profile)).rejects.toMatchObject({ code: "ENOENT" })
    const report = JSON.parse(
      await fs.readFile(
        path.join(output.directory, "fork-capture.json"),
        "utf8",
      ),
    )
    expect(report).toMatchObject({
      status: "failed",
      failedStage: "launch browser",
      error: "fixture stops before browser start",
    })
  } finally {
    process.argv = previousArgv
    vi.restoreAllMocks()
    await fs.rm(fork, { recursive: true, force: true })
    await fs.rm(output.directory, { recursive: true, force: true })
  }
})

it("records checkout validation failures in the pending report", async () => {
  vi.resetModules()
  mocks.git.mockReset()
  mocks.launch.mockReset()
  const fork = await fs.mkdtemp(
    path.join(os.tmpdir(), "aah-model-fork-invalid-"),
  )
  output.directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "aah-model-fork-invalid-output-"),
  )
  const previousArgv = process.argv
  process.argv = [
    previousArgv[0]!,
    ".scratch/model-list-hub-enhancement/preview/capture-fork.mjs",
    fork,
  ]
  mocks.git.mockReturnValue("wrong-revision\n")
  try {
    const run =
      // @ts-expect-error The capture CLI executes at import time and has no typed exports.
      import("~~/.scratch/model-list-hub-enhancement/preview/capture-fork.mjs")
    await expect(run).rejects.toThrow("Build a clean copy")
    const report = JSON.parse(
      await fs.readFile(
        path.join(output.directory, "fork-capture.json"),
        "utf8",
      ),
    )
    expect(report).toMatchObject({
      status: "failed",
      failedStage: "validate fork checkout",
    })
    expect(mocks.launch).not.toHaveBeenCalled()
  } finally {
    process.argv = previousArgv
    vi.restoreAllMocks()
    await fs.rm(fork, { recursive: true, force: true })
    await fs.rm(output.directory, { recursive: true, force: true })
  }
})
