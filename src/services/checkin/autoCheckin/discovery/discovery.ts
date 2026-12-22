import {
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_DISCOVERY_METADATA_MAX_HOSTS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { createCompatibilityCheckInDetection } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import {
  setCheckInSelection as applySelection,
  inspectCheckInMethods,
  mergeCheckInDiscoveryResults,
} from "~/services/checkin/autoCheckin/domain"
import { getCheckInMethodUnknownReason } from "~/services/checkin/autoCheckin/errors"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import type {
  AutoCheckinProviderDetectResult,
  AutoCheckinProviderReadContext,
} from "~/services/checkin/autoCheckin/providers/contracts"
import { readProviderDetectResult } from "~/services/checkin/autoCheckin/providers/detection"
import { isCheckInMethodId } from "~/services/checkin/autoCheckin/providers/registry"
import type {
  AutoCheckinMethodRegistration,
  AutoCheckinMethodRegistry,
} from "~/services/checkin/autoCheckin/providers/registry"
import type { SiteAccount } from "~/types"
import type {
  CheckInConfig,
  CheckInDiscoveryDecision,
  CheckInMethodDetection,
  CheckInMethodId,
  CheckInMethodStatus,
} from "~/types/checkIn"

/** Accept a replacement only when detection and a readable daily status agree. */
export function hasConfirmedCheckInReplacement(
  detection: CheckInMethodDetection | undefined,
  status: CheckInMethodStatus | undefined,
): boolean {
  return (
    detection?.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched &&
    status?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    status.availability === CHECK_IN_METHOD_AVAILABILITIES.Enabled &&
    !status.dailyBalanceFull &&
    status.today !== undefined
  )
}

const DEFAULT_PER_ADAPTER_TIMEOUT_MS = 5_000
const DEFAULT_DISCOVERY_DEADLINE_MS = 15_000

const readPublicHostname = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined
  try {
    const url = new URL(value)
    // Credential-bearing or temporary URLs are not reusable discovery evidence.
    if (url.username || url.password || url.search) return undefined
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.hostname.toLowerCase()
      : undefined
  } catch {
    return undefined
  }
}

/** Metadata ranks confirmed peers only; it never authenticates or redirects requests. */
async function applySiteMetadataTieBreak(
  input: CheckInDiscoveryInput,
  registrations: readonly AutoCheckinMethodRegistration[],
  methodIds: readonly CheckInMethodId[],
  detections: Partial<Record<CheckInMethodId, CheckInMethodDetection>>,
  timeoutMs: number,
) {
  const peers = registrations.filter(
    ({ id, discoveryOrigins, origins }) =>
      methodIds.includes(id) && (discoveryOrigins ?? origins)?.length,
  )
  if (!peers.length || timeoutMs <= 0 || input.signal?.aborted) return
  const metadata = getSiteTypeCapabilities(input.account.site_type)?.site
    ?.endpointMetadata
  if (!metadata) return
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  input.signal?.addEventListener("abort", onAbort, { once: true })
  try {
    const result = await withTimeout(
      metadata.read({
        baseUrl: input.account.site_url,
        signal: controller.signal,
        ...(input.request?.fetchContext
          ? { fetchContext: input.request.fetchContext }
          : {}),
        ...(input.request?.currentTabFallback
          ? { currentTabFallback: input.request.currentTabFallback }
          : {}),
      }),
      timeoutMs,
      input.signal,
    )
    if (result.timedOut || input.signal?.aborted || !result.value) return
    const hostnames = new Set<string>()
    const ownHostname = readPublicHostname(input.account.site_url)
    if (ownHostname) hostnames.add(ownHostname)
    for (const url of result.value.apiUrls) {
      const hostname = readPublicHostname(url)
      if (hostname) hostnames.add(hostname)
    }
    const rankedDetections: Array<[CheckInMethodId, CheckInMethodDetection]> =
      []
    for (const peer of peers) {
      const detection = detections[peer.id]
      if (
        detection?.outcome !== CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched ||
        detection.evidence.source !==
          CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe
      )
        continue
      const knownHosts = new Set(
        (peer.discoveryOrigins ?? peer.origins ?? [])
          .map(readPublicHostname)
          .filter((host): host is string => Boolean(host)),
      )
      const domainMatchCount = [...knownHosts].filter((host) =>
        hostnames.has(host),
      ).length
      // Do not persist a partial/saturated score that could change the winner
      // after readback. All peers retain the protocol tie if a count overflows.
      if (domainMatchCount > CHECK_IN_DISCOVERY_METADATA_MAX_HOSTS) return
      rankedDetections.push([
        peer.id,
        {
          ...detection,
          evidence: {
            ...detection.evidence,
            ...(domainMatchCount ? { domainMatchCount } : {}),
          },
        },
      ])
    }
    for (const [id, detection] of rankedDetections) detections[id] = detection
  } catch {
    // Missing or inaccessible metadata keeps the existing protocol decision.
  } finally {
    controller.abort()
    input.signal?.removeEventListener("abort", onAbort)
  }
}

interface CheckInDiscoveryInput {
  account: SiteAccount
  config: CheckInConfig
  /** Optional runtime request context for browser-profile and protection bypass. */
  request?: ApiServiceRequest
  registry?: AutoCheckinMethodRegistry
  /** Restricts a recovery round to the user's selected method. */
  methodIds?: readonly CheckInMethodId[]
  observedAt?: number
  perAdapterTimeoutMs?: number
  deadlineMs?: number
  signal?: AbortSignal
}

interface CheckInDiscoveryResult {
  config: CheckInConfig
  decision: CheckInDiscoveryDecision
  detections: Partial<Record<CheckInMethodId, CheckInMethodDetection>>
  statuses?: Partial<Record<CheckInMethodId, CheckInMethodStatus>>
  timedOutMethodIds: CheckInMethodId[]
}

const unknownDetection = (
  reason: (typeof CHECK_IN_METHOD_UNKNOWN_REASON_CODES)[keyof typeof CHECK_IN_METHOD_UNKNOWN_REASON_CODES],
  attemptedAt: number,
): CheckInMethodDetection => ({
  outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
  reason,
  attemptedAt,
})

const withTimeout = async <T>(
  task: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ timedOut: boolean; value?: T }> => {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return { timedOut: true }
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  try {
    const taskResult = task.then(
      (value) => ({ timedOut: false as const, value }),
      (error) => ({ timedOut: false as const, error }),
    )
    const result = await Promise.race([
      taskResult,
      new Promise<{ timedOut: true }>((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs)
        onAbort = () => resolve({ timedOut: true })
        if (signal?.aborted) onAbort()
        else signal?.addEventListener("abort", onAbort, { once: true })
      }),
    ])
    if (!result.timedOut && "error" in result) throw result.error
    return result
  } finally {
    if (timer) clearTimeout(timer)
    if (onAbort) signal?.removeEventListener("abort", onAbort)
  }
}

const resolveCompatibilityDetection = (
  registration: AutoCheckinMethodRegistration,
): CheckInMethodDetection | undefined =>
  registration.compatibilityRegistration
    ? createCompatibilityCheckInDetection()
    : undefined

const runDetection = async (
  registration: AutoCheckinMethodRegistration,
  context: AutoCheckinProviderReadContext,
  timeoutMs: number,
): Promise<{
  detection: CheckInMethodDetection
  status?: CheckInMethodStatus
  timedOut: boolean
}> => {
  const compatibility = resolveCompatibilityDetection(registration)
  if (!registration.provider.detect && compatibility) {
    return { detection: compatibility, timedOut: false }
  }
  if (!registration.provider.detect) {
    return {
      detection: unknownDetection(
        CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse,
        context.observedAt,
      ),
      timedOut: false,
    }
  }

  let result: { timedOut: boolean; value?: AutoCheckinProviderDetectResult }
  try {
    result = await withTimeout(
      Promise.resolve().then(() => registration.provider.detect!(context)),
      timeoutMs,
      context.signal,
    )
  } catch (error) {
    return {
      detection: unknownDetection(
        getCheckInMethodUnknownReason(error),
        context.observedAt,
      ),
      timedOut: false,
    }
  }
  if (result.timedOut || !result.value) {
    return {
      detection: unknownDetection(
        CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Timeout,
        context.observedAt,
      ),
      timedOut: true,
    }
  }
  return {
    ...readProviderDetectResult(result.value),
    timedOut: false,
  }
}

/**
 * Runs bounded, concurrent, read-only detection for the current site's candidates.
 * Adapter objects remain private to this Module; callers receive only V7 data.
 */
export async function discoverCheckInMethods(
  input: CheckInDiscoveryInput,
): Promise<CheckInDiscoveryResult> {
  const registry = input.registry ?? autoCheckinMethodRegistry
  const registrations = registry
    .getCandidates(
      input.account.site_type,
      input.account.site_url,
      input.request?.auth.authType ?? input.account.authType,
    )
    .filter(({ id }) => !input.methodIds || input.methodIds.includes(id))
  const observedAt = input.observedAt ?? Date.now()
  const perAdapterTimeoutMs =
    input.perAdapterTimeoutMs ?? DEFAULT_PER_ADAPTER_TIMEOUT_MS
  const deadlineMs = input.deadlineMs ?? DEFAULT_DISCOVERY_DEADLINE_MS
  const deadlineAt = Date.now() + Math.max(0, deadlineMs)
  const detections: Partial<Record<CheckInMethodId, CheckInMethodDetection>> =
    {}
  const statuses: Partial<Record<CheckInMethodId, CheckInMethodStatus>> = {}
  const timedOutMethodIds: CheckInMethodId[] = []

  const discoveryReads: AutoCheckinProviderReadContext["discoveryReads"] =
    new Map()
  const results = await Promise.all(
    registrations.map(async (registration) => {
      const now = Date.now()
      if (now >= deadlineAt || input.signal?.aborted) {
        return {
          id: registration.id,
          detection: unknownDetection(
            CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Timeout,
            observedAt,
          ),
          timedOut: true,
        }
      }
      const abortController = new AbortController()
      const onAbort = () => abortController.abort()
      if (input.signal) {
        input.signal.addEventListener("abort", onAbort, { once: true })
      }
      const context: AutoCheckinProviderReadContext = {
        discoveryReads,
        account: input.account,
        ...(input.request ? { request: input.request } : {}),
        observedAt,
        signal: abortController.signal,
      }
      const remaining = Math.max(1, deadlineAt - now)
      try {
        const result = await runDetection(
          registration,
          context,
          Math.min(perAdapterTimeoutMs, remaining),
        )
        if (result.timedOut || input.signal?.aborted) {
          // The signal belongs to this one adapter invocation.
          abortController.abort()
        }
        if (input.signal?.aborted) {
          return {
            id: registration.id,
            detection: unknownDetection(
              CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Timeout,
              observedAt,
            ),
            timedOut: true,
          }
        }
        return {
          id: registration.id,
          detection: result.detection,
          status: result.status,
          timedOut: result.timedOut,
        }
      } finally {
        if (input.signal) {
          input.signal.removeEventListener("abort", onAbort)
        }
      }
    }),
  )

  for (const item of results) {
    detections[item.id] = item.detection
    if (item.status) statuses[item.id] = item.status
    if (item.timedOut) timedOutMethodIds.push(item.id)
  }

  const candidateMethodIds = registrations.map(({ id }) => id)
  const previousSelection = input.config.selection
  const mergeResults = () => {
    const merged = mergeCheckInDiscoveryResults({
      config: input.config,
      candidateMethodIds,
      detections,
      statuses,
      completedAt: observedAt,
    })
    const priorMethod = previousSelection.methodId
    if (
      previousSelection.mode !== CHECK_IN_SELECTION_MODES.Automatic ||
      !priorMethod ||
      !isCheckInMethodId(priorMethod) ||
      candidateMethodIds.includes(priorMethod) ||
      merged.selection.methodId === priorMethod
    )
      return merged

    const methodId = isCheckInMethodId(merged.selection.methodId)
      ? merged.selection.methodId
      : undefined
    const status = methodId
      ? (statuses[methodId] ?? merged.methodKnowledge.methods[methodId]?.status)
      : undefined
    const confirmedReplacement =
      methodId !== undefined &&
      hasConfirmedCheckInReplacement(detections[methodId], status)
    return confirmedReplacement
      ? merged
      : { ...merged, selection: previousSelection }
  }
  let config = mergeResults()
  let decision: CheckInDiscoveryDecision = inspectCheckInMethods({
    config,
    candidateMethodIds,
  }).decision

  if (
    input.config.selection.mode === CHECK_IN_SELECTION_MODES.Automatic &&
    decision.outcome === CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous
  ) {
    await applySiteMetadataTieBreak(
      input,
      registrations,
      decision.methodIds,
      detections,
      Math.min(perAdapterTimeoutMs, deadlineAt - Date.now()),
    )
    config = mergeResults()
    decision = inspectCheckInMethods({ config, candidateMethodIds }).decision
  }

  return { config, decision, detections, statuses, timedOutMethodIds }
}

/** Applies a user-owned manual choice or restores automatic selection. */
export function setCheckInSelection(input: {
  config: CheckInConfig
  siteType: SiteAccount["site_type"]
  siteUrl?: string
  authType?: SiteAccount["authType"]
  mode: (typeof CHECK_IN_SELECTION_MODES)[keyof typeof CHECK_IN_SELECTION_MODES]
  methodId?: CheckInConfig["selection"]["methodId"]
  registry?: AutoCheckinMethodRegistry
}): CheckInConfig {
  const registry = input.registry ?? autoCheckinMethodRegistry
  const candidateMethodIds = registry
    .getCandidates(input.siteType, input.siteUrl, input.authType)
    .map(({ id }) => id)
  if (
    input.mode === CHECK_IN_SELECTION_MODES.Manual &&
    (!input.methodId ||
      !candidateMethodIds.includes(input.methodId as CheckInMethodId))
  ) {
    return input.config
  }
  return applySelection({
    config: input.config,
    candidateMethodIds,
    selection:
      input.mode === CHECK_IN_SELECTION_MODES.Manual
        ? { mode: CHECK_IN_SELECTION_MODES.Manual, methodId: input.methodId! }
        : { mode: CHECK_IN_SELECTION_MODES.Automatic },
  })
}
