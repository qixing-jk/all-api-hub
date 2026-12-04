import { execFileSync } from "node:child_process"
import { EventEmitter } from "node:events"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { Worker } from "@playwright/test"
import { afterEach, describe, expect, it, vi } from "vitest"

import { runScenarioWithCleanup } from "~~/e2e/utils/scenarioErrors"
import { scripts } from "~~/package.json"
import * as provenance from "~~/scripts/cdp/evidence-provenance.mjs"
import {
  checkMidcodeInvalidRedemption,
  withMidcodeRelatedPage,
} from "~~/scripts/suites/midcode/actions.mjs"
import {
  openMidcodeKeyPage,
  readMidcodeRoute,
  writeMidcodeRoute,
} from "~~/scripts/suites/midcode/helpers.mjs"
import { withMidcodeConsoleSessionAbsent } from "~~/scripts/suites/midcode/onboarding.mjs"
import {
  main,
  parseArgs,
  SUITE_RUNNERS,
} from "~~/scripts/test-midcode-e2e-live.mjs"

const browser = vi.hoisted(() => ({
  connect: vi.fn(),
  onboarding: vi.fn(),
  openPage: vi.fn(),
}))
vi.mock("~~/scripts/cdp/ui-driver.mjs", async (original) => ({
  ...(await original<object>()),
  openExtensionPage: browser.openPage,
}))
vi.mock("~~/scripts/cdp/client.mjs", async (original) => ({
  ...(await original<object>()),
  connectWorktreeExtension: browser.connect,
}))
vi.mock("~~/scripts/suites/midcode/onboarding.mjs", async (original) => ({
  ...(await original<object>()),
  withMidcodeUiAccount: browser.onboarding,
}))

describe("MidCode live runner registration", () => {
  const relatedUrl = "https://midcode.cc/dashboard"
  const createPage = (url: string) =>
    Object.assign(new EventEmitter(), {
      url: vi.fn(() => url),
      close: vi.fn(async () => {}),
    })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it("accepts the shared-profile option", () => {
    vi.stubEnv("AAH_DEV_PROFILE_PER_WORKTREE", "1")
    expect(() => parseArgs(["--shared"])).not.toThrow()
    expect(process.env.AAH_DEV_PROFILE_PER_WORKTREE).toBe("0")
  })

  it("loads the pricing modules through the published Node CLI", () => {
    const [, ...script] = scripts["e2e:cdp:midcode"].split(" ")
    const help = execFileSync(process.execPath, [...script, "--help"], {
      encoding: "utf8",
    })
    expect(help).toContain("MidCode (midcode.cc) live CDP acceptance")
  })

  it("reports an invalid output parent before connecting to a browser", async () => {
    const fixture = await fs.mkdtemp(
      path.join(os.tmpdir(), "aah-midcode-parent-"),
    )
    const outputParent = path.join(fixture, "already-a-file")
    await fs.writeFile(outputParent, "fixture")
    vi.stubEnv("MIDCODE_EVIDENCE_DIR", outputParent)
    vi.spyOn(console, "log").mockImplementation(() => {})
    browser.connect.mockClear()
    let reportFile: string | undefined
    try {
      const error = await main(["--suite=onboarding"]).catch(
        (failure) => failure,
      )
      reportFile = error.report?.reportFile
      expect(reportFile).toBeDefined()
      expect(
        JSON.parse(await fs.readFile(reportFile!, "utf8")).scenarios,
      ).toContainEqual(
        expect.objectContaining({ id: "onboarding", status: "blocked" }),
      )
      expect(browser.connect).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
      if (reportFile) {
        await fs.rm(reportFile)
        await fs.rmdir(path.dirname(reportFile))
      }
      await fs.rm(fixture, { recursive: true, force: true })
    }
  })

  it.each([false, true])(
    "cleans up the related-page wait when a menu action fails (page opened: %s)",
    async (pageOpened) => {
      const context = new EventEmitter()
      const unrelated = createPage("https://example.invalid/dashboard")
      const target = createPage(relatedUrl)
      const clickError = new Error("menu click failed")
      await expect(
        withMidcodeRelatedPage(
          context as never,
          async () => {
            expect(context.listenerCount("page")).toBe(1)
            context.emit("page", unrelated)
            if (pageOpened) context.emit("page", target)
            throw clickError
          },
          async () => {},
          relatedUrl,
        ),
      ).rejects.toBe(clickError)
      expect(context.listenerCount("page")).toBe(0)
      expect(target.close).toHaveBeenCalledTimes(pageOpened ? 1 : 0)
      expect(unrelated.close).not.toHaveBeenCalled()
      expect(unrelated.listenerCount("framenavigated")).toBe(0)
    },
  )

  it("waits for a page to navigate to the expected related route", async () => {
    const context = new EventEmitter()
    const unrelated = createPage("https://midcode.cc/keys")
    const target = createPage("about:blank")
    const verify = vi.fn(async () => {})
    await withMidcodeRelatedPage(
      context as never,
      async () => {
        context.emit("page", unrelated)
        context.emit("page", target)
        target.url.mockReturnValue(relatedUrl)
        target.emit("framenavigated")
      },
      verify,
      relatedUrl,
    )
    expect(verify).toHaveBeenCalledExactlyOnceWith(target)
    expect(target.close).toHaveBeenCalledOnce()
    expect(unrelated.close).not.toHaveBeenCalled()
    expect(target.listenerCount("framenavigated")).toBe(0)
    expect(unrelated.listenerCount("framenavigated")).toBe(0)
    expect(context.listenerCount("page")).toBe(0)
  })

  it.each(
    [
      { method: "GET", body: undefined },
      { method: "PUT", body: { group_ids: [6, 3] } },
      { method: "DELETE", body: undefined },
    ].flatMap((request) =>
      ['{"message":"ok"}', "", "not-json"].map((text) => ({
        ...request,
        text,
      })),
    ),
  )(
    "preserves worker request and response contracts for $method / $text",
    async ({ method, body, text }) => {
      const fetch = vi.fn(async () => new Response(text, { status: 202 }))
      vi.stubGlobal("fetch", fetch)
      const serviceWorker = {
        evaluate: async (
          callback: (input: unknown) => unknown,
          input: unknown,
        ) => callback(input),
      } as unknown as Worker
      const options = {
        serviceWorker,
        account: { accessToken: "midcode-console:fixture-session" },
        endpoint: "/api/user/apikeys/511",
      }
      try {
        const result =
          method === "GET"
            ? await readMidcodeRoute(options)
            : await writeMidcodeRoute({ ...options, method, body })
        expect(result).toEqual({
          status: 202,
          body: text.startsWith("{") ? { message: "ok" } : null,
          text,
        })
        expect(fetch).toHaveBeenCalledExactlyOnceWith(
          "https://midcode.cc/api/user/apikeys/511",
          {
            cache: "no-store",
            signal: expect.any(AbortSignal),
            headers: {
              Authorization: "Bearer fixture-session",
              ...(method === "GET"
                ? {}
                : { "Content-Type": "application/json" }),
            },
            ...(method === "GET"
              ? {}
              : {
                  method,
                  body: body === undefined ? undefined : JSON.stringify(body),
                }),
          },
        )
      } finally {
        vi.unstubAllGlobals()
      }
    },
  )

  it("registers each in-scope suite once with declared coverage", () => {
    const ids = Object.keys(SUITE_RUNNERS)
    expect(ids.sort()).toEqual(["actions", "keys", "models", "onboarding"])
    for (const definition of Object.values(SUITE_RUNNERS)) {
      expect(definition.covers.length).toBeGreaterThan(0)
      expect(typeof definition.run).toBe("function")
    }
  })

  it("selects every registered suite for `all`", async () => {
    expect(parseArgs([])).toMatchObject({ suite: "all" })
    // The aggregator derives `all` from this registration, so every suite id
    // must be selectable on its own as well.
    for (const id of Object.keys(SUITE_RUNNERS))
      expect(parseArgs([`--suite=${id}`])).toMatchObject({ suite: id })
  })

  it.each(["typo", "constructor", "__proto__", "toString"])(
    "rejects unknown suite %s before any browser work",
    async (suite) => {
      browser.connect.mockClear()
      expect(() => parseArgs([`--suite=${suite}`])).toThrow(/Unknown suite/)
      await expect(main([`--suite=${suite}`])).rejects.toThrow(/Unknown suite/)
      expect(browser.connect).not.toHaveBeenCalled()
    },
  )

  it.each(["--detect-only", "--guide-only", "--typo", "unexpected"])(
    "rejects unsupported option %s before browser work",
    async (arg) => {
      browser.connect.mockClear()
      expect(() => parseArgs([arg])).toThrow(/Unsupported|Unknown option/)
      await expect(main([arg])).rejects.toThrow(/Unsupported|Unknown option/)
      expect(browser.connect).not.toHaveBeenCalled()
    },
  )

  it("accepts the documented wrapper and browser flags", () => {
    const previous = process.env.AAH_DEV_PROFILE_PER_WORKTREE
    try {
      expect(parseArgs(["--", "--isolate", "--prod"]).suite).toBe("all")
    } finally {
      if (previous === undefined)
        delete process.env.AAH_DEV_PROFILE_PER_WORKTREE
      else process.env.AAH_DEV_PROFILE_PER_WORKTREE = previous
    }
  })

  it("mounts the production build by default and honors --dev", () => {
    expect(
      parseArgs([]).extensionPath.endsWith(".output\\chrome-mv3") ||
        parseArgs([]).extensionPath.endsWith(".output/chrome-mv3"),
    ).toBe(true)
    expect(parseArgs(["--dev"]).extensionPath.replaceAll("\\", "/")).toMatch(
      /\.output\/chrome-mv3-dev$/,
    )
  })

  it.each(["ready", "media", "main", "main-and-close"])(
    "retains page ownership until key workspace setup succeeds (%s)",
    async (mode) => {
      const setupError = new Error("workspace setup failed")
      const closeError = new Error("workspace close failed")
      const page = {
        emulateMedia: vi.fn(async () => {
          if (mode === "media") throw setupError
        }),
        locator: vi.fn(() => ({
          waitFor: vi.fn(async () => {
            if (mode.startsWith("main")) throw setupError
          }),
        })),
        close: vi.fn(async () => {
          if (mode === "main-and-close") throw closeError
        }),
      }
      browser.openPage.mockResolvedValueOnce(page)
      const result = openMidcodeKeyPage({
        context: {},
        extensionId: "fixture",
        accountId: "fixture",
      } as never)
      if (mode === "ready") {
        await expect(result).resolves.toBe(page)
        expect(page.close).not.toHaveBeenCalled()
      } else {
        if (mode === "main-and-close") {
          const error = await result.catch((failure) => failure)
          expect(error).toBeInstanceOf(AggregateError)
          expect(error.errors).toEqual([setupError, closeError])
        } else await expect(result).rejects.toBe(setupError)
        expect(page.close).toHaveBeenCalledOnce()
      }
    },
  )

  it.each([
    ["midcode-console:console-jwt", "console-jwt"],
    [
      'midcode-credentials:{"apiKey":"durable-key","consoleToken":"console-jwt"}',
      "durable-key",
    ],
  ])(
    "uses the product bearer decoder for %s",
    async (accessToken, expected) => {
      const evaluate = vi.fn(async (_callback, parameters) => parameters)
      await readMidcodeRoute({
        serviceWorker: { evaluate } as unknown as Worker,
        account: { accessToken },
        endpoint: "/api/user/profile",
      })
      expect(evaluate.mock.calls[0]![1].bearer).toBe(expected)
    },
  )

  it.each(["complete", "missing", "skipped"])(
    "runs selected suites while their account exists and reports %s coverage",
    async (coverage) => {
      const evidenceDir = await fs.mkdtemp(
        path.join(os.tmpdir(), "midcode-runner-"),
      )
      vi.stubEnv("MIDCODE_EVIDENCE_DIR", evidenceDir)
      vi.spyOn(console, "log").mockImplementation(() => {})
      let accountAlive = false
      const close = vi.fn(async () => {})
      browser.connect.mockResolvedValue({
        context: {},
        serviceWorker: {},
        extensionId: "tested",
        close,
      })
      browser.onboarding.mockImplementation(async (_options, work) => {
        accountAlive = true
        try {
          return await work({ id: "new-ui-account" }, { ok: true })
        } finally {
          accountAlive = false
        }
      })
      for (const [id, definition] of Object.entries(SUITE_RUNNERS)) {
        vi.spyOn(definition, "run").mockImplementation(async (options) => {
          expect(accountAlive).toBe(true)
          expect(options.accountId).toBe("new-ui-account")
          if (id === "keys" && coverage === "missing") return { ok: true }
          if (id === "keys" && coverage === "skipped")
            return { skipped: true, reason: "key prerequisite missing" }
          return {
            ok: true,
            coverage: definition.covers.map((id) => ({
              id,
              status: "passed" as const,
            })),
          }
        })
      }
      try {
        const extensionPath = path.join(evidenceDir, "build")
        await fs.mkdir(extensionPath)
        await fs.writeFile(
          path.join(extensionPath, "manifest.json"),
          '{"version":"1.0.0"}',
        )
        const mainResult = main([
          "--suite=all",
          `--extension-path=${extensionPath}`,
        ])
        const report =
          coverage === "complete"
            ? await mainResult
            : await mainResult.catch(async (error) => {
                expect(error.incompleteOnly).toBe(true)
                return JSON.parse(await fs.readFile(error.reportFile, "utf8"))
              })
        expect(report.scenarios).toHaveLength(4)
        expect(report.ok).toBe(coverage === "complete")
        if (coverage === "missing") {
          expect(report.scenarios[0]).toMatchObject({
            id: "keys",
            status: "blocked",
            coverage: SUITE_RUNNERS.keys!.covers.map((id) => ({
              id,
              status: "not_run",
            })),
          })
        } else if (coverage === "skipped") {
          expect(report.scenarios[0]).toMatchObject({
            id: "keys",
            status: "blocked",
            reason: "key prerequisite missing",
          })
          expect(report.scenarios[0].coverage).toBeUndefined()
        }
        expect(report.environment.provenance).toMatchObject({
          source: {
            gitHead: expect.stringMatching(/^[0-9a-f]{40}$/),
            dirtyPaths: expect.any(Array),
            inputHash: expect.stringMatching(/^[0-9a-f]{64}$/),
          },
          build: { artifactHash: expect.stringMatching(/^[0-9a-f]{64}$/) },
        })
        expect(accountAlive).toBe(false)
        expect(close).toHaveBeenCalledOnce()
      } finally {
        vi.unstubAllEnvs()
        await fs.rm(evidenceDir, { recursive: true, force: true })
      }
    },
  )

  it("restores the isolated website session even when the no-session UI assertion fails", async () => {
    const storage = new Map([["token", "owned-session"]])
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
      setItem: (key: string, value: string) => storage.set(key, value),
    })
    const sitePage = {
      evaluate: async (
        fn: (argument?: unknown) => unknown,
        argument?: unknown,
      ) => fn(argument),
    }
    const evaluate = vi.spyOn(sitePage, "evaluate")
    try {
      await expect(
        withMidcodeConsoleSessionAbsent(sitePage as any, async () => {
          expect(storage.has("token")).toBe(false)
          throw new Error("guide assertion failed")
        }),
      ).rejects.toThrow("guide assertion failed")
      expect(storage.get("token")).toBe("owned-session")
      expect(evaluate).toHaveBeenCalledTimes(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each(["provenance", "onboarding"])(
    "writes a failed lifecycle report when %s setup throws",
    async (stage) => {
      const evidenceDir = await fs.mkdtemp(
        path.join(os.tmpdir(), "midcode-setup-"),
      )
      vi.stubEnv("MIDCODE_EVIDENCE_DIR", evidenceDir)
      const close = vi.fn(async () => {})
      const setupError = new Error(`${stage} setup failed`)
      browser.connect.mockClear().mockResolvedValue({
        context: {},
        serviceWorker: {},
        extensionId: "tested",
        close,
      })
      browser.onboarding.mockClear().mockRejectedValue(setupError)
      vi.spyOn(provenance, "captureEvidenceProvenance").mockImplementation(
        async () => {
          if (stage === "provenance") throw setupError
          return {} as never
        },
      )
      try {
        const error = await main(["--suite=keys"]).catch((failure) => failure)
        const report = JSON.parse(await fs.readFile(error.reportFile, "utf8"))
        expect(report.lifecycle).toMatchObject({
          status: "failed",
          reason: setupError.message,
        })
        expect(report.scenarios[0]).toMatchObject({
          status: "failed",
          reason: setupError.message,
        })
        expect(browser.onboarding).toHaveBeenCalledTimes(
          stage === "onboarding" ? 1 : 0,
        )
        expect(close).toHaveBeenCalledTimes(stage === "onboarding" ? 1 : 0)
      } finally {
        vi.unstubAllEnvs()
        await fs.rm(evidenceDir, { recursive: true, force: true })
      }
    },
  )

  it.each([
    {
      accountCleanupFails: true,
      connectionCleanupFails: false,
      scenarioFails: false,
    },
    {
      accountCleanupFails: false,
      connectionCleanupFails: true,
      scenarioFails: false,
    },
    {
      accountCleanupFails: true,
      connectionCleanupFails: true,
      scenarioFails: true,
    },
  ])(
    "finalizes the durable report after all cleanup ($accountCleanupFails / $connectionCleanupFails / $scenarioFails)",
    async ({ accountCleanupFails, connectionCleanupFails, scenarioFails }) => {
      const evidenceDir = await fs.mkdtemp(
        path.join(os.tmpdir(), "midcode-teardown-"),
      )
      vi.stubEnv("MIDCODE_EVIDENCE_DIR", evidenceDir)
      vi.spyOn(console, "log").mockImplementation(() => {})
      const close = vi.fn(async () => {
        if (connectionCleanupFails) throw new Error("connection cleanup failed")
      })
      browser.connect.mockResolvedValue({
        context: {},
        serviceWorker: {},
        extensionId: "tested",
        close,
      })
      browser.onboarding.mockImplementation(async (_options, work) =>
        runScenarioWithCleanup({
          run: () => work({ id: "new-ui-account" }, { ok: true }),
          finalizers: [
            async () => {
              if (accountCleanupFails)
                throw new Error("owned account/page cleanup failed")
            },
          ],
          cleanupMessage: "account cleanup",
          failureMessage: "account lifecycle failed",
        }),
      )
      const run = vi
        .spyOn(SUITE_RUNNERS.keys!, "run")
        .mockImplementation(async () => {
          if (scenarioFails) throw new Error("key scenario assertion failed")
          return { ok: true }
        })
      try {
        const error: any = await main(["--suite=keys"]).catch(
          (error: unknown) => error,
        )
        const [runDir] = await fs.readdir(evidenceDir)
        expect(runDir).toMatch(/^\d{8}T\d{6}Z-cdp-keys(?:-\w+)?$/)
        const reportFile = path.join(evidenceDir, runDir!, "report.json")
        const report = JSON.parse(await fs.readFile(reportFile, "utf8"))
        expect(report.ok).toBe(false)
        expect(report.lifecycle.status).toBe("failed")
        if (accountCleanupFails)
          expect(report.lifecycle.reason).toContain(
            "owned account/page cleanup failed",
          )
        if (connectionCleanupFails)
          expect(report.lifecycle.reason).toContain("connection cleanup failed")
        if (scenarioFails) {
          expect(report.scenarios[0].reason).toContain(
            "key scenario assertion failed",
          )
          expect(error.message).toContain("key scenario assertion failed")
        }
        expect(error.reportFile).toBe(reportFile)
        expect(error.incompleteOnly).toBe(false)
        expect(run).toHaveBeenCalledOnce()
        expect(close).toHaveBeenCalledOnce()
      } finally {
        vi.unstubAllEnvs()
        await fs.rm(evidenceDir, { recursive: true, force: true })
      }
    },
  )

  it.each([
    "business",
    "business-not-found",
    "route-not-found",
    "unauthorized",
    "server-error",
    "unreadable-balance",
    "missing-balance",
    "replayed",
  ])(
    "distinguishes an invalid-card refusal from transport/authentication failures (%s)",
    async (mode) => {
      const context = new EventEmitter()
      const status =
        mode === "unauthorized"
          ? 401
          : mode === "server-error"
            ? 500
            : mode.endsWith("not-found")
              ? 404
              : 400
      const request = {
        url: () => "https://midcode.cc/api/user/cards/redeem",
        method: () => "POST",
      }
      const page = {
        evaluate: vi.fn(async () => {
          context.emit("request", request)
          if (mode === "replayed") context.emit("request", request)
          context.emit("response", {
            url: request.url,
            request: () => request,
            status: () => status,
            json: async () => ({
              error: mode === "route-not-found" ? "Not Found" : "卡密不存在",
            }),
          })
          return {
            response: {
              res: {
                success: true,
                data: { success: false, message: "卡密不存在" },
              },
            },
          }
        }),
      }
      const serviceWorker = {
        evaluate: async () => ({
          status: mode === "unreadable-balance" ? 401 : 200,
          body: mode === "missing-balance" ? {} : { balance_credits: 0 },
          text: "",
        }),
      }
      const result = checkMidcodeInvalidRedemption({
        context,
        page,
        serviceWorker,
        account: { id: "fixture", accessToken: "fixture-credential" },
      } as never)
      if (mode === "business" || mode === "business-not-found")
        await expect(result).resolves.toMatchObject({ success: false })
      else await expect(result).rejects.toThrow()
      expect(page.evaluate.mock.calls.length).toBeLessThanOrEqual(1)
      expect(context.listenerCount("request")).toBe(0)
      expect(context.listenerCount("response")).toBe(0)
    },
  )
})
