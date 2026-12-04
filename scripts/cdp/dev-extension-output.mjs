import fs from "node:fs"
import path from "node:path"

/** Check that WXT emitted a loadable dev extension for the selected server. */
export function isDevExtensionOutputReady(extensionDir, serverUrl) {
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(extensionDir, "manifest.json"), "utf8"),
    )
    const optionsHtml = fs.readFileSync(
      path.join(extensionDir, "options.html"),
      "utf8",
    )
    const extensionPageCsp = manifest.content_security_policy?.extension_pages

    if (
      manifest.manifest_version !== 3 ||
      typeof manifest.background?.service_worker !== "string" ||
      typeof manifest.action?.default_popup !== "string" ||
      typeof manifest.options_ui?.page !== "string" ||
      typeof extensionPageCsp !== "string" ||
      !extensionPageCsp.includes(serverUrl) ||
      !optionsHtml.includes(`${serverUrl}/@vite/client`)
    ) {
      return false
    }

    const referencedFiles = [
      manifest.background.service_worker,
      manifest.action.default_popup,
      manifest.options_ui.page,
      manifest.side_panel?.default_path,
      ...(manifest.sandbox?.pages ?? []),
      ...Object.values(manifest.icons ?? {}),
      ...Object.values(manifest.action.default_icon ?? {}),
      ...(manifest.content_scripts ?? []).flatMap((script) => [
        ...(script.js ?? []),
        ...(script.css ?? []),
      ]),
    ].filter(Boolean)

    return referencedFiles.every((file) => {
      if (typeof file !== "string" || path.isAbsolute(file)) return false
      const filePath = path.resolve(extensionDir, file)
      const relativePath = path.relative(extensionDir, filePath)
      return (
        relativePath !== "" &&
        !relativePath.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(relativePath) &&
        fs.statSync(filePath).isFile()
      )
    })
  } catch {
    return false
  }
}
