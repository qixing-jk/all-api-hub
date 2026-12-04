import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { isDevExtensionOutputReady } from "../../scripts/cdp/dev-extension-output.mjs"

describe("dev extension output readiness", () => {
  let extensionDir: string | undefined

  afterEach(() => {
    if (extensionDir) fs.rmSync(extensionDir, { recursive: true, force: true })
    extensionDir = undefined
  })

  it("rejects a responsive Vite server before WXT emits the extension manifest", () => {
    extensionDir = fs.mkdtempSync(path.join(os.tmpdir(), "aah-wxt-output-"))

    expect(
      isDevExtensionOutputReady(extensionDir, "http://127.0.0.1:43192"),
    ).toBe(false)
  })

  it("accepts complete output only when its options page and CSP target the selected server", () => {
    extensionDir = fs.mkdtempSync(path.join(os.tmpdir(), "aah-wxt-output-"))
    const serverUrl = "http://127.0.0.1:43192"
    const manifest = {
      manifest_version: 3,
      icons: { 16: "icons/16.png" },
      background: { service_worker: "background.js" },
      action: { default_popup: "popup.html" },
      options_ui: { page: "options.html" },
      side_panel: { default_path: "sidepanel.html" },
      sandbox: { pages: ["sandbox.html"] },
      content_security_policy: {
        extension_pages: `script-src 'self' ${serverUrl};`,
      },
    }
    fs.writeFileSync(
      path.join(extensionDir, "manifest.json"),
      JSON.stringify(manifest),
    )
    fs.writeFileSync(
      path.join(extensionDir, "options.html"),
      `<script type="module" src="${serverUrl}/@vite/client"></script>`,
    )
    for (const file of [
      "icons/16.png",
      "background.js",
      "popup.html",
      "sidepanel.html",
      "sandbox.html",
    ]) {
      const filePath = path.join(extensionDir, file)
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      fs.writeFileSync(filePath, "ready")
    }

    expect(isDevExtensionOutputReady(extensionDir, serverUrl)).toBe(true)
    expect(
      isDevExtensionOutputReady(extensionDir, "http://127.0.0.1:3190"),
    ).toBe(false)
  })
})
