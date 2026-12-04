import type { CCSwitchApp } from "~/services/integrations/ccSwitch"

export const CCSWITCH_API_FORMATS = [
  "anthropic",
  "openai_chat",
  "openai_responses",
  "gemini_native",
] as const

export type CCSwitchFormat = (typeof CCSWITCH_API_FORMATS)[number]

export const CCSWITCH_FORMATS_BY_APP: Record<
  CCSwitchApp,
  readonly CCSwitchFormat[]
> = {
  claude: CCSWITCH_API_FORMATS,
  "claude-desktop": CCSWITCH_API_FORMATS,
  codex: ["anthropic", "openai_chat", "openai_responses"],
  gemini: ["gemini_native"],
  agy: ["gemini_native"],
  pi: CCSWITCH_API_FORMATS,
  mcode: ["anthropic", "openai_chat", "openai_responses"],
  kimi: CCSWITCH_API_FORMATS,
  dsh: ["anthropic", "openai_chat", "openai_responses"],
  omp: CCSWITCH_API_FORMATS,
  grokbuild: ["anthropic", "openai_chat", "openai_responses"],
  hermes: ["anthropic", "openai_chat", "openai_responses"],
  opencode: CCSWITCH_API_FORMATS,
  openclaw: CCSWITCH_API_FORMATS,
}

export const CCSWITCH_FORMAT_DEFAULTS: Record<CCSwitchApp, CCSwitchFormat> = {
  claude: "anthropic",
  "claude-desktop": "anthropic",
  codex: "openai_responses",
  gemini: "gemini_native",
  agy: "gemini_native",
  pi: "openai_chat",
  mcode: "openai_chat",
  kimi: "openai_chat",
  dsh: "openai_chat",
  omp: "openai_chat",
  grokbuild: "openai_responses",
  hermes: "openai_chat",
  opencode: "openai_chat",
  openclaw: "openai_chat",
}

const appsRequiringModel = new Set<CCSwitchApp>([
  "pi",
  "mcode",
  "kimi",
  "dsh",
  "omp",
])

const appMinimumVersions: Partial<Record<CCSwitchApp, string>> = {
  "claude-desktop": "4.0.26",
  pi: "4.0.10",
  mcode: "4.0.26",
  kimi: "4.0.26",
  dsh: "4.0.26",
  omp: "4.0.26",
}

export const isCCSwitchFormatSupported = (
  app: CCSwitchApp,
  format: string,
): format is CCSwitchFormat =>
  CCSWITCH_FORMATS_BY_APP[app].includes(format as CCSwitchFormat)

export const ccSwitchFormatRequiresModel = (
  app: CCSwitchApp,
  format: CCSwitchFormat,
) =>
  appsRequiringModel.has(app) ||
  (app === "claude-desktop" && format !== "anthropic")

export const ccSwitchFormatUsesLocalRouting = (
  app: CCSwitchApp,
  format: CCSwitchFormat,
) => {
  if (app === "claude-desktop") return format !== "anthropic"
  if (app === "claude") return format !== "anthropic"
  if (app === "codex") return format !== "openai_responses"
  return app === "grokbuild" && format !== "openai_responses"
}

export const ccSwitchFormatRequiredVersion = (
  app: CCSwitchApp,
  format: CCSwitchFormat,
) => {
  const appMinimum = appMinimumVersions[app]
  if (format !== CCSWITCH_FORMAT_DEFAULTS[app]) return appMinimum ?? "4.0.10"
  return appMinimum ?? null
}

export const ccSwitchProtocolField = (app: CCSwitchApp) => {
  switch (app) {
    case "opencode":
      return "npm"
    case "openclaw":
    case "pi":
    case "omp":
    case "mcode":
    case "dsh":
      return "api"
    case "kimi":
      return "type"
    case "hermes":
      return "api_mode"
    default:
      return "apiFormat"
  }
}

export const isClaudeDesktopModelMapping = (
  app: CCSwitchApp,
  format: CCSwitchFormat,
  model: string,
) =>
  app === "claude-desktop" &&
  (format !== "anthropic" ||
    (!!model.trim() && !/^claude-(sonnet|opus|haiku|fable)-/.test(model)))
