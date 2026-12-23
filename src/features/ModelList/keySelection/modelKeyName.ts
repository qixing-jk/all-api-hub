import { getDefaultAccountKeyName } from "~/services/accounts/keys/accountKeyNames"
import { isQulinkSiteType } from "~/services/accountSiteDefinitions/deployments"
import { POINTS_KEY_NAME_MAX_LENGTH } from "~/services/apiAdapters/newApi/keys/qulinkKeyFields"

/** Fit the generated hint to Qulink's editor without shortening the route selection. */
export function modelKeyName(siteType: string, group: string) {
  const name = getDefaultAccountKeyName(group)
  if (!isQulinkSiteType(siteType)) return name
  const excess = [...name].length - POINTS_KEY_NAME_MAX_LENGTH
  if (excess <= 0) return name

  // Retain both ends of the ID and the automatic-name suffix.
  const id = [...group.trim()]
  const kept = id.length - excess - 1
  const left = Math.floor(kept / 2)
  return getDefaultAccountKeyName(
    id.slice(0, left).join("") + "…" + id.slice(left - kept).join(""),
  )
}
