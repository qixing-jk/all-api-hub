export const VERIFY_TOOL_NAME = "verify_tool"
export const VERIFY_TOOL_DESCRIPTION = "Return a timestamp string."
export const VERIFY_TOOL_INPUT_SCHEMA = {
  type: "object",
  properties: {},
} as const

export const VERIFICATION_TOOL_CHOICES = {
  Auto: "auto",
  Required: "required",
} as const
