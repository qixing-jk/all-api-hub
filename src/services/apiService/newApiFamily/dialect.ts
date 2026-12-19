import { isQulinkBaseUrl } from "~/services/accountSiteDefinitions/deployments"

export { isQulinkBaseUrl }

const QULINK_ROUTES = new Map([
  ["/api/user/aff", "/api/dist/aff"],
  ["/api/user/models", "/api/dist/site/models"],
  ["/api/log/self", "/api/dist/user/logs"],
  ["/api/log/self/stat", "/api/dist/user/logs/stat"],
])
const QULINK_TOKEN_ROUTES = new Map([
  ["GET", "/api/dist/token/list"],
  ["POST", "/api/dist/token/create"],
])

/** Resolve a New API-family route using the Qulink endpoint dialect. */
export function resolveNewApiFamilyEndpoint(
  baseUrl: string,
  endpoint: string,
  method = "GET",
): string {
  if (!isQulinkBaseUrl(baseUrl)) return endpoint
  const [path = "", query] = endpoint.split("?", 2)
  if (
    path === "/api/status" ||
    !path.startsWith("/api/") ||
    path.startsWith("/api/dist/") ||
    path.startsWith("/api/points/")
  )
    return endpoint

  const normalizedMethod = method.toUpperCase()
  const route =
    path === "/api/token" || path === "/api/token/"
      ? QULINK_TOKEN_ROUTES.get(normalizedMethod)
      : QULINK_ROUTES.get(path)
  const resolvedPath = route ?? `/api/dist/${path.slice("/api/".length)}`

  return query === undefined ? resolvedPath : `${resolvedPath}?${query}`
}
