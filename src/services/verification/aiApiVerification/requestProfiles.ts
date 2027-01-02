import {
  createHeaderOverrideFetch,
  fetchWithHeaderOverrides,
  normalizeHeaderOverrides,
} from "~/services/apiTransport/headerOverrides"
import { API_VERIFICATION_REQUEST_PROFILES } from "~/services/verification/aiApiVerification/types"

import {
  CLAUDE_CLI_VERSION,
  prepareClaudeProfileRequest,
} from "./claudeRequestProfile"
import {
  API_TYPES,
  type ApiVerificationApiType,
  type ApiVerificationRequestProfile,
} from "./types"
import {
  VERIFICATION_TOOL_CHOICES,
  VERIFY_TOOL_DESCRIPTION,
  VERIFY_TOOL_INPUT_SCHEMA,
  VERIFY_TOOL_NAME,
} from "./verificationToolSchema"

const CODEX_HEADERS = {
  Session: "session-id",
  Thread: "thread-id",
  Window: "x-codex-window-id",
  Turn: "x-codex-turn-metadata",
} as const
const OPENCODE_PRODUCT_USER_AGENT = "All-API-Hub/4.17.0 (OpenCode-compatible)"

const VERIFICATION_REQUEST_PROFILE_API_TYPES = {
  [API_VERIFICATION_REQUEST_PROFILES.Codex]: API_TYPES.OPENAI,
  [API_VERIFICATION_REQUEST_PROFILES.Claude]: API_TYPES.ANTHROPIC,
  [API_VERIFICATION_REQUEST_PROFILES.Gemini]: API_TYPES.GOOGLE,
  [API_VERIFICATION_REQUEST_PROFILES.OpenCode]: API_TYPES.OPENAI_COMPATIBLE,
} as const

/** Validate optional profile metadata read from persisted verification results. */
export function isVerificationRequestProfile(
  value: unknown,
): value is ApiVerificationRequestProfile {
  return (
    value === API_VERIFICATION_REQUEST_PROFILES.Default ||
    value === API_VERIFICATION_REQUEST_PROFILES.Codex ||
    value === API_VERIFICATION_REQUEST_PROFILES.Claude ||
    value === API_VERIFICATION_REQUEST_PROFILES.Gemini ||
    value === API_VERIFICATION_REQUEST_PROFILES.OpenCode
  )
}

/** Default protocol applied when selecting a client preset; users may override it. */
export function getVerificationRequestProfileApiType(
  profile: ApiVerificationRequestProfile,
) {
  return profile === API_VERIFICATION_REQUEST_PROFILES.Default
    ? undefined
    : VERIFICATION_REQUEST_PROFILE_API_TYPES[profile]
}

export type CliConnection = {
  requestProfile?: ApiVerificationRequestProfile
  apiType: ApiVerificationApiType
}

/** A manual protocol override keeps the selected transport without adding CLI tools. */
export function matchesCliProtocol({ requestProfile, apiType }: CliConnection) {
  return (
    requestProfile != null &&
    getVerificationRequestProfileApiType(requestProfile) === apiType
  )
}

const GOOGLE_FUNCTION_CALLING_MODE = { Auto: "AUTO" } as const

/** Only raw identity challenges bypass the SDK's native tool serialization. */
export function getRawCliTools(connection: CliConnection) {
  if (!matchesCliProtocol(connection)) return {}
  const tool = { name: VERIFY_TOOL_NAME, description: VERIFY_TOOL_DESCRIPTION }
  switch (connection.apiType) {
    case API_TYPES.ANTHROPIC:
      return {
        tools: [{ ...tool, input_schema: VERIFY_TOOL_INPUT_SCHEMA }],
        tool_choice: { type: VERIFICATION_TOOL_CHOICES.Auto },
      }
    case API_TYPES.GOOGLE:
      return {
        tools: [
          {
            functionDeclarations: [
              { ...tool, parametersJsonSchema: VERIFY_TOOL_INPUT_SCHEMA },
            ],
          },
        ],
        toolConfig: {
          functionCallingConfig: { mode: GOOGLE_FUNCTION_CALLING_MODE.Auto },
        },
      }
    case API_TYPES.OPENAI:
      return {
        tools: [
          { type: "function", ...tool, parameters: VERIFY_TOOL_INPUT_SCHEMA },
        ],
        tool_choice: VERIFICATION_TOOL_CHOICES.Auto,
      }
    default:
      return {}
  }
}

/** Ordinary requests omit simulation metadata at every UI dispatch boundary. */
export function getVerificationRequestProfileOptions(
  profile: ApiVerificationRequestProfile,
  enhanced: boolean,
): {
  requestProfile?: ApiVerificationRequestProfile
  requestProfileEnhanced?: true
} {
  return profile === API_VERIFICATION_REQUEST_PROFILES.Default
    ? {}
    : {
        requestProfile: profile,
        ...(enhanced ? { requestProfileEnhanced: true } : {}),
      }
}

/** JSON escapes use UTF-16 code units, including both halves of a surrogate pair. */
function serializeTurnHeader(turn: Record<string, unknown>) {
  return JSON.stringify(turn).replace(
    /[^\x20-\x7e]/g,
    (unit) => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0"),
  )
}

/** Gateways can echo individual fields or embed the header in escaped client_metadata. */
function codexTurnIdentifiers(header: string) {
  try {
    const turn = JSON.parse(header)
    return [
      turn?.installation_id,
      turn?.session_id,
      turn?.thread_id,
      turn?.window_id,
      turn?.turn_id,
      turn?.root_turn_id,
    ].filter((value): value is string => typeof value === "string")
  } catch {
    // A non-JSON override remains protected verbatim. Leave validation to the transport.
    return []
  }
}

/**
 * API-key client fingerprints pinned in .scratch/cli-request-simulation/research.md.
 * Identities are generated for this probe, never copied from a logged-in client.
 */
export function prepareVerificationProfileHeaders(
  profile: ApiVerificationRequestProfile | undefined,
  overrides?: Record<string, string>,
  modelId?: string,
  enhanced = false,
): {
  requestHeaders?: Record<string, string>
  sensitiveHeaderValues?: string[]
} {
  if (!profile || profile === API_VERIFICATION_REQUEST_PROFILES.Default)
    return { requestHeaders: overrides }
  const sessionId = crypto.randomUUID()
  const custom = normalizeHeaderOverrides(overrides)
  // Public fingerprints such as "cli" and "0" occur in ordinary diagnostics.
  // User overrides remain private even when they replace a fingerprint.
  const prepare = (
    fingerprint: Record<string, string>,
    identifiers: Record<string, string> = {},
  ) => ({
    requestHeaders: { ...fingerprint, ...identifiers, ...custom },
    sensitiveHeaderValues: Object.values({ ...identifiers, ...custom }),
  })
  if (profile === API_VERIFICATION_REQUEST_PROFILES.Gemini) {
    // Preserve printable model paths and version tags in the CLI fingerprint.
    const model = (modelId ?? "").replace(/[^\x20-\x7e]+/g, encodeURIComponent)
    return prepare({
      "user-agent": `GeminiCLI/0.65.0/${model} (win32; x64; cli)`,
    })
  }
  if (profile === API_VERIFICATION_REQUEST_PROFILES.OpenCode) {
    return prepare(
      { "user-agent": OPENCODE_PRODUCT_USER_AGENT },
      { "x-opencode-session": sessionId },
    )
  }
  if (profile === API_VERIFICATION_REQUEST_PROFILES.Claude) {
    return prepare(
      {
        "user-agent": `claude-cli/${CLAUDE_CLI_VERSION} (external, cli)`,
        ...(enhanced
          ? {
              "x-stainless-lang": "js",
              "x-stainless-package-version": "0.128.0",
              "x-stainless-os": "Windows",
              "x-stainless-arch": "x64",
              "x-stainless-runtime": "node",
              "x-stainless-runtime-version": "v26.3.0",
              "x-stainless-retry-count": "0",
              "x-stainless-timeout": "600",
            }
          : {}),
        "x-app": "cli",
        "anthropic-version": "2023-06-01",
      },
      { "x-claude-code-session-id": sessionId },
    )
  }
  const threadId = enhanced
    ? (custom?.[CODEX_HEADERS.Thread] ?? sessionId)
    : sessionId
  const effectiveSessionId = enhanced
    ? (custom?.[CODEX_HEADERS.Session] ?? sessionId)
    : sessionId
  const windowId = custom?.[CODEX_HEADERS.Window] ?? `${threadId}:0`
  const turnId = crypto.randomUUID()
  const turnMetadata = enhanced
    ? serializeTurnHeader({
        installation_id: crypto.randomUUID(),
        session_id: effectiveSessionId,
        thread_id: threadId,
        window_id: windowId,
        window_number: 0,
        turn_id: turnId,
        root_turn_id: turnId,
        request_kind: "turn",
        history_initialization: "new",
        model: modelId,
        turn_started_at_unix_ms: Date.now(),
      })
    : undefined
  const prepared = prepare(
    {
      "user-agent": "codex_cli_rs/0.164.0 (Windows 10.0; x86_64)",
      originator: "codex_cli_rs",
    },
    {
      [CODEX_HEADERS.Session]: effectiveSessionId,
      [CODEX_HEADERS.Thread]: threadId,
      "x-client-request-id": enhanced ? threadId : crypto.randomUUID(),
      ...(turnMetadata ? { [CODEX_HEADERS.Turn]: turnMetadata } : {}),
      [CODEX_HEADERS.Window]: windowId,
    },
  )
  const turn = prepared.requestHeaders[CODEX_HEADERS.Turn]
  if (enhanced && turn)
    prepared.sensitiveHeaderValues.push(...codexTurnIdentifiers(turn))
  return prepared
}

/** Transport-only callers do not need the probe's diagnostic metadata. */
export function createVerificationProfileHeaders(
  ...args: Parameters<typeof prepareVerificationProfileHeaders>
) {
  return prepareVerificationProfileHeaders(...args).requestHeaders
}

/** Keep the user's other credential overrides outside OpenCode conversation routes. */
export function omitOpenCodeConversationHeaders(
  profile: ApiVerificationRequestProfile | undefined,
  requestHeaders?: Record<string, string>,
) {
  if (profile !== API_VERIFICATION_REQUEST_PROFILES.OpenCode)
    return requestHeaders
  return Object.fromEntries(
    Object.entries(requestHeaders ?? {}).filter(
      ([name]) =>
        name.toLowerCase() !== "x-opencode-session" &&
        (name.toLowerCase() !== "user-agent" ||
          requestHeaders?.[name] !== OPENCODE_PRODUCT_USER_AGENT),
    ),
  )
}

/** Keep OpenCode's client fingerprint on its conversation requests only. */
export function createVerificationScopedHeaderFetch(
  profile: ApiVerificationRequestProfile | undefined,
  requestHeaders?: Record<string, string>,
) {
  if (profile !== API_VERIFICATION_REQUEST_PROFILES.OpenCode)
    return createHeaderOverrideFetch(requestHeaders)
  const omitUserAgentWhenUnavailable =
    import.meta.env.BROWSER === "safari" &&
    requestHeaders?.["user-agent"] === OPENCODE_PRODUCT_USER_AGENT
  const ordinaryFetch = createHeaderOverrideFetch(
    omitOpenCodeConversationHeaders(profile, requestHeaders),
  )
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    return url.hostname === "opencode.ai" &&
      (url.pathname.endsWith("/chat/completions") ||
        url.pathname.endsWith("/responses"))
      ? fetchWithHeaderOverrides(input, init, requestHeaders, {
          omitUserAgentWhenUnavailable,
        })
      : ordinaryFetch(input, init)
  }
}

/** Preserve the SDK's response parsing and the existing isolated header transport. */
export function createVerificationProfileFetch(
  fetch: typeof globalThis.fetch,
  params: {
    requestProfileEnhanced?: boolean
    requestProfile?: ApiVerificationRequestProfile
    requestHeaders?: Record<string, string>
  },
): typeof globalThis.fetch {
  if (
    !params.requestProfile ||
    params.requestProfile === API_VERIFICATION_REQUEST_PROFILES.Default ||
    params.requestProfile === API_VERIFICATION_REQUEST_PROFILES.OpenCode
  )
    return fetch
  return async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const isCodex =
      params.requestProfile === API_VERIFICATION_REQUEST_PROFILES.Codex &&
      url.pathname.endsWith("/responses")
    const isClaude =
      params.requestProfile === API_VERIFICATION_REQUEST_PROFILES.Claude &&
      url.pathname.endsWith("/messages")
    const isGemini =
      params.requestProfile === API_VERIFICATION_REQUEST_PROFILES.Gemini &&
      params.requestProfileEnhanced &&
      /:(streamGenerateContent|generateContent)$/.test(url.pathname)
    if (request.method !== "POST" || (!isCodex && !isClaude && !isGemini)) {
      return fetch(input, init)
    }
    const body = await request.clone().json()
    const headers = new Headers(params.requestHeaders)
    if (isGemini) {
      body.systemInstruction = {
        ...body.systemInstruction,
        parts: [
          {
            text: "You are Gemini CLI, a command-line interface for Gemini. Perform only the requested verification task with the provided tools.",
          },
          ...(body.systemInstruction?.parts ?? []),
        ],
      }
      return fetch(new Request(request, { body: JSON.stringify(body) }))
    }
    if (isClaude) {
      const prepared = await prepareClaudeProfileRequest(
        request,
        body,
        headers,
        params.requestProfileEnhanced === true,
      )
      return fetch(prepared.url, {
        ...init,
        method: request.method,
        headers: prepared.headers,
        signal: request.signal,
        body: prepared.body,
      })
    }
    body.store = false
    body.include = [
      ...new Set([...(body.include ?? []), "reasoning.encrypted_content"]),
    ]
    body.client_metadata = {
      ...body.client_metadata,
      session_id: headers.get(CODEX_HEADERS.Session),
      thread_id: headers.get(CODEX_HEADERS.Thread),
      [CODEX_HEADERS.Window]: headers.get(CODEX_HEADERS.Window),
    }
    if (params.requestProfileEnhanced) {
      const turn = headers.get(CODEX_HEADERS.Turn)
      if (turn) {
        body.client_metadata[CODEX_HEADERS.Turn] = turn
        body.client_metadata["x-codex-installation-id"] =
          JSON.parse(turn).installation_id
      }
      body.prompt_cache_key = headers.get(CODEX_HEADERS.Session)
      body.input = [
        {
          type: "message",
          role: "developer",
          content: [
            {
              type: "input_text",
              text: "You are a coding agent running in the Codex CLI, a terminal-based coding assistant. Perform only the requested verification task with the provided tools.",
            },
          ],
        },
        ...(typeof body.input === "string"
          ? [
              {
                role: "user",
                content: [{ type: "input_text", text: body.input }],
              },
            ]
          : (body.input ?? [])),
      ]
    }
    return fetch(new Request(request, { body: JSON.stringify(body) }))
  }
}
