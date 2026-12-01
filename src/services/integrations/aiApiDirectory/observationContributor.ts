import { parse } from "tldts"
import { z } from "zod"

import {
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
} from "~/constants/checkIn"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { ACCOUNT_SITE_ADAPTER_FAMILIES } from "~/services/accountSiteDefinitions/contracts"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions/registry"
import type { SiteAccount } from "~/types"
import { getExtensionVersion } from "~/utils/browser/runtime"

import { checkDirectoryGate, getDirectorySettings } from "./settings"

const contractVersion = "2026-05-26"
const maxObservations = 500
const maxBatchBytes = 256 * 1024
const encoder = new TextEncoder()

const siteTypes = z.enum([
  "relay",
  "aggregator",
  "gateway",
  "model_provider",
  "unknown",
])
const observationFields = {
  siteKey: z.string().regex(/^site-[a-f0-9]{32}$/),
  observedAt: z.iso.datetime(),
}

// The extension emits only this subset of the directory's observation contract.
const observationBatchSchema = z.strictObject({
  schemaVersion: z.literal(contractVersion),
  source: z.literal("all_api_hub_extension"),
  batchId: z.uuid(),
  generatedAt: z.iso.datetime(),
  producer: z.strictObject({
    productName: z.literal("All API Hub"),
    extensionVersion: z.string(),
    contractVersion: z.literal(contractVersion),
  }),
  consent: z.strictObject({
    state: z.literal("explicit"),
    version: z.literal(contractVersion),
    acceptedAt: z.iso.datetime(),
  }),
  observations: z
    .array(
      z.discriminatedUnion("kind", [
        z
          .strictObject({
            ...observationFields,
            kind: z.literal("site"),
            origin: z.string(),
            displayName: z.string(),
            siteType: siteTypes,
            category: z.literal("unknown"),
          })
          .refine(({ origin, displayName }) => {
            const url = getPublicSiteUrl(origin)
            return url?.origin === origin && url.hostname === displayName
          }),
        z.strictObject({
          ...observationFields,
          kind: z.literal("capability"),
          capability: z.literal("check_in"),
          status: z.literal("supported"),
        }),
      ]),
    )
    .min(1)
    .max(maxObservations),
})

type ObservationBatch = z.infer<typeof observationBatchSchema>
type SiteType = z.infer<typeof siteTypes>

export interface DirectoryObservationPreview {
  readonly endpoint: string
  readonly json: string
}

const sensitiveMarker =
  /sk-|\bbearer\b|cookie|token|@|user[-_\s]*(?:id|\d)|\buid[-_\s:=]*\d|(?:api[-_\s]?key|authorization|password|secret)|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i

/** Reject private field names, credential markers and encoded values before schema parsing. */
function hasSensitiveContent(value: unknown): boolean {
  if (typeof value === "string") {
    const normalized = value.normalize("NFKC")
    return sensitiveMarker.test(normalized) || /%[\da-f]{2}/i.test(normalized)
  }
  if (Array.isArray(value)) return value.some(hasSensitiveContent)
  if (typeof value !== "object" || value === null) return false
  return Object.entries(value).some(
    ([key, field]) => hasSensitiveContent(key) || hasSensitiveContent(field),
  )
}

/** Accept ordinary public DNS names and discard userinfo, IPs and internal hosts. */
function getPublicSiteUrl(raw: string): URL | undefined {
  try {
    const url = new URL(raw)
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      hasSensitiveContent(url.hostname)
    )
      return undefined
    const host = parse(url.hostname, {
      extractHostname: false,
      validateHostname: true,
    })
    return host.domain && host.isIcann ? url : undefined
  } catch {
    return undefined
  }
}

const publicSiteTypes: Partial<Record<string, SiteType>> = {
  [ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily]: "relay",
  [ACCOUNT_SITE_ADAPTER_FAMILIES.ShellApiFamily]: "relay",
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Sub2Api]: "relay",
  [ACCOUNT_SITE_ADAPTER_FAMILIES.OpenRouter]: "aggregator",
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Requesty]: "gateway",
  [ACCOUNT_SITE_ADAPTER_FAMILIES.VercelAiGateway]: "gateway",
  [ACCOUNT_SITE_ADAPTER_FAMILIES.KimiOpenPlatform]: "model_provider",
}

/** Snapshot only allowlisted facts, independently of check-in settings or execution history. */
function collectPublicSites(accounts: readonly SiteAccount[]) {
  const sites = new Map<
    string,
    { types: Set<SiteType>; checkInSupported: boolean }
  >()
  for (const account of accounts) {
    if (account.disabled) continue
    const url = getPublicSiteUrl(account.site_url)
    if (!url) continue
    const site = sites.get(url.origin) ?? {
      types: new Set<SiteType>(),
      checkInSupported: false,
    }
    const family = getAccountSiteDefinition(account.site_type)?.adapterFamily
    if (family && publicSiteTypes[family])
      site.types.add(publicSiteTypes[family])
    site.checkInSupported ||= Object.values(
      account.checkIn?.methodKnowledge?.methods ?? {},
    ).some(
      (method) =>
        method?.detection.outcome ===
          CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched &&
        method.detection.evidence.source ===
          CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
    )
    sites.set(url.origin, site)
  }
  return sites
}

/** Use the origin as the stable identity without slug collisions between hosts and ports. */
async function observationSiteKey(origin: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(origin))
  const suffix = Array.from(new Uint8Array(hash, 0, 16), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
  return `site-${suffix}`
}

/** Revalidate local consent and destination after the asynchronous remote check. */
async function observationAdmission() {
  const { baseUrl, observationConsentAcceptedAt: acceptedAt } =
    await getDirectorySettings()
  if (!acceptedAt) return null
  const gate = await checkDirectoryGate(true, "observation")
  if (!gate.effectiveEnabled) return null
  const current = await getDirectorySettings()
  if (
    current.baseUrl !== baseUrl ||
    current.observationConsentAcceptedAt !== acceptedAt
  )
    return null
  return {
    endpoint: new URL(`${baseUrl.replace(/\/+$/, "")}/api/observations`).href,
    baseUrl,
    acceptedAt,
    expiresAt: gate.expiresAt,
    extensionVersion: getExtensionVersion(""),
  }
}

/** A batch must still belong to the device's current consent and directory. */
async function isAdmissionCurrent(
  admission: NonNullable<Awaited<ReturnType<typeof observationAdmission>>>,
) {
  const current = await getDirectorySettings()
  return (
    current.baseUrl === admission.baseUrl &&
    current.observationConsentAcceptedAt === admission.acceptedAt &&
    Date.now() < admission.expiresAt
  )
}

/** Produce the exact body shown for review, without initiating a submission. */
export async function previewDirectoryObservations(): Promise<
  | { status: "ready"; preview: DirectoryObservationPreview }
  | { status: "blocked" | "empty" | "tooLarge" | "failed" }
> {
  try {
    const admission = await observationAdmission()
    if (!admission) return { status: "blocked" }
    const accounts = await accountQueries.getAllAccountsOrThrow()
    if (!(await isAdmissionCurrent(admission))) return { status: "blocked" }
    const sites = collectPublicSites(accounts)
    if (!sites.size) return { status: "empty" }
    if (
      sites.size +
        [...sites.values()].filter((site) => site.checkInSupported).length >
      maxObservations
    )
      return { status: "tooLarge" }

    const generatedAt = new Date().toISOString()
    const entries = await Promise.all(
      [...sites].map(
        async ([origin, site]): Promise<ObservationBatch["observations"]> => {
          const siteKey = await observationSiteKey(origin)
          const observations: ObservationBatch["observations"] = [
            {
              kind: "site",
              siteKey,
              origin,
              displayName: new URL(origin).hostname,
              siteType:
                site.types.size === 1
                  ? (site.types.values().next().value ?? "unknown")
                  : "unknown",
              category: "unknown",
              observedAt: generatedAt,
            },
          ]
          if (site.checkInSupported)
            observations.push({
              kind: "capability",
              siteKey,
              capability: "check_in",
              status: "supported",
              observedAt: generatedAt,
            })
          return observations
        },
      ),
    )

    const batch: ObservationBatch = {
      schemaVersion: contractVersion,
      source: "all_api_hub_extension",
      batchId: crypto.randomUUID(),
      generatedAt,
      producer: {
        productName: "All API Hub",
        extensionVersion: admission.extensionVersion,
        contractVersion,
      },
      consent: {
        state: "explicit",
        version: contractVersion,
        acceptedAt: admission.acceptedAt,
      },
      observations: entries.flat(),
    }
    if (
      hasSensitiveContent(batch) ||
      !observationBatchSchema.safeParse(batch).success
    )
      return { status: "failed" }
    const json = JSON.stringify(batch, null, 2)
    if (encoder.encode(json).byteLength > maxBatchBytes)
      return { status: "tooLarge" }
    if (!(await isAdmissionCurrent(admission))) return { status: "blocked" }
    return { status: "ready", preview: { endpoint: admission.endpoint, json } }
  } catch {
    return { status: "failed" }
  }
}

const submissionStatuses = {
  201: "accepted",
  200: "duplicate",
  400: "invalid",
  403: "forbidden",
  409: "conflict",
  413: "tooLarge",
  415: "invalid",
  503: "unavailable",
} as const satisfies Partial<Record<number, string>>

/** Submit the reviewed JSON byte for byte after obtaining fresh permission. */
export async function submitDirectoryObservations(
  preview: DirectoryObservationPreview,
) {
  const { endpoint, json } = preview
  if (encoder.encode(json).byteLength > maxBatchBytes) return "tooLarge"
  let batch: ObservationBatch
  try {
    const raw: unknown = JSON.parse(json)
    if (hasSensitiveContent(raw)) return "invalid"
    batch = observationBatchSchema.parse(raw)
  } catch {
    return "invalid"
  }

  const admission = await observationAdmission().catch(() => null)
  if (
    !admission ||
    endpoint !== admission.endpoint ||
    batch.consent.acceptedAt !== admission.acceptedAt ||
    batch.producer.extensionVersion !== admission.extensionVersion ||
    Date.now() >= admission.expiresAt
  )
    return "blocked"

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10_000)
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      body: json,
      signal: controller.signal,
    })
    return (
      submissionStatuses[response.status as keyof typeof submissionStatuses] ??
      "failed"
    )
  } catch {
    return "network"
  } finally {
    clearTimeout(timeout)
  }
}
