import { createConsoleApiKeyCredentialCodec } from "../consoleApiKeyCredentials.ts"

/** Console credentials are explicitly tagged; untagged input belongs to the API-key field. */
const codec = createConsoleApiKeyCredentialCodec({
  consolePrefix: "teamorouter-console:",
  pairedPrefix: "teamorouter-credentials:",
})

export const parseTeamorouterCredentials = codec.parse
export const encodeTeamorouterCredentials = codec.encode

/** Distinguishes the provider's API-key class; the server still verifies validity. */
export const isTeamorouterApiKey = (value: string) =>
  /^sk-teamo-\S+$/.test(value)
