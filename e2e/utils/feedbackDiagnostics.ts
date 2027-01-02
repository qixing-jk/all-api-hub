import { appendFile, mkdir } from "node:fs/promises"
import path from "node:path"
import type {
  BrowserContext,
  ConsoleMessage,
  TestInfo,
  Worker,
} from "@playwright/test"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { CHECKIN_FEEDBACK_TAB_HINT_PREFIX } from "~/services/core/storageKeys"
import { createBoundedTelemetryWriter } from "~~/scripts/ci-e2e-telemetry"

type ProbeOptions = {
  scope: "background" | "page"
  openAction: string
  hintAction: string
  dismissAction: string
  hintPrefix: string
}

/** Runs inside the page or worker. Emit only selected booleans, IDs and enums. */
export function installFeedbackProbe(options: ProbeOptions) {
  const scope = globalThis as any
  if (scope.__aahFeedbackProbeInstalled) return
  scope.__aahFeedbackProbeInstalled = true
  const emit = (
    stage: string,
    phase: string,
    fields: Record<string, unknown> = {},
  ) => {
    try {
      console.debug(
        "[aah-feedback-diagnostic]" +
          JSON.stringify({
            scope: options.scope,
            stage,
            phase,
            timestamp: Date.now(),
            ...fields,
          }),
      )
    } catch {
      /* Diagnostics cannot change the operation. */
    }
  }
  const errorKind = (error: unknown) => {
    const message = error instanceof Error ? error.message : ""
    if (/No tab with id/i.test(message)) return "tab_missing"
    if (/context invalidated/i.test(message)) return "context_invalidated"
    if (/receiving end does not exist|message port closed/i.test(message))
      return "receiver_unavailable"
    return "other"
  }
  const trackedTabs = new Set<number>()
  const resultFields = (result: any) => ({
    ...(typeof result?.id === "number" ? { tabId: result.id } : {}),
    ...(typeof result?.success === "boolean"
      ? { success: result.success }
      : {}),
    ...(typeof result?.presented === "boolean"
      ? { presented: result.presented }
      : {}),
  })
  const wrap = (
    owner: any,
    method: string,
    select: (args: any[]) => string | undefined,
    createdTab = false,
  ) => {
    if (typeof owner?.[method] !== "function") return
    const original = owner[method]
    owner[method] = function (this: unknown, ...args: any[]) {
      const stage = select(args)
      if (!stage) return original.apply(this, args)
      emit(stage, "begin", {
        ...(typeof args[0] === "number" ? { tabId: args[0] } : {}),
      })
      try {
        const result = original.apply(this, args)
        if (result && typeof result.then === "function") {
          void result.then(
            (value: any) => {
              if (createdTab && typeof value?.id === "number")
                trackedTabs.add(value.id)
              emit(stage, "resolved", resultFields(value))
            },
            (error: unknown) =>
              emit(stage, "rejected", { errorKind: errorKind(error) }),
          )
        } else emit(stage, "returned")
        return result
      } catch (error) {
        emit(stage, "threw", { errorKind: errorKind(error) })
        throw error
      }
    }
  }
  const actionStage = (message: any) => {
    if (message?.action === options.openAction) return "runtime_open"
    if (message?.action === options.hintAction) return "hint_delivery"
    if (message?.action === options.dismissAction) return "hint_dismiss"
    return undefined
  }
  for (const api of new Set([scope.browser, scope.chrome])) {
    if (!api) continue
    wrap(api.runtime, "sendMessage", (args) => actionStage(args[0]))
    if (options.scope !== "background") continue
    wrap(
      api.tabs,
      "create",
      (args) => (args[0]?.url === "about:blank" ? "tab_create" : undefined),
      true,
    )
    wrap(api.tabs, "update", (args) =>
      trackedTabs.has(args[0]) ? "tab_update" : undefined,
    )
    wrap(api.tabs, "sendMessage", (args) => actionStage(args[1]))
    wrap(api.storage?.session, "set", (args) =>
      args[0] &&
      Object.keys(args[0]).some((key) => key.startsWith(options.hintPrefix))
        ? "hint_store"
        : undefined,
    )
    wrap(api.alarms, "create", (args) =>
      typeof args[0] === "string" && args[0].startsWith(options.hintPrefix)
        ? "hint_alarm_create"
        : undefined,
    )
    api.runtime?.onMessage?.addListener((message: any, sender: any) => {
      const stage = actionStage(message)
      if (stage)
        emit(stage, "received", {
          ...(typeof sender?.tab?.id === "number"
            ? { tabId: sender.tab.id }
            : {}),
        })
      // Do not respond or claim the asynchronous response channel.
    })
    api.tabs?.onRemoved?.addListener((tabId: number) => {
      if (trackedTabs.delete(tabId)) emit("tab_removed", "received", { tabId })
    })
    api.tabs?.onUpdated?.addListener((tabId: number, change: any) => {
      if (trackedTabs.has(tabId))
        emit("tab_updated", "received", {
          tabId,
          urlChanged: typeof change.url === "string",
          ...(change.status === "loading" || change.status === "complete"
            ? { status: change.status }
            : {}),
        })
    })
  }
  emit("probe", "installed")
}

/** Candidate-only instrumentation for the reviewed Chrome 116 first failure. */
export async function startFeedbackDiagnostics(
  context: BrowserContext,
  testInfo: TestInfo,
): Promise<() => Promise<void>> {
  if (
    process.env.CI !== "true" ||
    !process.env.AAH_E2E_TELEMETRY_DIR ||
    process.env.AAH_E2E_TELEMETRY_CHROME !== "116" ||
    process.env.AAH_E2E_TELEMETRY_SHARD !== "1" ||
    process.env.AAH_E2E_REAL_SITE_CATEGORY ||
    process.env.AAH_E2E_USER_DATA_DIR ||
    path.basename(testInfo.file) !== "checkInFeedback.spec.ts" ||
    testInfo.project.name !== "chromium" ||
    testInfo.title !==
      "check-in feedback preserves account edits and exports clues at 1100px (zh-CN)"
  )
    return async () => {}
  const label =
    testInfo.retry === 0 ? "first-attempt" : "retry-" + testInfo.retry
  try {
    await mkdir(testInfo.outputDir, { recursive: true })
  } catch {
    console.warn("Feedback diagnostics output unavailable")
    return async () => {}
  }
  const eventPath = path.join(testInfo.outputDir, label + "-handoff.jsonl")
  const writer = createBoundedTelemetryWriter({
    append: (line) => appendFile(eventPath, line, "utf8"),
  })
  const record = (event: string, fields: Record<string, unknown> = {}) =>
    writer.enqueue(event, {
      retry: testInfo.retry,
      workerIndex: testInfo.workerIndex,
      ...fields,
    })
  const stages = new Set([
    "probe",
    "runtime_open",
    "hint_delivery",
    "hint_dismiss",
    "tab_create",
    "tab_update",
    "hint_store",
    "hint_alarm_create",
    "tab_removed",
    "tab_updated",
  ])
  const phases = new Set([
    "installed",
    "begin",
    "resolved",
    "rejected",
    "returned",
    "threw",
    "received",
  ])
  const collect = (message: ConsoleMessage, scope: ProbeOptions["scope"]) => {
    const prefix = "[aah-feedback-diagnostic]"
    const text = message.text()
    if (!text.startsWith(prefix)) return
    try {
      const value = JSON.parse(text.slice(prefix.length))
      if (!stages.has(value.stage) || !phases.has(value.phase)) return
      const fields: Record<string, unknown> = {
        scope,
        stage: value.stage,
        phase: value.phase,
      }
      for (const key of ["tabId", "timestamp"])
        if (Number.isSafeInteger(value[key])) fields[key] = value[key]
      for (const key of ["success", "presented", "urlChanged"])
        if (typeof value[key] === "boolean") fields[key] = value[key]
      if (
        [
          "tab_missing",
          "context_invalidated",
          "receiver_unavailable",
          "other",
        ].includes(value.errorKind)
      )
        fields.errorKind = value.errorKind
      if (["loading", "complete"].includes(value.status))
        fields.status = value.status
      record("runtime_handoff", fields)
    } catch {
      /* Ignore malformed console entries without retaining their text. */
    }
  }
  const options: ProbeOptions = {
    scope: "page",
    openAction: RuntimeActionIds.OpenCheckInFeedbackIssue,
    hintAction: RuntimeActionIds.ContentCheckInFeedbackHint,
    dismissAction: RuntimeActionIds.DismissCheckInFeedbackHint,
    hintPrefix: CHECKIN_FEEDBACK_TAB_HINT_PREFIX,
  }
  const dispose: (() => void)[] = []
  const observedWorkers = new Set<Worker>()
  const observeWorker = async (worker: Worker) => {
    if (observedWorkers.has(worker)) return
    observedWorkers.add(worker)
    const onConsole = (message: ConsoleMessage) =>
      collect(message, "background")
    const onClose = () => record("service_worker_closed")
    worker.on("console", onConsole)
    worker.on("close", onClose)
    dispose.push(() => {
      worker.off("console", onConsole)
      worker.off("close", onClose)
    })
    record("service_worker_attached")
    try {
      await worker.evaluate(installFeedbackProbe, {
        ...options,
        scope: "background" as const,
      })
    } catch {
      record("worker_probe_install_failed")
    }
  }
  const onWorker = (worker: Worker) => {
    void observeWorker(worker)
  }
  const onConsole = (message: ConsoleMessage) => {
    if (!message.worker()) collect(message, "page")
  }
  const onPage = () => record("page_created")
  context.on("console", onConsole)
  context.on("serviceworker", onWorker)
  context.on("page", onPage)
  dispose.push(() => {
    context.off("console", onConsole)
    context.off("serviceworker", onWorker)
    context.off("page", onPage)
  })
  let tracing = false
  record("diagnostic_start")
  try {
    // Automatic retry traces remain owned by Playwright and keep their usual path.
    if (testInfo.retry === 0) {
      await context.tracing.start({
        screenshots: true,
        snapshots: true,
        sources: true,
      })
      tracing = true
    }
  } catch {
    record("trace_start_failed")
  }
  try {
    await context.addInitScript(installFeedbackProbe, options)
    await Promise.all(
      context
        .pages()
        .map((page) => page.evaluate(installFeedbackProbe, options)),
    )
  } catch {
    record("page_probe_install_failed")
  }
  await Promise.all(context.serviceWorkers().map(observeWorker))
  let finished = false
  return async () => {
    if (finished) return
    finished = true
    if (tracing) {
      const tracePath = path.join(testInfo.outputDir, "first-attempt-trace.zip")
      const failed = testInfo.status !== testInfo.expectedStatus
      try {
        await context.tracing.stop({ path: failed ? tracePath : undefined })
        if (failed)
          await testInfo.attach("trace", {
            path: tracePath,
            contentType: "application/zip",
          })
      } catch {
        record("trace_stop_failed")
      }
    }
    for (const remove of dispose) remove()
    record("diagnostic_end", { status: testInfo.status })
    await writer.flush()
    try {
      await testInfo.attach(label + "-handoff", {
        path: eventPath,
        contentType: "application/x-ndjson",
      })
    } catch {
      console.warn("Feedback diagnostics attachment unavailable")
    }
  }
}
