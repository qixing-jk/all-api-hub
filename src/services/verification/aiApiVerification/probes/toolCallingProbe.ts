import { nowMs, okLatency } from "../probeTiming"
import { createModel } from "../providers"
import {
  API_VERIFICATION_MODES,
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
} from "../types"
import type { ApiVerificationProbeResult } from "../types"
import { getProbeFailureDetails, getProbeSecrets, isAbortError } from "../utils"
import { verificationTools } from "../verificationTool"
import {
  VERIFICATION_TOOL_CHOICES,
  VERIFY_TOOL_DESCRIPTION,
  VERIFY_TOOL_INPUT_SCHEMA,
  VERIFY_TOOL_NAME,
} from "../verificationToolSchema"
import { runProbeGeneration } from "./probeGeneration"
import { resolveProbePrompt } from "./probePrompts"
import {
  getGenerationConnection,
  type GenerationProbeParams,
} from "./probeTransport"

const TOOL_PREVIEW_LIMIT = 20

/**
 * Check whether the verification tool was called in the AI SDK result.
 */
function toolCalled(result: {
  toolCalls?: Array<{ toolName?: string }>
  toolResults?: Array<{ toolName?: string }>
}): boolean {
  return (
    (result.toolCalls ?? []).some(
      (call) => call.toolName === VERIFY_TOOL_NAME,
    ) ||
    (result.toolResults ?? []).some(
      (call) => call.toolName === VERIFY_TOOL_NAME,
    )
  )
}

/**
 * Tool/function calling probe.
 */
export async function runToolCallingProbe(
  params: GenerationProbeParams,
): Promise<ApiVerificationProbeResult> {
  const startedAt = nowMs()
  const mode = params.mode ?? API_VERIFICATION_MODES.Streaming
  const secretsToRedact = getProbeSecrets(params)
  const prompt = resolveProbePrompt(
    API_VERIFICATION_PROBE_IDS.ToolCalling,
    params.probePromptOverrides,
  )!

  const input = {
    apiType: params.apiType,
    baseUrl: params.baseUrl,
    modelId: params.modelId,
    prompt,
    tool: {
      name: VERIFY_TOOL_NAME,
      description: VERIFY_TOOL_DESCRIPTION,
      inputSchema: VERIFY_TOOL_INPUT_SCHEMA,
    },
    toolChoice: VERIFICATION_TOOL_CHOICES.Required,
  }

  try {
    const model = createModel(getGenerationConnection(params))

    const result = await runProbeGeneration(
      {
        model,
        prompt,
        tools: verificationTools,
        toolChoice: input.toolChoice,
        onProgress: params.onProgress,
        abortSignal: params.abortSignal,
      },
      mode,
      secretsToRedact,
    )

    const called = toolCalled(result)
    return {
      id: API_VERIFICATION_PROBE_IDS.ToolCalling,
      mode,
      status: called
        ? API_VERIFICATION_PROBE_STATUSES.Pass
        : API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: okLatency(startedAt),
      summary: called
        ? "Tool call succeeded"
        : "No tool call detected (model may not support tools)",
      summaryKey: called
        ? "verifyDialog.summaries.toolCallSucceeded"
        : "verifyDialog.summaries.noToolCallDetected",
      input,
      output: {
        text: result.text ?? null,
        toolCalls: (result.toolCalls ?? []).slice(0, TOOL_PREVIEW_LIMIT),
        toolResults: (result.toolResults ?? []).slice(0, TOOL_PREVIEW_LIMIT),
      },
    }
  } catch (error) {
    if (isAbortError(error, params.abortSignal)) {
      throw error
    }

    const { output, ...failure } = getProbeFailureDetails(
      error,
      secretsToRedact,
    )
    return {
      id: API_VERIFICATION_PROBE_IDS.ToolCalling,
      mode,
      status: API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: okLatency(startedAt),
      ...failure,
      summary: failure.summary || "Request failed",
      input,
      output,
    }
  }
}
