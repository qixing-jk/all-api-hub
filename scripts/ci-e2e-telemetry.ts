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
  name: string
}

export type ProcessSnapshot = {
  available: boolean
  selfPid: number
  children: ProcessEntry[]
  childCount: number
}

const telemetryRoot =
  process.env.CI === "true" && process.env.AAH_E2E_TELEMETRY_DIR
    ? path.resolve(process.cwd(), process.env.AAH_E2E_TELEMETRY_DIR)
    : null

const safeWorkerKey = (workerIndex?: number) =>
  Number.isInteger(workerIndex) && workerIndex! >= 0
    ? `worker-${workerIndex}`
    : "runner"

const telemetryPath = (workerIndex?: number) => {
  if (!telemetryRoot) return null
  try {
    mkdirSync(telemetryRoot, { recursive: true })
    return path.join(telemetryRoot, `${safeWorkerKey(workerIndex)}.jsonl`)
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
) => {
  const outputPath = telemetryPath(workerIndex)
  if (!outputPath) return

  const payload = {
    timestamp: new Date().toISOString(),
    monotonicMs: Math.round(performance.now()),
    pid: process.pid,
    event,
    ...fields,
  }

  try {
    appendFileSync(outputPath, `${JSON.stringify(payload)}\n`, "utf8")
  } catch {
    // Telemetry must never change the test result when artifact I/O is unavailable.
  }
}

const parseProcessTable = (stdout: string): ProcessEntry[] =>
  stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      const match = /^(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+)$/u.exec(line)
      if (!match) return []
      const [, pid, ppid, state, elapsed, name] = match
      if (!pid || !ppid || !state || !elapsed || !name) return []
      return [
        {
          pid: Number(pid),
          ppid: Number(ppid),
          state,
          elapsed,
          name: name.slice(0, 80),
        },
      ]
    })

const descendantsOf = (entries: readonly ProcessEntry[], rootPid: number) => {
  const childrenByParent = new Map<number, ProcessEntry[]>()
  for (const entry of entries) {
    const children = childrenByParent.get(entry.ppid) ?? []
    children.push(entry)
    childrenByParent.set(entry.ppid, children)
  }

  const descendants: ProcessEntry[] = []
  const pending = [rootPid]
  while (pending.length > 0) {
    const parent = pending.shift()!
    for (const child of childrenByParent.get(parent) ?? []) {
      descendants.push(child)
      pending.push(child.pid)
    }
  }
  return descendants
}

export const snapshotChildProcesses = async (): Promise<ProcessSnapshot> => {
  try {
    const { stdout } = await execFileAsync(
      "ps",
      ["-eo", "pid=,ppid=,stat=,etime=,comm="],
      {
        timeout: 5_000,
        maxBuffer: 256 * 1024,
      },
    )
    const children = descendantsOf(
      parseProcessTable(stdout),
      process.pid,
    ).slice(0, 64)
    return {
      available: true,
      selfPid: process.pid,
      children,
      childCount: children.length,
    }
  } catch {
    return {
      available: false,
      selfPid: process.pid,
      children: [],
      childCount: 0,
    }
  }
}

export const createCiTelemetrySession = (workerIndex: number) => {
  return createCiTelemetrySessionWithSnapshotter(
    workerIndex,
    snapshotChildProcesses,
  )
}

export const createCiTelemetrySessionWithSnapshotter = (
  workerIndex: number,
  snapshotter: () => Promise<ProcessSnapshot>,
) => {
  let stage = "fixture_start"
  let timer: ReturnType<typeof setInterval> | undefined
  let snapshotInFlight = false
  let active = true
  let generation = 0
  let owner: { testId?: string; retry?: number } = {}

  const heartbeat = async () => {
    if (!telemetryRoot || !active || snapshotInFlight) return
    snapshotInFlight = true
    const sampleGeneration = generation
    const sampleStage = stage
    const sampleOwner = owner
    try {
      const snapshot = await snapshotter()
      if (!active || sampleGeneration !== generation) return
      recordTelemetryEvent(
        "heartbeat",
        { stage: sampleStage, ...sampleOwner, ...snapshot },
        workerIndex,
      )
    } catch {
      // Telemetry sampling failures must not escape into the test worker.
    } finally {
      snapshotInFlight = false
    }
  }

  return {
    event(event: string, fields: TelemetryFields = {}) {
      recordTelemetryEvent(event, { stage, ...owner, ...fields }, workerIndex)
    },
    setStage(nextStage: string, fields: TelemetryFields = {}) {
      stage = nextStage
      if (typeof fields.testId === "string") {
        owner = {
          testId: fields.testId,
          ...(typeof fields.retry === "number" ? { retry: fields.retry } : {}),
        }
      }
      recordTelemetryEvent("stage", { stage, ...owner, ...fields }, workerIndex)
    },
    sample(sampleStage: string) {
      if (!telemetryRoot || !active || snapshotInFlight) return
      snapshotInFlight = true
      const sampleGeneration = generation
      const sampleOwner = owner
      void snapshotter()
        .then((snapshot) => {
          if (!active || sampleGeneration !== generation) return
          recordTelemetryEvent(
            "process_snapshot",
            { stage: sampleStage, ...sampleOwner, ...snapshot },
            workerIndex,
          )
        })
        .catch(() => {
          // Telemetry sampling failures must not escape into the test worker.
        })
        .finally(() => {
          snapshotInFlight = false
        })
    },
    start() {
      if (!telemetryRoot || timer) return
      timer = setInterval(() => void heartbeat(), 10_000)
      timer.unref?.()
      void heartbeat()
    },
    async stop() {
      if (!timer) return
      active = false
      generation += 1
      clearInterval(timer)
      timer = undefined
      recordTelemetryEvent("session_end", { stage, ...owner }, workerIndex)
    },
  }
}
