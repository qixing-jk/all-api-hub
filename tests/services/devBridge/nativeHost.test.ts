import { spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const hostFile = fileURLToPath(
  new URL("../../../scripts/dev-bridge/native-host.mjs", import.meta.url),
)

describe("native bridge host snapshots", () => {
  it("atomically publishes authorized files and deletes them on revoke", async () => {
    const localData = await mkdtemp(path.join(os.tmpdir(), "aah-dev-bridge-"))
    const id = "a8e9d5a2-77da-4222-a8ef-5bfbc561d6e6"
    const child = spawn(process.execPath, [hostFile], {
      env: { ...process.env, LOCALAPPDATA: localData },
      stdio: ["pipe", "pipe", "pipe"],
    })
    let output = Buffer.alloc(0)
    let responseOutput = Buffer.alloc(0)
    child.stdout.on("data", (chunk) => {
      responseOutput = Buffer.concat([responseOutput, chunk])
      while (responseOutput.length >= 4) {
        const length = responseOutput.readUInt32LE(0)
        if (responseOutput.length < length + 4) break
        const message = JSON.parse(
          responseOutput.subarray(4, length + 4).toString("utf8"),
        )
        responseOutput = responseOutput.subarray(length + 4)
        if (message.command === "read" && message.token !== "pending")
          send({
            command: "readResult",
            reqId: message.reqId,
            status: message.token === "test-token" ? 200 : 401,
            error:
              message.token === "test-token"
                ? undefined
                : "INVALID_ACCESS_TOKEN",
            ...(message.token === "test-token"
              ? { snapshots: { accounts: [{ scope: "accounts", count: 2 }] } }
              : {}),
          })
      }
    })
    child.stdout.on("data", (chunk) => {
      output = Buffer.concat([output, chunk])
    })
    const send = (message: unknown) => {
      const body = Buffer.from(JSON.stringify(message))
      const header = Buffer.alloc(4)
      header.writeUInt32LE(body.length)
      child.stdin.write(Buffer.concat([header, body]))
    }
    const waitFor = async (command: string) => {
      for (let attempt = 0; attempt < 500; attempt++) {
        let cursor = 0
        while (output.length - cursor >= 4) {
          const length = output.readUInt32LE(cursor)
          if (output.length - cursor < length + 4) break
          const message = JSON.parse(
            output.subarray(cursor + 4, cursor + 4 + length).toString("utf8"),
          )
          cursor += length + 4
          if (message.command === command) {
            output = output.subarray(cursor)
            return message
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      throw new Error(`Host did not send ${command}`)
    }
    try {
      send({
        command: "publish",
        publicationId: "publication-initial",
        installationId: id,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "redacted",
          generation: 3,
        },
        snapshots: {
          accounts: [{ ref: 1 }],
          configs: [{ secret: "should not persist" }],
        },
      })
      const published = await waitFor("published")
      const filename = path.join(published.directory, "accounts.json")
      expect(JSON.parse(await readFile(filename, "utf8"))).toMatchObject({
        scope: "accounts",
        generation: 3,
        data: [{ ref: 1 }],
      })
      await expect(
        stat(path.join(published.directory, "configs.json")),
      ).rejects.toThrow()
      const read = (
        requestedScopes: string[],
        token: string | null = "test-token",
        raw = false,
        accountRef: unknown = 1,
      ) =>
        new Promise<Record<string, unknown>>((resolve, reject) => {
          const socket = net.createConnection(published.pipe)
          let response = ""
          socket.setEncoding("utf8")
          socket.on("connect", () =>
            socket.write(
              `${JSON.stringify({
                scopes: requestedScopes,
                client: "native-host-test",
                ...(raw && { raw, accountRef }),
                ...(token === null ? {} : { token }),
              })}\n`,
            ),
          )
          socket.on("data", (chunk) => {
            response += chunk
            const newline = response.indexOf("\n")
            if (newline < 0) return
            socket.end()
            resolve(JSON.parse(response.slice(0, newline)))
          })
          socket.on("error", reject)
          socket.once("close", () => {
            if (!response.includes("\n"))
              reject(new Error("missing pipe response"))
          })
        })
      const [authorizedA, unauthorized, authorizedB, missingToken] =
        await Promise.all([
          read(["accounts"]),
          read(["configs"]),
          read(["accounts"]),
          read(["accounts"], null),
        ])
      expect(authorizedA.status).toBe(200)
      expect(authorizedB.status).toBe(200)
      const abandoned = net.createConnection(published.pipe)
      abandoned.on("connect", () => {
        abandoned.write(
          `${JSON.stringify({
            scopes: ["accounts"],
            client: "native-host-test",
            token: "test-token",
          })}\n`,
        )
        abandoned.destroy()
      })
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect((await read(["accounts"])).status).toBe(200)
      send({
        command: "publish",
        publicationId: "publication-republish",
        installationId: id,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "redacted",
          generation: 4,
        },
        snapshots: { accounts: [{ ref: 1, generation: 4 }] },
      })
      const republished = await waitFor("published")
      expect(republished.pipe).toBe(published.pipe)
      expect((await read(["accounts"])).status).toBe(200)
      expect(unauthorized).toEqual({
        status: 403,
        error: "SCOPE_NOT_AUTHORIZED",
      })
      expect(missingToken).toEqual({
        status: 401,
        error: "ACCESS_TOKEN_REQUIRED",
      })
      send({ command: "audit" })
      const auditResponse = await waitFor("audit")
      expect(auditResponse.entries).toContainEqual(
        expect.objectContaining({
          action: "pipe_read",
          scope: "native-host-test:accounts",
          status: 401,
        }),
      )
      expect(JSON.stringify(auditResponse.entries)).not.toContain("test-token")
      send({
        command: "publish",
        installationId: id,
        state: {
          enabled: true,
          scopes: [],
          rawEnabled: true,
          redaction: "redacted",
          generation: 4,
        },
        snapshots: {},
      })
      await waitFor("published")
      await expect(stat(filename)).rejects.toThrow()
      expect((await read(["accounts"])).status).toBe(403)
      const handoff = {
        ref: 3,
        grantId: "8d37f671-040b-4a42-8a90-871447a4454e",
      }
      expect(
        (await read(["accounts"], "test-token", true, handoff)).status,
      ).toBe(200)
      expect(await waitFor("read")).toMatchObject({
        raw: true,
        accountRef: handoff,
      })
      expect((await read(["accounts"], "test-token", true)).status).toBe(200)
      expect((await read(["configs"], "test-token", true)).status).toBe(403)
      expect(
        (await read(["accounts", "configs"], "test-token", true)).status,
      ).toBe(403)
      await mkdir(path.join(published.directory, "configs.json"))
      send({
        command: "publish",
        publicationId: "publication-that-fails",
        installationId: id,
        state: {
          enabled: true,
          scopes: ["accounts", "configs"],
          redaction: "redacted",
          generation: 4,
        },
        snapshots: { accounts: [], configs: [] },
      })
      await expect(waitFor("hostError")).resolves.toMatchObject({
        publicationId: "publication-that-fails",
      })
      await rm(path.join(published.directory, "configs.json"), {
        recursive: true,
        force: true,
      })
      send({
        command: "publish",
        publicationId: "publication-before-revoke",
        installationId: id,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "redacted",
          generation: 5,
        },
        snapshots: { accounts: [] },
      })
      expect(await waitFor("published")).toMatchObject({
        publicationId: "publication-before-revoke",
      })
      const denial = read(["accounts"], "pending").catch((error) =>
        String(error),
      )
      expect(await waitFor("read")).toMatchObject({ token: "pending" })
      send({ command: "revoke", installationId: id })
      expect(await denial).toEqual({ status: 403, error: "BRIDGE_DISABLED" })
      await waitFor("revoked")
      await expect(stat(published.directory)).rejects.toThrow()
    } finally {
      const exited = new Promise<void>((resolve) => child.once("exit", resolve))
      child.stdin.end()
      const gracefulShutdown = await Promise.race([
        exited.then(() => true),
        new Promise<false>((resolve) => setTimeout(() => resolve(false), 5000)),
      ])
      if (!gracefulShutdown) {
        child.kill()
        await exited
      }
      await rm(localData, { recursive: true, force: true })
    }
  })
})
