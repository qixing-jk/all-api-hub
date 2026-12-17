import { parseArgs } from "node:util"

import { CHECKIN_RESULT_STATUS } from "../../src/types/autoCheckin.ts"
import {
  ACCOUNT_SCOPE,
  INSTALLATION_ID_PATTERN,
  requestBridge,
  SCOPE_NOT_AUTHORIZED,
} from "./request.mjs"
import { selectBridgeAccount } from "./selectAccount.ts"

const report = { stage: "arguments", ok: false }
const bridgeErrors = new Set([
  "RAW_ACCESS_NOT_AUTHORIZED",
  SCOPE_NOT_AUTHORIZED,
  "BRIDGE_DISABLED",
  "INVALID_ACCESS_TOKEN",
  "ACCESS_PASSWORD_NOT_CONFIGURED",
  "READ_TIMEOUT",
])

async function readAccount() {
  const { values } = parseArgs({
    options: {
      "installation-id": { type: "string", multiple: true },
      "account-ref": { type: "string", multiple: true },
      "run-checkin": { type: "boolean" },
      "preserve-login": { type: "boolean" },
    },
  })
  const ids = values["installation-id"]
  const refs = values["account-ref"]
  if (
    ids?.length !== 1 ||
    !INSTALLATION_ID_PATTERN.test(ids[0]) ||
    refs?.length !== 1 ||
    !/^[1-9]\d*$/.test(refs[0]) ||
    !Number.isSafeInteger(Number(refs[0]))
  )
    throw new Error("Invalid arguments")

  report.stage = "password"
  const token = process.env.AAH_DEV_BRIDGE_TOKEN
  delete process.env.AAH_DEV_BRIDGE_TOKEN
  if (!token) throw new Error("Missing password")

  report.stage = "bridge"
  const response = await requestBridge(ids[0], {
    scopes: [ACCOUNT_SCOPE],
    client: "verify-account",
    raw: true,
    accountRef: Number(refs[0]),
    token,
  })
  if (response?.status === 200) report.stage = "bridge-filter"
  else if (bridgeErrors.has(response?.error)) report.reason = response.error
  const options = {
    runCheckin: values["run-checkin"] === true,
    preserveLogin: values["preserve-login"] === true,
  }
  return { account: selectBridgeAccount(response, options), options }
}

// Exit codes distinguish input/bridge failures from browser/cleanup failures.
let failureExitCode = 2
try {
  const { account, options } = await readAccount()
  failureExitCode = 1
  report.stage = "browser"
  // Disable Playwright protocol logging before its modules initialize.
  delete process.env.DEBUG
  delete process.env.PWDEBUG
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.on(signal, () => {
      report.interrupted = true
    })
  const { verifyAccount } = await import("./run-account.mjs")
  await verifyAccount(account, report, options)
  if (report.interrupted) throw new Error("Interrupted")
  report.stage = "complete"
  report.ok =
    !options.runCheckin ||
    report.checkIn?.status === CHECKIN_RESULT_STATUS.SUCCESS ||
    report.checkIn?.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED
  if (!report.ok) process.exitCode = 1
} catch {
  // Never print a server message, exception or Playwright call log.
  process.exitCode = failureExitCode
}
console.log(JSON.stringify(report))
