import { fetchAnthropicModelIds } from "~/services/aiApi/anthropic"
import { fetchOpenAICompatibleModelIds } from "~/services/aiApi/openaiCompatible"
import type {
  ModelCatalogCapability,
  ModelCatalogResult,
} from "~/services/apiAdapters/contracts/modelCatalog"
import {
  fetchFreeModelNodes,
  type FreeModelNode,
} from "~/services/apiService/freemodel/nodes"
import { normalizeModelDescriptors } from "~/services/models/modelDescriptor"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { isAbortError } from "~/services/verification/aiApiVerification/utils"

import { KNOWN_FREEMODEL_NODES, resolveFreeModelRoutes } from "./routes"

/** Keep route discovery failure distinct from an inference list failure. */
export async function loadFreeModelCatalog(
  baseUrl: string,
  readNodes: () => Promise<FreeModelNode[]>,
  readIds: (route: FreeModelNode) => Promise<string[]>,
  signal?: AbortSignal,
): Promise<ModelCatalogResult> {
  let routes
  let inferenceRouteFallback = false
  try {
    routes = resolveFreeModelRoutes(await readNodes(), baseUrl)
  } catch (error) {
    if (isAbortError(error, signal)) throw error
    routes = resolveFreeModelRoutes(KNOWN_FREEMODEL_NODES, baseUrl)
    inferenceRouteFallback = true
  }
  const lists = await Promise.all(routes.map(readIds))
  const models = normalizeModelDescriptors(lists.flat().map((id) => ({ id })))
  return inferenceRouteFallback
    ? { models, inferenceRouteFallback: true }
    : models
}

/** Discovers key-visible models while keeping console and inference auth separate. */
export const freeModelModelCatalog: ModelCatalogCapability = {
  // Keep discovery independent of unstable frontend-only price tables.
  // Default OpenAI retains the default Claude list; HQ is separate.
  async fetchModels(request, context) {
    const signal = request.abortSignal ?? context?.accountRequest.abortSignal
    return loadFreeModelCatalog(
      request.baseUrl,
      async () => {
        if (!context) throw new Error("Console discovery context unavailable")
        return fetchFreeModelNodes({
          ...context.accountRequest,
          abortSignal: signal,
        })
      },
      (route) =>
        route.apiType === API_TYPES.ANTHROPIC
          ? fetchAnthropicModelIds({
              baseUrl: route.baseUrl,
              apiKey: request.auth.apiKey,
              abortSignal: request.abortSignal,
            })
          : fetchOpenAICompatibleModelIds({
              baseUrl: route.baseUrl,
              apiKey: request.auth.apiKey,
              abortSignal: request.abortSignal,
            }),
      signal,
    )
  },
}
