import type { UserInfo } from "~/services/apiAdapters/contracts/accountBootstrap"
import { isRecord } from "~/utils/core/object"

import { WORKBUDDY_CONSOLE } from "./constants"
import { readWorkBuddyData } from "./response"

/** Enterprise identities cannot authorize personal billing reads. */
export function isWorkBuddyEnterprise(body: unknown) {
  if (!isRecord(body) || !isRecord(body.data)) return false
  const { type, enterpriseId } = body.data
  return Boolean((type && type !== WORKBUDDY_CONSOLE.Personal) || enterpriseId)
}

/** The console defaults missing type to personal. Never select an enterprise wallet. */
export function parseWorkBuddyIdentity(body: unknown): UserInfo | null {
  const data = readWorkBuddyData(body)
  if (!data || isWorkBuddyEnterprise(body)) return null
  const { uid, nickname } = data
  const id =
    typeof uid === "string"
      ? uid.trim()
      : typeof uid === "number" && Number.isSafeInteger(uid) && uid > 0
        ? String(uid)
        : ""
  if (!id) return null
  return {
    id,
    username:
      typeof nickname === "string" && nickname.trim() ? nickname.trim() : id,
    access_token: null,
  }
}
