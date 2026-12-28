import { jsonSchema, tool, type ToolSet } from "ai"

import { matchesCliProtocol, type CliConnection } from "./requestProfiles"
import {
  VERIFICATION_TOOL_CHOICES,
  VERIFY_TOOL_DESCRIPTION,
  VERIFY_TOOL_INPUT_SCHEMA,
  VERIFY_TOOL_NAME,
} from "./verificationToolSchema"

export const verificationTools = {
  [VERIFY_TOOL_NAME]: tool({
    description: VERIFY_TOOL_DESCRIPTION,
    inputSchema: jsonSchema<Record<string, never>>(VERIFY_TOOL_INPUT_SCHEMA),
    execute: async () => ({ now: new Date().toISOString() }),
  }),
}

/** Offer the clock on the CLI's native protocol only, for tasks without their own tools. */
export function optionalCliTools(params: CliConnection): {
  tools?: ToolSet
  toolChoice?: typeof VERIFICATION_TOOL_CHOICES.Auto
} {
  return matchesCliProtocol(params)
    ? { tools: verificationTools, toolChoice: VERIFICATION_TOOL_CHOICES.Auto }
    : {}
}
