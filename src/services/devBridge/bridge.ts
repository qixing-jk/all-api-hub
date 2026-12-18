import {
  BRIDGE_ERROR,
  BRIDGE_REDACTION,
  BRIDGE_SCOPES,
  closedBridgeState,
  GRANT_END_REASON,
  GRANT_KIND,
  includesRawAccount,
  isBridgeRedaction,
  isBridgeScope,
  type BridgeReadRequest,
  type BridgeRedaction,
  type BridgeResult,
  type BridgeScope,
  type BridgeState,
} from "./contracts"
import {
  elapsed,
  rawAccessDurationMs,
  restoreGrant,
  restoreRawGrantId,
  updateGrant,
  type ConsentChange,
  type ScopedGrant,
} from "./grants"

type BridgeChange = ConsentChange & {
  grantEndReason?: BridgeState["grantEndReason"]
  expiredAccess?: BridgeState["expiredAccess"]
  scopes?: BridgeScope[]
  enabled?: boolean
  scope?: BridgeScope
  allowed?: boolean
  redaction?: BridgeRedaction
}

interface RawSelection {
  selectionIdentity: string | null
  accounts: { accountId: string }[]
}

/** Use the same unique candidate IDs for legacy restoration and new grants. */
function candidateIds(selection?: RawSelection) {
  return new Set(selection?.accounts.map((account) => account.accountId))
}

interface BridgeDependencies {
  readRawSelection: () => Promise<RawSelection>
  readGrantIdentity: () => Promise<string | null>
  isUnlocked: () => Promise<boolean>
  hasPermission: () => Promise<boolean>
  hasAccessCredential: () => Promise<boolean>
  verifyAccessToken: (token: string) => Promise<boolean>
  readDomain: (
    scope: BridgeScope,
    redaction: BridgeRedaction,
  ) => Promise<unknown>
  resolveRawAccountId: (accountRef: number) => Promise<string | null>
  readRawAccount: (accountId: string) => Promise<unknown>
  saveSession: (state: BridgeState, grant?: ScopedGrant) => Promise<void>
  saveRawSession: (value: RawBridgeAccess | undefined) => Promise<void>
  clearRawSessionIfMatches: (value: RawBridgeAccess) => Promise<void>
  audit: (event: {
    action: string
    scopes: BridgeScope[]
    status: number
  }) => Promise<void>
  publish: (state: BridgeState) => Promise<void>
  close: () => Promise<void>
}

/** A temporary lookup failure leaves the saved grant available for retry. */
export class GrantIdentityUnavailableError extends Error {
  constructor() {
    super(BRIDGE_ERROR.GrantIdentityUnavailable)
  }
}

export interface RawBridgeAccess {
  accountId: string
  expiresAt: number
  rawGrantId: string
}

/** Previous session records used this field until their five-minute expiry. */
export const LEGACY_RAW_GRANT_FIELD = "grantId"

/** Owns authorization and invalidates reads immediately when consent changes. */
export class DevBridge {
  private state = closedBridgeState()
  private grant?: ScopedGrant
  private rawAccess: RawBridgeAccess | undefined
  private expiryUpdate?: { grant: ScopedGrant; pending: Promise<BridgeState> }
  private latestCommit: Promise<void> = Promise.resolve()
  private pendingRaw?: { previous: ScopedGrant["raw"] }
  private pendingDomains?: BridgeState
  private stateVersion = 0
  private rawAccessVersion = 0
  private rawSessionWrite: Promise<void> = Promise.resolve()
  private bridgeSessionWrite: Promise<void> = Promise.resolve()

  private saveBridgeSession(state: BridgeState): Promise<void> {
    const grant = this.grant
    const write = this.bridgeSessionWrite.then(() =>
      grant
        ? this.deps.saveSession(state, grant)
        : this.deps.saveSession(state),
    )
    this.bridgeSessionWrite = write.catch(() => {})
    return write
  }

  private saveRawSession(value: RawBridgeAccess | undefined): Promise<void> {
    const write = this.rawSessionWrite.then(() =>
      this.deps.saveRawSession(value),
    )
    this.rawSessionWrite = write.catch(() => {})
    return write
  }

  constructor(private readonly deps: BridgeDependencies) {}

  /** Returns a copy so callers cannot mutate consent. */
  getState(): BridgeState {
    return {
      ...this.state,
      scopes: [...this.state.scopes],
      ...(this.grant?.raw && { rawEnabled: true }),
      ...(!!this.grant?.scopes.length && {
        persistent: { expiresAt: this.grant.expiresAt },
      }),
    }
  }

  /** Expose the selected target only to the settings page, never the host. */
  getRawAccess() {
    const raw = this.grant?.raw
    if (raw)
      return "accountIds" in raw
        ? { ...raw, accountIds: [...raw.accountIds] }
        : { ...raw }
    const access = this.rawAccess
    return access && access.expiresAt > Date.now()
      ? { ...access, session: true }
      : undefined
  }

  /** Returns the version used to reject stale asynchronous state restoration. */
  getStateVersion(): number {
    return this.stateVersion
  }

  /** Stop serving an unverifiable record without deleting either consent store. */
  async suspend(): Promise<void> {
    this.stateVersion += 1
    this.rawAccessVersion += 1
    this.grant = undefined
    this.rawAccess = undefined
    this.state = {
      ...closedBridgeState(),
      generation: this.state.generation + 1,
    }
    await this.deps.close()
  }

  /** Restore both consent stores. A temporary lookup failure returns the version eligible for retry. */
  async restore(
    value: unknown,
    expectedVersion = this.stateVersion,
    local?: unknown,
    signal?: AbortSignal,
  ): Promise<number | undefined> {
    if (expectedVersion !== this.stateVersion || signal?.aborted) return
    const stateVersion = ++this.stateVersion
    this.state = closedBridgeState()
    this.pendingRaw = undefined
    this.pendingDomains = undefined
    this.grant = undefined
    const grant = restoreGrant(value, local)
    const stored = (value ?? {}) as Partial<BridgeState>
    if (grant === null) {
      await this.endGrant(false)
      return
    }
    if (!grant && stored.enabled !== true) {
      if (
        stored.grantEndReason === GRANT_END_REASON.Expired ||
        stored.grantEndReason === GRANT_END_REASON.Invalidated
      )
        this.state.grantEndReason = stored.grantEndReason
      return
    }
    if (!(await this.deps.isUnlocked()) || !(await this.deps.hasPermission())) {
      if (grant && stateVersion === this.stateVersion)
        await this.configure({ enabled: false })
      return
    }
    if (grant) {
      const identity = await this.deps
        .readGrantIdentity()
        .catch(() => undefined)
      // An unreadable identity is not evidence that stored consent is stale.
      if (signal?.aborted || stateVersion !== this.stateVersion) return
      if (identity === undefined) return stateVersion
      if (identity !== grant.identity) {
        await this.endGrant(false)
        return
      }
      if (grant.raw && "allAccounts" in grant.raw) {
        // Materialize the original set only from a second, equally bound snapshot.
        const selection = await this.deps
          .readRawSelection()
          .catch(() => undefined)
        if (signal?.aborted || stateVersion !== this.stateVersion) return
        if (!selection) return stateVersion
        const accountIds = [...candidateIds(selection)]
        if (selection.selectionIdentity !== identity || !accountIds.length) {
          await this.endGrant(false)
          return
        }
        grant.raw = {
          accountIds,
          rawGrantId: grant.raw.rawGrantId,
          session: grant.raw.session,
          expiresAt: grant.raw.expiresAt,
        }
      }
    }
    if (stateVersion !== this.stateVersion || signal?.aborted) return
    this.grant = grant
    const restoredScopes = grant?.scopes.length
      ? grant.scopes
      : stored.enabled === true
        ? stored.scopes
        : []
    this.state = {
      enabled: true,
      scopes: Array.isArray(restoredScopes)
        ? [...new Set(restoredScopes.filter(isBridgeScope))]
        : [],
      redaction:
        (grant?.redaction ?? stored.redaction) === BRIDGE_REDACTION.Masked
          ? BRIDGE_REDACTION.Masked
          : BRIDGE_REDACTION.Redacted,
      generation:
        Math.max(
          this.state.generation,
          Number.isSafeInteger(stored.generation) ? stored.generation! : 0,
        ) + 1,
    }
    if (
      (stored.expiredAccess === GRANT_KIND.Domains &&
        !this.state.scopes.length &&
        grant?.raw) ||
      (stored.expiredAccess === GRANT_KIND.Raw &&
        !grant?.raw &&
        this.state.scopes.length)
    )
      this.state.expiredAccess = stored.expiredAccess
    // Partial expiry starts a configuration of its own. Its saved, reduced
    // grant must be retried under that version if publication is interrupted.
    const expiry = grant && this.expireGrant(grant)
    const publicationVersion = this.stateVersion
    try {
      if (expiry && (await expiry)) return
      if (stateVersion !== this.stateVersion) return
      const restoredState = this.getState()
      await this.saveBridgeSession(restoredState)
      if (stateVersion === this.stateVersion)
        await this.deps.publish(restoredState)
    } catch (error) {
      if (publicationVersion !== this.stateVersion) return
      // The expiry configuration already cleans up non-retryable failures.
      if (
        publicationVersion !== stateVersion &&
        !(error instanceof GrantIdentityUnavailableError)
      )
        throw error
      this.grant = undefined
      this.state = {
        ...closedBridgeState(),
        generation: this.state.generation + 1,
      }
      if (error instanceof GrantIdentityUnavailableError) {
        await this.deps.close()
        return publicationVersion
      }
      return this.cleanupFailedPublication(error)
    }
  }

  /** Finish every cleanup operation before propagating the first cleanup or publication error. */
  private async cleanupFailedPublication(error: unknown): Promise<never> {
    const cleanup = await Promise.allSettled([
      this.saveRawSession(undefined),
      this.saveBridgeSession(this.getState()),
      this.deps.close(),
    ])
    const failure = cleanup.find((result) => result.status === "rejected")
    if (failure?.status === "rejected") throw failure.reason
    throw error
  }

  /** Restores a short-lived raw grant only while its account scope remains authorized. */
  async restoreRaw(
    value: unknown,
    expectedVersion = this.rawAccessVersion,
  ): Promise<void> {
    if (expectedVersion !== this.rawAccessVersion) return
    const accessVersion = ++this.rawAccessVersion
    const candidate = value as
      (Partial<RawBridgeAccess> & Record<string, unknown>) | null
    const rawGrantId =
      candidate?.rawGrantId ?? candidate?.[LEGACY_RAW_GRANT_FIELD]
    if (
      !this.grant?.raw &&
      this.state.enabled &&
      this.state.scopes.includes("accounts") &&
      typeof candidate?.accountId === "string" &&
      (rawGrantId === undefined || typeof rawGrantId === "string") &&
      candidate.accountId.length > 0 &&
      Number.isSafeInteger(candidate?.expiresAt) &&
      candidate!.expiresAt! > Date.now()
    ) {
      const access = {
        accountId: candidate.accountId,
        expiresAt: candidate!.expiresAt!,
        rawGrantId: restoreRawGrantId(rawGrantId),
      }
      // A copied reference must keep working across worker restarts.
      if (access.rawGrantId !== rawGrantId) {
        await this.saveRawSession(access)
        if (accessVersion !== this.rawAccessVersion) return
      }
      this.rawAccess = access
      return
    }
    this.rawAccess = undefined
    await this.saveRawSession(undefined)
  }

  /** Captures the raw-grant version before an asynchronous session read. */
  getRawAccessVersion(): number {
    return this.rawAccessVersion
  }

  /** Grants raw access to one selected account for five minutes. */
  async unlockRaw(
    accountId: string,
    selectionIdentity: string,
  ): Promise<RawBridgeAccess> {
    const accessVersion = ++this.rawAccessVersion
    if (
      this.grant?.raw ||
      !this.state.enabled ||
      !this.state.scopes.includes("accounts") ||
      !(await this.deps.hasAccessCredential()) ||
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission()) ||
      !(await this.deps.hasAccessCredential()) ||
      typeof accountId !== "string" ||
      accountId.length === 0 ||
      !(await this.deps.readRawAccount(accountId))
    )
      throw new Error(BRIDGE_ERROR.RawAccessNotAuthorized)
    if ((await this.deps.readGrantIdentity()) !== selectionIdentity)
      throw new Error(BRIDGE_ERROR.RawSelectionChanged)
    if (
      accessVersion !== this.rawAccessVersion ||
      !this.state.enabled ||
      !this.state.scopes.includes("accounts")
    )
      throw new Error(BRIDGE_ERROR.RawAccessNotAuthorized)
    const access: RawBridgeAccess = {
      accountId,
      expiresAt: Date.now() + rawAccessDurationMs,
      rawGrantId: crypto.randomUUID(),
    }
    try {
      await this.saveRawSession(access)
      if (
        accessVersion !== this.rawAccessVersion ||
        !this.state.enabled ||
        !this.state.scopes.includes("accounts")
      )
        throw new Error(BRIDGE_ERROR.RawAccessNotAuthorized)
      this.rawAccess = access
      await this.deps.audit({
        action: "raw_unlock",
        scopes: ["accounts"],
        status: 200,
      })
      if (accessVersion !== this.rawAccessVersion)
        throw new Error(BRIDGE_ERROR.RawAccessNotAuthorized)
      return { ...access }
    } catch (error) {
      if (this.rawAccess?.rawGrantId === access.rawGrantId)
        this.rawAccess = undefined
      await this.deps.clearRawSessionIfMatches(access)
      throw error
    }
  }

  /** Revoke either grant format, including an unlock still awaiting the account. */
  async revokeRaw(): Promise<void> {
    if (this.grant?.raw) {
      await this.configure({ raw: null })
      return
    }
    await this.clearRawSession()
  }

  private async clearRawSession(): Promise<void> {
    const hadGrant = this.rawAccess !== undefined
    this.rawAccessVersion += 1
    this.rawAccess = undefined
    await this.saveRawSession(undefined)
    if (hadGrant)
      await this.deps.audit({
        action: "raw_revoke",
        scopes: ["accounts"],
        status: 200,
      })
  }

  /** Applies a single user consent change before publishing updated snapshots. */
  async configure(change: BridgeChange): Promise<BridgeState> {
    const stateVersion = ++this.stateVersion
    const rawVersion = this.rawAccessVersion
    if (change.enabled === false) {
      const previousScopes = this.state.scopes
      const hadGrant = Boolean(this.grant)
      this.pendingRaw = undefined
      this.pendingDomains = undefined
      this.grant = undefined
      this.state = {
        ...closedBridgeState(),
        generation: this.state.generation + 1,
      }
      if (change.grantEndReason)
        this.state.grantEndReason = change.grantEndReason
      const nextState = this.getState()
      const cleanup = await Promise.allSettled([
        this.clearRawSession(),
        hadGrant &&
          this.deps.audit({
            action: "revoke_all",
            scopes: previousScopes,
            status: 200,
          }),
        this.saveBridgeSession(nextState),
        this.deps.close(),
      ])
      const failure = cleanup.find((result) => result.status === "rejected")
      if (failure?.status === "rejected") throw failure.reason
      return this.getState()
    }
    const superseded = () => {
      if (
        !change.expiredAccess &&
        (change.duration || change.raw !== undefined)
      )
        throw new Error(BRIDGE_ERROR.ConsentChanged)
      return this.getState()
    }
    const isUnlocked = await this.deps.isUnlocked()
    const hasPermission = await this.deps.hasPermission()
    if (stateVersion !== this.stateVersion) return superseded()
    if (!isUnlocked || !hasPermission) {
      throw new Error(BRIDGE_ERROR.BridgeNotAuthorized)
    }
    if (change.scopes && !this.state.enabled)
      throw new Error(BRIDGE_ERROR.BridgeDisabled)
    const scopes = new Set(
      change.expiredAccess === GRANT_KIND.Domains
        ? []
        : (change.scopes ?? this.state.scopes),
    )
    let fullSelection = false
    let identity = this.grant?.identity
    if (change.duration || change.raw) {
      if (!this.state.enabled || !(await this.deps.hasAccessCredential()))
        throw new Error(BRIDGE_ERROR.BridgeNotAuthorized)
      const ids =
        change.raw && "accountIds" in change.raw
          ? change.raw.accountIds
          : undefined
      const selection = ids
        ? await this.deps.readRawSelection().catch(() => undefined)
        : undefined
      const current = ids
        ? selection?.selectionIdentity
        : await this.deps.readGrantIdentity().catch(() => undefined)
      if (stateVersion !== this.stateVersion) return superseded()
      if (current === undefined) throw new GrantIdentityUnavailableError()
      if (change.raw && (!current || current !== change.selectionIdentity)) {
        if (identity && identity !== current) await this.endGrant(false)
        throw new Error(BRIDGE_ERROR.RawSelectionChanged)
      }
      if (!current || (identity && current !== identity)) {
        await this.endGrant(false)
        throw new Error(BRIDGE_ERROR.ConsentChanged)
      }
      if (ids) {
        const candidates = candidateIds(selection)
        fullSelection = ids.length === candidates.size
        if (!ids.every((id) => candidates.has(id)))
          throw new Error(BRIDGE_ERROR.RawSelectionChanged)
      }
      identity = current
      if (
        change.raw &&
        "accountId" in change.raw &&
        !(await this.deps.readRawAccount(change.raw.accountId))
      )
        throw new Error(BRIDGE_ERROR.RawAccessNotAuthorized)
      if (
        stateVersion !== this.stateVersion ||
        (change.raw && rawVersion !== this.rawAccessVersion)
      )
        return superseded()
    }
    if (change.scope) {
      if (!this.state.enabled || !isBridgeScope(change.scope))
        throw new Error(BRIDGE_ERROR.BridgeDisabled)
      if (change.allowed) scopes.add(change.scope)
      else scopes.delete(change.scope)
    }
    const previous = this.getState()
    if (change.raw) this.pendingRaw ??= { previous: this.grant?.raw }
    else if (change.raw === null) this.pendingRaw = undefined
    this.state = {
      enabled: change.enabled ?? this.state.enabled,
      scopes: [...scopes],
      redaction: change.redaction ?? this.state.redaction,
      generation: this.state.generation + 1,
    }
    if (change.expiredAccess) this.state.expiredAccess = change.expiredAccess
    this.grant = updateGrant(this.grant, identity, this.state, change)
    if (!this.grant?.scopes.length) this.pendingDomains = undefined
    else if (
      change.duration ||
      this.grant.scopes.some((scope) => !previous.scopes.includes(scope))
    )
      this.pendingDomains ??= previous
    const nextState = this.getState()
    const target = this.grant?.raw
    const commit = this.commitChange(change, nextState, fullSelection)
    this.latestCommit = commit
    await commit
    if (change.raw !== undefined && !change.expiredAccess) {
      // A redaction or scope edit can carry this exact raw selection forward.
      // Require its save and publication, even across multiple replacements.
      await this.waitForCurrentCommit()
      if (!this.state.enabled || this.grant?.raw !== target) return superseded()
    } else if (
      change.duration &&
      nextState.generation !== this.state.generation
    )
      return superseded()
    return this.getState()
  }

  /** Wait for the latest applied change, including any successor during the wait. */
  async waitForCurrentCommit(): Promise<void> {
    let current
    do {
      current = this.latestCommit
      await current
    } while (current !== this.latestCommit)
  }

  private async commitChange(
    change: BridgeChange,
    nextState: BridgeState,
    fullSelection: boolean,
  ): Promise<void> {
    const current = () => nextState.generation === this.state.generation
    try {
      if (
        change.raw !== undefined ||
        (change.scopes && !nextState.scopes.includes("accounts")) ||
        (change.scope === "accounts" && !change.allowed)
      )
        await this.clearRawSession()
      if (!current()) return
      if (change.raw !== undefined)
        await this.deps.audit({
          action: !change.raw
            ? "raw_revoke"
            : fullSelection || "allAccounts" in change.raw
              ? "raw_unlock_all"
              : "raw_unlock",
          scopes: ["accounts"],
          status: 200,
        })
      if (change.duration)
        await this.deps.audit({
          action: "grant_domains",
          scopes: nextState.scopes,
          status: 200,
        })
      if (!current()) return
      // Do not let a restart restore new authority before host confirmation.
      if (this.pendingRaw || this.pendingDomains) {
        await this.deps.publish(nextState)
        if (!current()) return
        await this.saveBridgeSession(nextState)
        if (current()) {
          this.pendingRaw = undefined
          this.pendingDomains = undefined
        }
      } else {
        await this.saveBridgeSession(nextState)
        if (current()) await this.deps.publish(nextState)
      }
    } catch (error) {
      // Report a failed replacement to the original caller without revoking newer consent.
      if (!current()) throw error
      const pending = this.pendingRaw
      const domains = this.pendingDomains
      this.pendingRaw = undefined
      this.pendingDomains = undefined
      if (error instanceof GrantIdentityUnavailableError) {
        if (domains && this.grant) {
          this.state.scopes = domains.scopes
          this.grant = {
            ...this.grant,
            scopes: domains.persistent ? domains.scopes : [],
            expiresAt: domains.persistent?.expiresAt ?? null,
          }
        }
        if (pending && this.grant) {
          this.grant = pending.previous
            ? { ...this.grant, raw: pending.previous }
            : updateGrant(this.grant, this.grant.identity, this.state, {
                raw: null,
              })
        }
        if (pending || domains) {
          if (!this.grant?.raw && !this.grant?.scopes.length)
            this.grant = undefined
          this.state.generation += 1
          await this.saveBridgeSession(this.getState())
        }
        throw error
      }
      this.state = {
        ...closedBridgeState(),
        generation: this.state.generation + 1,
      }
      this.grant = undefined
      this.rawAccessVersion += 1
      this.rawAccess = undefined
      return this.cleanupFailedPublication(error)
    }
  }

  /** Check on use as well as on storage changes. A sleeping worker may miss a timer. */
  async validateGrant(): Promise<boolean> {
    const grant = this.grant
    if (!grant) return true
    const identity = await this.deps.readGrantIdentity().catch(() => undefined)
    if (identity === undefined || grant !== this.grant) return false
    if (identity !== grant.identity) {
      await this.endGrant(false)
      return false
    }
    if (!(await this.expireGrant(grant))) return grant === this.grant
    // A concurrent edit may have inherited the elapsed deadline.
    if (!this.state.enabled || grant === this.grant) return false
    return this.validateGrant()
  }

  private async expireGrant(grant: ScopedGrant) {
    const expired = elapsed(grant)
    if (!expired.domains && !expired.raw) return false
    if (
      (expired.domains || !this.state.scopes.length) &&
      (expired.raw || !grant.raw)
    ) {
      await this.endGrant(true)
    } else {
      // A timer and a settings refresh can observe the same elapsed deadline.
      // Share its write so neither validation supersedes the other's update.
      if (this.expiryUpdate?.grant !== grant) {
        const pending = this.configure({
          expiredAccess: expired.domains ? GRANT_KIND.Domains : GRANT_KIND.Raw,
          ...(expired.raw && { raw: null }),
        })
        this.expiryUpdate = { grant, pending }
      }
      try {
        await this.expiryUpdate.pending
      } finally {
        if (this.expiryUpdate?.grant === grant) this.expiryUpdate = undefined
      }
    }
    return true
  }

  private endGrant(expired: boolean): Promise<BridgeState> {
    return this.configure({
      enabled: false,
      grantEndReason: expired
        ? GRANT_END_REASON.Expired
        : GRANT_END_REASON.Invalidated,
    })
  }

  /** Rejects the entire batch before loading any domain when consent is missing. */
  async read(request: BridgeReadRequest): Promise<BridgeResult> {
    if (
      (this.grant && !(await this.validateGrant())) ||
      !this.state.enabled ||
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission())
    ) {
      return { status: 403, error: BRIDGE_ERROR.BridgeDisabled }
    }
    if (typeof request.token !== "string" || request.token.length === 0)
      return { status: 401, error: BRIDGE_ERROR.AccessTokenRequired }
    if (!(await this.deps.hasAccessCredential()))
      return { status: 403, error: BRIDGE_ERROR.AccessPasswordNotConfigured }
    if (!(await this.deps.verifyAccessToken(request.token))) {
      await this.deps.audit({ action: "read", scopes: [], status: 401 })
      return { status: 401, error: BRIDGE_ERROR.InvalidAccessToken }
    }
    const scopes = request.scopes
    if (
      !Array.isArray(scopes) ||
      scopes.length === 0 ||
      scopes.length > BRIDGE_SCOPES.length ||
      !scopes.every(isBridgeScope)
    ) {
      return { status: 400, error: BRIDGE_ERROR.InvalidScopes }
    }
    if (
      !(request.raw === true && this.grant?.raw) &&
      !scopes.every((scope) => this.state.scopes.includes(scope))
    ) {
      await this.deps.audit({ action: "read", scopes: [], status: 403 })
      return { status: 403, error: BRIDGE_ERROR.ScopeNotAuthorized }
    }
    if (request.raw === true)
      return this.readRaw(request, scopes, request.token)
    const generation = this.state.generation
    const redaction = request.redaction ?? this.state.redaction
    if (!isBridgeRedaction(redaction))
      return { status: 403, error: BRIDGE_ERROR.RedactionNotAuthorized }
    if (
      redaction === BRIDGE_REDACTION.Masked &&
      this.state.redaction !== BRIDGE_REDACTION.Masked
    )
      return { status: 403, error: BRIDGE_ERROR.RedactionNotAuthorized }
    const snapshots = Object.fromEntries(
      await Promise.all(
        scopes.map(async (scope) => [
          scope,
          await this.deps.readDomain(scope, redaction),
        ]),
      ),
    )
    if (
      generation !== this.state.generation ||
      !this.state.enabled ||
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission()) ||
      !(await this.deps.verifyAccessToken(request.token))
    ) {
      return { status: 403, error: BRIDGE_ERROR.ConsentChanged }
    }
    await this.deps.audit({ action: "read", scopes, status: 200 })
    if (
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission()) ||
      !(await this.deps.verifyAccessToken(request.token)) ||
      (this.grant && !(await this.validateGrant())) ||
      generation !== this.state.generation ||
      !this.state.enabled ||
      !scopes.every((scope) => this.state.scopes.includes(scope))
    )
      return { status: 403, error: BRIDGE_ERROR.ConsentChanged }
    return { status: 200, snapshots }
  }

  private async readRaw(
    request: BridgeReadRequest,
    scopes: BridgeScope[],
    token: string,
  ): Promise<BridgeResult> {
    if (!(await this.deps.hasAccessCredential())) {
      await this.revokeRaw()
      return { status: 403, error: BRIDGE_ERROR.AccessPasswordNotConfigured }
    }
    const access = this.pendingRaw
      ? undefined
      : (this.grant?.raw ?? this.rawAccess)
    const accessVersion = this.rawAccessVersion
    // The grant identity already binds reference order. A new grant must not
    // satisfy an old handoff, even if it now authorizes the same number.
    const reference = request.accountRef
    const ref =
      reference &&
      typeof reference === "object" &&
      "grantId" in reference &&
      reference.grantId === access?.rawGrantId &&
      "ref" in reference
        ? reference.ref
        : reference
    const requestedAccountId =
      typeof ref === "number" && Number.isSafeInteger(ref)
        ? await this.deps.resolveRawAccountId(ref)
        : null
    const authorized = () =>
      !!access &&
      (this.grant?.raw ?? this.rawAccess) === access &&
      (access.expiresAt === null || access.expiresAt > Date.now()) &&
      (this.grant?.raw === access || this.state.scopes.includes("accounts"))
    if (
      scopes.length !== 1 ||
      scopes[0] !== "accounts" ||
      !requestedAccountId ||
      !access ||
      !authorized() ||
      !includesRawAccount(access, requestedAccountId)
    ) {
      if (this.rawAccess && this.rawAccess.expiresAt <= Date.now())
        await this.revokeRaw()
      await this.deps.audit({ action: "raw_read", scopes: [], status: 403 })
      return { status: 403, error: BRIDGE_ERROR.RawAccessNotAuthorized }
    }
    const account = await this.deps.readRawAccount(requestedAccountId)
    if (
      !account ||
      !authorized() ||
      !this.state.enabled ||
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission()) ||
      !(await this.deps.verifyAccessToken(token))
    ) {
      await this.deps.audit({ action: "raw_read", scopes: [], status: 403 })
      return { status: 403, error: BRIDGE_ERROR.RawAccessNotAuthorized }
    }
    await this.deps.audit({
      action: "raw_read",
      scopes: ["accounts"],
      status: 200,
    })
    if (
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission()) ||
      !(await this.deps.verifyAccessToken(token)) ||
      (this.grant && !(await this.validateGrant())) ||
      accessVersion !== this.rawAccessVersion ||
      !authorized() ||
      !this.state.enabled
    )
      return { status: 403, error: BRIDGE_ERROR.RawAccessNotAuthorized }
    return { status: 200, snapshots: { accounts: [account] } }
  }
}
