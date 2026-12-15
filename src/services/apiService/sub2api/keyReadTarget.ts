import { SITE_TYPES } from "~/constants/siteType"
import type { TempWindowFetchParams } from "~/types/tempWindowFetch"
import { tryParseHttpUrl } from "~/utils/core/urlParsing"

import { SUB2API_KEYS_ENDPOINT } from "./type"

/** Match only the inventory and numeric detail endpoints on the session's deployment. */
export function isSub2ApiKeyReadTarget({
  siteType,
  originUrl,
  fetchUrl,
}: Pick<TempWindowFetchParams, "siteType" | "originUrl" | "fetchUrl">) {
  if (siteType !== SITE_TYPES.SUB2API) return false
  const base = tryParseHttpUrl(originUrl)
  const target = tryParseHttpUrl(fetchUrl)
  if (!base || !target || target.origin !== base.origin) return false
  const inventory = base.pathname.replace(/\/+$/u, "") + SUB2API_KEYS_ENDPOINT
  return target.pathname.replace(/\/\d+$/u, "") === inventory
}
