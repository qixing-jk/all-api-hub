import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { pathToFileURL } from "node:url"

export const SAFARI_SETTINGS = {
  UnsignedExtensions: "Allow unsigned extensions",
  Extensions: "Extensions",
} as const

const AX_ROLE = { Checkbox: "AXCheckBox", Sheet: "AXSheet" } as const
const UNSIGNED_EXTENSION_WAIT_MS = 5000
const AUTHORIZATION_POLL_INTERVAL_MS = 250
const waitForNextSnapshot = () =>
  new Promise<void>((resolve) =>
    setTimeout(resolve, AUTHORIZATION_POLL_INTERVAL_MS),
  )

interface Dialog {
  app: string
  text: string
  buttons: string[]
  roles?: string[]
}

/** Format used by actions/runner-images' macOS bootstrap kcpassword.py. */
export function decodeHostedRunnerPassword(encoded: Uint8Array) {
  assert(
    encoded.length > 0,
    "Hosted runner auto-login credential is unavailable",
  )
  const key = [125, 137, 82, 35, 210, 188, 221, 234, 163, 185, 31]
  const decoded = Buffer.from(
    Array.from(encoded, (byte, index) => byte ^ key[index % key.length]!),
  )
  const password = decoded.toString("utf8").split("\0")[0]!
  assert(password.length > 0, "Hosted runner auto-login credential is empty")
  return password
}

export function safariAuthorizationDialog(dialogs: Dialog[]) {
  return dialogs.find(
    (dialog) =>
      /hosted-compute-agent|osascript/u.test(dialog.text) &&
      /wants access to control [“"]Safari[”"]/u.test(dialog.text) &&
      dialog.buttons.includes("Allow"),
  )?.app
}

export function unsignedExtensionPasswordDialog(dialogs: Dialog[]) {
  return dialogs.some(
    (dialog) =>
      dialog.app === "Safari" &&
      dialog.text.includes("Safari is trying to allow unsigned extensions.") &&
      dialog.text.includes("Enter the password for the user") &&
      dialog.buttons.includes("OK"),
  )
}

/** Require the Developer pane itself, since an empty AX snapshot can be transient. */
export function unsignedExtensionSheetDismissed(dialogs: Dialog[]) {
  return dialogs.some(
    (dialog) =>
      dialog.app === "Safari" &&
      dialog.text.includes(SAFARI_SETTINGS.UnsignedExtensions) &&
      dialog.buttons.includes(SAFARI_SETTINGS.Extensions) &&
      dialog.roles?.includes(AX_ROLE.Checkbox) &&
      !dialog.roles.includes(AX_ROLE.Sheet),
  )
}

/** Return the first matching snapshot number for the smoke log. */
export async function waitForUnsignedExtensionDialog(
  readSnapshot: () => string,
  matches: (dialogs: Dialog[]) => boolean,
  timeoutError: unknown,
) {
  const deadline = Date.now() + UNSIGNED_EXTENSION_WAIT_MS
  for (let reads = 1; ; reads++) {
    if (matches(JSON.parse(readSnapshot()))) return reads
    if (Date.now() >= deadline) throw timeoutError
    await waitForNextSnapshot()
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  assert(process.env.GITHUB_ACTIONS === "true", "CI-only Safari authorization")
  const child = spawn("osascript", process.argv.slice(2), {
    stdio: ["ignore", "pipe", "pipe"],
  })
  child.stdout.pipe(process.stdout)
  child.stderr.pipe(process.stderr)
  let finished = false
  const completion = new Promise<number>((resolve, reject) => {
    child.once("error", reject)
    child.once("close", (code) => {
      finished = true
      resolve(code ?? 1)
    })
  })
  const deadline = Date.now() + 25000
  let lastAuthorizationError: string | undefined
  while (!finished && Date.now() < deadline) {
    try {
      const dialogs = JSON.parse(
        execFileSync("test-results/safari/accessibility", ["authorization"], {
          encoding: "utf8",
          timeout: 3000,
        }),
      )
      const app = safariAuthorizationDialog(dialogs)
      if (app)
        execFileSync(
          "test-results/safari/accessibility",
          ["press", app, "Allow"],
          { timeout: 3000 },
        )
    } catch (error) {
      lastAuthorizationError =
        error instanceof Error ? error.message : String(error)
      /* The UI may change while it is being read. Keep the command's failure. */
    }
    await waitForNextSnapshot()
  }
  if (!finished) {
    console.error("Safari Apple Event timed out", lastAuthorizationError ?? "")
    child.kill()
  }
  process.exitCode = await completion
}
