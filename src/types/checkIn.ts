import { type ACCOUNT_LOGIN_METHODS } from "~/constants/accountLogin"
import type { AccountLoginProvider } from "~/constants/accountLogin"
import type {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_EXECUTION_SKIP_REASONS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_METHOD_UNKNOWN_REASONS,
  CHECK_IN_ROUTE_OVERRIDE_SOURCES,
  CHECK_IN_SELECTION_MODES,
  CHECK_IN_SELECTION_STALE_REASONS,
  CHECK_IN_SELECTION_STATUSES,
  CHECK_IN_STATUS_REFRESH_OUTCOMES,
} from "~/constants/checkIn"
import type { TurnstilePreTrigger } from "~/types/turnstile"

/** Independent user-owned custom check-in/bookmark configuration. */
export interface CustomCheckInConfig {
  url?: string
  turnstilePreTrigger?: TurnstilePreTrigger
  redeemUrl?: string
  openRedeemWithCheckIn?: boolean
  isCheckedInToday?: boolean
  lastCheckInDate?: string
}

export type CheckInMethodId =
  (typeof AUTO_CHECKIN_METHOD_IDS)[keyof typeof AUTO_CHECKIN_METHOD_IDS]

declare const unknownPersistedCheckInMethodId: unique symbol

type UnknownPersistedCheckInMethodId = string & {
  readonly [unknownPersistedCheckInMethodId]: true
}

export type PersistedCheckInMethodId =
  CheckInMethodId | UnknownPersistedCheckInMethodId

export type CheckInMethodUnknownReason =
  (typeof CHECK_IN_METHOD_UNKNOWN_REASONS)[number]

export interface CheckInMethodUnknownAttempt {
  reason: CheckInMethodUnknownReason
  attemptedAt: number
}

export type CheckInMethodDetection =
  | {
      outcome: typeof CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched
      evidence:
        | {
            source: typeof CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe
            observedAt: number
            /** Bounded unique public-domain overlap; only breaks confirmed protocol ties. */
            domainMatchCount?: number
          }
        | {
            source: typeof CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.LegacyMigration
          }
        | {
            source: typeof CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.CompatibilityRegistration
          }
      lastUnknownAttempt?: CheckInMethodUnknownAttempt
    }
  | {
      outcome: typeof CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported
      evidence: {
        source: typeof CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe
        observedAt: number
      }
      lastUnknownAttempt?: CheckInMethodUnknownAttempt
    }
  | {
      outcome: typeof CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown
      reason: CheckInMethodUnknownReason
      attemptedAt: number
    }

export type CheckInCampaignEnd = "completed" | "missed"

export type CheckInAvailabilityMessageKey =
  (typeof CHECK_IN_AVAILABILITY_MESSAGE_KEYS)[keyof typeof CHECK_IN_AVAILABILITY_MESSAGE_KEYS]

/** Keep literal upstream notices separate from extension-owned translations. */
export type CheckInAvailabilityMessage =
  string | { messageKey: CheckInAvailabilityMessageKey }

export type CheckInMethodStatus =
  | {
      outcome: typeof CHECK_IN_METHOD_STATUS_OUTCOMES.Known
      availability?: (typeof CHECK_IN_METHOD_AVAILABILITIES)[keyof typeof CHECK_IN_METHOD_AVAILABILITIES]
      availabilityMessage?: CheckInAvailabilityMessage
      /** Today's top-up is unavailable until the account spends credit. */
      dailyBalanceFull?: boolean
      /** This device used today's opportunity, but this account is still unchecked. */
      deviceClaimedToday?: boolean
      /** A one-time campaign can end without establishing today's claim status. */
      campaignEnd?: CheckInCampaignEnd
      today?: (typeof CHECK_IN_METHOD_TODAY_STATUSES)[keyof typeof CHECK_IN_METHOD_TODAY_STATUSES]
      /**
       * Claiming the grant on this deployment requires the site's own human
       * verification (for example a slider). This describes the site only.
       * Participation and permission to open the page are separate preferences.
       */
      requiresManualVerification?: boolean
      /** Reset timezone confirmed by this deployment's status protocol. */
      resetTimeZone?: string
      evidence:
        | {
            source: typeof CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe
            observedAt: number
            /** Server cycle identifier, retained for methods with a date-only calendar. */
            periodKey?: string
          }
        | {
            source: typeof CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Execution
            observedAt: number
            periodKey?: string
          }
        | {
            source: typeof CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.LegacyMigration
            legacyObservedAt?: number
            legacyDayKey?: string
          }
    }
  | {
      outcome: typeof CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown
      reason: CheckInMethodUnknownReason
      attemptedAt: number
      /** Last confirmed result; never treated as the latest successful query. */
      lastKnown?: Extract<
        CheckInMethodStatus,
        { outcome: typeof CHECK_IN_METHOD_STATUS_OUTCOMES.Known }
      >
    }

export interface CheckInMethodKnowledge {
  detection: CheckInMethodDetection
  status?: CheckInMethodStatus
}

export type CheckInMethodSelection =
  | {
      mode: typeof CHECK_IN_SELECTION_MODES.Automatic
      methodId?: PersistedCheckInMethodId
    }
  | {
      mode: typeof CHECK_IN_SELECTION_MODES.Manual
      methodId: PersistedCheckInMethodId
    }

/**
 * A deployment's own request path for one method's operations.
 *
 * Only deployments that rename an otherwise identical route need this; the
 * method's canonical path remains the default everywhere else.
 */
export interface CheckInRouteOverride {
  /** Same-origin request path, without query or fragment. */
  path: string
  /** Whether the user entered the path or a redetection probe verified it. */
  source: (typeof CHECK_IN_ROUTE_OVERRIDE_SOURCES)[keyof typeof CHECK_IN_ROUTE_OVERRIDE_SOURCES]
  observedAt: number
}

export interface CheckInConfig {
  /** Execution-owned verified destination, kept separate from the user's page path. */
  nativePageHint?: {
    path: string
    configuredPath?: string
    origin: string
    siteType: import("~/constants/siteType").AccountSiteType
    userId: string
    observedAt: number
  }
  /** @deprecated Legacy read/migration only. New configuration belongs to SiteAccount.login. */
  loginCheckIn?: {
    provider: AccountLoginProvider | typeof ACCOUNT_LOGIN_METHODS.Password
  }
  automaticExecutionEnabled: boolean
  /**
   * Whether to wait for manual verification during check-in. Does not
   * disable automatic verification or grant temporary page access. Absent
   * (the default) follows the global `autoCheckin.continueWhenVerificationRequired`
   * preference. Only providers with a page-assistance path consult it.
   */
  continueWhenVerificationRequired?: boolean
  methodKnowledge: {
    methods: Partial<Record<CheckInMethodId, CheckInMethodKnowledge>>
    lastFullDiscoveryAt?: number
    /** Reserved before unattended probing so worker restarts retain the cooldown. */
    lastAutomaticDiscoveryAttemptAt?: number
  }
  selection: CheckInMethodSelection
  customCheckIn?: CustomCheckInConfig
  /** Same-origin native check-in page, optionally including query/hash routing. */
  nativePagePath?: string
  /** Per-method route paths for deployments whose own console renamed them. */
  routeOverrides?: Partial<Record<CheckInMethodId, CheckInRouteOverride>>
}

export type CheckInDiscoveryDecision =
  | {
      outcome: typeof CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved
      methodId: CheckInMethodId
    }
  | {
      outcome: typeof CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous
      methodIds: CheckInMethodId[]
    }
  | {
      outcome: typeof CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown
      matchedMethodIds: CheckInMethodId[]
      unknownMethodIds: CheckInMethodId[]
    }
  | { outcome: typeof CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported }

export interface CheckInInspectionInput {
  config: CheckInConfig
  candidateMethodIds: readonly CheckInMethodId[]
  accountDisabled?: boolean
  globalAutomaticExecutionEnabled?: boolean
  /**
   * Resolved cross-account fact: another enabled account already owns the
   * browser login provider this account claims. Resolvers without access to
   * the full account list leave it unset, which keeps the run unblocked.
   */
  loginProviderClaimedByAnother?: boolean
  now?: number
  timeZone?: string
}

export type CheckInSelectionStaleReason =
  (typeof CHECK_IN_SELECTION_STALE_REASONS)[keyof typeof CHECK_IN_SELECTION_STALE_REASONS]

export type CheckInSelectionState =
  | {
      mode: CheckInMethodSelection["mode"]
      status: typeof CHECK_IN_SELECTION_STATUSES.None
    }
  | {
      mode: CheckInMethodSelection["mode"]
      status: typeof CHECK_IN_SELECTION_STATUSES.Selected
      methodId: CheckInMethodId
    }
  | {
      mode: CheckInMethodSelection["mode"]
      status: typeof CHECK_IN_SELECTION_STATUSES.Stale
      methodId: PersistedCheckInMethodId
      reason: CheckInSelectionStaleReason
    }

export type CheckInExecutionSkipReason =
  (typeof CHECK_IN_EXECUTION_SKIP_REASONS)[keyof typeof CHECK_IN_EXECUTION_SKIP_REASONS]

export type CheckInExecutionEligibility =
  | { eligible: true; methodId: CheckInMethodId }
  | { eligible: false; skipReason: CheckInExecutionSkipReason }

export interface CheckInMethodChoice {
  methodId: CheckInMethodId
  detectionOutcome: CheckInMethodDetection["outcome"]
  selected: boolean
}

export interface CheckInAccountState {
  decision: CheckInDiscoveryDecision
  selectionState: CheckInSelectionState
  choices: CheckInMethodChoice[]
  executionEligibility: CheckInExecutionEligibility
  rediscoveryRecommended: boolean
}

export type CheckInStatusRefreshOutcome =
  (typeof CHECK_IN_STATUS_REFRESH_OUTCOMES)[keyof typeof CHECK_IN_STATUS_REFRESH_OUTCOMES]
