import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { chmod, mkdir, open, rename, rm, stat } from "node:fs/promises"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

import {
  ensurePrivatePipeDirectory,
  getPipePath as getInstallationPipePath,
  verifyPrivatePipePath,
} from "./pipe-path.mjs"
import {
  ACCOUNT_SCOPE,
  INSTALLATION_ID_PATTERN,
  SCOPE_NOT_AUTHORIZED,
  supportedScopes as scopes,
} from "./request.mjs"

const maximumMessageBytes = 8 * 1024 * 1024
let pending = Buffer.alloc(0)
let processing = Promise.resolve()
let active = { enabled: false, scopes: [], generation: 0 }
let snapshotsDirectory
const audit = []
let pipeServer
let pipePath
let windowsPipeHost
let auditSequence = 0
const pendingPipeReads = new Map()
const activeSockets = new Set()
const windowsReplies = new Map()
const drainTimeoutMs = 500

function writeMessage(message) {
  const body = Buffer.from(JSON.stringify(message))
  const header = Buffer.alloc(4)
  header.writeUInt32LE(body.length)
  process.stdout.write(Buffer.concat([header, body]))
}

function rootDirectory() {
  return path.join(
    process.env.LOCALAPPDATA ?? path.join(os.homedir(), ".local", "share"),
    "all-api-hub",
    "dev-bridge",
  )
}

async function atomicJson(filename, value) {
  const temporary = `${filename}.tmp.${process.pid}.${Date.now()}`
  const handle = await open(temporary, "wx", 0o600)
  try {
    await handle.writeFile(JSON.stringify(value))
    await handle.sync()
  } finally {
    await handle.close()
  }
  await rename(temporary, filename)
}

function recordAudit(action, scope, status) {
  const entry = {
    sequence: ++auditSequence,
    at: Date.now(),
    action,
    scope,
    status,
  }
  audit.unshift(entry)
  audit.length = Math.min(audit.length, 200)
  writeMessage({ command: "auditEvent", entry })
}

function getPipePath(id) {
  return getInstallationPipePath(id)
}

async function startPipe(id) {
  const nextPath = getPipePath(id)
  if ((windowsPipeHost || pipeServer) && pipePath === nextPath) return
  await stopPipe()
  pipePath = nextPath
  if (process.platform === "win32") {
    const pipeName = nextPath.slice("\\\\.\\pipe\\".length)
    const helperPath = new URL("./windows-pipe-server.ps1", import.meta.url)
    const helper = spawn(
      process.env.SystemRoot
        ? path.join(
            process.env.SystemRoot,
            "System32",
            "WindowsPowerShell",
            "v1.0",
            "powershell.exe",
          )
        : "powershell.exe",
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        fileURLToPath(helperPath),
        "-PipeName",
        pipeName,
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    )
    windowsPipeHost = helper
    let output = ""
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Windows named pipe server did not start")),
        10_000,
      )
      const fail = (error) => {
        clearTimeout(timeout)
        reject(error)
      }
      helper.once("error", fail)
      helper.once("exit", (code) => {
        if (windowsPipeHost === helper) windowsPipeHost = undefined
        fail(new Error(`Windows named pipe server exited with code ${code}`))
      })
      helper.stderr.on("data", (chunk) => process.stderr.write(chunk))
      helper.stdout.setEncoding("utf8")
      helper.stdout.on("data", (chunk) => {
        output += chunk
        let newline
        while ((newline = output.indexOf("\n")) >= 0) {
          const line = output.slice(0, newline).trimEnd()
          output = output.slice(newline + 1)
          if (line === "READY") {
            clearTimeout(timeout)
            resolve()
            continue
          }
          if (line.startsWith("DONE ")) {
            const id = line.slice(5)
            windowsReplies.get(id)?.resolve()
            windowsReplies.delete(id)
            continue
          }
          const separator = line.indexOf("\t")
          if (separator <= 0) continue
          const requestId = line.slice(0, separator)
          const request = Buffer.from(
            line.slice(separator + 1),
            "base64",
          ).toString("utf8")
          windowsReplies.set(requestId, Promise.withResolvers())
          void readPipeRequest(request)
            .catch(() => ({ status: 500, error: "READ_FAILED" }))
            .then((response) => {
              if (windowsPipeHost !== helper || helper.stdin.destroyed) return
              const encoded = Buffer.from(JSON.stringify(response)).toString(
                "base64",
              )
              helper.stdin.write(`${requestId}\t${encoded}\n`)
            })
        }
      })
    })
    return
  }
  await ensurePrivatePipeDirectory(nextPath)
  await rm(nextPath, { force: true })
  pipeServer = net.createServer((socket) => {
    activeSockets.add(socket)
    socket.once("close", () => activeSockets.delete(socket))
    let input = ""
    socket.setEncoding("utf8")
    socket.on("error", () => {})
    socket.on("data", (chunk) => {
      input += chunk
      if (input.length > 16_384) {
        socket.end(
          JSON.stringify({ status: 413, error: "REQUEST_TOO_LARGE" }) +
            String.fromCharCode(10),
        )
        return
      }
      const newline = String.fromCharCode(10)
      if (!input.includes(newline)) return
      void readPipeRequest(input.slice(0, input.indexOf(newline)))
        .then((response) => socket.end(JSON.stringify(response) + newline))
        .catch(() => {
          if (!socket.destroyed)
            socket.end(
              JSON.stringify({ status: 500, error: "READ_FAILED" }) + newline,
            )
        })
    })
  })
  await new Promise((resolve, reject) => {
    pipeServer.once("error", reject)
    pipeServer.listen(nextPath, resolve)
  })
  if (process.platform !== "win32") {
    await (await import("node:fs/promises")).chmod(nextPath, 0o600)
    await verifyPrivatePipePath(nextPath)
  }
}

async function readPipeRequest(line) {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return { status: 400, error: "INVALID_REQUEST" }
  }
  const requested = Array.isArray(request.scopes) ? request.scopes : []
  const rawAccount =
    active.rawEnabled &&
    request.raw === true &&
    requested.length === 1 &&
    requested[0] === ACCOUNT_SCOPE
  const client =
    typeof request.client === "string"
      ? request.client.slice(0, 80).replace(/[^a-zA-Z0-9._ -]/g, "")
      : "unknown"
  if (
    !active.enabled ||
    requested.length === 0 ||
    requested.length > scopes.size ||
    new Set(requested).size !== requested.length ||
    requested.some(
      (scope) =>
        !scopes.has(scope) || (!rawAccount && !active.scopes.includes(scope)),
    )
  ) {
    recordAudit(
      "pipe_read",
      `${client}:${requested.filter((scope) => scopes.has(scope)).join(",")}`,
      403,
    )
    return { status: 403, error: SCOPE_NOT_AUTHORIZED }
  }
  if (typeof request.token !== "string" || request.token.length === 0) {
    recordAudit("pipe_read", `${client}:${requested.join(",")}`, 401)
    return { status: 401, error: "ACCESS_TOKEN_REQUIRED" }
  }
  if (request.token.length > 512) {
    recordAudit("pipe_read", `${client}:${requested.join(",")}`, 400)
    return { status: 400, error: "INVALID_ACCESS_TOKEN" }
  }
  const reqId = randomUUID()
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      pendingPipeReads.delete(reqId)
      recordAudit("pipe_read", `${client}:${requested.join(",")}`, 504)
      resolve({ status: 504, error: "READ_TIMEOUT" })
    }, 10_000)
    pendingPipeReads.set(reqId, {
      resolve: (response) => {
        clearTimeout(timeout)
        pendingPipeReads.delete(reqId)
        recordAudit(
          request.raw === true ? "raw_pipe_read" : "pipe_read",
          `${client}:${requested.join(",")}`,
          response.status,
        )
        resolve(response)
      },
    })
    writeMessage({
      command: "read",
      reqId,
      scopes: requested,
      client,
      token: request.token,
      raw: request.raw === true,
      accountRef: request.accountRef,
    })
  })
}

async function stopPipe() {
  for (const pendingRead of pendingPipeReads.values())
    pendingRead.resolve({ status: 403, error: "BRIDGE_DISABLED" })
  pendingPipeReads.clear()
  if (windowsPipeHost) {
    const helper = windowsPipeHost
    // Keep the helper alive until it flushes the terminal denials to the clients.
    if (windowsReplies.size) {
      await Promise.race([
        Promise.all([...windowsReplies.values()].map((reply) => reply.promise)),
        new Promise((resolve) => setTimeout(resolve, drainTimeoutMs).unref()),
      ])
      windowsReplies.clear()
    }
    windowsPipeHost = undefined
    helper.kill()
    if (helper.exitCode === null && helper.signalCode === null)
      await new Promise((resolve) => helper.once("exit", resolve))
  }
  if (pipeServer) {
    // Refuse new connections and input while existing response writers drain.
    for (const socket of activeSockets) socket.pause()
    const timeout = setTimeout(() => {
      for (const socket of activeSockets) socket.destroy()
    }, drainTimeoutMs)
    await new Promise((resolve) => pipeServer.close(resolve))
    clearTimeout(timeout)
    pipeServer = undefined
  }
  if (pipePath && process.platform !== "win32")
    await rm(pipePath, { force: true })
  pipePath = undefined
}

async function handle(message) {
  if (
    !message ||
    typeof message !== "object" ||
    typeof message.command !== "string"
  )
    return
  if (message.command === "publish") {
    const state = message.state
    const id = message.installationId
    if (
      typeof id !== "string" ||
      !INSTALLATION_ID_PATTERN.test(id) ||
      state?.enabled !== true ||
      !Array.isArray(state.scopes) ||
      state.scopes.length > scopes.size ||
      state.scopes.some((scope) => !scopes.has(scope)) ||
      !["redacted", "masked"].includes(state.redaction) ||
      typeof state.generation !== "number" ||
      !Number.isSafeInteger(state.generation) ||
      state.generation < active.generation
    )
      return
    const authorized = [
      ...new Set(state.scopes.filter((scope) => scopes.has(scope))),
    ].filter((scope) => Object.hasOwn(message.snapshots ?? {}, scope))
    active = {
      enabled: true,
      scopes: authorized,
      rawEnabled: state.rawEnabled === true,
      generation: Number(state.generation) || 0,
    }
    snapshotsDirectory = path.join(rootDirectory(), id, "live")
    await mkdir(snapshotsDirectory, { recursive: true, mode: 0o700 })
    for (const scope of scopes) {
      const destination = path.join(snapshotsDirectory, `${scope}.json`)
      if (!authorized.includes(scope)) {
        await rm(destination, { force: true })
        recordAudit("snapshot_delete", scope, 200)
      }
    }
    for (const scope of authorized) {
      await atomicJson(path.join(snapshotsDirectory, `${scope}.json`), {
        schemaVersion: 1,
        scope,
        generation: active.generation,
        updatedAt: Date.now(),
        data: message.snapshots[scope],
      })
      recordAudit("snapshot_write", scope, 200)
    }
    await startPipe(id)
    writeMessage({
      command: "published",
      publicationId: message.publicationId,
      generation: active.generation,
      directory: snapshotsDirectory,
      pipe: pipePath,
    })
    return
  }
  if (message.command === "revoke") {
    active = {
      enabled: false,
      scopes: [],
      generation: (Number(active.generation) || 0) + 1,
    }
    if (
      typeof message.installationId === "string" &&
      INSTALLATION_ID_PATTERN.test(message.installationId)
    ) {
      await rm(path.join(rootDirectory(), message.installationId, "live"), {
        recursive: true,
        force: true,
      })
    }
    await stopPipe()
    writeMessage({ command: "revoked", generation: active.generation })
    return
  }
  if (message.command === "readResult" && typeof message.reqId === "string") {
    const pendingRead = pendingPipeReads.get(message.reqId)
    if (!pendingRead) return
    pendingRead.resolve({
      status: Number.isInteger(message.status) ? message.status : 500,
      ...(typeof message.error === "string" ? { error: message.error } : {}),
      ...(message.snapshots && typeof message.snapshots === "object"
        ? { snapshots: message.snapshots }
        : {}),
    })
    return
  }
  if (message.command === "read" && typeof message.reqId === "string") {
    const requested = Array.isArray(message.scopes) ? message.scopes : []
    if (
      !active.enabled ||
      requested.length === 0 ||
      requested.some(
        (scope) => !scopes.has(scope) || !active.scopes.includes(scope),
      )
    ) {
      recordAudit("read", "", 403)
      writeMessage({
        reqId: message.reqId,
        status: 403,
        error: SCOPE_NOT_AUTHORIZED,
      })
      return
    }
    const snapshots = {}
    for (const scope of requested) {
      try {
        const filename = path.join(snapshotsDirectory, `${scope}.json`)
        if ((await stat(filename)).size > maximumMessageBytes)
          throw new Error("SNAPSHOT_TOO_LARGE")
        const handle = await open(filename, "r")
        try {
          snapshots[scope] = JSON.parse(await handle.readFile("utf8"))
        } finally {
          await handle.close()
        }
      } catch {
        recordAudit("read", scope, 403)
        writeMessage({
          reqId: message.reqId,
          status: 403,
          error: SCOPE_NOT_AUTHORIZED,
        })
        return
      }
      recordAudit("read", scope, 200)
    }
    writeMessage({ reqId: message.reqId, status: 200, snapshots })
    return
  }
  if (message.command === "audit")
    writeMessage({ command: "audit", entries: audit })
}

process.stdin.on("data", (chunk) => {
  pending = Buffer.concat([pending, chunk])
  while (pending.length >= 4) {
    const length = pending.readUInt32LE(0)
    if (length > maximumMessageBytes) {
      process.stderr.write(
        "Native bridge message exceeds the configured limit\n",
      )
      process.exitCode = 1
      process.stdin.destroy()
      return
    }
    if (pending.length < length + 4) return
    const frame = pending.subarray(4, length + 4)
    pending = pending.subarray(length + 4)
    try {
      const message = JSON.parse(frame.toString("utf8"))
      processing = processing
        .then(() => handle(message))
        .catch((error) => {
          if (message.command === "publish") {
            writeMessage({
              command: "hostError",
              publicationId: message.publicationId,
              error: error instanceof Error ? error.message : String(error),
            })
            return
          }
          process.stderr.write(`${error.message}\n`)
        })
    } catch {
      process.stderr.write("Native bridge received invalid JSON\n")
    }
  }
})

process.stdin.on("end", () => {
  active = { enabled: false, scopes: [], generation: active.generation + 1 }
  void stopPipe().then(
    () =>
      snapshotsDirectory &&
      rm(snapshotsDirectory, { recursive: true, force: true }),
  )
})

process.stdin.resume()
