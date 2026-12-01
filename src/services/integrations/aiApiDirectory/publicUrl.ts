/** Accept only credential-free HTTPS URLs, preserving API path prefixes verbatim. */
export function isDirectoryHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      value === value.trim() &&
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
  } catch {
    return false
  }
}

/** Resolve an operator-configured directory base without carrying credentials. */
export function directoryEndpoint(
  baseUrl: string,
  path: "" | "/flags",
): string {
  if (!isDirectoryHttpsUrl(baseUrl)) throw new Error("invalidDirectoryUrl")
  return `${baseUrl.replace(/\/+$/, "")}/api/directory${path}`
}

/** Bound directory GETs and omit ambient cookies in every supported browser. */
export async function fetchDirectoryJson(
  url: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<unknown> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    const response = await fetcher(url, {
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    })
    if (response.status !== 200) throw new Error("directoryUnavailable")
    return await response.json()
  } finally {
    clearTimeout(timeout)
  }
}
