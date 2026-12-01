import { z } from "zod"

import { directoryEndpoint, fetchDirectoryJson } from "./publicUrl"

const versionSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2,3}$/)
  .refine((value) => value.split(".").every((part) => Number(part) <= 65535))
const flagsSchema = z
  .object({
    schemaVersion: z.literal("1"),
    updatedAt: z.iso.datetime(),
    ttlSeconds: z.number().int().min(1).max(3600),
    minExtensionVersion: versionSchema.nullable(),
    notice: z.string().trim().min(1).max(500).nullable(),
    directoryImportEnabled: z.boolean(),
    directoryWebBridgeEnabled: z.boolean(),
    observationContributionEnabled: z.boolean(),
  })
  .strict()

export interface DirectoryGate {
  remoteEnabled: boolean
  effectiveEnabled: boolean
  webBridgeEnabled: boolean
  reason: "enabled" | "localOff" | "unavailable" | "remoteOff" | "version"
  expiresAt: number
}

export interface DirectoryFlagOptions {
  baseUrl: string
  extensionVersion: string
  localOptIn: boolean
  feature?: "import" | "observation"
  force?: boolean
}

/** A disabled gate never authorizes either import path. */
export function closedDirectoryGate(
  reason: DirectoryGate["reason"] = "unavailable",
): DirectoryGate {
  return {
    remoteEnabled: false,
    effectiveEnabled: false,
    webBridgeEnabled: false,
    reason,
    expiresAt: 0,
  }
}

/** Compare supported numeric extension versions, including a fourth segment. */
function meetsVersion(current: string, minimum: string): boolean {
  const a = current.split(".").map(Number)
  const b = minimum.split(".").map(Number)
  for (let index = 0; index < 4; index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0)
    if (difference) return difference > 0
  }
  return true
}

/** Credential-free remote permission with a bounded, context-local short cache. */
export function createDirectoryFlagClient(
  deps: { fetch?: typeof fetch; now?: () => number } = {},
) {
  const fetcher = deps.fetch ?? globalThis.fetch
  const now = deps.now ?? Date.now
  const generations = new Map<string, number>()
  const cache = new Map<
    string,
    { flags: z.infer<typeof flagsSchema>; expiresAt: number }
  >()
  return {
    async check(options: DirectoryFlagOptions): Promise<DirectoryGate> {
      if (!versionSchema.safeParse(options.extensionVersion).success)
        return closedDirectoryGate("version")
      let endpoint: string
      try {
        endpoint = directoryEndpoint(options.baseUrl, "/flags")
      } catch {
        return closedDirectoryGate()
      }
      let entry = cache.get(endpoint)
      if (!entry || entry.expiresAt <= now() || options.force) {
        const generation = (generations.get(endpoint) ?? 0) + 1
        generations.set(endpoint, generation)
        cache.delete(endpoint)
        try {
          const flags = flagsSchema.parse(
            await fetchDirectoryJson(endpoint, fetcher),
          )
          if (generations.get(endpoint) !== generation)
            return closedDirectoryGate()
          const age = now() - Date.parse(flags.updatedAt)
          if (age < 0 || age >= flags.ttlSeconds * 1000)
            return closedDirectoryGate()
          entry = {
            flags,
            expiresAt: Math.min(
              now() + 60_000,
              Date.parse(flags.updatedAt) + flags.ttlSeconds * 1000,
            ),
          }
          cache.set(endpoint, entry)
        } catch {
          return closedDirectoryGate()
        }
      }
      if (
        entry.flags.minExtensionVersion &&
        !meetsVersion(options.extensionVersion, entry.flags.minExtensionVersion)
      )
        return closedDirectoryGate("version")
      const remoteEnabled =
        options.feature === "observation"
          ? entry.flags.observationContributionEnabled
          : entry.flags.directoryImportEnabled
      return {
        remoteEnabled,
        effectiveEnabled: remoteEnabled && options.localOptIn,
        webBridgeEnabled:
          options.feature !== "observation" &&
          remoteEnabled &&
          entry.flags.directoryWebBridgeEnabled &&
          options.localOptIn,
        reason: !remoteEnabled
          ? "remoteOff"
          : options.localOptIn
            ? "enabled"
            : "localOff",
        expiresAt: entry.expiresAt,
      }
    },
  }
}
