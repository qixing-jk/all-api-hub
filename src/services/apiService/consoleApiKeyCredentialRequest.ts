import { isAuthenticationRequiredError } from "~/services/apiTransport/errors"

import {
  CONSOLE_API_KEY_CREDENTIAL_KINDS as credentialKinds,
  type ConsoleApiKeyCredentialKind,
  type ConsoleApiKeyCredentials,
} from "./consoleApiKeyCredentials"

const READ_CREDENTIAL_RECOVERY_METHODS = new Set(["GET", "HEAD"])

/** Credential substitution permits GET/HEAD only, even though OPTIONS is also HTTP-safe. */
export function allowsConsoleApiKeyReadRecovery(method = "GET"): boolean {
  return READ_CREDENTIAL_RECOVERY_METHODS.has(method.toUpperCase())
}

/** Runs one selected credential, with at most one alternate attempt for a rejected read. */
export async function runConsoleApiKeyRequest<T>({
  credentials,
  primary,
  method = "GET",
  allowFallback,
  signal,
  execute,
  beforeFallback,
}: {
  credentials: ConsoleApiKeyCredentials
  primary: ConsoleApiKeyCredentialKind
  method?: string
  allowFallback: boolean
  signal?: AbortSignal | null
  execute: (kind: ConsoleApiKeyCredentialKind, secret: string) => Promise<T>
  beforeFallback?: (
    kind: ConsoleApiKeyCredentialKind,
    secret: string,
  ) => Promise<void>
}): Promise<{ value: T; usedFallback: boolean }> {
  try {
    return {
      value: await execute(primary, credentials[primary]),
      usedFallback: false,
    }
  } catch (error) {
    const alternate =
      primary === credentialKinds.ApiKey
        ? credentialKinds.ConsoleToken
        : credentialKinds.ApiKey
    if (
      !allowFallback ||
      !allowsConsoleApiKeyReadRecovery(method) ||
      signal?.aborted ||
      !credentials[primary] ||
      !credentials[alternate] ||
      !isAuthenticationRequiredError(error)
    )
      throw error
    await beforeFallback?.(alternate, credentials[alternate])
    return {
      value: await execute(alternate, credentials[alternate]),
      usedFallback: true,
    }
  }
}
