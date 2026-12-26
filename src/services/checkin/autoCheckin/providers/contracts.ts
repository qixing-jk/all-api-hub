import {
  type CHECK_IN_METHOD_STATUS_OUTCOMES,
  type CHECK_IN_PROVIDER_READINESS_REASONS,
} from "~/constants/checkIn"
import type { CheckInDiscoveryReads } from "~/services/apiService/sub2api/checkin/statusRequest"
import type {
  ApiServiceRequest,
  ApiTransportRequestObserver,
} from "~/services/apiTransport/type"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import type { SiteAccount } from "~/types"
import type { CheckInReadinessMessageKey } from "~/types/autoCheckin"
import type {
  CheckInMethodDetection,
  CheckInMethodStatus,
  CheckInMethodUnknownReason,
} from "~/types/checkIn"
import type { TempWindowRequestSource } from "~/types/tempWindowFetch"

export const CHECK_IN_STATUS_DAY_GUARD_OWNERS = {
  Provider: "provider",
  Caller: "caller",
} as const

/** Read-only context shared by discovery and selected status refresh. */
export interface AutoCheckinProviderReadContext {
  account?: SiteAccount
  /** This read can settle a stored result, even without an execution context. */
  verifyResult?: boolean
  /** Only authorized execution admission may renew credentials; discovery and reconciliation stay passive. */
  authenticationRecovery?: Pick<
    AutoCheckinProviderContext,
    "tempWindowRequestSource" | "protectionBypassExecution"
  >
  /** Existing refresh transport context; discovery supplies `account`. */
  request?: ApiServiceRequest
  signal?: AbortSignal
  observedAt: number
  /** Scoped to one passive discovery of one account. Never reused by execution or readback. */
  discoveryReads?: CheckInDiscoveryReads
  /** The caller checks the read interval and bounds rollover retries when selected. */
  dayBoundaryGuardOwner?: (typeof CHECK_IN_STATUS_DAY_GUARD_OWNERS)[keyof typeof CHECK_IN_STATUS_DAY_GUARD_OWNERS]
}

export type AutoCheckinProviderDetectResult =
  | CheckInMethodDetection
  | {
      detection: CheckInMethodDetection
      status?: CheckInMethodStatus
    }

export interface AnyrouterCheckInParams {
  id?: string
  site_url: string
  cookieAuthSessionCookie?: string
  account_info: {
    id: number
  }
}

/** Execution dependencies supplied by the check-in scheduler. */
export interface AutoCheckinMutationLifecycle extends ApiTransportRequestObserver {
  dispatched: boolean
  responseReceived: boolean
  /** Earliest possible submission and its verified site calendar. */
  admittedMutation?: { startedAt: number; resetTimeZone: string }
  /** Persist a non-repeatable claim before transport can send it. */
  reserveClaim?: (mutation: {
    siteDay: string
    startedAt: number
    resetTimeZone: string
  }) => Promise<void>
  /** Server day admitted for this attempt, independent of when readback completes. */
  admittedSiteDay?: string
}

export type KnownCheckInMethodStatus = Extract<
  CheckInMethodStatus,
  { outcome: typeof CHECK_IN_METHOD_STATUS_OUTCOMES.Known }
>

export interface AutoCheckinProviderContext {
  tempWindowRequestSource: TempWindowRequestSource
  protectionBypassExecution: ProtectionBypassExecution
  /** Process-local evidence for classifying a lost mutation response. */
  mutationLifecycle?: AutoCheckinMutationLifecycle
  /** Fresh status read by the Module in this execution cycle. */
  statusProof?: KnownCheckInMethodStatus
  /** Rechecks mutation intent and can pass the admitted account to the caller. */
  beforeRecoveredMutation?: (
    onAdmitted?: (currentAccount: SiteAccount) => void,
  ) => Promise<boolean>
}

export type AutoCheckinProviderReadiness =
  | { ready: true }
  | {
      ready: false
      messageKey?: CheckInReadinessMessageKey
      reason: (typeof CHECK_IN_PROVIDER_READINESS_REASONS)[keyof typeof CHECK_IN_PROVIDER_READINESS_REASONS]
    }

/** Executable compatibility contract for a registered check-in method. */
export interface AutoCheckinProvider {
  /** Share transient resources between admission, submission and readback for one attempt. */
  forExecution?: (context: AutoCheckinProviderContext) => Required<
    Pick<AutoCheckinProvider, "getStatus" | "checkIn">
  > & {
    /** User verification or execution admission may renew credentials on the first status read. */
    getAuthenticatedStatus: NonNullable<AutoCheckinProvider["getStatus"]>
    /** Reconfirm an imported selection within the same authenticated execution. */
    detect?: AutoCheckinProvider["detect"]
    /** Localized guidance for the latest denied status read in this attempt. */
    readonly accessFailureMessageKey?: CheckInReadinessMessageKey
  }
  /** Maps provider-specific status errors for both discovery and execution. */
  classifyStatusError?: (error: unknown) => CheckInMethodUnknownReason
  /**
   * This protocol must confirm today's status before it mutates. Only a method
   * with `getStatus` can honour it; a method without readback submits directly.
   */
  readonly requiresAuthoritativeStatusBeforeMutation?: boolean
  /** The account can regain eligibility outside the extension and needs fresh status on a run. */
  readonly revalidateDisabledStatusOnRun?:
    boolean | ((account: SiteAccount) => boolean)
  /** A negative status cannot settle an uncertain submission for this protocol. */
  readonly requiresPositiveReadback?: boolean
  /** Only pre-mutation admission is owned by this account's login workflow. */
  ownsStatusAdmission?: (account: SiteAccount) => boolean
  /**
   * This protocol has one canonical route the account may replace with its
   * deployment's own path. Declared only where the operations behind that route
   * are otherwise identical, so an override never invents a new protocol.
   */
  readonly supportsRouteOverride?: boolean
  /** The actual account path for discovery exclusion and mutation admission. */
  resolveRoutePath?: (account: SiteAccount) => string
  /**
   * Read-only probe for one candidate path offered by the deployment's own
   * assets. Returns a verified status, or `undefined` when the path is not this
   * method's contract; it never mutates and never falls back to a mutation.
   */
  probeRouteOverride?: (input: {
    account: SiteAccount
    path: string
    signal?: AbortSignal
  }) => Promise<CheckInMethodStatus | undefined>
  getReadiness(account: SiteAccount): AutoCheckinProviderReadiness
  /** Optional read-only protocol probe used by full discovery. */
  detect?: (
    context: AutoCheckinProviderReadContext,
  ) => Promise<AutoCheckinProviderDetectResult>
  /** Optional read-only status readback. */
  getStatus?: (
    context: AutoCheckinProviderReadContext,
  ) => Promise<CheckInMethodStatus | undefined>
  /**
   * Executes the daily check-in.
   *
   * Publish confirmed grants as `awards` with their native asset and source,
   * including grants from a partially successful operation. Missing amounts
   * stay unknown; never substitute a constant or an estimate. See `docs/agents/site-integrations.md`
   * for the per-family helpers and the coverage table.
   */
  checkIn(
    account: SiteAccount | AnyrouterCheckInParams,
    context: AutoCheckinProviderContext,
  ): Promise<AutoCheckinProviderOutcome>
}
