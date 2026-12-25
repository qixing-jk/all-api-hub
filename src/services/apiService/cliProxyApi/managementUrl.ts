export class CliProxyApiError extends Error {
  constructor(readonly status?: number) {
    // Management replies may contain credentials: never forward raw bodies.
    super(
      status === undefined
        ? "CLIProxyAPI request failed"
        : `CLIProxyAPI HTTP ${status}`,
    )
    this.name = "CliProxyApiError"
  }
}

/** Accept a deployment root or the released /v0/management setting, including reverse-proxy prefixes. */
export function cliProxyApiManagementUrl(baseUrl: string): URL {
  const url = new URL(baseUrl.trim())
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new CliProxyApiError(400)
  }
  url.search = ""
  url.hash = ""
  const pathname = url.pathname
    .replace(/\/+$/, "")
    .replace(/\/management\.html$/, "")
  url.pathname = pathname.endsWith("/v0/management")
    ? pathname
    : `${pathname}/v0/management`
  return url
}
