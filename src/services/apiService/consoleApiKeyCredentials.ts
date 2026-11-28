/** Two independently owned credentials, stored atomically with the account. */
export type ConsoleApiKeyCredentials = { apiKey: string; consoleToken: string }

export const CONSOLE_API_KEY_CREDENTIAL_KINDS = {
  ApiKey: "apiKey",
  ConsoleToken: "consoleToken",
} as const satisfies Record<string, keyof ConsoleApiKeyCredentials>

export type ConsoleApiKeyCredentialKind =
  (typeof CONSOLE_API_KEY_CREDENTIAL_KINDS)[keyof typeof CONSOLE_API_KEY_CREDENTIAL_KINDS]

/** Explicit acquisition choices; these values also survive draft handoff. */
export const CONSOLE_API_KEY_CREDENTIAL_MODES = {
  Console: "console",
  ApiKey: "api-key",
} as const

export type ConsoleApiKeyCredentialMode =
  (typeof CONSOLE_API_KEY_CREDENTIAL_MODES)[keyof typeof CONSOLE_API_KEY_CREDENTIAL_MODES]

/** Provider tags keep local envelopes out of native Authorization headers. */
export function createConsoleApiKeyCredentialCodec(config: {
  consolePrefix: string
  pairedPrefix: string
}) {
  const parse = (value: string | undefined): ConsoleApiKeyCredentials => {
    const credential = value?.trim() ?? ""
    if (credential.startsWith(config.pairedPrefix)) {
      try {
        const parsed: unknown = JSON.parse(
          credential.slice(config.pairedPrefix.length),
        )
        if (
          parsed &&
          typeof parsed === "object" &&
          "apiKey" in parsed &&
          typeof parsed.apiKey === "string" &&
          "consoleToken" in parsed &&
          typeof parsed.consoleToken === "string"
        )
          return {
            apiKey: parsed.apiKey.trim(),
            consoleToken: parsed.consoleToken.trim(),
          }
      } catch {
        // Malformed local envelopes never become native bearer credentials.
      }
      return { apiKey: "", consoleToken: "" }
    }
    if (credential.startsWith(config.consolePrefix)) {
      return {
        apiKey: "",
        consoleToken: credential.slice(config.consolePrefix.length).trim(),
      }
    }
    return { apiKey: credential, consoleToken: "" }
  }
  const encode = (credentials: ConsoleApiKeyCredentials): string => {
    const apiKey = credentials.apiKey.trim()
    const consoleToken = credentials.consoleToken.trim()
    if (!apiKey) return consoleToken ? config.consolePrefix + consoleToken : ""
    if (!consoleToken) return apiKey
    return config.pairedPrefix + JSON.stringify({ apiKey, consoleToken })
  }
  return { parse, encode }
}
