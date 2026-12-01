import { isRecord } from "~/utils/core/object"

export const CUBENCE_ME_ENDPOINT = "/api/v1/auth/me"

type ActiveCubenceUser = Record<string, unknown> & { id: number }

/** Parse the live session identity shared by account reads and browser observation. */
export function parseActiveCubenceUser(
  body: unknown,
): ActiveCubenceUser | null {
  const user = isRecord(body) ? body.user : undefined
  if (
    !isRecord(user) ||
    user.active !== true ||
    typeof user.id !== "number" ||
    !Number.isSafeInteger(user.id) ||
    user.id <= 0
  )
    return null
  return user as ActiveCubenceUser
}
