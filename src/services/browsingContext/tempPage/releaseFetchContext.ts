import { removeTempWindowCookieRule } from "~/utils/browser/dnrCookieInjector"

import type { TempContextReleaseOptions } from "./contracts"

/** Retire the tab before the next task can inherit a failed Cookie override. */
export async function releaseFetchContext(
  ruleIds: Set<number>,
  release: (options?: TempContextReleaseOptions) => Promise<void>,
) {
  const removed = await Promise.all(
    [...ruleIds].map((id) => removeTempWindowCookieRule(id)),
  )
  if (removed.every(Boolean)) {
    await release()
  } else {
    await release({ forceClose: true, reason: "cookieRuleRemovalFailed" })
  }
}
