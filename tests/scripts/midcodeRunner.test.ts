import { EventEmitter } from "node:events"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { Worker } from "@playwright/test"
import { afterEach, describe, expect, it, vi } from "vitest"

import { runScenarioWithCleanup } from "~~/e2e/utils/scenarioErrors"
import { checkMidcodeInvalidRedemption } from "~~/scripts/suites/midcode/actions.mjs"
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
  afterEach(() => {
    vi.restoreAllMocks()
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

  it("runs every selected suite while the freshly UI-created account still exists", async () => {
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
    for (const definition of Object.values(SUITE_RUNNERS)) {
      vi.spyOn(definition, "run").mockImplementation(async (options) => {
        expect(accountAlive).toBe(true)
        expect(options.accountId).toBe("new-ui-account")
        return { ok: true }
      })
    }
    try {
      const extensionPath = path.join(evidenceDir, "build")
      await fs.mkdir(extensionPath)
      await fs.writeFile(
        path.join(extensionPath, "manifest.json"),
        '{"version":"1.0.0"}',
      )
      const report = await main([
        "--suite=all",
        `--extension-path=${extensionPath}`,
      ])
      expect(report.scenarios).toHaveLength(4)
      expect(report.ok).toBe(true)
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
  })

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
    try {
      await expect(
        withMidcodeConsoleSessionAbsent(sitePage as any, async () => {
          expect(storage.has("token")).toBe(false)
          throw new Error("guide assertion failed")
        }),
      ).rejects.toThrow("guide assertion failed")
      expect(storage.get("token")).toBe("owned-session")
    } finally {
      vi.unstubAllGlobals()
    }
  })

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
        const suiteDir = (
          await fs.readdir(path.join(evidenceDir, runDir!))
        ).find((name) => name.startsWith("aah-cdp-suites-"))!
        const reportFile = path.join(
          evidenceDir,
          runDir!,
          suiteDir,
          "report.json",
        )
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
