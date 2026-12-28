import { describe, expect, it } from "vitest"

import { getCliRetries } from "~/features/Verification/api/cliRetry"
import { extractProbeResults } from "~/features/Verification/api/probeState"
import {
  API_TYPES,
  API_VERIFICATION_REQUEST_PROFILES as CLIENT,
  API_VERIFICATION_MODES as MODES,
  API_VERIFICATION_PROBE_IDS as PROBE,
  API_VERIFICATION_PROBE_STATUSES as STATUS,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification/types"

const failure: ApiVerificationProbeResult = {
  id: PROBE.StructuredOutput,
  status: STATUS.Fail,
  mode: MODES.NonStreaming,
  latencyMs: 42,
  summary: "Tools are required",
  output: { inferredHttpStatus: 400 },
  input: {
    apiType: API_TYPES.OPENAI,
    modelId: "gpt-test",
    prompt: "Return JSON.",
  },
}

describe("CLI retry choices", () => {
  it.each([
    ["Codex CLI client required", CLIENT.Codex, API_TYPES.OPENAI],
    [
      "No Codex CLI, Claude Code is required instead.",
      CLIENT.Claude,
      API_TYPES.ANTHROPIC,
    ],
    [
      "No Codex CLI. Claude Code is required instead.",
      CLIENT.Claude,
      API_TYPES.ANTHROPIC,
    ],
    [
      "No Codex CLI, Claude Code is required.",
      CLIENT.Claude,
      API_TYPES.ANTHROPIC,
    ],
    [
      "No Claude Code, Codex CLI required instead.",
      CLIENT.Codex,
      API_TYPES.OPENAI,
    ],
    ["No tools, Gemini CLI is required", CLIENT.Gemini, API_TYPES.GOOGLE],
    [
      "This endpoint only allows Claude Code clients",
      CLIENT.Claude,
      API_TYPES.ANTHROPIC,
    ],
    ["Only Gemini CLI clients are supported", CLIENT.Gemini, API_TYPES.GOOGLE],
    ["此接口仅支持 Claude Code 客户端", CLIENT.Claude, API_TYPES.ANTHROPIC],
  ])(
    "limits a named requirement to one client: %s",
    (summary, requestProfile, apiType) => {
      expect(
        getCliRetries({ ...failure, summary }).map(({ request }) => request),
      ).toEqual([
        {
          apiType,
          requestProfile,
          requestProfileEnhanced: true,
          mode: MODES.NonStreaming,
          modelId: "gpt-test",
          probePromptOverrides: { [PROBE.StructuredOutput]: "Return JSON." },
        },
      ])
    },
  )

  it.each([
    [400, "Invalid API key. CLI client required"],
    [400, "Insufficient quota. CLI client required"],
    [400, "Tool calls are required. Account balance too low."],
    [400, "Invalid schema for tools.0.function.parameters"],
    [
      400,
      "This site does not support /v1/messages. Use /v1/responses instead.",
    ],
    [400, "This model only supports codex-mini"],
    [400, "The tools field is not supported"],
    [400, "Tools are required to be an array"],
    [400, "This endpoint requires tools to be disabled"],
    [400, "This endpoint requires tool calls to be disabled"],
    [400, "This endpoint does not require tools"],
    [400, "This endpoint does not require Claude Code"],
    [400, "Not only Codex CLI, Claude Code is supported too"],
    [400, "Not only Codex CLI or Claude Code are supported"],
    [
      400,
      "This gateway not only supports Gemini CLI but also allows other clients",
    ],
    [400, "No tools required"],
    [400, "No CLI client required"],
    [400, "No tool calls are required"],
    [400, "No Codex CLI client is required"],
    [400, "No CLI client or tools required"],
    [400, "No tools or CLI clients are required"],
    [400, "No tool calls and CLI client are required"],
    [400, "No Codex CLI or Claude Code client is required"],
    [400, "No Codex CLI, Claude Code, or Gemini CLI is required"],
    [400, "No Codex CLI or Claude Code is required instead."],
    [400, "No Codex CLI, Claude Code required."],
    [400, "No Codex CLI, Claude Code are required."],
    [400, "This endpoint requires tools to be an array"],
    [400, "This endpoint requires tools to be omitted"],
    [400, "This endpoint requires tools to be included as an array"],
    [400, "This endpoint requires tools to be included in an array"],
    [
      400,
      "This endpoint does not require tools to be included in every request",
    ],
    [400, "此接口不需要工具调用"],
    [401, "CLI client required"],
    [403, "CLI client required"],
    [429, "Tools required"],
    [503, "Network error. CLI client required"],
    [undefined, "CLI client required"],
  ])(
    "keeps unrelated or unconfirmed failures unchanged (%s, %s)",
    (status, summary) => {
      expect(
        getCliRetries({
          ...failure,
          summary,
          output: { inferredHttpStatus: status },
        }),
      ).toEqual([])
    },
  )

  it.each([
    ["only supports Codex CLI or Claude Code", [CLIENT.Codex, CLIENT.Claude]],
    [
      "Only Codex CLI or Claude Code is supported",
      [CLIENT.Codex, CLIENT.Claude],
    ],
    [
      "Only Gemini CLI, Codex CLI or Claude Code clients are allowed",
      [CLIENT.Codex, CLIENT.Claude, CLIENT.Gemini],
    ],
    [
      "Only Claude Code or Codex CLI is accepted. Codex CLI is unavailable",
      [CLIENT.Claude],
    ],
    [
      "Not only Codex CLI or Claude Code are supported. Only Gemini CLI is allowed",
      [CLIENT.Gemini],
    ],
    [
      "Only Claude Code is allowed. Not only Codex CLI or Gemini CLI are supported",
      [CLIENT.Claude],
    ],
    [
      "only allows Claude Code or Gemini CLI clients",
      [CLIENT.Claude, CLIENT.Gemini],
    ],
    [
      "only supports Codex CLI, Claude Code or Gemini CLI",
      [CLIENT.Codex, CLIENT.Claude, CLIENT.Gemini],
    ],
    ["only supports Codex CLI. Claude Code is unavailable", [CLIENT.Codex]],
    ["only supports Codex CLI, Claude Code is not supported", [CLIENT.Codex]],
    ["only supports Claude Code, Codex CLI is not allowed", [CLIENT.Claude]],
    [
      "only supports Codex CLI, Claude Code, Gemini CLI is unsupported",
      [CLIENT.Codex, CLIENT.Claude],
    ],
    [
      "requires tools to be included in every request",
      [CLIENT.Codex, CLIENT.Claude, CLIENT.Gemini],
    ],
    [
      "Tool calls are required to be included in the request",
      [CLIENT.Codex, CLIENT.Claude, CLIENT.Gemini],
    ],
    [
      "Tools required, Claude Code is not supported",
      [CLIENT.Codex, CLIENT.Gemini],
    ],
    [
      "This endpoint does not require tools. Only Claude Code is allowed",
      [CLIENT.Claude],
    ],
    ["No tools required. Codex CLI is required", [CLIENT.Codex]],
    [
      "No CLI client or tools required. Only Claude Code is allowed",
      [CLIENT.Claude],
    ],
    [
      "No Codex CLI or Claude Code is required. Tools are required",
      [CLIENT.Codex, CLIENT.Claude, CLIENT.Gemini],
    ],
    [
      "Only Gemini CLI is allowed. No Codex CLI or Claude Code is required",
      [CLIENT.Gemini],
    ],
    [
      "No CLI client required, but tool calls are required",
      [CLIENT.Codex, CLIENT.Claude, CLIENT.Gemini],
    ],
    [
      "No CLI client, tools are required instead.",
      [CLIENT.Codex, CLIENT.Claude, CLIENT.Gemini],
    ],
    [
      "This endpoint requires tools to work",
      [CLIENT.Codex, CLIENT.Claude, CLIENT.Gemini],
    ],
    ["仅支持 Codex CLI 或 Claude Code", [CLIENT.Codex, CLIENT.Claude]],
  ] as const)(
    "offers exactly the listed alternatives for %s",
    (summary, expected) => {
      expect(
        getCliRetries({ ...failure, summary }).map(
          (choice) => choice.request.requestProfile,
        ),
      ).toEqual(expected)
    },
  )

  it("keeps explicit alternatives available even if a different client was selected", () => {
    const choices = getCliRetries({
      ...failure,
      requestProfile: CLIENT.Gemini,
      summary: "Only supports Codex CLI or Claude Code",
    })
    expect(choices.map((choice) => choice.request.requestProfile)).toEqual([
      CLIENT.Codex,
      CLIENT.Claude,
    ])
  })

  it("does not offer enhancement for a client explicitly rejected by a tool requirement", () => {
    expect(
      getCliRetries({
        ...failure,
        requestProfile: CLIENT.Claude,
        summary: "Tools required, Claude Code is not supported",
      }),
    ).toEqual([])
  })

  it("offers enhancement once for the selected client while retaining the original history", () => {
    const original = { ...failure, requestProfile: CLIENT.Codex }
    const choices = getCliRetries(original)
    expect(choices.map(({ request }) => request.requestProfile)).toEqual([
      CLIENT.Codex,
    ])
    expect(
      getCliRetries({ ...original, requestProfileEnhanced: true }),
    ).toEqual([])
    expect(
      extractProbeResults([
        {
          definition: { id: original.id, requiresModelId: true },
          isRunning: false,
          attempts: 2,
          cliRetry: choices[0],
          result: { ...original, status: STATUS.Pass },
        },
      ]),
    ).toEqual([original])
  })

  it("does not offer unsupported search, a different probe, or replay of a summary", () => {
    expect(
      getCliRetries({ ...failure, id: PROBE.WebSearch }).map(
        ({ request }) => request.requestProfile,
      ),
    ).toEqual([CLIENT.Codex, CLIENT.Gemini])
    expect(getCliRetries({ ...failure, id: PROBE.Embedding })).toEqual([])
    expect(getCliRetries({ ...failure, input: undefined })).toEqual([])
  })
})
