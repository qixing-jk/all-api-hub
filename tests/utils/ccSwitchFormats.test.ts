import { describe, expect, it } from "vitest"

import { CCSWITCH_APPS } from "~/services/integrations/ccSwitch"
import {
  CCSWITCH_FORMAT_DEFAULTS,
  CCSWITCH_FORMATS_BY_APP,
  ccSwitchFormatRequiredVersion,
  ccSwitchFormatRequiresModel,
  ccSwitchFormatUsesLocalRouting,
  type CCSwitchFormat,
} from "~/services/integrations/ccSwitchFormats"

describe("CC Switch API formats", () => {
  it("defines explicit choices and defaults for every supported app", () => {
    expect(Object.keys(CCSWITCH_FORMATS_BY_APP).sort()).toEqual(
      [...CCSWITCH_APPS].sort(),
    )
    expect(CCSWITCH_FORMATS_BY_APP).toMatchObject({
      claude: ["anthropic", "openai_chat", "openai_responses", "gemini_native"],
      "claude-desktop": [
        "anthropic",
        "openai_chat",
        "openai_responses",
        "gemini_native",
      ],
      codex: ["anthropic", "openai_chat", "openai_responses"],
      gemini: ["gemini_native"],
      agy: ["gemini_native"],
      pi: ["anthropic", "openai_chat", "openai_responses", "gemini_native"],
      mcode: ["anthropic", "openai_chat", "openai_responses"],
      kimi: ["anthropic", "openai_chat", "openai_responses", "gemini_native"],
      dsh: ["anthropic", "openai_chat", "openai_responses"],
      omp: ["anthropic", "openai_chat", "openai_responses", "gemini_native"],
      grokbuild: ["anthropic", "openai_chat", "openai_responses"],
      hermes: ["anthropic", "openai_chat", "openai_responses"],
      opencode: [
        "anthropic",
        "openai_chat",
        "openai_responses",
        "gemini_native",
      ],
      openclaw: [
        "anthropic",
        "openai_chat",
        "openai_responses",
        "gemini_native",
      ],
    })
    expect(CCSWITCH_FORMAT_DEFAULTS).toMatchObject({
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
    })
  })

  it("requires models only for Pi-family formats and non-Anthropic Claude Desktop", () => {
    expect(ccSwitchFormatRequiresModel("pi", "openai_chat")).toBe(true)
    expect(
      ccSwitchFormatRequiresModel("claude-desktop", "openai_responses"),
    ).toBe(true)
    expect(ccSwitchFormatRequiresModel("claude-desktop", "anthropic")).toBe(
      false,
    )
    expect(ccSwitchFormatRequiresModel("claude", "anthropic")).toBe(false)
  })

  it("marks only non-native Claude Code, Codex, and Grok formats for routing", () => {
    expect(ccSwitchFormatUsesLocalRouting("claude", "openai_chat")).toBe(true)
    expect(ccSwitchFormatUsesLocalRouting("claude", "anthropic")).toBe(false)
    expect(ccSwitchFormatUsesLocalRouting("codex", "anthropic")).toBe(true)
    expect(ccSwitchFormatUsesLocalRouting("codex", "openai_responses")).toBe(
      false,
    )
    expect(ccSwitchFormatUsesLocalRouting("grokbuild", "openai_chat")).toBe(
      true,
    )
  })

  it("adds the format minimum only for non-default choices", () => {
    expect(ccSwitchFormatRequiredVersion("claude", "anthropic")).toBeNull()
    expect(ccSwitchFormatRequiredVersion("claude", "openai_chat")).toBe(
      "4.0.10",
    )
    expect(ccSwitchFormatRequiredVersion("claude-desktop", "anthropic")).toBe(
      "4.0.26",
    )
    expect(ccSwitchFormatRequiredVersion("pi", "openai_chat")).toBe("4.0.10")
    expect(ccSwitchFormatRequiredVersion("mcode", "openai_chat")).toBe("4.0.26")
    expect(ccSwitchFormatRequiredVersion("mcode", "anthropic")).toBe("4.0.26")
  })

  it("accepts a supported format type", () => {
    const format: CCSwitchFormat = "gemini_native"
    expect(format).toBe("gemini_native")
  })
})
