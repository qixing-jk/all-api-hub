import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { expect, it, vi } from "vitest"

import { captureEvidenceProvenance } from "~~/scripts/cdp/evidence-provenance.mjs"

it.each([false, true])(
  "separates fingerprints and preserves the caller's Git state (hook environment: %s)",
  async (hookEnvironment) => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "aah-provenance-"))
    const foreign = await fs.mkdtemp(
      path.join(os.tmpdir(), "aah-provenance-parent-"),
    )
    try {
      const foreignIndex = path.join(foreign, "index")
      await fs.writeFile(foreignIndex, "caller index must remain unchanged")
      if (hookEnvironment) {
        vi.stubEnv("GIT_DIR", path.join(foreign, ".git"))
        vi.stubEnv("GIT_WORK_TREE", foreign)
        vi.stubEnv("GIT_INDEX_FILE", foreignIndex)
      }
      // Like the color-token fixture, never inherit hook repository/index settings.
      const gitEnv = Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)),
      )
      await fs.mkdir(path.join(cwd, "e2e"))
      await fs.mkdir(path.join(cwd, "src"))
      await fs.mkdir(path.join(cwd, ".output", "chrome-mv3"), {
        recursive: true,
      })
      await fs.writeFile(
        path.join(cwd, "e2e", "e2e-build-inputs.json"),
        JSON.stringify(["src", ".env.local"]),
      )
      await fs.writeFile(
        path.join(cwd, "src", "app.ts"),
        "export const value = 1",
      )
      await fs.writeFile(
        path.join(cwd, ".env.local"),
        "NEVER_READ_CREDENTIAL=fixture",
      )
      await fs.writeFile(path.join(cwd, ".gitignore"), ".env*\n.output/\n")
      const git = (...args: string[]) =>
        execFileSync("git", args, {
          cwd,
          env: gitEnv,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        })
      git("init", "-q")
      git("add", ".")
      git(
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@invalid",
        "-c",
        "commit.gpgSign=false",
        "commit",
        "-qm",
        "fixture",
      )
      const head = git("rev-parse", "HEAD").trim()
      const extensionPath = path.join(cwd, ".output", "chrome-mv3")
      await fs.writeFile(
        path.join(extensionPath, "manifest.json"),
        '{"version":"1.2.3"}',
      )
      await fs.writeFile(
        path.join(extensionPath, "background.js"),
        "console.log('fixture')",
      )
      const read = vi.spyOn(fs, "readFile")
      const first = await captureEvidenceProvenance({ cwd, extensionPath })
      expect(first).toMatchObject({
        source: {
          gitHead: head,
          dirtyPaths: [],
          excludedInputPaths: [".env.local"],
        },
        build: {
          status: "present",
          manifestVersion: "1.2.3",
          metadata: { status: "missing" },
        },
      })
      expect(
        read.mock.calls.some(([filename]) =>
          String(filename).endsWith(".env.local"),
        ),
      ).toBe(false)
      await fs.writeFile(path.join(cwd, ".env.local"), "CHANGED_SECRET=fixture")
      const envOnly = await captureEvidenceProvenance({ cwd, extensionPath })
      expect(envOnly.source.inputHash).toBe(first.source.inputHash)
      await fs.writeFile(
        path.join(cwd, "src", "app.ts"),
        "export const value = 2",
      )
      const sourceChanged = await captureEvidenceProvenance({
        cwd,
        extensionPath,
      })
      expect(sourceChanged.source.dirtyPaths).toEqual(["src/app.ts"])
      expect(sourceChanged.source.inputHash).not.toBe(first.source.inputHash)
      expect(sourceChanged.build.artifactHash).toBe(first.build.artifactHash)
      await fs.writeFile(
        path.join(extensionPath, "background.js"),
        "console.log('rebuilt')",
      )
      await fs.writeFile(
        path.join(extensionPath, ".aah-e2e-build.json"),
        JSON.stringify({
          version: 1,
          gitHead: head,
          inputHash: "a".repeat(64),
          builtAt: "2026-11-28T00:00:00.000Z",
          unwantedPayload: "DO_NOT_REPORT",
        }),
      )
      const rebuilt = await captureEvidenceProvenance({ cwd, extensionPath })
      expect(rebuilt.build.artifactHash).not.toBe(first.build.artifactHash)
      expect(rebuilt.build.metadata).toMatchObject({
        status: "present",
        gitHead: head,
        inputHash: "a".repeat(64),
      })
      expect(JSON.stringify(rebuilt)).not.toContain("DO_NOT_REPORT")
      expect(await fs.readFile(foreignIndex, "utf8")).toBe(
        "caller index must remain unchanged",
      )
    } finally {
      vi.restoreAllMocks()
      vi.unstubAllEnvs()
      await fs.rm(cwd, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      })
      await fs.rm(foreign, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      })
    }
  },
)
