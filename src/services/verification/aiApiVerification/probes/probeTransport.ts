import { toVersionedProtocolMount } from "~/services/aiApi/protocolAddress"

import type { VerificationProgressCallback } from "../generationProgress"
import { createVerificationScopedHeaderFetch } from "../requestProfiles"
import type {
  ApiVerificationApiType,
  ApiVerificationMode,
  ApiVerificationProbePromptOverrides,
  ApiVerificationRequestProfile,
} from "../types"
import type { ProbeCredentials } from "../utils"

export type ModelProbeParams = ProbeCredentials & {
  baseUrl: string
  apiType: ApiVerificationApiType
  modelId: string
  requestProfile?: ApiVerificationRequestProfile
  probePromptOverrides?: ApiVerificationProbePromptOverrides
  abortSignal?: AbortSignal
}

export type GenerationProbeParams = ModelProbeParams & {
  requestProfile?: ApiVerificationRequestProfile
  requestProfileEnhanced?: boolean
  mode?: ApiVerificationMode
  onProgress?: VerificationProgressCallback
}

/** Forward only the model connection, keeping diagnostics and progress local. */
export function getGenerationConnection(params: GenerationProbeParams) {
  return {
    baseUrl: params.baseUrl,
    apiKey: params.apiKey,
    ...(params.requestHeaders ? { requestHeaders: params.requestHeaders } : {}),
    apiType: params.apiType,
    requestProfile: params.requestProfile,
    requestProfileEnhanced: params.requestProfileEnhanced,
    modelId: params.modelId,
  }
}

export const PROBE_PATHS = {
  Video: "/video/generations",
  Rerank: "/rerank",
  Decision: "/decisions",
} as const

/** Preserve protocol mounts and credential overrides for direct JSON probes. */
export function getProbeUrl(params: ModelProbeParams, path: string): string {
  const mount = toVersionedProtocolMount(params.apiType, params.baseUrl)
  if (!mount) throw new Error("Invalid protocol API base URL")
  return `${mount.replace(/\/+$/, "")}${path}`
}

/** Submit once; callers own response validation and asynchronous task polling. */
export async function postProbeJson(
  params: ModelProbeParams,
  path: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  const customFetch = createVerificationScopedHeaderFetch(
    params.requestProfile,
    params.requestHeaders,
  )
  const response = await customFetch(getProbeUrl(params, path), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: params.abortSignal,
  })
  if (!response.ok) {
    const errorText = await response.text().catch(() => "")
    throw new Error(
      `HTTP ${response.status} ${response.statusText}${errorText ? `: ${errorText.slice(0, 160)}` : ""}`,
    )
  }
  return response.json().catch(() => null)
}
