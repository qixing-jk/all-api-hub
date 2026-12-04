import {
  closedBridgeState,
  isBridgeScope,
  type BridgeReadRequest,
  type BridgeRedaction,
  type BridgeResult,
  type BridgeScope,
  type BridgeState,
} from "./contracts"

interface BridgeDependencies {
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
  saveSession: (state: BridgeState) => Promise<void>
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

export interface RawBridgeAccess {
  accountId: string
  expiresAt: number
  rawGrantId?: string
}

/** Previous session records used this field until their five-minute expiry. */
export const LEGACY_RAW_GRANT_FIELD = "grant" + "Id"

const rawAccessDurationMs = 5 * 60 * 1000

/** Owns authorization and invalidates reads immediately when consent changes. */
export class DevBridge {
  private state = closedBridgeState()
  private rawAccess: RawBridgeAccess | undefined
  private stateVersion = 0
  private rawAccessVersion = 0
  private rawSessionWrite: Promise<void> = Promise.resolve()
  private bridgeSessionWrite: Promise<void> = Promise.resolve()

  private saveBridgeSession(state: BridgeState): Promise<void> {
    const write = this.bridgeSessionWrite.then(() =>
      this.deps.saveSession(state),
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
    return { ...this.state, scopes: [...this.state.scopes] }
  }

  /** Returns the version used to reject stale asynchronous state restoration. */
  getStateVersion(): number {
    return this.stateVersion
  }

  /** Resumes worker state only from the browser's memory-only session store. */
  async restore(
    value: unknown,
    expectedVersion = this.stateVersion,
  ): Promise<void> {
    if (expectedVersion !== this.stateVersion) return
    const stateVersion = ++this.stateVersion
    this.state = closedBridgeState()
    if (!value || typeof value !== "object") return
    const stored = value as Partial<BridgeState>
    if (
      stored.enabled !== true ||
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission())
    )
      return
    if (stateVersion !== this.stateVersion) return
    this.state = {
      enabled: true,
      scopes: Array.isArray(stored.scopes)
        ? [...new Set(stored.scopes.filter(isBridgeScope))]
        : [],
      redaction: stored.redaction === "masked" ? "masked" : "redacted",
      generation:
        Math.max(
          this.state.generation,
          Number.isSafeInteger(stored.generation) ? stored.generation! : 0,
        ) + 1,
    }
    const restoredState = this.getState()
    try {
      await this.saveBridgeSession(restoredState)
      if (stateVersion === this.stateVersion)
        await this.deps.publish(restoredState)
    } catch (error) {
      if (stateVersion !== this.stateVersion) return
      this.state = {
        ...closedBridgeState(),
        generation: this.state.generation + 1,
      }
      const cleanup = await Promise.allSettled([
        this.saveRawSession(undefined),
        this.saveBridgeSession(this.getState()),
        this.deps.close(),
      ])
      const failure = cleanup.find((result) => result.status === "rejected")
      if (failure?.status === "rejected") throw failure.reason
      throw error
    }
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
      this.state.enabled &&
      this.state.scopes.includes("accounts") &&
      typeof candidate?.accountId === "string" &&
      (rawGrantId === undefined || typeof rawGrantId === "string") &&
      candidate.accountId.length > 0 &&
      Number.isSafeInteger(candidate?.expiresAt) &&
      candidate!.expiresAt! > Date.now()
    ) {
      this.rawAccess = {
        accountId: candidate.accountId,
        expiresAt: candidate!.expiresAt!,
        rawGrantId: rawGrantId as string | undefined,
      }
      return
    }
    this.rawAccess = undefined
    await this.saveRawSession(undefined)
    if (accessVersion !== this.rawAccessVersion) return
  }

  /** Captures the raw-grant version before an asynchronous session read. */
  getRawAccessVersion(): number {
    return this.rawAccessVersion
  }

  /** Grants raw access to one selected account for five minutes. */
  async unlockRaw(accountId: string): Promise<RawBridgeAccess> {
    const accessVersion = ++this.rawAccessVersion
    if (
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
      throw new Error("RAW_ACCESS_NOT_AUTHORIZED")
    if (
      accessVersion !== this.rawAccessVersion ||
      !this.state.enabled ||
      !this.state.scopes.includes("accounts")
    )
      throw new Error("RAW_ACCESS_NOT_AUTHORIZED")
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
        throw new Error("RAW_ACCESS_NOT_AUTHORIZED")
      this.rawAccess = access
      await this.deps.audit({
        action: "raw_unlock",
        scopes: ["accounts"],
        status: 200,
      })
      if (accessVersion !== this.rawAccessVersion)
        throw new Error("RAW_ACCESS_NOT_AUTHORIZED")
      return { accountId: access.accountId, expiresAt: access.expiresAt }
    } catch (error) {
      if (this.rawAccess?.rawGrantId === access.rawGrantId)
        this.rawAccess = undefined
      await this.deps.clearRawSessionIfMatches(access)
      throw error
    }
  }

  /** Revokes the current session's raw account grant. */
  async revokeRaw(): Promise<void> {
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
  async configure(change: {
    enabled?: boolean
    scope?: BridgeScope
    allowed?: boolean
    redaction?: BridgeRedaction
  }): Promise<BridgeState> {
    const stateVersion = ++this.stateVersion
    if (change.enabled === false) {
      this.state = {
        ...closedBridgeState(),
        generation: this.state.generation + 1,
      }
      const nextState = this.getState()
      const cleanup = await Promise.allSettled([
        this.revokeRaw(),
        this.saveBridgeSession(nextState),
        this.deps.close(),
      ])
      const failure = cleanup.find((result) => result.status === "rejected")
      if (failure?.status === "rejected") throw failure.reason
      return this.getState()
    }
    const isUnlocked = await this.deps.isUnlocked()
    const hasPermission = await this.deps.hasPermission()
    if (stateVersion !== this.stateVersion) return this.getState()
    if (!isUnlocked || !hasPermission) {
      throw new Error("BRIDGE_NOT_AUTHORIZED")
    }
    const scopes = new Set(this.state.scopes)
    if (change.scope) {
      if (!this.state.enabled || !isBridgeScope(change.scope))
        throw new Error("BRIDGE_DISABLED")
      if (change.allowed) scopes.add(change.scope)
      else scopes.delete(change.scope)
    }
    this.state = {
      enabled: change.enabled ?? this.state.enabled,
      scopes: [...scopes],
      redaction: change.redaction ?? this.state.redaction,
      generation: this.state.generation + 1,
    }
    const nextState = this.getState()
    try {
      const cleanup =
        change.scope === "accounts" && !change.allowed
          ? this.revokeRaw()
          : Promise.resolve()
      await cleanup
      if (stateVersion !== this.stateVersion) return this.getState()
      await this.saveBridgeSession(nextState)
      if (stateVersion !== this.stateVersion) return this.getState()
      await this.deps.publish(nextState)
    } catch (error) {
      if (stateVersion !== this.stateVersion) return this.getState()
      this.state = {
        ...closedBridgeState(),
        generation: this.state.generation + 1,
      }
      this.rawAccessVersion += 1
      this.rawAccess = undefined
      const cleanup = await Promise.allSettled([
        this.saveRawSession(undefined),
        this.saveBridgeSession(this.getState()),
        this.deps.close(),
      ])
      const failure = cleanup.find((result) => result.status === "rejected")
      if (failure?.status === "rejected") throw failure.reason
      throw error
    }
    return this.getState()
  }

  /** Rejects the entire batch before loading any domain when consent is missing. */
  async read(request: BridgeReadRequest): Promise<BridgeResult> {
    if (
      !this.state.enabled ||
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission())
    ) {
      return { status: 403, error: "BRIDGE_DISABLED" }
    }
    if (typeof request.token !== "string" || request.token.length === 0)
      return { status: 401, error: "ACCESS_TOKEN_REQUIRED" }
    if (!(await this.deps.hasAccessCredential()))
      return { status: 403, error: "ACCESS_PASSWORD_NOT_CONFIGURED" }
    if (!(await this.deps.verifyAccessToken(request.token))) {
      await this.deps.audit({ action: "read", scopes: [], status: 401 })
      return { status: 401, error: "INVALID_ACCESS_TOKEN" }
    }
    const scopes = request.scopes
    if (
      !Array.isArray(scopes) ||
      scopes.length === 0 ||
      scopes.length > 5 ||
      !scopes.every(isBridgeScope)
    ) {
      return { status: 400, error: "INVALID_SCOPES" }
    }
    if (!scopes.every((scope) => this.state.scopes.includes(scope))) {
      await this.deps.audit({ action: "read", scopes: [], status: 403 })
      return { status: 403, error: "SCOPE_NOT_AUTHORIZED" }
    }
    if (request.raw === true)
      return this.readRaw(request, scopes as BridgeScope[], request.token)
    const generation = this.state.generation
    const redaction = request.redaction ?? this.state.redaction
    if (redaction !== "redacted" && redaction !== "masked")
      return { status: 403, error: "REDACTION_NOT_AUTHORIZED" }
    if (redaction === "masked" && this.state.redaction !== "masked")
      return { status: 403, error: "REDACTION_NOT_AUTHORIZED" }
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
      return { status: 403, error: "CONSENT_CHANGED" }
    }
    await this.deps.audit({ action: "read", scopes, status: 200 })
    if (
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission()) ||
      !(await this.deps.verifyAccessToken(request.token)) ||
      generation !== this.state.generation ||
      !this.state.enabled ||
      !scopes.every((scope) => this.state.scopes.includes(scope))
    )
      return { status: 403, error: "CONSENT_CHANGED" }
    return { status: 200, snapshots }
  }

  private async readRaw(
    request: BridgeReadRequest,
    scopes: BridgeScope[],
    token: string,
  ): Promise<BridgeResult> {
    if (!(await this.deps.hasAccessCredential())) {
      await this.revokeRaw()
      return { status: 403, error: "ACCESS_PASSWORD_NOT_CONFIGURED" }
    }
    const access = this.rawAccess
    const requestedAccountId = Number.isSafeInteger(request.accountRef)
      ? await this.deps.resolveRawAccountId(request.accountRef as number)
      : null
    const accessVersion = this.rawAccessVersion
    if (
      scopes.length !== 1 ||
      scopes[0] !== "accounts" ||
      !access ||
      access.expiresAt <= Date.now() ||
      requestedAccountId !== access.accountId
    ) {
      if (access && access.expiresAt <= Date.now()) await this.revokeRaw()
      await this.deps.audit({ action: "raw_read", scopes: [], status: 403 })
      return { status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" }
    }
    const account = await this.deps.readRawAccount(access.accountId)
    if (
      !account ||
      this.rawAccess?.expiresAt !== access.expiresAt ||
      access.expiresAt <= Date.now() ||
      !this.state.enabled ||
      !this.state.scopes.includes("accounts") ||
      !(await this.deps.isUnlocked()) ||
      !(await this.deps.hasPermission()) ||
      !(await this.deps.verifyAccessToken(token))
    ) {
      await this.deps.audit({ action: "raw_read", scopes: [], status: 403 })
      return { status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" }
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
      accessVersion !== this.rawAccessVersion ||
      this.rawAccess !== access ||
      access.expiresAt <= Date.now() ||
      !this.state.enabled ||
      !this.state.scopes.includes("accounts")
    )
      return { status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" }
    return { status: 200, snapshots: { accounts: [account] } }
  }
}
