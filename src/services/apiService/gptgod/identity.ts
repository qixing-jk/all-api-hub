import { isRecord } from "~/utils/core/object"

/**
 * GPT-GOD answers an unauthenticated `GET /api/user/info?lite=1` with HTTP 200
 * and a public subset (`activity_config`, `feature`, `models`, `settings`,
 * `suggest_models`) — the envelope alone never proves a login. `uid` and
 * `email` only appear for the authenticated account.
 */
export function parseGptGodIdentity(body: unknown) {
  if (!isRecord(body) || body.code !== 0 || !isRecord(body.data)) return null
  const user = body.data
  const uid =
    typeof user.uid === "number" &&
    Number.isSafeInteger(user.uid) &&
    user.uid > 0
      ? String(user.uid)
      : typeof user.uid === "string" && user.uid.trim()
        ? user.uid.trim()
        : ""
  const email = typeof user.email === "string" ? user.email.trim() : ""
  if (!uid || !email) return null
  return { id: uid, username: email, access_token: null }
}
