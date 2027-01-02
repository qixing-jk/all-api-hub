import { execFile } from "node:child_process"
import crypto from "node:crypto"
import { appendFileSync, mkdirSync } from "node:fs"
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
  try {
    mkdirSync(telemetryRoot, { recursive: true })
    return path.join(
      telemetryRoot,
      workerIndex === undefined
        ? "runner.jsonl"
        : `worker-${workerIndex}.jsonl`,
    )
  } catch {
    return null
  }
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
  options: { flush?: boolean } = {},
) => {
  const outputPath = workerPath(workerIndex)
  if (!outputPath) return
  try {
    appendFileSync(
      outputPath,
      `${JSON.stringify({ timestamp: new Date().toISOString(), monotonicMs: Math.round(performance.now()), pid: process.pid, event, ...fields })}\n`,
      "utf8",
    )
  } catch {
    // Diagnostics never alter the test result.
  }
  void options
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
  let phase = "fixture_setup"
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
    setPhase(nextPhase: string) {
      phase = nextPhase
      lastActivePhase = nextPhase
      lastActiveAt = new Date().toISOString()
      emit("worker_phase", { phase: nextPhase })
    },
    event(event: string, fields: TelemetryFields = {}) {
      emit(event, fields)
    },
    stop(reason: string) {
      active = false
      if (timer) clearInterval(timer)
      timer = undefined
      emit("worker_session_end", { reason })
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
  onSignal: (signal: string) => void,
  target: TerminationTarget = process as unknown as TerminationTarget,
) => {
  const handlers = new Map<string, () => void>()
  for (const signal of ["SIGTERM", "SIGINT"]) {
    const handler = () => {
      target.removeListener(signal, handler)
      onSignal(signal)
      if (target.pid) target.kill(target.pid, signal)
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
