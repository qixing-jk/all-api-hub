import { isRecord } from "~/utils/core/object"

import { WORKBUDDY_CONSOLE } from "./constants"

/** Identity and billing reads use the same success envelope. */
export function readWorkBuddyData(body: unknown) {
  return isRecord(body) &&
    body.code === WORKBUDDY_CONSOLE.Success &&
    isRecord(body.data)
    ? body.data
    : null
}
