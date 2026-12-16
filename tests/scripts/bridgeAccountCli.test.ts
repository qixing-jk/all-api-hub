import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { chmod, mkdtemp, readdir, rm } from "node:fs/promises"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { expect, it } from "vitest"

import { BRIDGE_SCOPES } from "~/services/devBridge/contracts"
import {
  ensurePrivatePipeDirectory,
  getPipePath,
} from "~~/scripts/dev-bridge/pipe-path.mjs"
import { SAVED_AUTH } from "~~/scripts/dev-bridge/selectAccount"

const fixture = {
  id: "fixture-sensitive",
  site_type: "new-api",
  site_url: "https://fixture-sensitive.invalid",
  account_info: { id: "42", access_token: "fixture-sensitive" },
  authType: SAVED_AUTH.AccessToken,
  login: { credentials: "fixture-sensitive" },
  sub2apiAuth: { refreshToken: "fixture-sensitive" },
  checkIn: { automaticExecutionEnabled: true },
}

function accountReply(...accounts: unknown[]) {
  return JSON.stringify({ status: 200, snapshots: { accounts } }) + "\n"
}

const CLI = { Verify: "verify-account", Read: "read" } as const

async function invoke(
  reply: string,
  {
    args = ["--account-ref", "3"],
    env = {},
    command = CLI.Verify,
  }: {
    args?: string[]
    env?: NodeJS.ProcessEnv
    command?: (typeof CLI)[keyof typeof CLI]
  } = {},
) {
  const root = await mkdtemp(path.join(os.tmpdir(), "aah-verify-test-"))
  const id = randomUUID()
  const pipe = getPipePath(id, {
    root: path.join(root, "all-api-hub", "dev-bridge"),
    tempDirectory: root,
  })
  const requests: unknown[] = []
  const server = net.createServer((socket) => {
    let line = ""
    socket.setEncoding("utf8")
    socket.on("data", (chunk) => {
      line += chunk
      if (!line.includes("\n")) return
      requests.push(JSON.parse(line))
      socket.end(reply)
    })
  })
  try {
    await ensurePrivatePipeDirectory(pipe)
    server.listen(pipe)
    await once(server, "listening")
    if (process.platform !== "win32") await chmod(pipe, 0o600)
    const child = spawn(
      process.execPath,
      [`scripts/dev-bridge/${command}.mjs`, "--installation-id", id, ...args],
      {
        env: {
          ...process.env,
          LOCALAPPDATA:
            process.platform === "win32" ? process.env.LOCALAPPDATA : root,
          TEMP: root,
          TMP: root,
          TMPDIR: root,
          AAH_SHARED_ENV: "0",
          AAH_DEV_BRIDGE_TOKEN: "fixture-sensitive-password",
          DEBUG: command === CLI.Read ? "" : "pw:protocol",
          CDP_URL: "http://127.0.0.1:1",
          ...env,
        },
        timeout: 45000,
      },
    )
    let output = ""
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => {
        output += chunk
      })
    const [code] = await once(child, "close")
    expect(output).not.toContain("fixture-sensitive")
    expect(
      (await readdir(root)).filter((name) =>
        name.startsWith("aah-bridge-profile-"),
      ),
    ).toEqual([])
    return { code, output, requests }
  } finally {
    server.close()
    await rm(root, { recursive: true, force: true })
  }
}

it.each(["0", "03", "1e0", "9007199254740992"])(
  "rejects invalid ref %s before requesting data",
  async (ref) => {
    const result = await invoke("", { args: ["--account-ref", ref] })
    expect(result.requests).toEqual([])
    expect(result.code).toBe(2)
    expect(JSON.parse(result.output)).toEqual({ stage: "arguments", ok: false })
  },
)

it.each([
  ['{"status":403,"error":"fixture-sensitive"}\n', "bridge"],
  [accountReply(fixture, fixture), "bridge-filter"],
  ["fixture-sensitive\n", "bridge"],
  ["truncated fixture-sensitive", "bridge"],
])(
  "fails closed without echoing the bridge response (#%#)",
  async (reply, stage) => {
    const result = await invoke(reply)
    expect(result.code, result.output).toBe(2)
    expect(result.requests).toEqual([
      {
        scopes: ["accounts"],
        raw: true,
        accountRef: 3,
        client: "verify-account",
        token: "fixture-sensitive-password",
      },
    ])
    expect(JSON.parse(result.output)).toEqual({ stage, ok: false })
  },
)

it("distinguishes password and grant failures without printing host messages", async () => {
  const result = await invoke(
    '{"status":403,"error":"RAW_ACCESS_NOT_AUTHORIZED"}\n',
  )
  expect(result.code).toBe(2)
  expect(JSON.parse(result.output)).toMatchObject({
    stage: "bridge",
    reason: "RAW_ACCESS_NOT_AUTHORIZED",
  })
  const missing = await invoke("", { env: { AAH_DEV_BRIDGE_TOKEN: "" } })
  expect(missing.code).toBe(2)
  expect(missing.requests).toEqual([])
  expect(JSON.parse(missing.output)).toMatchObject({ stage: "password" })
})

it("cleans the profile when Chromium cannot launch", async () => {
  const result = await invoke(accountReply(fixture), {
    env: { PLAYWRIGHT_BROWSERS_PATH: path.resolve(".output/missing-browser") },
  })
  expect(result.code).toBe(1)
  expect(JSON.parse(result.output)).toMatchObject({
    stage: "browser",
    ok: false,
    profileRemoved: true,
  })
})

it.runIf(process.env.AAH_TEST_BRIDGE_BROWSER === "1").each([
  fixture,
  {
    ...fixture,
    disabled: true,
    authType: SAVED_AUTH.Cookie,
    cookieAuth: { sessionCookie: "session=fixture-sensitive" },
  },
])(
  "imports $authType into Chromium, verifies the card and deletes the profile",
  async (account) => {
    const result = await invoke(accountReply(account))
    expect(result.code, result.output).toBe(0)
    expect(result.requests).toHaveLength(1)
    expect(JSON.parse(result.output)).toEqual({
      ok: true,
      stage: "complete",
      readback: true,
      siteMatched: true,
      accountCard: true,
      accountRemoved: true,
      browserClosed: true,
      profileRemoved: true,
    })
  },
  60000,
)

it("reads all snapshot scopes without requiring Node TypeScript support", async () => {
  const snapshots = { accounts: [{ ref: 3, siteType: "new-api" }] }
  const result = await invoke(
    JSON.stringify({ status: 200, snapshots }) + "\n",
    {
      command: CLI.Read,
      args: BRIDGE_SCOPES.flatMap((scope) => ["--scope", scope]),
      env: {
        AAH_DEV_BRIDGE_CLIENT: "snapshot-test",
        NODE_OPTIONS: "--no-experimental-strip-types",
      },
    },
  )
  expect(result.code, result.output).toBe(0)
  expect(JSON.parse(result.output)).toEqual(snapshots)
  expect(result.requests).toEqual([
    {
      scopes: BRIDGE_SCOPES,
      client: "snapshot-test",
      token: "fixture-sensitive-password",
    },
  ])
})

it("keeps raw reads and their existing numeric reference syntax available to read", async () => {
  const account = { id: "synthetic-raw-id" }
  const result = await invoke(accountReply(account), {
    command: CLI.Read,
    args: ["--scope", "accounts", "--raw", "--account-ref", "03"],
  })
  expect(result.code, result.output).toBe(0)
  expect(JSON.parse(result.output)).toEqual({ accounts: [account] })
  expect(result.requests).toMatchObject([
    { scopes: ["accounts"], raw: true, accountRef: 3 },
  ])
})

it("keeps incomplete responses on the read CLI's unavailable path", async () => {
  const result = await invoke("truncated", {
    command: CLI.Read,
    args: ["--scope", "runtime", "--scope", "preferences"],
  })
  expect(result.code).toBe(2)
  expect(result.output).toContain(
    "BRIDGE_UNAVAILABLE: Incomplete bridge response",
  )
  expect(result.requests).toMatchObject([
    { scopes: ["runtime", "preferences"] },
  ])
})

it.runIf(process.env.AAH_TEST_BRIDGE_BROWSER === "1")(
  "still removes the account and profile if the extension normalizes an unknown site type",
  async () => {
    const account = { ...fixture, site_type: "fixture-sensitive-unknown" }
    const result = await invoke(accountReply(account))
    expect(result.code, result.output).toBe(1)
    expect(JSON.parse(result.output)).toMatchObject({
      ok: false,
      stage: "account-card",
      readback: true,
      accountRemoved: true,
      browserClosed: true,
      profileRemoved: true,
    })
  },
  60000,
)
