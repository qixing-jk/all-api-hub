import { execFile } from "node:child_process"
import crypto from "node:crypto"
import { appendFile, mkdir } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)
type TelemetryFields = Record<string, unknown>
type ProcessEntry = {
  pid: number
  ppid: number
  state: string
  elapsed: string
  cpuPercent: number
  rssKb: number
  processName: string
}
export type ProcessSnapshot = {
  available: boolean
  selfPid: number
  totalChildren: number
  truncated: boolean
  processes: ProcessEntry[]
}

const telemetryRoot =
  process.env.CI === "true" && process.env.AAH_E2E_TELEMETRY_DIR
    ? path.resolve(process.cwd(), process.env.AAH_E2E_TELEMETRY_DIR)
    : null
const workerPath = (workerIndex?: number) => {
  if (!telemetryRoot) return null
  return path.join(
    telemetryRoot,
    workerIndex === undefined ? "runner.jsonl" : `worker-${workerIndex}.jsonl`,
  )
}
type TelemetryWriterEntry = {
  event: string
  line: string
  bytes: number
}
type TelemetrySummaryState = { event: string; fields: TelemetryFields }
export type TelemetryWriterStats = {
  queuedRecords: number
  queuedBytes: number
  retainedRecords: number
  retainedBytes: number
  maxRecords: number
  maxBytes: number
  droppedRecords: number
  droppedBytes: number
  coalescedCritical: number
  failedWrites: number
  summaryPending: boolean
  summaryRetryDeferred: boolean
  pendingFlushWaiters: number
  flushTimedOut: boolean
}
type BoundedTelemetryWriterOptions = {
  maxRecords?: number
  maxBytes?: number
  append: (line: string) => Promise<void>
}
const criticalTelemetryEvents = new Set([
  "runner_error",
  "runner_signal",
  "run_end",
  "runner_session_end",
  "worker_session_end",
  "browser_launch_failure",
  "browser_readiness_failure",
  "context_close_threw",
])
const summaryKeys = [
  "testId",
  "retry",
  "workerIndex",
  "phase",
  "lastActiveAt",
  "lastActivePhase",
  "attempt",
  "status",
  "reason",
  "source",
  "signal",
] as const
const boundedSummaryFields = (fields: TelemetryFields) => {
  const result: TelemetryFields = {}
  for (const key of summaryKeys) {
    const value = fields[key]
    if (typeof value === "string") result[key] = value.slice(0, 32)
    else if (typeof value === "number" && Number.isFinite(value))
      result[key] = value
    else if (typeof value === "boolean") result[key] = value
  }
  return result
}
export const createBoundedTelemetryWriter = ({
  append,
  maxRecords = 64,
  maxBytes = 64 * 1024,
}: BoundedTelemetryWriterOptions) => {
  const recordLimit = Math.max(2, Math.floor(maxRecords))
  const byteLimit = Math.max(8192, Math.floor(maxBytes))
  const summaryReserveBytes = Math.min(4096, Math.floor(byteLimit / 2))
  const ordinaryRecordLimit = recordLimit - 1
  const ordinaryByteLimit = byteLimit - summaryReserveBytes
  const maxPendingFlushWaiters = 8
  const queue: TelemetryWriterEntry[] = []
  let ordinaryRecords = 0
  let ordinaryBytes = 0
  let inFlight = false
  let inFlightSummaryBytes = 0
  let droppedRecords = 0
  let droppedBytes = 0
  let coalescedCritical = 0
  let failedWrites = 0
  let summaryPending = false
  let summaryWriting = false
  let summaryRetryDeferred = false
  let summaryRequired = false
  let summaryVersion = 0
  let writtenSummaryVersion = 0
  let inFlightSummaryVersion = 0
  let lastActive: TelemetryFields = {}
  let lastFailure: TelemetrySummaryState | undefined
  let lastSignal: TelemetrySummaryState | undefined
  let lastTerminal: TelemetrySummaryState | undefined
  const idleWaiters = new Set<() => void>()
  const lineFor = (event: string, fields: TelemetryFields) =>
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      monotonicMs: Math.round(performance.now()),
      pid: process.pid,
      event,
      ...fields,
    })}\n`
  const isIdle = () =>
    !inFlight &&
    queue.length === 0 &&
    (!summaryPending || summaryRetryDeferred) &&
    !summaryWriting
  const resolveIdleWaiters = () => {
    if (isIdle()) {
      for (const resolve of idleWaiters) resolve()
      idleWaiters.clear()
    }
  }
  const recordDrop = (entry: TelemetryWriterEntry, critical: boolean) => {
    droppedRecords += 1
    droppedBytes += entry.bytes
    if (critical) coalescedCritical += 1
    summaryRequired = true
    summaryPending = true
  }
  const discardQueuedEventsForSummary = () => {
    while (queue.length > 0) {
      const entry = queue.shift()!
      ordinaryRecords -= 1
      ordinaryBytes -= entry.bytes
      recordDrop(entry, criticalTelemetryEvents.has(entry.event))
    }
  }
  const updateSummary = (event: string, fields: TelemetryFields) => {
    summaryVersion += 1
    lastActive = { ...lastActive, ...boundedSummaryFields(fields) }
    if (
      event === "runner_error" ||
      event === "context_close_threw" ||
      event.endsWith("failure")
    )
      lastFailure = {
        event,
        fields: boundedSummaryFields(fields),
      }
    if (event === "runner_signal")
      lastSignal = {
        event,
        fields: boundedSummaryFields(fields),
      }
    if (
      event === "run_end" ||
      event === "runner_session_end" ||
      event === "worker_session_end"
    )
      lastTerminal = {
        event,
        fields: boundedSummaryFields(fields),
      }
    if (
      summaryRequired &&
      (criticalTelemetryEvents.has(event) || summaryPending || summaryWriting)
    )
      summaryPending = true
  }
  const summaryEntry = (): TelemetryWriterEntry => {
    const fields = {
      ...lastActive,
      overflow: droppedRecords > 0,
      droppedRecords,
      droppedBytes,
      coalescedCritical,
      failedWrites,
      lastFailureEvent: lastFailure?.event,
      lastFailureFields: lastFailure?.fields,
      lastSignal: lastSignal
        ? { event: lastSignal.event, fields: lastSignal.fields }
        : undefined,
      lastTerminalEvent: lastTerminal?.event,
      lastTerminalFields: lastTerminal?.fields,
      reason: lastTerminal?.fields.reason,
    }
    const line = lineFor("telemetry_overflow_summary", fields)
    return {
      event: "telemetry_overflow_summary",
      line,
      bytes: Buffer.byteLength(line),
    }
  }
  const stats = (flushTimedOut = false): TelemetryWriterStats => ({
    queuedRecords: ordinaryRecords + (summaryPending || summaryWriting ? 1 : 0),
    queuedBytes: ordinaryBytes + inFlightSummaryBytes,
    retainedRecords: ordinaryRecords + 1,
    retainedBytes: ordinaryBytes + summaryReserveBytes,
    maxRecords: recordLimit,
    maxBytes: byteLimit,
    droppedRecords,
    droppedBytes,
    coalescedCritical,
    failedWrites,
    summaryPending,
    summaryRetryDeferred,
    pendingFlushWaiters: idleWaiters.size,
    flushTimedOut,
  })
  const pump = () => {
    if (inFlight) return
    const entry = queue.shift()
    if (entry) {
      inFlight = true
      void Promise.resolve()
        .then(() => append(entry.line))
        .catch(() => {
          failedWrites += 1
          recordDrop(entry, criticalTelemetryEvents.has(entry.event))
        })
        .finally(() => {
          ordinaryRecords -= 1
          ordinaryBytes -= entry.bytes
          inFlight = false
          pump()
        })
      return
    }
    if (summaryPending && !summaryRetryDeferred) {
      const summary = summaryEntry()
      summaryPending = false
      summaryWriting = true
      inFlight = true
      inFlightSummaryBytes = summary.bytes
      inFlightSummaryVersion = summaryVersion
      void Promise.resolve()
        .then(() => append(summary.line))
        .then(() => {
          writtenSummaryVersion = inFlightSummaryVersion
          summaryRetryDeferred = false
        })
        .catch(() => {
          failedWrites += 1
          summaryPending = true
          summaryRetryDeferred = true
        })
        .finally(() => {
          summaryWriting = false
          inFlight = false
          inFlightSummaryBytes = 0
          if (!summaryRetryDeferred && summaryVersion > writtenSummaryVersion)
            summaryPending = true
          pump()
        })
      return
    }
    resolveIdleWaiters()
  }
  const enqueue = (event: string, fields: TelemetryFields = {}) => {
    const line = lineFor(event, fields)
    const entry = { event, line, bytes: Buffer.byteLength(line) }
    updateSummary(event, fields)
    const isCritical = criticalTelemetryEvents.has(event)
    if (
      entry.bytes > ordinaryByteLimit ||
      ordinaryRecords >= ordinaryRecordLimit ||
      ordinaryBytes + entry.bytes > ordinaryByteLimit
    ) {
      recordDrop(entry, isCritical)
    } else {
      queue.push(entry)
      ordinaryRecords += 1
      ordinaryBytes += entry.bytes
    }
    pump()
  }
  const flush = (timeoutMs = 500) => {
    if (
      summaryRequired &&
      !summaryWriting &&
      summaryVersion > writtenSummaryVersion
    )
      summaryPending = true
    if (summaryRequired && summaryPending) {
      summaryRetryDeferred = false
      discardQueuedEventsForSummary()
    }
    pump()
    if (idleWaiters.size >= maxPendingFlushWaiters)
      return Promise.resolve(stats(true))
    return new Promise<TelemetryWriterStats>((resolve) => {
      if (isIdle()) {
        resolve(stats())
        return
      }
      let complete = false
      const timer: { handle?: ReturnType<typeof setTimeout> } = {}
      const finish = (flushTimedOut: boolean) => {
        if (complete) return
        complete = true
        if (timer.handle) clearTimeout(timer.handle)
        idleWaiters.delete(onIdle)
        resolve(stats(flushTimedOut))
      }
      const onIdle = () => finish(false)
      idleWaiters.add(onIdle)
      timer.handle = setTimeout(() => finish(true), Math.max(0, timeoutMs))
      if (isIdle()) finish(false)
    })
  }
  return { enqueue, flush, stats: () => stats() }
}
const telemetryWriters = new Map<
  string,
  ReturnType<typeof createBoundedTelemetryWriter>
>()
const writerFor = (outputPath: string) => {
  let writer = telemetryWriters.get(outputPath)
  if (!writer) {
    writer = createBoundedTelemetryWriter({
      append: async (line) => {
        await mkdir(telemetryRoot!, { recursive: true })
        await appendFile(outputPath, line, "utf8")
      },
    })
    telemetryWriters.set(outputPath, writer)
  }
  return writer
}
export const stableTelemetryId = (...parts: readonly string[]) =>
  crypto
    .createHash("sha256")
    .update(parts.join("\u001f"), "utf8")
    .digest("hex")
    .slice(0, 16)
export const telemetryEnabled = () => telemetryRoot !== null
export const recordTelemetryEvent = (
  event: string,
  fields: TelemetryFields = {},
  workerIndex?: number,
) => {
  const outputPath = workerPath(workerIndex)
  if (!telemetryRoot || !outputPath) return
  writerFor(outputPath).enqueue(event, fields)
}

export const flushTelemetry = async (timeoutMs = 500) => {
  await Promise.all(
    [...telemetryWriters.values()].map((writer) => writer.flush(timeoutMs)),
  )
}

export const parseProcessTable = (
  stdout: string,
  selfPid: number,
  maxProcesses = 64,
  psPid?: number,
): ProcessSnapshot => {
  const entries = stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      const match =
        /^(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+([0-9.]+)\s+(\d+)\s+(.+)$/u.exec(line)
      if (!match) return []
      const [, pid, ppid, state, elapsed, cpu, rss, processName] = match
      if (!pid || !ppid || !state || !elapsed || !cpu || !rss || !processName)
        return []
      return [
        {
          pid: Number(pid),
          ppid: Number(ppid),
          state,
          elapsed,
          cpuPercent: Number(cpu),
          rssKb: Number(rss),
          processName: processName.slice(0, 80),
        },
      ]
    })
  const childrenByParent = new Map<number, ProcessEntry[]>()
  for (const entry of entries)
    childrenByParent.set(entry.ppid, [
      ...(childrenByParent.get(entry.ppid) ?? []),
      entry,
    ])
  const processes: ProcessEntry[] = []
  const pending = [selfPid]
  while (pending.length > 0) {
    const parent = pending.shift()!
    for (const child of childrenByParent.get(parent) ?? []) {
      if (child.pid !== psPid) {
        processes.push(child)
        pending.push(child.pid)
      }
    }
  }
  return {
    available: true,
    selfPid,
    totalChildren: processes.length,
    truncated: processes.length > maxProcesses,
    processes: processes.slice(0, maxProcesses),
  }
}
export const snapshotChildProcesses = async (): Promise<ProcessSnapshot> => {
  try {
    const { stdout } = await execFileAsync(
      "ps",
      ["-eo", "pid=,ppid=,stat=,etime=,pcpu=,rss=,comm="],
      { timeout: 5_000, maxBuffer: 256 * 1024 },
    )
    return parseProcessTable(stdout, process.pid)
  } catch {
    return {
      available: false,
      selfPid: process.pid,
      totalChildren: 0,
      truncated: false,
      processes: [],
    }
  }
}

type WorkerIdentity = {
  workerIndex: number
  testId: string
  retry: number
  file?: string
  project?: string
}
export const createWorkerTelemetrySession = (
  identity: WorkerIdentity,
  intervalMs = 10_000,
  snapshotter: () => Promise<ProcessSnapshot> = snapshotChildProcesses,
) => {
  if (!telemetryRoot)
    return {
      start() {},
      setPhase(_nextPhase: string, _fields: TelemetryFields = {}) {},
      event(_event: string, _fields: TelemetryFields = {}) {},
      async stop(_reason: string) {},
    }
  let phase = "fixture_setup"
  let phaseFields: TelemetryFields = {}
  let lastActiveAt = new Date().toISOString()
  let lastActivePhase = phase
  let timer: ReturnType<typeof setInterval> | undefined
  let active = true
  let sampling = false
  const emit = (event: string, fields: TelemetryFields = {}) =>
    recordTelemetryEvent(
      event,
      {
        ...identity,
        testId: stableTelemetryId(identity.testId),
        phase,
        lastActiveAt,
        lastActivePhase,
        ...phaseFields,
        ...fields,
      },
      identity.workerIndex,
    )
  const heartbeat = async () => {
    if (!active || sampling) return
    sampling = true
    try {
      const snapshot = await snapshotter()
      if (active) emit("worker_heartbeat", snapshot)
    } catch {
      if (active) emit("worker_heartbeat", { processSnapshotAvailable: false })
    } finally {
      sampling = false
    }
  }
  return {
    start() {
      if (!timer) {
        active = true
        emit("worker_session_start")
        timer = setInterval(() => void heartbeat(), intervalMs)
        timer.unref?.()
        void heartbeat()
      }
    },
    setPhase(nextPhase: string, fields: TelemetryFields = {}) {
      phase = nextPhase
      phaseFields = fields
      lastActivePhase = nextPhase
      lastActiveAt = new Date().toISOString()
      emit("worker_phase", { phase: nextPhase, ...fields })
    },
    event(event: string, fields: TelemetryFields = {}) {
      emit(event, fields)
    },
    async stop(reason: string) {
      active = false
      if (timer) clearInterval(timer)
      timer = undefined
      emit("worker_session_end", { reason })
      await flushTelemetry(500)
    },
  }
}

export const createRunnerTelemetrySession = (
  snapshotter: () => Promise<ProcessSnapshot> = snapshotChildProcesses,
  intervalMs = 10_000,
) => {
  let timer: ReturnType<typeof setInterval> | undefined
  let active = true
  let sampling = false
  const sample = async (reason: string) => {
    if (!active || sampling) return false
    sampling = true
    try {
      const snapshot = await snapshotter()
      if (active)
        recordTelemetryEvent("process_snapshot", { reason, ...snapshot })
      return active
    } catch {
      return false
    } finally {
      sampling = false
    }
  }
  return {
    start() {
      if (!timer) {
        active = true
        timer = setInterval(() => void sample("interval"), intervalMs)
        timer.unref?.()
        void sample("start")
      }
    },
    finalSample(reason: string, timeoutMs: number) {
      return Promise.race([
        sample(reason),
        new Promise<boolean>((resolve) =>
          setTimeout(() => resolve(false), timeoutMs),
        ),
      ])
    },
    stop(reason: string) {
      active = false
      if (timer) clearInterval(timer)
      timer = undefined
      recordTelemetryEvent("runner_session_end", { reason })
    },
  }
}

type TerminationTarget = {
  pid?: number
  once: (signal: string, listener: () => void) => void
  removeListener: (signal: string, listener: () => void) => void
  kill: (pid: number, signal: string) => boolean
}
export const installRunnerTerminationHandlers = (
  onSignal: (signal: string) => void | Promise<void>,
  target: TerminationTarget = process as unknown as TerminationTarget,
) => {
  const handlers = new Map<string, () => void>()
  for (const signal of ["SIGTERM", "SIGINT"]) {
    const handler = () => {
      target.removeListener(signal, handler)
      void (async () => {
        try {
          await onSignal(signal)
        } finally {
          if (target.pid) target.kill(target.pid, signal)
        }
      })()
    }
    handlers.set(signal, handler)
    target.once(signal, handler)
  }
  return () => {
    for (const [signal, handler] of handlers)
      target.removeListener(signal, handler)
    handlers.clear()
  }
}
