import { spawnSync } from "node:child_process"
import { chmod, mkdir, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { readOption } from "./arguments.mjs"

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
)
const hostPath = path.join(repoRoot, "scripts", "dev-bridge", "native-host.mjs")
const hostName = "io.github.all_api_hub.dev_bridge"
const args = process.argv.slice(2)
const browser = readOption(args, "--browser") ?? "chrome"
const extensionId =
  readOption(args, "--extension-id") ??
  {
    chrome: "lapnciffpekdengooeolaienkeoilfeo",
    edge: "pcokpjaffghgipcgjhapgdpeddlhblaa",
    firefox: "{bc73541a-133d-4b50-b261-36ea20df0d24}",
  }[browser]
if (!extensionId || !["chrome", "edge", "firefox"].includes(browser))
  throw new Error(
    "Use --browser chrome|edge|firefox and --extension-id <installed extension ID> for unpacked development builds",
  )
const home = os.homedir()
const chromiumName = browser === "edge" ? "Microsoft Edge" : "Google/Chrome"
const manifestDirectory =
  process.platform === "win32"
    ? path.join(
        process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"),
        "AllApiHub",
        "NativeMessagingHosts",
      )
    : process.platform === "darwin"
      ? path.join(
          home,
          "Library",
          "Application Support",
          ...(browser === "firefox"
            ? ["Mozilla", "NativeMessagingHosts"]
            : [chromiumName, "NativeMessagingHosts"]),
        )
      : path.join(
          ...(browser === "firefox"
            ? [home, ".mozilla", "native-messaging-hosts"]
            : [
                home,
                ".config",
                browser === "edge" ? "microsoft-edge" : "google-chrome",
                "NativeMessagingHosts",
              ]),
        )
await mkdir(manifestDirectory, { recursive: true })
const launcherPath = path.join(
  manifestDirectory,
  `${hostName}${process.platform === "win32" ? ".cmd" : ".sh"}`,
)
const shellQuote = (value) => `'${value.replaceAll("'", "'\\''")}'`
const launcher =
  process.platform === "win32"
    ? `@echo off\r\n"${process.execPath.replaceAll("%", "%%")}" "${hostPath.replaceAll("%", "%%")}" %*\r\n`
    : `#!/bin/sh\nexec ${shellQuote(process.execPath)} ${shellQuote(hostPath)} "$@"\n`
await writeFile(launcherPath, launcher, { mode: 0o700 })
if (process.platform !== "win32") await chmod(launcherPath, 0o700)
const manifestPath = path.join(manifestDirectory, `${hostName}.json`)
const manifest = {
  name: hostName,
  description: "All API Hub local developer bridge",
  path: launcherPath,
  type: "stdio",
  ...(browser === "firefox"
    ? { allowed_extensions: [extensionId] }
    : { allowed_origins: [`chrome-extension://${extensionId}/`] }),
}
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
  mode: 0o600,
})
if (process.platform === "win32") {
  const key =
    browser === "firefox"
      ? "HKCU\\Software\\Mozilla\\NativeMessagingHosts"
      : `HKCU\\Software\\${browser === "edge" ? "Microsoft\\Edge" : "Google\\Chrome"}\\NativeMessagingHosts`
  const result = spawnSync(
    "reg.exe",
    [
      "add",
      `${key}\\${hostName}`,
      "/ve",
      "/t",
      "REG_SZ",
      "/d",
      manifestPath,
      "/f",
    ],
    { stdio: "inherit" },
  )
  if (result.status !== 0) process.exit(result.status ?? 1)
}
console.log(`Registered ${browser} Native Messaging host at ${manifestPath}`)
