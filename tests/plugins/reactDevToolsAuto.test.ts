import { ChildProcess, spawn } from "node:child_process"
import { once } from "node:events"
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises"
import { createServer as createTcpServer, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { createServer } from "vite"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { reactDevToolsAuto } from "~~/plugins/react-devtools-auto"

vi.mock("node:child_process", { spy: true })

const backendFile = "react-devtools-backend.js"
// Node caches Electron's resolved executable across server instances.
const electronDist = path.join(tmpdir(), "react-devtools-mock-electron")
// Standalone 7 wraps the bundle with component filters and a port-specific connection.
function backendForPort(port: number) {
  return `window.__REACT_DEVTOOLS_COMPONENT_FILTERS__ = [];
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

async function getFreePort() {
  await using listener = createTcpServer()
  listener.listen(0)
  await once(listener, "listening")
  return (listener.address() as AddressInfo).port
}

async function render(
  options: Parameters<typeof reactDevToolsAuto>[0] = {},
  mode = "development",
) {
  const server = await createServer({
    root,
    mode,
    configFile: false,
    publicDir: root,
    server: { hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [reactDevToolsAuto({ maxWait: 0, ...options })],
  })
  try {
    await server.listen(0)
    return await server.transformIndexHtml(
      "/index.html",
      "<html><head></head></html>",
    )
  } finally {
    await server.close()
  }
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
    const html = await render()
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
      expect(await readFile(file, "utf8")).toBe(backend)
    },
  )

  it.each([
    { reason: "HTML", body: "<html>unrelated</html>", status: 200 },
    { reason: "missing page", body: "<html>unrelated</html>", status: 404 },
    { reason: "wrong port", body: backendForPort(8098), status: 200 },
    { reason: "HTTP error", body: backend, status: 404 },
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
      const html = await render({ enabled: true })
      expect(html).toContain(backendFile)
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
    const port = await getFreePort()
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

  it.each([false, true])(
    "falls back to a fresh cache if launch throws (hasCache=%s)",
    async (hasCache) => {
      const port = await getFreePort()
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
    await writeFile(path.join(root, backendFile), backend)
    stubOffline()
    expect(await render()).toContain(backendFile)
    expect(spawn).not.toHaveBeenCalled()
  })

  it.each(["fresh", "forced", "expired"])(
    "respects cache refresh policy (%s)",
    async (state) => {
      const file = path.join(root, backendFile)
      await writeFile(file, backend)
      if (state === "expired") await utimes(file, 0, 0)
      const live = backend + "// updated"
      stubResponse(live)
      const html = await render({
        enabled: true,
        forceFetch: state === "forced",
      })
      expect(html).toContain(backendFile)
      expect(await readFile(file, "utf8")).toBe(
        state === "fresh" ? backend : live,
      )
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
