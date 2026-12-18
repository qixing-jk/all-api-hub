import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { chmod, mkdtemp, readdir, rm } from "node:fs/promises"
import { createServer } from "node:http"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { expect, it } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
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
  login: {
    methodId: "password",
    credentials: {
      username: "fixture-sensitive-user",
      password: " fixture-sensitive-login ",
    },
    automaticRecovery: true,
  },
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
        timeout: args.includes("--run-checkin") ? 100_000 : 45_000,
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
  ["--grant-id", "invalid"],
  ["--grant-id", randomUUID(), "--grant-id", randomUUID()],
  ["--allow-network"],
  ["--preserve-login", "--allow-network"],
  ["--preserve-login", "--checkin-diagnostics"],
  ["--checkin-timeout-ms", "420000"],
  ["--run-checkin", "--checkin-timeout-ms", "0"],
  ["--run-checkin", "--checkin-timeout-ms", "900001"],
  ["--run-checkin", "--checkin-timeout-ms", "1e4"],
  ["--run-checkin", "--checkin-timeout-ms", "1", "--checkin-timeout-ms", "2"],
])(
  "rejects invalid check-in options before requesting data (#%#)",
  async (...args) => {
    const result = await invoke("", { args: ["--account-ref", "3", ...args] })
    expect(result.requests).toEqual([])
    expect(result.code).toBe(2)
    expect(JSON.parse(result.output)).toEqual({ stage: "arguments", ok: false })
  },
)

it.each([
  ["--preserve-login"],
  ["--preserve-login", "--allow-network"],
  ["--allow-network"],
])(
  "keeps the raw grant independent of login and network options (#%#)",
  async (...flags) => {
    const result = await invoke(
      '{"status":403,"error":"RAW_ACCESS_NOT_AUTHORIZED"}\n',
      {
        args: [
          "--account-ref",
          "3",
          "--run-checkin",
          ...flags,
          "--checkin-timeout-ms",
          "420000",
          "--checkin-diagnostics",
        ],
      },
    )
    expect(result.requests).toMatchObject([{ raw: true, accountRef: 3 }])
    expect(JSON.parse(result.output)).toEqual({
      stage: "bridge",
      reason: "RAW_ACCESS_NOT_AUTHORIZED",
      ok: false,
    })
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

it("submits the grant and reference together and stops a stale live run before launching", async () => {
  const grantId = randomUUID()
  const result = await invoke(
    '{"status":403,"error":"RAW_ACCESS_NOT_AUTHORIZED"}\n',
    {
      args: ["--account-ref", "3", "--grant-id", grantId, "--run-checkin"],
    },
  )
  expect(result.requests).toMatchObject([
    { raw: true, accountRef: { ref: 3, grantId } },
  ])
  expect(result.code).toBe(2)
  expect(JSON.parse(result.output)).toEqual({
    stage: "bridge",
    reason: "RAW_ACCESS_NOT_AUTHORIZED",
    ok: false,
  })
  expect(result.output).not.toContain(grantId)
})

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
  { account: fixture },
  {
    account: {
      ...fixture,
      disabled: true,
      authType: SAVED_AUTH.Cookie,
      cookieAuth: { sessionCookie: "session=fixture-sensitive" },
    },
  },
  { account: fixture, configuredLogin: true },
  { account: { ...fixture, login: undefined }, configuredLogin: false },
])(
  "imports $account.authType into Chromium, verifies the card and deletes the profile (#%#)",
  async ({ account, configuredLogin }) => {
    const preserveLogin = configuredLogin !== undefined
    const grantId = randomUUID()
    const result = await invoke(accountReply(account), {
      args: [
        "--account-ref",
        "3",
        "--grant-id",
        grantId,
        ...(preserveLogin ? ["--preserve-login"] : []),
      ],
    })
    expect(result.code, result.output).toBe(0)
    expect(result.requests).toMatchObject([{ accountRef: { ref: 3, grantId } }])
    expect(JSON.parse(result.output)).toEqual({
      ok: true,
      stage: "complete",
      readback: true,
      ...(preserveLogin ? { configuredLogin } : {}),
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
    const result = await invoke(accountReply(account), {
      args: ["--account-ref", "3", "--preserve-login"],
    })
    expect(result.code, result.output).toBe(1)
    expect(JSON.parse(result.output)).toMatchObject({
      ok: false,
      stage: "account-card",
      readback: true,
      configuredLogin: true,
      accountRemoved: true,
      browserClosed: true,
      profileRemoved: true,
    })
  },
  60000,
)

function savedMethod(methodId: string, status?: object) {
  return {
    automaticExecutionEnabled: true,
    selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
    methodKnowledge: {
      methods: {
        [methodId]: {
          status,
          detection: {
            outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
            evidence: {
              source:
                CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.CompatibilityRegistration,
            },
          },
        },
      },
    },
  }
}

const anyRouter = {
  ...fixture,
  site_type: "anyrouter",
  authType: SAVED_AUTH.Cookie,
  cookieAuth: { sessionCookie: "session=fixture-sensitive" },
  checkIn: savedMethod(AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn),
}

it("requires the same raw grant for Run now and rejects a proxy wildcard", async () => {
  const args = ["--account-ref", "3", "--run-checkin"]
  const denied = await invoke(
    '{"status":403,"error":"RAW_ACCESS_NOT_AUTHORIZED"}\n',
    { args },
  )
  expect(denied.code).toBe(2)
  expect(denied.requests).toMatchObject([{ raw: true, accountRef: 3 }])
  expect(JSON.parse(denied.output)).toEqual({
    stage: "bridge",
    ok: false,
    reason: "RAW_ACCESS_NOT_AUTHORIZED",
  })
  const unsafe = await invoke(
    accountReply({
      ...anyRouter,
      site_url: "https://*.fixture-sensitive.invalid",
    }),
    { args },
  )
  expect(unsafe.code).toBe(1)
  expect(JSON.parse(unsafe.output)).toEqual({ stage: "browser", ok: false })
})

it.runIf(process.env.AAH_TEST_BRIDGE_BROWSER === "1").each([
  {
    name: "AnyRouter endpoint failure",
    statusCode: 404,
    expected: {
      status: "failed",
      reasonCode: "endpoint_unavailable",
      methodId: "anyrouter:daily-checkin",
      retryable: false,
      requestFailure: { httpStatus: 404, stage: "claim" },
    },
  },
  {
    name: "AnyRouter success",
    success: true,
    expected: { status: "success", methodId: "anyrouter:daily-checkin" },
  },
  {
    name: "AnyRouter already checked",
    message: "Already checked in",
    expected: {
      status: "already_checked",
      methodId: "anyrouter:daily-checkin",
    },
  },
  {
    name: "AnyRouter uncertain response",
    statusCode: 500,
    expected: {
      status: "uncertain",
      reasonCode: "source_unavailable",
      methodId: "anyrouter:daily-checkin",
      retryable: true,
      reconciliation: "unavailable",
    },
  },
  {
    name: "New API manual verification",
    account: {
      ...fixture,
      checkIn: savedMethod(AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn),
    },
    message: "Turnstile",
    expected: {
      status: "failed",
      reasonCode: "manual_verification_required",
      methodId: "new-api:daily-checkin",
      retryable: false,
    },
  },
  {
    name: "AnyRouter disabled account",
    account: { ...anyRouter, disabled: true },
    expected: {
      status: "skipped",
      reasonCode: "account_disabled",
      methodId: "anyrouter:daily-checkin",
    },
  },
  {
    name: "AnyRouter opted out",
    account: {
      ...anyRouter,
      checkIn: { ...anyRouter.checkIn, automaticExecutionEnabled: false },
    },
    expected: {
      status: "skipped",
      reasonCode: "auto_checkin_disabled",
      methodId: "anyrouter:daily-checkin",
    },
  },
  {
    name: "AnyRouter already checked today in storage",
    account: {
      ...anyRouter,
      checkIn: savedMethod(AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn, {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
        evidence: {
          source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Execution,
          observedAt: Date.now(),
        },
      }),
    },
    expected: {
      status: "skipped",
      reasonCode: "already_checked_today",
      methodId: "anyrouter:daily-checkin",
    },
  },
  {
    name: "AnyRouter without saved method",
    account: { ...anyRouter, checkIn: fixture.checkIn },
    expected: { status: "skipped", reasonCode: "no_selected_method" },
  },
])(
  "runs $name through Run now and deletes the profile",
  async ({
    account = anyRouter,
    success = false,
    statusCode = 200,
    message = "",
    expected,
  }) => {
    const claims: boolean[] = []
    const site = createServer((request, response) => {
      if (request.method === "POST") {
        claims.push(
          account.authType === SAVED_AUTH.Cookie
            ? request.url === "/api/user/sign_in" &&
                request.headers.cookie === "session=fixture-sensitive"
            : request.url === "/api/user/checkin" &&
                request.headers.authorization === "Bearer fixture-sensitive",
        )
        response.writeHead(statusCode, { "content-type": "application/json" })
        response.end(
          JSON.stringify({ success, message: message + " fixture-sensitive" }),
        )
        return
      }
      if (request.url?.startsWith("/api/")) {
        response.writeHead(200, { "content-type": "application/json" })
        response.end(
          JSON.stringify({
            success: true,
            data: { id: 42, enabled: true, stats: { checked_in_today: false } },
          }),
        )
        return
      }
      response.writeHead(200, { "content-type": "text/html" })
      response.end(
        "<!doctype html><html><head><title>Fixture</title></head><body>Fixture</body></html>",
      )
    })
    try {
      site.listen(0, "127.0.0.1")
      await once(site, "listening")
      const { port } = site.address() as net.AddressInfo
      const site_url = `http://127.0.0.1:${port}`
      const result = await invoke(accountReply({ ...account, site_url }), {
        args: ["--account-ref", "3", "--run-checkin"],
      })
      const ok = ["success", "already_checked"].includes(expected.status)
      expect(result.code, result.output).toBe(ok ? 0 : 1)
      expect(result.requests).toHaveLength(1)
      expect(JSON.parse(result.output)).toEqual({
        ok,
        stage: "complete",
        readback: true,
        siteMatched: true,
        accountCard: true,
        checkIn: expected,
        accountRemoved: true,
        browserClosed: true,
        profileRemoved: true,
      })
      expect(claims).toEqual(expected.status === "skipped" ? [] : [true])
    } finally {
      site.close()
    }
  },
  110_000,
)
