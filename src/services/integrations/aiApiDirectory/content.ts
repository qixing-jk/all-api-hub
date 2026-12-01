import { getExtensionVersion } from "~/utils/browser/runtime"

import { isDirectoryHttpsUrl } from "./publicUrl"
import {
  directoryBridgeRequestSchema,
  directoryMessaging,
  type DirectoryBridgeResult,
} from "./runtime"
import { getDirectorySettings } from "./settings"

const requestHeaderSchema = directoryBridgeRequestSchema
  .pick({ type: true, requestId: true })
  .strip()

/** Accept top-level, same-window messages only from the locally configured directory origin. */
export function setupDirectoryPageBridge(
  options: {
    pageOrigin?: string
    requestImport?: (request: unknown) => Promise<DirectoryBridgeResult>
  } = {},
) {
  const pageOrigin = options.pageOrigin ?? window.location.origin
  const requestImport =
    options.requestImport ??
    ((request) =>
      directoryMessaging.sendMessage("aiApiDirectory:import", request))
  let disposed = false
  let busy = false
  const seen = new Set<string>()
  const listener = async (event: MessageEvent) => {
    if (
      disposed ||
      busy ||
      event.source !== window ||
      event.origin !== pageOrigin ||
      window.top !== window
    )
      return
    const header = requestHeaderSchema.safeParse(event.data)
    if (!header.success || seen.has(header.data.requestId)) return
    busy = true
    try {
      const { baseUrl } = await getDirectorySettings()
      if (
        !isDirectoryHttpsUrl(baseUrl) ||
        new URL(baseUrl).origin !== event.origin
      )
        return
      seen.add(header.data.requestId)
      if (seen.size > 100) seen.delete(seen.values().next().value!)
      const parsed = directoryBridgeRequestSchema.safeParse(event.data)
      const result = parsed.success
        ? await requestImport(parsed.data).catch(() => ({
            status: "rejected" as const,
          }))
        : { status: "rejected" as const }
      if (!disposed)
        window.postMessage(
          {
            type: "ALL_API_HUB_DIRECTORY_IMPORT_ACK",
            requestId: header.data.requestId,
            schemaVersion: "1",
            extensionVersion: getExtensionVersion(),
            status: result.status,
          },
          event.origin,
        )
    } catch {
      /* A failed settings read cannot authorize a page request. */
    } finally {
      busy = false
    }
  }
  window.addEventListener("message", listener)
  return () => {
    disposed = true
    window.removeEventListener("message", listener)
  }
}
