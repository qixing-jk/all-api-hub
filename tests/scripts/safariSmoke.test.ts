import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import { afterEach, expect, it, vi } from "vitest"

import { runSafariSmoke } from "~~/e2e/safari/smoke"

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>()
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) }
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.mocked(execFileSync).mockReset()
})

function createTrialOutput() {
  const output = mkdtempSync(path.join(os.tmpdir(), "safari-smoke-"))
  const projectRoot = path.join(output, "project")
  mkdirSync(path.join(projectRoot, "Trial.xcodeproj"), { recursive: true })
  mkdirSync(path.join(output, "DerivedData/Build/Products/Release/Trial.app"), {
    recursive: true,
  })
  writeFileSync(
    path.join(output, "identity.json"),
    JSON.stringify({ projectRoot, appName: "Trial" }),
  )
  return output
}

const withUsableDriver =
  (command: (file: string, args: string[]) => string) =>
  (file: string, args: string[]) => {
    if (
      file.endsWith("accessibility") &&
      (args.length === 0 ||
        (args.length === 1 && ["activate", "open-settings"].includes(args[0]!)))
    )
      throw Object.assign(new Error("Missing driver mode"), {
        status: 2,
        stderr: "usage: accessibility <mode> [args...]\n",
      })
    return command(file, args)
  }

it.each(
  [[], ["activate"], ["open-settings"]].flatMap((args) =>
    [0, 132, 2].map((status) => ({ args, status })),
  ),
)(
  "rejects a driver that does not provide usage for missing arguments (%j)",
  async ({ args: invalidArgs, status }) => {
    const output = mkdtempSync(path.join(os.tmpdir(), "safari-smoke-"))
    const validDriver = withUsableDriver(() => "true")
    await expect(
      runSafariSmoke({
        platform: "darwin",
        output,
        command: (file, args) => {
          if (
            file.endsWith("accessibility") &&
            JSON.stringify(args) === JSON.stringify(invalidArgs)
          ) {
            if (status === 0) return ""
            throw Object.assign(new Error("Invalid driver invocation"), {
              status,
              stderr: "Unexpected driver failure",
            })
          }
          return validDriver(file, args)
        },
      }),
    ).rejects.toThrow(
      "Accessibility driver must provide usage for missing arguments",
    )
  },
)

it("records unavailable Safari as a failed check without running platform commands", async () => {
  const output = mkdtempSync(path.join(os.tmpdir(), "safari-smoke-"))
  let calls = 0
  await expect(
    runSafariSmoke({
      platform: "win32",
      output,
      command: () => {
        calls++
        return ""
      },
    }),
  ).rejects.toThrow("macOS")
  expect(calls).toBe(0)
  expect(
    JSON.parse(readFileSync(path.join(output, "report.json"), "utf8")),
  ).toMatchObject({
    status: "failed",
    checks: [{ name: "macOS runtime", status: "failed" }],
  })
})

it("rejects an untrusted native driver even when System Events reports UI automation enabled", async () => {
  const output = mkdtempSync(path.join(os.tmpdir(), "safari-smoke-"))
  const calls: string[] = []
  await expect(
    runSafariSmoke({
      platform: "darwin",
      output,
      command: withUsableDriver((file, args) => {
        calls.push(file)
        if (file.endsWith("accessibility") && args[0] === "trusted")
          return "false"
        return "true"
      }),
    }),
  ).rejects.toThrow("Accessibility access unavailable for the native driver")
  expect(calls).not.toContain(process.execPath)
  expect(
    JSON.parse(readFileSync(path.join(output, "report.json"), "utf8")),
  ).toMatchObject({
    status: "failed",
    checks: expect.arrayContaining([
      {
        name: "Safari UI automation access",
        status: "failed",
        error: expect.any(String),
      },
    ]),
  })
})

const readySafariScenario = {
  popupAvailable: true,
  navigationAvailable: true,
  optionsRendered: true,
  shutdownAvailable: true,
  activationPendingChecks: 0,
  uiSetupPending: false,
  fixtureReady: true,
  reportBeingWritten: false,
}

it.each(
  [
    readySafariScenario,
    {
      ...readySafariScenario,
      screenshotFailures: { "extension-settings.png": 1 },
    },
    ...["safari-settings.png", "popup.png", "options.png"].map((filename) => ({
      ...readySafariScenario,
      screenshotFailures: { [filename]: 2 },
    })),
    {
      ...readySafariScenario,
      screenshotFailures: { "extension-settings.png": 3 },
    },
    {
      ...readySafariScenario,
      screenshotFailures: { "extension-settings.png": 1 },
      screenshotError: "permission denied",
    },
    {
      popupAvailable: false,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
    },
    {
      popupAvailable: true,
      navigationAvailable: false,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: false,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: false,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 2,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: true,
      fixtureReady: true,
      reportBeingWritten: false,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: false,
      reportBeingWritten: false,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: true,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
      emptyFrontWindow: true,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
      stalledStatus: true,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
      stalledControl: true,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
      fixtureReplyMissing: true,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
      systemEventsUiDenied: true,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
      staleNativeEvidence: true,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
      invalidNativeEvidence: true,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
      staleNativePayload: true,
    },
    {
      popupAvailable: true,
      navigationAvailable: true,
      optionsRendered: true,
      shutdownAvailable: true,
      activationPendingChecks: 0,
      uiSetupPending: false,
      fixtureReady: true,
      reportBeingWritten: false,
      staleNativeCompletion: true,
    },
  ].map((scenario) => ({
    emptyFrontWindow: false,
    stalledStatus: false,
    stalledControl: false,
    fixtureReplyMissing: false,
    systemEventsUiDenied: false,
    staleNativeEvidence: false,
    invalidNativeEvidence: false,
    staleNativePayload: false,
    staleNativeCompletion: false,
    screenshotError: "could not create image from display",
    ...scenario,
    screenshotFailures: ("screenshotFailures" in scenario
      ? scenario.screenshotFailures
      : {}) as Record<string, number>,
  })),
)(
  "accepts latest native evidence and requires the Popup flow (%j)",
  async ({
    popupAvailable,
    navigationAvailable,
    optionsRendered,
    shutdownAvailable,
    activationPendingChecks,
    uiSetupPending,
    fixtureReady,
    reportBeingWritten,
    emptyFrontWindow,
    stalledStatus,
    stalledControl,
    fixtureReplyMissing,
    systemEventsUiDenied,
    staleNativeEvidence,
    invalidNativeEvidence,
    staleNativePayload,
    staleNativeCompletion,
    screenshotFailures,
    screenshotError,
  }) => {
    const captureFailed =
      Object.values(screenshotFailures).some((failures) => failures >= 3) ||
      screenshotError !== "could not create image from display"
    if (
      !optionsRendered ||
      activationPendingChecks ||
      uiSetupPending ||
      !fixtureReady ||
      stalledStatus ||
      stalledControl ||
      fixtureReplyMissing ||
      staleNativeEvidence ||
      staleNativeCompletion ||
      Object.keys(screenshotFailures).length
    )
      vi.useFakeTimers()
    let activationChecks = 0
    let settingsOpen = false
    let optionsVisited = false
    let welcomePrompt = uiSetupPending
    const controlRequests: { method: string | undefined; body: unknown }[] = []
    const captureAttempts: Record<string, number> = {}
    const output = createTrialOutput()
    const nativeEvidence = JSON.parse(
      gunzipSync(
        readFileSync(
          "tests/fixtures/safariNativeCookie/observations-2026-10-10.json.gz",
        ),
      ).toString("utf8"),
    )
    if (invalidNativeEvidence)
      nativeEvidence.events.findLast(
        (event: { stage: string }) => event.stage === "trial-concurrency",
      ).accountCorrect = false
    const beforeRunStartedAt = Date.now()
    let nativeEvidenceDated = false
    writeFileSync(
      path.join(output, "observations.json"),
      reportBeingWritten ? "" : JSON.stringify(nativeEvidence),
    )
    const result = runSafariSmoke({
      platform: "darwin",
      output,
      command: withUsableDriver((file, args) => {
        if (file === "screencapture") {
          const filename = path.basename(args.at(-1)!)
          captureAttempts[filename] = (captureAttempts[filename] ?? 0) + 1
          if (captureAttempts[filename]! <= (screenshotFailures[filename] ?? 0))
            throw new Error(screenshotError)
        }
        if (
          systemEventsUiDenied &&
          file === "osascript" &&
          args.join(" ").includes('application "System Events"') &&
          /set frontmost|click menu item/u.test(args.join(" "))
        )
          throw new Error("osascript is not allowed assistive access. (-25211)")
        if (file.endsWith("accessibility") && args[0] === "open-settings")
          settingsOpen = true
        if (file === "curl" && args.at(-1)?.endsWith("/status")) {
          expect(controlRequests[0]?.body).toEqual({ command: "run" })
          if (!nativeEvidenceDated) {
            const currentTime = Date.now()
            const recordedAt =
              staleNativeEvidence || staleNativePayload || staleNativeCompletion
                ? beforeRunStartedAt - 1
                : currentTime
            for (const event of nativeEvidence.events)
              event.recordedAt = recordedAt
            if (staleNativePayload || staleNativeCompletion)
              nativeEvidence.events.findLast(
                (event: { stage: string }) => event.stage === "trial-start",
              ).recordedAt = currentTime
            if (staleNativePayload)
              nativeEvidence.events.findLast(
                (event: { stage: string }) => event.stage === "trial-complete",
              ).recordedAt = currentTime
            nativeEvidenceDated = true
          }
          if (stalledStatus) {
            const timeoutIndex = args.indexOf("--max-time")
            const seconds =
              timeoutIndex >= 0 ? Number(args[timeoutIndex + 1]) : 600
            vi.setSystemTime(Date.now() + seconds * 1000)
            if (timeoutIndex >= 0 && seconds > 0 && seconds <= 10)
              throw new Error("Fixture status request timed out")
          }
          return JSON.stringify(nativeEvidence)
        }
        if (file === "curl" && args.at(-1)?.endsWith("/control")) {
          const method = args[args.indexOf("-X") + 1]
          const body = JSON.parse(args[args.indexOf("-d") + 1]!)
          if (body.command === "run") expect(settingsOpen).toBe(false)
          controlRequests.push({ method, body })
          if (stalledControl) {
            const timeoutIndex = args.indexOf("--max-time")
            const seconds =
              timeoutIndex >= 0 ? Number(args[timeoutIndex + 1]) : 600
            vi.setSystemTime(Date.now() + seconds * 1000)
            if (timeoutIndex >= 0 && seconds > 0 && seconds <= 10)
              throw new Error("Fixture control request timed out")
          }
          if (
            method === "POST" &&
            body.command === "ci-ui-fixture" &&
            !fixtureReplyMissing
          )
            nativeEvidence.events.push({
              stage: "ci-ui-fixture",
              nativeContext: true,
              cacheFresh: fixtureReady,
              items: 0,
              recordedAt: Date.now(),
            })
          return "ok"
        }
        if (
          emptyFrontWindow &&
          file === "osascript" &&
          args.join(" ").includes("front window")
        )
          throw new Error("Safari has no front window")
        if (file === "osascript" && args.join(" ").includes("to get version"))
          return "26.0"
        if (file === "osascript" && args.join(" ").includes("Settings…"))
          settingsOpen = true
        if (args[0] === "close-window" && args[2] === "Extensions")
          settingsOpen = false
        if (args[0] === "press" && args[2] === "Not now") welcomePrompt = false
        if (file === process.execPath)
          return `Prepared independent trial: ${output}`
        if (file === "xcodebuild" && args.includes("-list"))
          return JSON.stringify({ project: { schemes: ["Trial"] } })
        if (
          file === "osascript" &&
          args.join(" ").includes("to quit") &&
          !shutdownAvailable
        )
          throw new Error("Safari did not quit")
        if (args[0] === "enable" && args[2] === "Trial")
          throw new Error("Installed extension checkbox has no accessible name")
        if (
          args[0] === "extension-enabled" &&
          activationChecks++ < activationPendingChecks
        )
          throw new Error("Registered trial has not loaded yet")
        if (args[0] === "press" && args[3] === "toolbar") {
          if (args[2] === "Extensions") {
            if (!settingsOpen)
              throw new Error("Safari settings toolbar is unavailable")
            return "true"
          }
          if (settingsOpen) throw new Error("Safari settings hides the toolbar")
          if (args[2] !== "All API Hub")
            throw new Error("Toolbar uses the action title, not the trial name")
          if (!popupAvailable) throw new Error("Popup unavailable")
        }
        if (
          args.includes("press") &&
          args.includes("Account Management") &&
          !navigationAvailable
        )
          throw new Error("Options navigation unavailable")
        if (file === "osascript" && args.join(" ").includes("get URL")) {
          const script = args.join(" ")
          if (
            !script.includes(
              "set current tab of browserWindow to browserTab",
            ) ||
            !script.includes("set index of browserWindow to 1")
          )
            throw new Error("Options URL lookup does not foreground its tab")
          if (args.join(" ").includes("/options.html")) optionsVisited = true
          return "safari-web-extension://test/options.html#account"
        }
        if (args[0] === "dialogs" && optionsVisited && welcomePrompt)
          return JSON.stringify([
            {
              app: "Safari",
              text: "Welcome to All API Hub",
              buttons: ["Not now"],
            },
          ])
        if (args.includes("dialogs") || args.includes("popover"))
          return JSON.stringify([
            {
              app: "Safari",
              text: "All API Hub\nNo accounts yet",
              buttons: [
                "Account Management",
                "Settings",
                ...(optionsRendered ? ["Add Account"] : []),
              ],
            },
          ])
        return "true"
      }),
    })
    if (captureFailed)
      await Promise.all([
        expect(result).rejects.toThrow(screenshotError),
        vi.runAllTimersAsync(),
      ])
    else if (!shutdownAvailable)
      await expect(result).rejects.toThrow("Safari did not quit")
    else if (stalledStatus)
      await expect(result).rejects.toThrow("Fixture status request timed out")
    else if (stalledControl)
      await expect(result).rejects.toThrow("Fixture control request timed out")
    else if (staleNativeEvidence || staleNativeCompletion)
      await Promise.all([
        expect(result).rejects.toThrow("Native Cookie trial incomplete"),
        vi.runAllTimersAsync(),
      ])
    else if (invalidNativeEvidence)
      await expect(result).rejects.toThrow(
        "Failed native observation: trial-concurrency.accountCorrect",
      )
    else if (staleNativePayload)
      await expect(result).rejects.toThrow(
        "Missing or duplicate stage: trial-capabilities",
      )
    else if (!fixtureReady || fixtureReplyMissing)
      await Promise.all([
        expect(result).rejects.toThrow("CI UI fixture"),
        vi.runAllTimersAsync(),
      ])
    else if (!popupAvailable)
      await expect(result).rejects.toThrow("Popup unavailable")
    else if (!navigationAvailable)
      await expect(result).rejects.toThrow("Options navigation unavailable")
    else if (!optionsRendered)
      await Promise.all([
        expect(result).rejects.toThrow(
          "Options account manager did not render",
        ),
        vi.runAllTimersAsync(),
      ])
    else if (
      activationPendingChecks ||
      uiSetupPending ||
      Object.keys(screenshotFailures).length
    )
      await Promise.all([
        result.then((report) => expect(report.status).toBe("passed")),
        vi.runAllTimersAsync(),
      ])
    else expect((await result).status).toBe("passed")
    for (const [filename, failures] of Object.entries(screenshotFailures)) {
      expect(captureAttempts[filename]).toBe(
        screenshotError === "could not create image from display"
          ? failures >= 3
            ? 3
            : failures + (filename === "options.png" ? 2 : 1)
          : 1,
      )
      expect(
        readFileSync(path.join(output, `${filename}.log`), "utf8"),
      ).toContain(screenshotError)
    }
    if (captureFailed) {
      expect(
        JSON.parse(readFileSync(path.join(output, "report.json"), "utf8")),
      ).toMatchObject({
        status: "failed",
        checks: expect.arrayContaining([
          {
            name: "Trial extension activation",
            status: "failed",
            error: screenshotError,
          },
        ]),
      })
    }
    const nativeFailed =
      stalledControl ||
      stalledStatus ||
      staleNativeEvidence ||
      invalidNativeEvidence ||
      staleNativePayload ||
      staleNativeCompletion
    if (captureFailed || !shutdownAvailable) {
      expect(controlRequests).toEqual([])
    } else if (nativeFailed) {
      expect(controlRequests).toEqual([
        { method: "POST", body: { command: "run" } },
      ])
    } else {
      expect(controlRequests).toEqual([
        { method: "POST", body: { command: "run" } },
        { method: "POST", body: { command: "ci-ui-fixture" } },
      ])
    }
    if (emptyFrontWindow)
      expect(
        readFileSync(path.join(output, "safari-version.txt"), "utf8"),
      ).toBe("26.0")
  },
)

it("preserves the failed prerequisite when diagnostic screen capture also exhausts its retries", async () => {
  vi.useFakeTimers()
  const output = mkdtempSync(path.join(os.tmpdir(), "safari-smoke-"))
  let captureAttempts = 0
  const result = runSafariSmoke({
    platform: "darwin",
    output,
    command: withUsableDriver((file, args) => {
      if (file.endsWith("accessibility") && args[0] === "trusted")
        return "false"
      if (file === "screencapture") {
        captureAttempts++
        throw new Error("could not create image from display")
      }
      return "[]"
    }),
  })
  await Promise.all([
    expect(result).rejects.toThrow("Accessibility access unavailable"),
    vi.runAllTimersAsync(),
  ])
  expect(captureAttempts).toBe(3)
  expect(
    JSON.parse(readFileSync(path.join(output, "report.json"), "utf8")),
  ).toMatchObject({
    status: "failed",
    checks: expect.arrayContaining([
      {
        name: "Safari UI automation access",
        status: "failed",
        error: "Accessibility access unavailable for the native driver",
      },
    ]),
  })
  expect(readFileSync(path.join(output, "failure.png.log"), "utf8")).toContain(
    "Attempt 3: could not create image from display",
  )
})

it("reactivates Safari after the native host takes foreground before opening settings", async () => {
  const output = createTrialOutput()
  let safariIsForeground = false
  await expect(
    runSafariSmoke({
      platform: "darwin",
      output,
      command: withUsableDriver((file, args) => {
        if (file === process.execPath)
          return `Prepared independent trial: ${output}`
        if (file === "xcodebuild" && args.includes("-list"))
          return JSON.stringify({ project: { schemes: ["Trial"] } })
        if (file === "open") safariIsForeground = args.join(" ") === "-a Safari"
        if (file.endsWith("accessibility") && args[0] === "open-settings") {
          if (!safariIsForeground)
            throw new Error("Safari activation unavailable")
          throw new Error("Reached Safari settings")
        }
        return "true"
      }),
    }),
  ).rejects.toThrow("Reached Safari settings")
})

it("requires registration of the built native extension before activation", async () => {
  const output = createTrialOutput()
  mkdirSync(
    path.join(
      output,
      "DerivedData/Build/Products/Release/Trial.app/Contents/PlugIns/Trial Extension.appex",
    ),
    { recursive: true },
  )
  writeFileSync(
    path.join(output, "observations.json"),
    gunzipSync(
      readFileSync(
        "tests/fixtures/safariNativeCookie/observations-2026-10-10.json.gz",
      ),
    ),
  )
  await expect(
    runSafariSmoke({
      platform: "darwin",
      output,
      command: withUsableDriver((file, args) => {
        if (file === process.execPath)
          return `Prepared independent trial: ${output}`
        if (file === "xcodebuild" && args.includes("-list"))
          return JSON.stringify({ project: { schemes: ["Trial"] } })
        if (file === "pluginkit" && args.includes("-a")) {
          expect(args.at(-1)).toBe(
            path.join(
              output,
              "DerivedData/Build/Products/Release/Trial.app/Contents/PlugIns/Trial Extension.appex",
            ),
          )
          throw new Error("Native registration failed")
        }
        return "true"
      }),
    }),
  ).rejects.toThrow("Native registration failed")
})

it("reaches native compilation when the converter nests its project inside the app folder", async () => {
  const output = mkdtempSync(path.join(os.tmpdir(), "safari-smoke-"))
  const projectRoot = path.join(output, "project")
  mkdirSync(path.join(projectRoot, "Trial App", "Trial App.xcodeproj"), {
    recursive: true,
  })
  writeFileSync(
    path.join(output, "identity.json"),
    JSON.stringify({ projectRoot, appName: "Trial App" }),
  )
  await expect(
    runSafariSmoke({
      platform: "darwin",
      output,
      command: withUsableDriver((file, args) => {
        if (file === process.execPath)
          return `Prepared independent trial: ${output}`
        if (file === "xcodebuild" && args.includes("-list"))
          return JSON.stringify({ project: { schemes: ["Trial App"] } })
        if (file === "xcodebuild") throw new Error("compile fixture failed")
        return "true"
      }),
    }),
  ).rejects.toThrow("compile fixture failed")
})

it("rejects denied accessibility access instead of accepting a launched Safari", async () => {
  const output = mkdtempSync(path.join(os.tmpdir(), "safari-smoke-"))
  await expect(
    runSafariSmoke({
      platform: "darwin",
      output,
      command: withUsableDriver(() => "false, Safari"),
    }),
  ).rejects.toThrow("Accessibility")
  expect(
    JSON.parse(readFileSync(path.join(output, "report.json"), "utf8")),
  ).toMatchObject({ status: "failed" })
})

it("fails when Safari developer settings cannot be enabled instead of passing a General page", async () => {
  const output = createTrialOutput()
  await expect(
    runSafariSmoke({
      platform: "darwin",
      output,
      command: withUsableDriver((file, args) => {
        if (file === process.execPath)
          return `Prepared independent trial: ${output}`
        if (file === "xcodebuild" && args.includes("-list"))
          return JSON.stringify({ project: { schemes: ["Trial"] } })
        if (args.includes("enable"))
          throw new Error("Developer control unavailable")
        return "true"
      }),
    }),
  ).rejects.toThrow("Developer control unavailable")
})

const developerPane = {
  app: "Safari",
  text: "Developer\nAllow unsigned extensions",
  roles: ["AXToolbar", "AXCheckBox"],
  buttons: ["Extensions"],
}
const passwordSheet = {
  ...developerPane,
  roles: [...developerPane.roles, "AXSheet"],
  text:
    developerPane.text +
    '\nSafari is trying to allow unsigned extensions. Enter the password for the user "runner" to allow this.',
  buttons: ["Extensions", "Cancel", "OK"],
}

it.each([
  { blocked: "enable", snapshots: [[passwordSheet], [developerPane]] },
  { blocked: "toolbar", snapshots: [[passwordSheet], [developerPane]] },
  { blocked: "toolbar", snapshots: [[], [passwordSheet], [developerPane]] },
  {
    blocked: "enable",
    snapshots: [[passwordSheet], [passwordSheet], [], [developerPane]],
  },
])(
  "authenticates once and waits for the unsigned-extension prompt blocking $blocked (case $#)",
  async ({ blocked, snapshots }) => {
    vi.useFakeTimers()
    const output = createTrialOutput()
    vi.stubEnv("AAH_SAFARI_CI_PASSWORD", "synthetic-ci-password")
    const events: string[] = []
    const pending = [...snapshots]
    let unsignedAttempts = 0
    vi.mocked(execFileSync).mockImplementationOnce(() => {
      events.push("authenticate")
      return Buffer.alloc(0)
    })
    const result = runSafariSmoke({
      platform: "darwin",
      output,
      command: withUsableDriver((file, args) => {
        if (file === process.execPath)
          return `Prepared independent trial: ${output}`
        if (file === "xcodebuild" && args.includes("-list"))
          return JSON.stringify({ project: { schemes: ["Trial"] } })
        if (
          args[0] === "enable" &&
          args[2] === "Show features for web developers"
        )
          events.push("web-developer")
        if (args[0] === "enable" && args[2] === "Allow unsigned extensions") {
          events.push(`unsigned:${++unsignedAttempts}`)
          if (unsignedAttempts === 1 && blocked === "enable")
            throw new Error("Safari password required")
          if (unsignedAttempts > 1 && pending.length)
            throw new Error("Re-enabled while authorization was pending")
        }
        if (
          args[0] === "dialogs" &&
          args[1] === "Safari" &&
          unsignedAttempts === 1
        ) {
          return JSON.stringify(pending.shift() ?? [])
        }
        if (args[0] === "press" && args[2] === "Extensions") {
          // Safari can report AXValue=1 while the authorization sheet blocks navigation.
          if (unsignedAttempts === 1)
            throw new Error("Extensions toolbar disabled")
          events.push("extensions")
          throw new Error("Reached Extensions after unsigned authorization")
        }
        return "true"
      }),
    })
    await Promise.all([
      expect(result).rejects.toThrow(
        "Reached Extensions after unsigned authorization",
      ),
      vi.runAllTimersAsync(),
    ])
    expect(events).toEqual([
      "web-developer",
      "unsigned:1",
      "authenticate",
      "unsigned:2",
      "extensions",
    ])
    expect(execFileSync).toHaveBeenCalledExactlyOnceWith(
      path.join(output, "accessibility"),
      ["authenticate", "Safari"],
      { input: "synthetic-ci-password\n", timeout: 10000 },
    )
  },
)

it.each([
  {
    dialog: developerPane,
    submissions: 0,
    error: "Extensions toolbar disabled",
  },
  {
    dialog: passwordSheet,
    submissions: 1,
    error: "authorization did not settle",
  },
])(
  "stops after $submissions submissions if Safari stays blocked",
  async ({ dialog, submissions, error }) => {
    vi.useFakeTimers()
    vi.stubEnv("AAH_SAFARI_CI_PASSWORD", "synthetic-ci-password")
    vi.mocked(execFileSync).mockReturnValue(Buffer.alloc(0))
    const output = createTrialOutput()
    const result = runSafariSmoke({
      platform: "darwin",
      output,
      command: withUsableDriver((file, args) => {
        if (file === process.execPath)
          return `Prepared independent trial: ${output}`
        if (file === "xcodebuild" && args.includes("-list"))
          return JSON.stringify({ project: { schemes: ["Trial"] } })
        if (args[0] === "dialogs") return JSON.stringify([dialog])
        if (args[0] === "press" && args[2] === "Extensions")
          throw new Error("Extensions toolbar disabled")
        return "true"
      }),
    })
    await Promise.all([
      expect(result).rejects.toThrow(error),
      vi.runAllTimersAsync(),
    ])
    expect(execFileSync).toHaveBeenCalledTimes(submissions)
  },
)

it("requires activation of the compiled trial extension", async () => {
  vi.useFakeTimers()
  const extensionNavigationCalls: string[][] = []
  const output = createTrialOutput()
  const result = runSafariSmoke({
    platform: "darwin",
    output,
    command: withUsableDriver((file, args) => {
      if (
        file.endsWith("accessibility") &&
        args[0] === "press" &&
        args[2] === "Extensions"
      )
        extensionNavigationCalls.push(args)
      if (file === process.execPath)
        return `Prepared independent trial: ${output}`
      if (file === "xcodebuild" && args.includes("-list"))
        return JSON.stringify({ project: { schemes: ["Trial"] } })
      if (args.includes("extension-enabled") && args.includes("Trial"))
        throw new Error("Trial extension unavailable")
      return "true"
    }),
  })
  await Promise.all([
    expect(result).rejects.toThrow("Trial extension unavailable"),
    vi.runAllTimersAsync(),
  ])
  expect(extensionNavigationCalls).toEqual([
    ["press", "Safari", "Extensions", "toolbar"],
    ["press", "Safari", "Extensions", "toolbar"],
  ])
})
