import { z } from "zod"

import { assetSchema } from "~/services/amounts/assets"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import {
  API_CREDENTIAL_TELEMETRY_SOURCES,
  TELEMETRY_FINANCIAL_ROLES,
  TELEMETRY_FINANCIAL_SCOPES,
  type ApiCredentialProfile,
} from "~/types/apiCredentialProfiles"
import type {
  ApiCredentialTelemetryCustomEndpoint,
  ApiCredentialTelemetryJsonPathMap,
} from "~/types/apiCredentialProfiles"

export const telemetryFinancialMappingSchema = z.strictObject({
  asset: assetSchema.refine((asset) => asset.kind !== ASSET_KINDS.Unknown),
  role: z.enum(TELEMETRY_FINANCIAL_ROLES),
  scope: z.enum(TELEMETRY_FINANCIAL_SCOPES),
})

export type ApiCredentialTelemetryJsonPathField =
  keyof ApiCredentialTelemetryJsonPathMap

/** Canonical persisted fields supported by custom read-only telemetry mapping. */
export const API_CREDENTIAL_TELEMETRY_JSON_PATH_FIELDS = [
  "balanceUsd",
  "todayCostUsd",
  "todayRequests",
  "todayPromptTokens",
  "todayCompletionTokens",
  "todayTotalTokens",
  "totalUsedUsd",
  "totalGrantedUsd",
  "totalAvailableUsd",
  "expiresAt",
] as const satisfies readonly ApiCredentialTelemetryJsonPathField[]

/**
 * Accepts the simple dot-path format supported by custom telemetry mapping.
 */
function isSupportedApiCredentialTelemetryJsonPath(path: string): boolean {
  const segments = path.split(".").map((segment) => segment.trim())
  return segments.length > 0 && segments.every(Boolean)
}

/**
 * Normalizes whitespace inside dot-separated JSON paths before persistence.
 */
function normalizeApiCredentialTelemetryJsonPath(path: string): string {
  return path
    .split(".")
    .map((segment) => segment.trim())
    .join(".")
}

/**
 * Trims and drops empty custom telemetry JSON path mappings before save.
 */
export function coerceApiCredentialTelemetryJsonPathMap(
  raw: unknown,
): ApiCredentialTelemetryJsonPathMap {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const out: ApiCredentialTelemetryJsonPathMap = {}

  for (const key of API_CREDENTIAL_TELEMETRY_JSON_PATH_FIELDS) {
    const value = obj[key]
    if (typeof value !== "string" || !value.trim()) continue

    const normalized = normalizeApiCredentialTelemetryJsonPath(value)
    if (isSupportedApiCredentialTelemetryJsonPath(normalized)) {
      out[key] = normalized
    }
  }

  return out
}

/**
 * Resolves a root-relative or absolute custom endpoint into a request target.
 */
export function resolveApiCredentialTelemetryRequestTarget(
  baseUrl: string,
  endpoint: string,
): { baseUrl: string; endpoint: string; isCrossOrigin: boolean } {
  const trimmed = endpoint.trim()
  if (!trimmed) throw new Error("Custom endpoint is empty")
  if (trimmed.startsWith("//")) {
    throw new Error("Custom endpoint must not be protocol-relative")
  }

  const profileBaseUrl = new URL(baseUrl)
  const resolved = trimmed.startsWith("/")
    ? new URL(trimmed, profileBaseUrl.origin)
    : new URL(trimmed)

  if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
    throw new Error("Custom endpoint must use HTTP(S)")
  }

  return {
    baseUrl: resolved.origin,
    endpoint: `${resolved.pathname}${resolved.search}`,
    isCrossOrigin: resolved.origin !== profileBaseUrl.origin,
  }
}

/** Keep expiry attribution aligned with the credentials sent by the adapter. */
export function resolveCustomTelemetryTarget(
  baseUrl: string,
  config: ApiCredentialTelemetryCustomEndpoint,
) {
  const target = resolveApiCredentialTelemetryRequestTarget(
    baseUrl,
    config.endpoint,
  )
  return {
    ...target,
    usesProfileKey: !target.isCrossOrigin && config.bearerToken == null,
  }
}

/**
 * Accepts root-relative paths or absolute HTTP(S) telemetry URLs.
 */
export function isSupportedApiCredentialTelemetryEndpoint(
  baseUrl: string,
  endpoint: string,
): boolean {
  try {
    resolveApiCredentialTelemetryRequestTarget(baseUrl, endpoint)
    return true
  } catch {
    return false
  }
}

/**
 * Coerces custom endpoint telemetry config into a usable persisted shape.
 */
export function coerceApiCredentialTelemetryCustomEndpoint(
  raw: unknown,
  baseUrl?: string,
): ApiCredentialTelemetryCustomEndpoint | undefined {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const endpoint =
    typeof obj.endpoint === "string" && obj.endpoint.trim()
      ? obj.endpoint.trim()
      : ""
  const bearerToken =
    typeof obj.bearerToken === "string" && obj.bearerToken.trim()
      ? obj.bearerToken.trim()
      : ""
  const jsonPaths = coerceApiCredentialTelemetryJsonPathMap(obj.jsonPaths)
  if (
    !endpoint ||
    Object.keys(jsonPaths).length === 0 ||
    (baseUrl && !isSupportedApiCredentialTelemetryEndpoint(baseUrl, endpoint))
  ) {
    return undefined
  }

  const financialMapping =
    obj.financialMapping === undefined
      ? undefined
      : telemetryFinancialMappingSchema.parse(obj.financialMapping)

  return {
    endpoint,
    ...(bearerToken ? { bearerToken } : {}),
    jsonPaths,
    ...(financialMapping
      ? {
          financialMapping:
            financialMapping as ApiCredentialTelemetryCustomEndpoint["financialMapping"],
        }
      : {}),
  }
}

/** An overridden Authorization header can identify a different key. */
export function confirmedProfileExpiry(
  profile: ApiCredentialProfile,
  snapshot = profile.telemetrySnapshot,
) {
  const expiry = snapshot?.facts?.usage?.expiresAt
  if (
    !expiry ||
    Object.keys(profile.requestHeaders ?? {}).some(
      (name) => name.trim().toLowerCase() === "authorization",
    )
  )
    return undefined
  if (
    snapshot?.source !== API_CREDENTIAL_TELEMETRY_SOURCES.CustomReadOnlyEndpoint
  )
    return expiry
  const custom = profile.telemetryConfig?.customEndpoint
  try {
    return custom &&
      resolveCustomTelemetryTarget(profile.baseUrl, custom).usesProfileKey
      ? expiry
      : undefined
  } catch {
    // Invalid legacy endpoints cannot establish which key was queried.
    return undefined
  }
}

/** A reminder can use the last confirmed deadline after an unsuccessful check. */
export function reminderDate(profile: ApiCredentialProfile) {
  return (
    confirmedProfileExpiry(profile) ??
    profile.telemetrySnapshot?.lastConfirmedExpiry
  )
}
