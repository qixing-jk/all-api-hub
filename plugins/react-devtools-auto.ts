import { spawn, type ChildProcess } from "node:child_process"
import fs from "node:fs/promises"
import { createRequire } from "node:module"
import { createServer } from "node:net"
import path from "node:path"
import type { Plugin, ResolvedConfig, ViteDevServer } from "vite"
import type { ResolvedPublicFile } from "wxt"

interface ReactDevToolsOptions {
  enabled?: boolean // 是否启用整个 React DevTools 插件
  autoStart?: boolean // 是否自动启动 standalone
  port?: number // DevTools 端口
  maxWait?: number // 最大等待时间(ms)
  cacheDuration?: number // 缓存时长(ms)
  forceFetch?: boolean // 是否强制更新 backend.js
}

const BACKEND_FILE = "react-devtools-backend.js"
const PROBE_TIMEOUT_MS = 1000
const RETRY_INTERVAL_MS = 200
const LOOPBACK = { ipv4: "127.0.0.1", ipv6: "::1" } as const
const PROBE_HOSTS = [LOOPBACK.ipv4, `[${LOOPBACK.ipv6}]`] as const
const IPV6_UNAVAILABLE_CODES = new Set(["EAFNOSUPPORT", "EADDRNOTAVAIL"])

const ProbeStatus = {
  Ready: "ready",
  Other: "other",
  Unknown: "unknown",
} as const

type Probe =
  | { status: typeof ProbeStatus.Ready; filters: string; host: string }
  | { status: typeof ProbeStatus.Other | typeof ProbeStatus.Unknown }

const CacheState = {
  Valid: "valid",
  Invalid: "invalid",
  Expired: "expired",
  Unavailable: "unavailable",
} as const

function boolEnv(envValue: string | undefined, defaultValue: boolean) {
  if (envValue === "true") return true
  if (envValue === "false") return false
  return defaultValue
}

function numEnv(envValue: string | undefined, defaultValue: number) {
  return envValue ? Number(envValue) : defaultValue
}

function warnStartFailure(error: unknown) {
  console.warn("⚠️ Failed to start React DevTools", error)
}

let devtoolsProcess: ChildProcess | null = null

/**
 * Vite plugin that auto-starts React DevTools standalone and injects the backend script during dev.
 * Reuses a verified standalone or launches one when explicitly enabled.
 */
export function reactDevToolsAuto(options: ReactDevToolsOptions = {}) {
  const env = process.env

  const config = {
    enabled: options.enabled ?? boolEnv(env.REACT_DEVTOOLS_ENABLED, false),
    autoStart:
      options.autoStart ?? boolEnv(env.REACT_DEVTOOLS_AUTO_START, true),
    port: options.port ?? numEnv(env.REACT_DEVTOOLS_PORT, 8097),
    maxWait: options.maxWait ?? numEnv(env.REACT_DEVTOOLS_MAX_WAIT, 5000),
    cacheDuration:
      options.cacheDuration ??
      numEnv(env.REACT_DEVTOOLS_CACHE_DURATION, 86400000),
    forceFetch:
      options.forceFetch ?? boolEnv(env.REACT_DEVTOOLS_FORCE_FETCH, false),
  }

  let resolvedPublicDir = path.resolve(process.cwd(), "public")
  let backend: string | undefined

  function getBackendPath() {
    return path.join(resolvedPublicDir, BACKEND_FILE)
  }

  function readFilters(content: string) {
    // Standalone embeds the WebSocket port in the downloaded script.
    const port = content.match(
      /ReactDevToolsBackend\.connectToDevTools\(\{\s*port:\s*(\d+)/,
    )?.[1]
    if (
      (port !== undefined && Number(port) !== config.port) ||
      !content.includes("__REACT_DEVTOOLS_GLOBAL_HOOK__")
    )
      return
    const data = content.match(
      /^\s*window\.__REACT_DEVTOOLS_COMPONENT_FILTERS__\s*=\s*(\[.*\]);/,
    )?.[1]
    if (!data) return
    try {
      const filters: unknown = JSON.parse(data)
      if (Array.isArray(filters)) return JSON.stringify(filters)
    } catch {
      // The assignment must contain JSON, never an executable expression.
    }
  }

  // Neither a loopback response nor a cache file is a trusted script source.
  async function createBackend(filters: string, host: string) {
    const app = createRequire(import.meta.url).resolve("react-devtools/app.js")
    const bundle = await fs.readFile(
      createRequire(app).resolve("react-devtools-core"),
      "utf8",
    )
    return [
      `window.__REACT_DEVTOOLS_COMPONENT_FILTERS__ = ${filters};`,
      bundle,
      ";ReactDevToolsBackend.initialize();",
      `ReactDevToolsBackend.connectToDevTools({port: ${config.port}, host: '${host}', useHttps: false});`,
    ].join("\n")
  }

  async function probeHost(host: string, timeout: number): Promise<Probe> {
    try {
      const response = await fetch(`http://${host}:${config.port}`, {
        signal: AbortSignal.timeout(timeout),
        redirect: "manual",
      })
      if (!response.ok) return { status: ProbeStatus.Other }
      const filters = readFilters(await response.text())
      return filters
        ? { status: ProbeStatus.Ready, filters, host }
        : { status: ProbeStatus.Other }
    } catch {
      return { status: ProbeStatus.Unknown }
    }
  }

  // IPv4 and IPv6 loopback can have different listeners on the same port.
  async function probe(timeout = PROBE_TIMEOUT_MS): Promise<Probe> {
    const results = await Promise.all(
      PROBE_HOSTS.map((host) => probeHost(host, timeout)),
    )
    return (
      results.find((result) => result.status === ProbeStatus.Ready) ??
      results.find((result) => result.status === ProbeStatus.Other) ?? {
        status: ProbeStatus.Unknown,
      }
    )
  }

  // On Windows an IPv6 connect can fail with EACCES even on an unused port,
  // and a wildcard bind can succeed alongside a loopback-only listener.
  function canBind(host?: string): Promise<boolean> {
    return new Promise((resolve) => {
      const server = createServer()
      server.once("error", (error: NodeJS.ErrnoException) =>
        resolve(
          host === LOOPBACK.ipv6 &&
            error.code !== undefined &&
            IPV6_UNAVAILABLE_CODES.has(error.code),
        ),
      )
      server.listen(config.port, host, () => server.close(() => resolve(true)))
    })
  }

  async function canListen() {
    return (
      (await canBind(LOOPBACK.ipv4)) &&
      (await canBind(LOOPBACK.ipv6)) &&
      (await canBind())
    )
  }

  async function waitForDevTools(result: Probe) {
    const deadline = Date.now() + config.maxWait
    while (result.status === ProbeStatus.Unknown && Date.now() < deadline) {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(RETRY_INTERVAL_MS, deadline - Date.now())),
      )
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      result = await probe(Math.min(PROBE_TIMEOUT_MS, remaining))
    }
    return result
  }

  async function getCacheState() {
    try {
      const backendPath = getBackendPath()
      const stats = await fs.stat(backendPath)
      if (Date.now() - stats.mtimeMs > config.cacheDuration)
        return { state: CacheState.Expired }
      const filters = readFilters(await fs.readFile(backendPath, "utf8"))
      return filters
        ? { state: CacheState.Valid, filters }
        : { state: CacheState.Invalid }
    } catch {
      return { state: CacheState.Unavailable }
    }
  }

  async function writeBackend(content: string) {
    try {
      const backendPath = getBackendPath()
      await fs.mkdir(path.dirname(backendPath), { recursive: true })
      await fs.writeFile(backendPath, content)
      console.log("✅ React DevTools backend updated")
      return content
    } catch (error) {
      console.warn("⚠️ Failed to cache React DevTools backend:", error)
      return undefined
    }
  }

  function startStandalone(server: ViteDevServer) {
    // The CLI wraps Electron in pnpm and node processes. Killing the wrapper
    // leaves the actual listener behind on Windows.
    const app = createRequire(import.meta.url).resolve("react-devtools/app.js")
    const electron: string = createRequire(app)("electron")
    const child = spawn(electron, [app], {
      env: { ...process.env, REACT_DEVTOOLS_PORT: String(config.port) },
      stdio: "ignore",
    })
    devtoolsProcess = child
    child.once("error", warnStartFailure)
    child.once("close", () => {
      if (devtoolsProcess === child) devtoolsProcess = null
    })
    server.httpServer?.once("close", () => {
      if (devtoolsProcess === child) {
        child.kill()
        devtoolsProcess = null
      }
    })
    console.log(
      `🚀 React DevTools standalone starting on port ${config.port}...`,
    )
  }

  return {
    name: "wxt-react-devtools-auto",
    api: {
      prepareAssets(assets: ResolvedPublicFile[]) {
        // WXT copies public files after rendering HTML. Another server may
        // have refreshed the shared cache since this server validated it.
        const index = assets.findIndex(
          (file) => file.relativeDest === BACKEND_FILE,
        )
        if (index !== -1) assets.splice(index, 1)
        if (backend)
          assets.push({ relativeDest: BACKEND_FILE, contents: backend })
      },
    },
    apply: (_, { command, mode }) =>
      config.enabled && command === "serve" && mode === "development",

    configResolved(config: ResolvedConfig) {
      if (config.publicDir) resolvedPublicDir = config.publicDir
    },

    async configureServer(server: ViteDevServer) {
      backend = undefined
      let result = await probe()
      let launchFailed = false
      if (result.status === ProbeStatus.Ready) {
        console.log(`✅ Reusing React DevTools on port ${config.port}`)
      } else if (
        result.status === ProbeStatus.Unknown &&
        config.autoStart &&
        !devtoolsProcess &&
        (await canListen())
      ) {
        try {
          startStandalone(server)
        } catch (error) {
          warnStartFailure(error)
          launchFailed = true
        }
      }

      if (!launchFailed) result = await waitForDevTools(result)
      if (result.status === ProbeStatus.Other) {
        console.warn(
          `⚠️ Port ${config.port} did not return a React DevTools backend. Skipping injection. Check REACT_DEVTOOLS_PORT.`,
        )
        return
      }
      const cache = await getCacheState()
      // A listener can appear while standalone starts. Recheck before falling
      // back to a cached script that would keep connecting to an unknown service.
      if (
        result.status === ProbeStatus.Unknown &&
        config.autoStart &&
        cache.filters &&
        !(await canListen())
      ) {
        console.warn(
          `⚠️ Could not verify React DevTools on port ${config.port}. Skipping cached backend injection. Check REACT_DEVTOOLS_PORT.`,
        )
        return
      }
      try {
        if (
          result.status === ProbeStatus.Ready &&
          (config.forceFetch || !cache.filters)
        ) {
          backend = await writeBackend(
            await createBackend(result.filters, result.host),
          )
        } else if (cache.filters) {
          backend = await createBackend(
            cache.filters,
            result.status === ProbeStatus.Ready ? result.host : "localhost",
          )
          console.log("✅ React DevTools backend cache is valid")
        } else {
          console.warn(
            `⚠️ Could not verify React DevTools on port ${config.port}, backend cache ${cache.state}. Skipping injection.`,
          )
        }
      } catch (error) {
        console.warn(
          "⚠️ Failed to load the installed React DevTools backend:",
          error,
        )
      }
    },

    transformIndexHtml: {
      order: "pre",
      handler(html: string) {
        if (!backend || html.includes(BACKEND_FILE)) return html
        return [
          {
            tag: "script",
            attrs: { src: `/${BACKEND_FILE}` },
            injectTo: "head-prepend",
          },
        ]
      },
    },
  } satisfies Plugin
}
