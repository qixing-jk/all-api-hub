import { isRecord } from "~/utils/core/object"

export type RouterParkIdentity = {
  /** Account UUID; it is also the console route segment. */
  id: string
  username: string
  email?: string
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * `/api/auth/session` is the NextAuth session the site itself uses for every
 * logged-in page. Anonymous browsers receive `null` (or an empty object).
 */
export function parseRouterParkIdentity(
  body: unknown,
): RouterParkIdentity | null {
  if (!isRecord(body)) return null
  const user = body.user
  if (
    !isRecord(user) ||
    typeof user.id !== "string" ||
    !UUID_PATTERN.test(user.id.trim())
  )
    return null
  const username =
    typeof user.name === "string" && user.name.trim()
      ? user.name.trim()
      : typeof user.email === "string" && user.email.trim()
        ? user.email.trim()
        : ""
  if (!username) return null
  return {
    id: user.id.trim(),
    username,
    ...(typeof user.email === "string" && user.email.trim()
      ? { email: user.email.trim() }
      : {}),
  }
}
