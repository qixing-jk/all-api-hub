import { SITE_TYPES } from "~/constants/siteType"
import { GPTGOD_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { fetchApi } from "~/services/apiTransport/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { isRecord } from "~/utils/core/object"

import { GPTGOD_ENDPOINTS } from "./constants"
import { invalidGptGodResponse } from "./transport"

/** Group details carry the model multipliers and credit prices used by the console. */
export async function fetchGptGodPublicCatalog(abortSignal?: AbortSignal) {
  const read = async (endpoint: string) => {
    const body = await fetchApi<unknown>(
      {
        baseUrl: GPTGOD_WEB_ORIGIN,
        siteType: SITE_TYPES.GPTGOD,
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        auth: { authType: AuthTypeEnum.None },
        abortSignal,
      },
      {
        endpoint,
        currentTabTransport: "disabled",
        options: { cache: "no-store", credentials: "omit" },
      },
      false,
    )
    if (!isRecord(body) || body.code !== 0)
      throw invalidGptGodResponse(endpoint)
    return body.data
  }
  const [models, groups] = await Promise.all([
    read(GPTGOD_ENDPOINTS.Models),
    read(GPTGOD_ENDPOINTS.Groups),
  ])
  if (!Array.isArray(models))
    throw invalidGptGodResponse(GPTGOD_ENDPOINTS.Models)
  if (!Array.isArray(groups))
    throw invalidGptGodResponse(GPTGOD_ENDPOINTS.Groups)

  const summaries = groups.map((group: unknown) => {
    if (
      !isRecord(group) ||
      typeof group.code !== "string" ||
      !group.code.trim() ||
      group.code === "." ||
      group.code === ".." ||
      !Array.isArray(group.models)
    )
      throw invalidGptGodResponse(GPTGOD_ENDPOINTS.Groups)
    return {
      code: group.code,
      name: group.name,
      is_default: group.is_default,
      models: group.models as unknown[],
    }
  })
  const details = await Promise.allSettled(
    summaries.map(async ({ code }) => {
      const endpoint = `${GPTGOD_ENDPOINTS.Groups}/${encodeURIComponent(code)}`
      const detail = await read(endpoint)
      if (
        !isRecord(detail) ||
        detail.code !== code ||
        !Array.isArray(detail.pricing)
      )
        throw invalidGptGodResponse(endpoint)
      return {
        multiplier: detail.multiplier,
        pricing: detail.pricing as unknown[],
      }
    }),
  )
  abortSignal?.throwIfAborted()
  const failure = details.find((entry) => entry.status === "rejected")
  if (failure && details.every((entry) => entry.status === "rejected"))
    throw failure.reason
  return {
    models: models as unknown[],
    groups: summaries.map((summary, index) => {
      const detail = details[index]
      return {
        summary,
        detail: detail?.status === "fulfilled" ? detail.value : undefined,
      }
    }),
  }
}
