import {
  GRANT_DURATION,
  isBridgeRedaction,
  isBridgeScope,
  isRawGrantId,
  type BridgeRedaction,
  type BridgeScope,
  type BridgeState,
  type GrantDuration,
  type RawConsent,
  type RawTarget,
} from "./contracts"

export interface ScopedGrant {
  raw?: RawConsent
  scopes: BridgeScope[]
  identity: string
  expiresAt: number | null
  redaction: BridgeRedaction
}

const HOUR_MS = 60 * 60 * 1000
export const rawAccessDurationMs = 5 * 60 * 1000

/** Use absolute deadlines so a worker restart never renews consent. */
function deadline(duration: GrantDuration) {
  switch (duration) {
    case GRANT_DURATION.Session:
    case GRANT_DURATION.Permanent:
      return null
    case GRANT_DURATION.FiveMinutes:
      return Date.now() + rawAccessDurationMs
    case GRANT_DURATION.Hour:
      return Date.now() + HOUR_MS
    case GRANT_DURATION.Day:
      return Date.now() + 24 * HOUR_MS
  }
}

/** Require an explicit target and reject ambiguous all/single selections. */
export function isRawTarget(value: unknown): value is RawTarget {
  if (!value || typeof value !== "object") return false
  if ("accountIds" in value) {
    const ids = value.accountIds
    return (
      !("accountId" in value) &&
      !("allAccounts" in value) &&
      Array.isArray(ids) &&
      ids.length > 0 &&
      ids.every((id) => typeof id === "string" && id.length > 0) &&
      new Set(ids).size === ids.length
    )
  }
  if ("allAccounts" in value)
    return value.allAccounts === true && !("accountId" in value)
  return (
    "accountId" in value &&
    typeof value.accountId === "string" &&
    value.accountId.length > 0
  )
}

export type ConsentChange = { duration?: GrantDuration } & (
  | { raw: RawTarget & { duration: GrantDuration }; selectionIdentity: string }
  | { raw?: null }
)

/** A scope edit inherits the current deadline. Only an explicit duration renews it. */
export function updateGrant(
  previous: ScopedGrant | undefined,
  identity: string | undefined,
  state: BridgeState,
  change: ConsentChange,
): ScopedGrant | undefined {
  if (!identity) return undefined
  const persistDomains = change.duration
    ? change.duration !== GRANT_DURATION.Session
    : !!previous?.scopes.length
  const scopes = persistDomains ? state.scopes : []
  let raw = change.raw === null ? undefined : previous?.raw
  if (change.raw) {
    const { duration, ...target } = change.raw
    raw = {
      ...target,
      rawGrantId: crypto.randomUUID(),
      expiresAt: deadline(duration),
      session:
        duration === GRANT_DURATION.Session ||
        duration === GRANT_DURATION.FiveMinutes,
    }
  }
  if (!scopes.length && !raw) return undefined
  return {
    identity,
    scopes,
    redaction: state.redaction,
    raw,
    expiresAt: !scopes.length
      ? null
      : change.duration
        ? deadline(change.duration)
        : (previous?.expiresAt ?? null),
  }
}

/** Session-only choices must never be restored from local storage or vice versa. */
export function partitionConsent(state: BridgeState, grant?: ScopedGrant) {
  if (!grant) return { session: state }
  const { raw, ...domains } = grant
  const session = {
    enabled: true,
    scopes: grant.scopes.length ? [] : state.scopes,
    generation: state.generation,
    redaction: state.redaction,
    ...(state.expiredAccess && { expiredAccess: state.expiredAccess }),
    ...(raw?.session && { sessionRaw: { identity: grant.identity, raw } }),
  }
  const localRaw = raw?.session ? undefined : raw
  const local =
    grant.scopes.length || localRaw ? { ...domains, raw: localRaw } : undefined
  return { session, local }
}

/** Restore only complete, well-typed grants with the original binding and deadlines. */
export function restoreGrant(
  session: unknown,
  local: unknown,
): ScopedGrant | null | undefined {
  const saved = local as Partial<ScopedGrant> | null
  const tab = session as {
    enabled?: boolean
    redaction?: BridgeRedaction
    sessionRaw?: { identity?: string; raw?: RawConsent }
  } | null
  const extra = tab?.enabled === true ? tab.sessionRaw : undefined
  if (local === undefined && extra === undefined) return undefined
  const { identity, redaction, scopes, expiresAt, raw } =
    local === undefined
      ? {
          identity: extra?.identity,
          redaction: tab?.redaction,
          scopes: [],
          expiresAt: null,
          raw: undefined,
        }
      : (saved ?? {})
  if (
    typeof identity !== "string" ||
    !isBridgeRedaction(redaction) ||
    !Array.isArray(scopes) ||
    !scopes.every(isBridgeScope) ||
    (local !== undefined && scopes.length === 0 && !raw) ||
    (expiresAt !== null &&
      (typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt))) ||
    (extra !== undefined &&
      (extra?.identity !== identity || !extra.raw || raw !== undefined))
  )
    return null
  const target = raw ?? extra?.raw
  if (
    target !== undefined &&
    (!isRawTarget(target) ||
      target.session !== !!extra ||
      (target.expiresAt !== null && !Number.isSafeInteger(target.expiresAt)))
  )
    return null
  const restored = target && {
    ...target,
    rawGrantId: restoreRawGrantId(target.rawGrantId),
  }
  return { identity, redaction, scopes, expiresAt, raw: restored }
}

/** Older grants have no ID. Only a UUID from storage may enter a copied shell command. */
export function restoreRawGrantId(value: unknown): string {
  return isRawGrantId(value) ? value : crypto.randomUUID()
}

/** Identify each elapsed deadline independently, including on worker wake-up. */
export function elapsed(grant: ScopedGrant) {
  const now = Date.now()
  return {
    domains: grant.expiresAt !== null && grant.expiresAt <= now,
    raw: grant.raw?.expiresAt != null && grant.raw.expiresAt <= now,
  }
}
