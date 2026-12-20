export const HTTP_METHODS = {
  Get: "GET",
  Head: "HEAD",
  Options: "OPTIONS",
  Post: "POST",
} as const

const SAFE_HTTP_METHODS = new Set<string>([
  HTTP_METHODS.Get,
  HTTP_METHODS.Head,
  HTTP_METHODS.Options,
])

/** Tests an already normalized method without changing the caller's input policy. */
export function isSafeHttpMethod(method: string): boolean {
  return SAFE_HTTP_METHODS.has(method)
}
