import { normalizeUrlForOriginKey } from "~/utils/core/urlParsing"

/** Shared by the per-origin queue, repair results and their follow-up actions. */
export function getOriginKey(siteUrl: string): string {
  return normalizeUrlForOriginKey(siteUrl, {
    lowerCase: true,
    stripTrailingSlashes: false,
  })
}
