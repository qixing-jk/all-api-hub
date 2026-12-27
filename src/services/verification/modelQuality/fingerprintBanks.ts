import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import { sharePendingConfigRead } from "~/services/apiTransport/requestScheduling"
import {
  analyzeSharedOutputs,
  decodeDetector,
  loadModelTrace,
  validateModelTraceBank,
  type Bank,
  type Output,
} from "~~/vendor/model-fingerprints"

import { readFingerprint, saveFingerprint } from "./fingerprintCache"
import {
  IDENTITY_SAMPLE_COUNT,
  IDENTITY_REASONS as REASON,
  FINGERPRINT_STATUSES as STATUS,
  IDENTITY_VERDICTS as VERDICT,
} from "./identityConstants"
import type { FingerprintResult, IdentityReport } from "./modelAuthenticity"

const REFERENCE_TIMEOUT_MS = 20_000
const BANK_IDLE_MS = 5 * 60_000
const REFRESH_MS = 24 * 60 * 60_000
const COVERAGE_RECHECK_MS = 5 * 60_000
const RANKING_LIMIT = 3
const DUBIAS_MIN_LEAD = 0.1
const DUBIAS_MAJORITY = 0.5
const DUBIAS_SCHEMA = "shared-detector-v2"
const MODELTRACE_SCHEMA = "absolute-dominance-v6-bank"
const DUBIAS = {
  read: dubiasReference,
  url: "https://raw.githubusercontent.com/Ikaleio/dubias/HEAD/data/shared_detector.bin",
}
const MODELTRACE = {
  read: modelTraceReference,
  url: "https://raw.githubusercontent.com/xqy2006/ModelTrace/HEAD/data/unified_bank.json",
}
const ASTRA = "gpt-6-astra"
const SOL = "gpt-6.1-sol"
const GROUP = `${ASTRA} / ${SOL}`

/** Dubias stores both members under Astra. Compare at that resolution even on fallback. */
function comparisonGroup(id: string) {
  return id === ASTRA || id === SOL ? GROUP : id
}

// Verified request namespaces in Dubias' holdout. Unknown routes must not
// trigger paid challenges just because their final path segment is familiar.
const vendorFamilies = new Map([
  ["amazon", "ergo-"],
  ["bytedance-seed", "seed-"],
  ["deepseek", "deepseek-"],
  ["meta", "muse-"],
  ["minimax", "minimax-"],
  ["moonshotai", "kimi-"],
  ["qwen", "qwen"],
  ["stepfun", "step-"],
  ["tencent", "hy4"],
  ["x-ai", "grok-"],
  ["xiaomi", "mimo-"],
  ["z-ai", "glm-"],
])

/** Normalize only catalog spelling differences. Wire IDs are compared separately. */
function canonical(id: string) {
  const lower = id.toLowerCase()
  const [vendor = "", model, extra] = lower.split("/")
  const family = vendorFamilies.get(vendor)
  if (family && model?.startsWith(family) && extra === undefined) return model
  return lower
    .replace(/^(?:models|openai|anthropic|google)\//, "")
    .replace(/^(claude-[a-z]+-\d+)-(\d)(?:-20251001)?$/, "$1.$2")
}

type Coverage = {
  version: string
  ids: string[]
}
type Reference = Coverage & {
  score: (outputs: Output[]) => FingerprintResult | Promise<FingerprintResult>
}

/** The detector header supplies the ordered model index without loading the training bank. */
function dubiasReference(bytes: ArrayBuffer): Reference | undefined {
  const detector = decodeDetector(new Uint8Array(bytes))
  if (
    detector.schema !== DUBIAS_SCHEMA ||
    !Number.isFinite(Date.parse(detector.bank_built_at)) ||
    !detector.ranker ||
    !detector.model_ids.length ||
    detector.model_ids.length !== detector.response_counts.length
  )
    return
  const bank = {
    built_at: detector.bank_built_at,
    models: detector.model_ids.map((id, i) => ({
      id,
      response_count: detector.response_counts[i]!,
    })),
  }
  return {
    version: bank.built_at,
    ids: detector.model_ids,
    score(outputs) {
      const { results, used_outputs } = analyzeSharedOutputs(
        outputs,
        bank,
        detector,
        { allowPartial: true },
      )
      const top = results[0]
      if (!top) return { status: STATUS.Invalid }
      const ranking = results
        .slice(0, RANKING_LIMIT)
        .map((r) => comparisonGroup(r.model))
      if (used_outputs < IDENTITY_SAMPLE_COUNT)
        return { status: STATUS.Partial, ranking }
      // A local ambiguity guard, not a calibrated probability of authenticity.
      const first = top.probability,
        second = results[1]?.probability
      if (
        first == null ||
        second == null ||
        first <= DUBIAS_MAJORITY ||
        first - second < DUBIAS_MIN_LEAD
      )
        return { status: STATUS.Close, ranking }
      return {
        status: STATUS.Ranked,
        ranking,
        candidate: comparisonGroup(top.model),
      }
    },
  }
}

/** Keep ModelTrace's rejection decision separate from its candidate ranking. */
function modelTraceReference(bytes: ArrayBuffer): Reference | undefined {
  const bank: Bank = JSON.parse(new TextDecoder().decode(bytes))
  const portable = bank.v6_portable
  if (
    bank.schema !== MODELTRACE_SCHEMA ||
    !Number.isFinite(Date.parse(bank.built_at)) ||
    !bank.models.length ||
    !portable ||
    portable.M !== bank.models.length ||
    portable.present_sources.length !== portable.M ||
    new Set(bank.models.map((m) => m.id)).size !== portable.M ||
    !bank.models.every((m) => portable.present_sources.includes(m.id))
  )
    return
  validateModelTraceBank(bank)
  return {
    version: bank.built_at,
    ids: bank.models.map((m) => m.id),
    async score(outputs) {
      const { analyzeGlobalOutputs } = await loadModelTrace()
      const { results, accepted_model, used_outputs } = analyzeGlobalOutputs(
        outputs,
        bank,
      )
      const ranking = results.slice(0, RANKING_LIMIT).map((r) => r.model)
      if (used_outputs < IDENTITY_SAMPLE_COUNT)
        return { status: STATUS.Partial, ranking }
      return accepted_model
        ? {
            status: STATUS.Ranked,
            ranking,
            candidate: canonical(accepted_model),
          }
        : { status: STATUS.Rejected, ranking }
    },
  }
}

const sources = { dubias: DUBIAS, modelTrace: MODELTRACE }
type BankName = keyof typeof sources
type Match = Pick<Reference, "version" | "score"> & { covered: boolean }
type Cached = { ref: Reference; fetchedAt: number }
const parsed = new Map<
  BankName,
  Cached & { expiry: ReturnType<typeof setTimeout> }
>()

/** Only the idle timer slides. Using a bank never postpones its network refresh. */
function remember(name: BankName, entry: Cached) {
  clearTimeout(parsed.get(name)?.expiry)
  const expiry = setTimeout(() => parsed.delete(name), BANK_IDLE_MS)
  parsed.set(name, { ...entry, expiry })
  return entry
}

/** Revalidate disk data against the installed scorer after a restart or extension update. */
const readCached = sharePendingConfigRead(
  async ({ name }: { name: BankName }) => {
    const source = sources[name]
    try {
      const stored = await readFingerprint(source.url)
      if (
        !stored ||
        !Number.isFinite(stored.fetchedAt) ||
        stored.fetchedAt > Date.now()
      )
        return
      const ref = source.read(stored.bytes)
      if (ref) return remember(name, { ref, fetchedAt: stored.fetchedAt })
    } catch {
      // An unavailable or corrupt cache must not prevent a fresh download.
    }
  },
)

/** Share only public data. A failed download never replaces a working snapshot. */
const download = sharePendingConfigRead(
  async ({ name }: { name: BankName }, { signal }) => {
    const source = sources[name]
    const fetchedAt = Date.now()
    const downloadAbort = composeAbortSignals([
      signal,
      AbortSignal.timeout(REFERENCE_TIMEOUT_MS),
    ])
    try {
      const response = await fetch(source.url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: downloadAbort.signal,
      })
      if (!response.ok) return
      const bytes = await response.arrayBuffer()
      const ref = source.read(bytes)
      if (!ref || signal.aborted) return
      // Private browsing and quota limits can disable persistence. The current run can still score.
      await saveFingerprint(source.url, { bytes, fetchedAt }).catch(
        () => undefined,
      )
      return remember(name, { ref, fetchedAt })
    } catch {
      return
    } finally {
      downloadAbort.dispose()
    }
  },
)

/** Compare against each bank's own model IDs and grouping rules. */
function covers(name: BankName, model: string, ids: string[]) {
  return name === "dubias"
    ? ids.includes(model === SOL ? ASTRA : model)
    : ids.some((id) => canonical(id) === model)
}

/** Unknown models can check for updates sooner, without refreshing on every retry. */
export async function getReferences(id: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const model = canonical(id)
  const load = (name: BankName) =>
    parsed.get(name) ?? readCached({ name }, { signal })
  const [primary, secondary] = await Promise.all([
    load("dubias"),
    load("modelTrace"),
  ])
  const supports = (name: BankName, entry?: Cached) =>
    entry && covers(name, model, entry.ref.ids)
  const ttl =
    supports("dubias", primary) || supports("modelTrace", secondary)
      ? REFRESH_MS
      : COVERAGE_RECHECK_MS

  const match = async (
    name: BankName,
    cached?: Cached,
  ): Promise<Match | undefined> => {
    let entry = cached
    if (!entry || Date.now() - entry.fetchedAt >= ttl) {
      const fresh = await download({ name }, { signal })
      if (!fresh && !supports(name, cached)) return
      entry = fresh ?? cached
    } else {
      remember(name, entry)
    }
    if (!entry) return
    return {
      version: entry.ref.version,
      score: entry.ref.score,
      covered: covers(name, model, entry.ref.ids),
    }
  }

  const [dubias, modelTrace] = await Promise.all([
    match("dubias", primary),
    match("modelTrace", secondary),
  ])
  signal?.throwIfAborted()
  return {
    model,
    dubias,
    modelTrace,
    covered: !!(dubias?.covered || modelTrace?.covered),
    available: !!(dubias || modelTrace),
  }
}

/** Distinguish missing coverage, a broken scorer and a legitimate abstention. */
async function evaluate(
  ref: Match | undefined,
  outputs: Output[],
  explore: boolean,
): Promise<FingerprintResult> {
  if (!ref) return { status: STATUS.Unavailable }
  const { version } = ref
  if (!explore && !ref.covered) return { version, status: STATUS.Unsupported }
  if (!outputs.length) return { version, status: STATUS.Covered }
  if (!outputs.some((o) => o.text)) return { version, status: STATUS.Partial }
  try {
    return { version, ...(await ref.score(outputs)) }
  } catch {
    return { version, status: STATUS.Unavailable }
  }
}

/** Neither a wire ID nor a rejected ModelTrace attribution can break a tie. */
export async function compareFingerprints(
  refs: Awaited<ReturnType<typeof getReferences>>,
  outputs: Output[],
  explore = false,
): Promise<
  Pick<
    IdentityReport,
    "dubias" | "modelTrace" | "verdict" | "reason" | "candidate"
  >
> {
  const [dubias, modelTrace] = await Promise.all([
    evaluate(refs.dubias, outputs, explore),
    evaluate(refs.modelTrace, outputs, explore),
  ])
  const unknown = (reason: NonNullable<IdentityReport["reason"]>) =>
    ({
      dubias,
      modelTrace,
      verdict: VERDICT.Unknown,
      reason,
    }) as const
  if (!outputs.length) {
    if (!refs.available) return unknown(REASON.Unavailable)
    return unknown(refs.covered ? REASON.Covered : REASON.Unsupported)
  }
  const results = [dubias, modelTrace]
  const available = results.filter(
    (r) => r.status !== STATUS.Unavailable && r.status !== STATUS.Unsupported,
  )
  if (!available.length) return unknown(REASON.Unavailable)
  for (const r of available) {
    if (
      r.status === STATUS.Close ||
      r.status === STATUS.Invalid ||
      r.status === STATUS.Partial ||
      r.status === STATUS.Rejected
    )
      return unknown(r.status)
  }
  const secondary =
    modelTrace.candidate && comparisonGroup(modelTrace.candidate)
  const candidate = dubias.candidate ?? secondary
  if (!candidate) return unknown(REASON.Unavailable)
  if (secondary && candidate !== secondary) return unknown(REASON.Conflict)
  if (explore)
    return { dubias, modelTrace, candidate, verdict: VERDICT.Unknown }
  if (candidate === GROUP && comparisonGroup(refs.model) === GROUP)
    return unknown(REASON.Group)
  return {
    dubias,
    modelTrace,
    candidate,
    verdict: candidate === refs.model ? VERDICT.Pass : VERDICT.Suspect,
  }
}
