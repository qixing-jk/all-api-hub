import { spawn, type ChildProcess } from "node:child_process"
import fs from "node:fs/promises"
import { createRequire } from "node:module"
import { createServer } from "node:net"
import path from "node:path"
import type { PluginOption, ResolvedConfig, ViteDevServer } from "vite"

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
  | { status: typeof ProbeStatus.Ready; content: string }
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
export function reactDevToolsAuto(
  options: ReactDevToolsOptions = {},
): PluginOption {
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
  let backendReady = false

  function getBackendPath() {
    return path.join(resolvedPublicDir, BACKEND_FILE)
  }

  function isDevToolsBackend(content: string) {
    // Standalone embeds the WebSocket port in the downloaded script.
    const port = content.match(
      /ReactDevToolsBackend\.connectToDevTools\(\{\s*port:\s*(\d+)/,
    )?.[1]
    return (
      !content.trimStart().startsWith("<") &&
      (port === undefined || Number(port) === config.port) &&
      content.includes("__REACT_DEVTOOLS_GLOBAL_HOOK__") &&
      content.includes("window.__REACT_DEVTOOLS_COMPONENT_FILTERS__")
    )
  }

  async function probeHost(host: string, timeout: number): Promise<Probe> {
    try {
      const response = await fetch(`http://${host}:${config.port}`, {
        signal: AbortSignal.timeout(timeout),
        redirect: "manual",
      })
      if (!response.ok) return { status: ProbeStatus.Other }
      const content = await response.text()
      return isDevToolsBackend(content)
        ? { status: ProbeStatus.Ready, content }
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
        return CacheState.Expired
      const cached = await fs.readFile(backendPath, "utf8")
      return isDevToolsBackend(cached) ? CacheState.Valid : CacheState.Invalid
    } catch {
      return CacheState.Unavailable
    }
  }

  async function writeBackend(content: string) {
    try {
      const backendPath = getBackendPath()
      await fs.mkdir(path.dirname(backendPath), { recursive: true })
      await fs.writeFile(backendPath, content)
      console.log("✅ React DevTools backend updated")
      return true
    } catch (error) {
      console.warn("⚠️ Failed to cache React DevTools backend:", error)
      return false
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
    apply: (_, { command, mode }) =>
      config.enabled && command === "serve" && mode === "development",

    configResolved(config: ResolvedConfig) {
      if (config.publicDir) resolvedPublicDir = config.publicDir
    },

    async configureServer(server: ViteDevServer) {
      backendReady = false
      let result = await probe()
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
          backendReady = (await getCacheState()) === CacheState.Valid
          return
        }
      }

      result = await waitForDevTools(result)
      if (result.status === ProbeStatus.Other) {
        console.warn(
          `⚠️ Port ${config.port} did not return a React DevTools backend. Skipping injection. Check REACT_DEVTOOLS_PORT.`,
        )
        return
      }
      const cache = await getCacheState()
      const hasValidCache = cache === CacheState.Valid
      // A listener can appear while standalone starts. Recheck before falling
      // back to a cached script that would keep connecting to an unknown service.
      if (
        result.status === ProbeStatus.Unknown &&
        config.autoStart &&
        hasValidCache &&
        !(await canListen())
      ) {
        console.warn(
          `⚠️ Could not verify React DevTools on port ${config.port}. Skipping cached backend injection. Check REACT_DEVTOOLS_PORT.`,
        )
        return
      }
      backendReady = hasValidCache
      if (
        result.status === ProbeStatus.Ready &&
        (config.forceFetch || !backendReady)
      ) {
        backendReady = await writeBackend(result.content)
      } else if (backendReady) {
        console.log("✅ React DevTools backend cache is valid")
      } else {
        console.warn(
          `⚠️ Could not verify React DevTools on port ${config.port}, backend cache ${cache}. Skipping injection.`,
        )
      }
    },

    transformIndexHtml: {
      order: "pre",
      handler(html: string) {
        if (!backendReady || html.includes(BACKEND_FILE)) return html
        return [
          {
            tag: "script",
            attrs: { src: `/${BACKEND_FILE}` },
            injectTo: "head-prepend",
          },
        ]
      },
    },
  }
}
