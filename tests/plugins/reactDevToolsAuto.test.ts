import { ChildProcess, spawn } from "node:child_process"
import { once } from "node:events"
import { readFileSync } from "node:fs"
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises"
import { createRequire } from "node:module"
import { createServer as createTcpServer, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { createServer } from "vite"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ResolvedPublicFile } from "wxt"

import { reactDevToolsAuto } from "~~/plugins/react-devtools-auto"

vi.mock("node:child_process", { spy: true })
vi.mock("node:net", async (importOriginal) => {
  const net = await importOriginal<typeof import("node:net")>()
  return { ...net, createServer: vi.fn(net.createServer) }
})

const backendFile = "react-devtools-backend.js"
// Node caches Electron's resolved executable across server instances.
const electronDist = path.join(tmpdir(), "react-devtools-mock-electron")
const app = createRequire(import.meta.url).resolve("react-devtools/app.js")
const bundle = readFileSync(
  createRequire(app).resolve("react-devtools-core"),
  "utf8",
)
// Standalone 7 wraps the bundle with component filters and a port-specific connection.
function backendForPort(port: number, filters = "[]") {
  return `window.__REACT_DEVTOOLS_COMPONENT_FILTERS__ = ${filters};
window.__REACT_DEVTOOLS_GLOBAL_HOOK__;
ReactDevToolsBackend.initialize();
ReactDevToolsBackend.connectToDevTools({port: ${port}, host: 'localhost', useHttps: false});`
}
const backend = backendForPort(8097)
let root: string

function stubResponse(body: string, status = 200) {
  const probe = vi.fn(async () => new Response(body, { status }))
  vi.stubGlobal("fetch", probe)
  return probe
}

function stubOffline() {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")))
}

function render(
  options: Parameters<typeof reactDevToolsAuto>[0] = {},
  mode = "development",
) {
  return renderPlugin(reactDevToolsAuto({ maxWait: 0, ...options }), mode)
}

async function renderPlugin(
  plugin: ReturnType<typeof reactDevToolsAuto>,
  mode = "development",
) {
  const server = await createServer({
    root,
    mode,
    configFile: false,
    publicDir: root,
    server: { hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [plugin],
  })
  try {
    // Bind once through Node. Vite's listen(0) probes and releases a port
    // before binding it again, so another worker can claim it in between.
    const httpServer = server.httpServer!
    httpServer.listen(0, "127.0.0.1")
    await once(httpServer, "listening")
    return await server.transformIndexHtml(
      "/index.html",
      "<html><head></head></html>",
    )
  } finally {
    await server.close()
  }
}

function readAsset(plugin: ReturnType<typeof reactDevToolsAuto>) {
  const assets: ResolvedPublicFile[] = [
    { relativeDest: backendFile, absoluteSrc: path.join(root, backendFile) },
  ]
  plugin.api.prepareAssets(assets)
  expect(assets.every((asset) => "contents" in asset)).toBe(true)
  const [asset] = assets
  if (asset && "contents" in asset) return asset.contents
}

describe("React DevTools development server", () => {
  beforeEach(async () => {
    vi.mocked(spawn)
      .mockReset()
      .mockImplementation(() => {
        throw new Error("Unexpected standalone launch")
      })
    root = await mkdtemp(path.join(tmpdir(), "react-devtools-"))
    vi.stubEnv("ELECTRON_OVERRIDE_DIST_PATH", electronDist)
    vi.stubEnv("REACT_DEVTOOLS_ENABLED", undefined)
    vi.stubEnv("REACT_DEVTOOLS_PORT", "8097")
    vi.stubEnv("REACT_DEVTOOLS_AUTO_START", "true")
    vi.stubEnv("REACT_DEVTOOLS_FORCE_FETCH", "false")
    vi.stubEnv("REACT_DEVTOOLS_CACHE_DURATION", "86400000")
    vi.spyOn(console, "log").mockImplementation(() => {})
    vi.spyOn(console, "warn").mockImplementation(() => {})
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    await rm(root, { recursive: true, force: true })
  })

  it("does no work and injects nothing by default", async () => {
    const probe = stubResponse("other service")
    const plugin = reactDevToolsAuto()
    const html = await renderPlugin(plugin)
    expect(readAsset(plugin)).toBeUndefined()
    expect(probe).not.toHaveBeenCalled()
    expect(html).not.toContain(backendFile)
    expect(console.warn).not.toHaveBeenCalled()
    expect(console.log).not.toHaveBeenCalled()
  })

  it("skips an expired cache when DevTools is unavailable, preserving the file", async () => {
    const file = path.join(root, backendFile)
    await writeFile(file, backend)
    await utimes(file, 0, 0)
    stubOffline()
    const html = await render({ enabled: true, autoStart: false })
    expect(html).not.toContain(backendFile)
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/expired/i))
    expect(await readFile(file, "utf8")).toBe(backend)
  })

  it.each(["corrupt", backendForPort(8098)])(
    "replaces an unusable fresh cache with the live backend (%#)",
    async (cached) => {
      vi.stubEnv("REACT_DEVTOOLS_ENABLED", "true")
      const file = path.join(root, backendFile)
      await writeFile(file, cached)
      stubResponse(backend)
      const html = await render()
      expect(html).toContain(backendFile)
      const replacement = await readFile(file, "utf8")
      expect(replacement.includes(bundle)).toBe(true)
      expect(replacement.slice(-150)).toContain("port: 8097")
    },
  )

  it.each([
    { reason: "HTML", body: "<html>unrelated</html>", status: 200 },
    { reason: "missing page", body: "<html>unrelated</html>", status: 404 },
    { reason: "wrong port", body: backendForPort(8098), status: 200 },
    { reason: "HTTP error", body: backend, status: 404 },
    {
      reason: "non-JSON filters",
      body: backendForPort(8097, "[doSomething()]"),
      status: 200,
    },
  ])(
    "warns once and skips launch and injection even with a fresh cache ($reason)",
    async ({ body, status }) => {
      await writeFile(path.join(root, backendFile), backend)
      stubResponse(body, status)
      const html = await render({ enabled: true, maxWait: 250 })
      expect(spawn).not.toHaveBeenCalled()
      expect(console.warn).toHaveBeenCalledTimes(1)
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringMatching(/8097.*not.*React DevTools/i),
      )
      expect(html).not.toContain(backendFile)
    },
  )

  it("keeps each server's approved script when another port replaces the cache before WXT copies it", async () => {
    const first = reactDevToolsAuto({ enabled: true })
    const second = reactDevToolsAuto({ enabled: true, port: 8098 })
    stubResponse(backend)
    expect(await renderPlugin(first)).toContain(backendFile)
    stubResponse(backendForPort(8098))
    expect(await renderPlugin(second)).toContain(backendFile)
    expect(readAsset(first)?.slice(-150)).toContain("port: 8097")
    expect(readAsset(second)?.slice(-150)).toContain("port: 8098")
  })

  it("uses the installed bundle and only takes filter data from the listener", async () => {
    const filterData = '[{"type":1,"value":7,"isEnabled":true}]'
    const response =
      backendForPort(8097, filterData) + "\nwindow.unexpectedCode = true;"
    stubResponse(response)
    const plugin = reactDevToolsAuto({ enabled: true })
    expect(await renderPlugin(plugin)).toContain(backendFile)
    const asset = readAsset(plugin)
    expect(asset?.includes("window.unexpectedCode")).toBe(false)
    expect(asset?.includes(bundle)).toBe(true)
    expect(asset?.includes(filterData)).toBe(true)
    expect(
      (await readFile(path.join(root, backendFile), "utf8")).includes(
        "window.unexpectedCode",
      ),
    ).toBe(false)
  })

  it.each(["127.0.0.1", "[::1]"])(
    "reuses a verified backend on %s even when the other loopback address responds with HTML",
    async (host) => {
      const probe = vi.fn(
        async (url: string) =>
          new Response(
            new URL(url).hostname === host ? backend : "<html>unrelated</html>",
          ),
      )
      vi.stubGlobal("fetch", probe)
      const plugin = reactDevToolsAuto({ enabled: true })
      if (host === "[::1]")
        await writeFile(path.join(root, backendFile), backend)
      const html = await renderPlugin(plugin)
      expect(html).toContain(backendFile)
      expect(readAsset(plugin)?.slice(-150)).toContain(`host: '${host}'`)
      expect(spawn).not.toHaveBeenCalled()
      expect(console.warn).not.toHaveBeenCalled()
    },
  )

  it.each([
    { cache: "missing", autoStart: true, inject: false },
    { cache: "fresh", autoStart: true, inject: false },
    { cache: "fresh", autoStart: false, inject: true },
  ])(
    "handles an unidentified listener with a $cache cache and autoStart=$autoStart",
    async ({ cache, autoStart, inject }) => {
      await using listener = createTcpServer()
      listener.listen(0, "127.0.0.1")
      await once(listener, "listening")
      const { port } = listener.address() as AddressInfo
      if (cache === "fresh") {
        await writeFile(path.join(root, backendFile), backendForPort(port))
      }
      vi.stubGlobal(
        "fetch",
        vi.fn().mockRejectedValue(new DOMException("timeout", "TimeoutError")),
      )
      const html = await render({ enabled: true, autoStart, port })
      expect(spawn).not.toHaveBeenCalled()
      expect(html.includes(backendFile)).toBe(inject)
      if (inject) {
        expect(console.warn).not.toHaveBeenCalled()
        return
      }
      expect(console.warn).toHaveBeenCalledTimes(1)
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining(
          `Could not verify React DevTools on port ${port}`,
        ),
      )
    },
  )

  it("launches on a bindable port even if IPv6 loopback is denied", async () => {
    // HTTP and Electron are mocked. Let the OS assign each probe's port at
    // bind time so another worker cannot claim a previously released port.
    const port = 0
    const child = new ChildProcess()
    const kill = vi.spyOn(child, "kill").mockReturnValue(true)
    vi.mocked(spawn).mockReturnValue(child)
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("[::1]"))
          throw new TypeError("fetch failed", { cause: { code: "EACCES" } })
        if (!vi.mocked(spawn).mock.calls.length)
          throw new TypeError("fetch failed", {
            cause: { code: "ECONNREFUSED" },
          })
        return new Response(backendForPort(port))
      }),
    )
    const html = await render({ enabled: true, port, maxWait: 1000 })
    expect(spawn).toHaveBeenCalledTimes(1)
    const call = vi.mocked(spawn).mock.calls[0]
    expect(call?.[0]).toContain(electronDist)
    expect(call?.[1]).toEqual([expect.stringContaining("react-devtools")])
    expect(call?.[2]?.env?.REACT_DEVTOOLS_PORT).toBe(String(port))
    expect(kill).toHaveBeenCalledOnce()
    expect(html).toContain(backendFile)
  })

  it("withholds the cache when another listener takes the port during a failed launch", async () => {
    // Let the OS choose free ports for preflight. Only the post-launch
    // probe targets the competing listener, which never releases its port.
    const port = 0
    await writeFile(path.join(root, backendFile), backendForPort(port))
    stubOffline()
    await using listener = createTcpServer()
    listener.listen(0, "127.0.0.1")
    await once(listener, "listening")
    await using recheck = createTcpServer()
    const bind = recheck.listen.bind(recheck)
    const probe = vi
      .spyOn(recheck, "listen")
      .mockImplementation(() =>
        bind((listener.address() as AddressInfo).port, "127.0.0.1"),
      )
    vi.mocked(spawn).mockImplementation(() => {
      vi.mocked(createTcpServer).mockReturnValueOnce(recheck)
      throw new Error("Electron unavailable")
    })
    const html = await render({ enabled: true, port })
    expect(spawn).toHaveBeenCalledOnce()
    expect(listener.listening).toBe(true)
    expect(probe).toHaveBeenCalledWith(port, "127.0.0.1", expect.any(Function))
    expect(html).not.toContain(backendFile)
  })

  it.each([false, true])(
    "falls back to a fresh cache if launch throws (hasCache=%s)",
    async (hasCache) => {
      // Only the launch failure is under test. Let each bind choose a free port.
      const port = 0
      if (hasCache) {
        await writeFile(path.join(root, backendFile), backendForPort(port))
      }
      stubOffline()
      const error = new Error("Electron unavailable")
      vi.mocked(spawn).mockImplementation(() => {
        throw error
      })
      const html = await render({ enabled: true, port })
      expect(html.includes(backendFile)).toBe(hasCache)
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringMatching(/failed to start/i),
        error,
      )
    },
  )

  it("skips other serve modes even when opted in", async () => {
    const probe = stubResponse(backend)
    expect(await render({ enabled: true }, "test")).not.toContain(backendFile)
    expect(probe).not.toHaveBeenCalled()
  })

  it("allows a fresh cache for manual startup but never launches standalone", async () => {
    vi.stubEnv("REACT_DEVTOOLS_ENABLED", "true")
    vi.stubEnv("REACT_DEVTOOLS_AUTO_START", "false")
    await writeFile(
      path.join(root, backendFile),
      backend + "\nwindow.unexpectedCode = true;",
    )
    stubOffline()
    const plugin = reactDevToolsAuto({ maxWait: 0 })
    expect(await renderPlugin(plugin)).toContain(backendFile)
    const asset = readAsset(plugin)
    expect(asset?.includes("window.unexpectedCode")).toBe(false)
    expect(asset?.slice(-150)).toContain("host: 'localhost'")
    expect(spawn).not.toHaveBeenCalled()
  })

  it.each(["fresh", "forced", "expired"])(
    "respects cache refresh policy (%s)",
    async (state) => {
      const file = path.join(root, backendFile)
      await writeFile(file, backend)
      if (state === "expired") await utimes(file, 0, 0)
      const updatedFilters = '[{"type":1,"isEnabled":true}]'
      stubResponse(backendForPort(8097, updatedFilters))
      const html = await render({
        enabled: true,
        forceFetch: state === "forced",
      })
      expect(html).toContain(backendFile)
      const cached = await readFile(file, "utf8")
      if (state === "fresh") expect(cached).toBe(backend)
      else expect(cached.slice(0, 120)).toContain(updatedFilters)
    },
  )

  it("does not inject HTML that mentions both React markers", async () => {
    const html = "<!doctype html><pre>" + backend + "</pre>"
    stubResponse(html)
    expect(await render({ enabled: true })).not.toContain(backendFile)
    expect(spawn).not.toHaveBeenCalled()
  })

  it("skips injection if the backend cannot be saved", async () => {
    await mkdir(path.join(root, backendFile))
    stubResponse(backend)
    expect(await render({ enabled: true })).not.toContain(backendFile)
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringMatching(/failed to cache/i),
      expect.any(Error),
    )
  })
})
