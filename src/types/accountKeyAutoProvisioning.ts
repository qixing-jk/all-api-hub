import type { AccountSiteType } from "~/constants/siteType"
import type { AccountKeyInventoryReconciliationResult } from "~/services/accounts/keys/accountKeyInventoryReconciliation"
import type {
  AccountKeyResourceRef,
  ResourceFailure,
} from "~/services/apiAdapters/contracts/accountKeyResource"

export const ACCOUNT_KEY_AUTO_PROVISION_MODES = {
  Default: "default",
  AllGroups: "all-groups",
} as const

export type AccountKeyAutoProvisionMode =
  (typeof ACCOUNT_KEY_AUTO_PROVISION_MODES)[keyof typeof ACCOUNT_KEY_AUTO_PROVISION_MODES]

/** Persisted local states for key creation after account saves. */
export const ADD_JOB_STATUSES = {
  Queued: "queued",
  Writing: "writing",
  Stopped: "stopped",
  Input: "input",
  Failed: "failed",
  Uncertain: "uncertain",
  Saved: "saved",
  Temporary: "temporary",
  Lost: "lost",
  Changed: "changed",
  Retry: "retry",
  Checking: "checking",
  Verified: "verified",
} as const

export const ADD_JOB_ACTIONS = {
  Stop: "stop",
  Continue: "continue",
  Dismiss: "dismiss",
  RetryCapture: "retry",
  Check: "checking",
} as const

export type AddJobAction =
  (typeof ADD_JOB_ACTIONS)[keyof typeof ADD_JOB_ACTIONS]

export const ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION = 2 as const
export const IDLE_ACCOUNT_KEY_REPAIR_JOB_ID = "idle"

/** Last resort for a provider step that never settles. No per-request repair timer. */
export const ACCOUNT_KEY_REPAIR_STEP_TIMEOUT_MS = 10 * 60_000

export const ACCOUNT_KEY_REPAIR_JOB_STATES = {
  Idle: "idle",
  Running: "running",
  Cancelled: "cancelled",
  Completed: "completed",
  Failed: "failed",
} as const

export type AccountKeyRepairJobState =
  (typeof ACCOUNT_KEY_REPAIR_JOB_STATES)[keyof typeof ACCOUNT_KEY_REPAIR_JOB_STATES]

export const ACCOUNT_KEY_REPAIR_OUTCOMES = {
  Covered: "covered",
  Repaired: "repaired",
  Partial: "partial",
  Blocked: "blocked",
  Skipped: "skipped",
  Failed: "failed",
} as const

export type AccountKeyRepairOutcome =
  (typeof ACCOUNT_KEY_REPAIR_OUTCOMES)[keyof typeof ACCOUNT_KEY_REPAIR_OUTCOMES]

export const ACCOUNT_KEY_REPAIR_SKIP_REASONS = {
  // Preserve the persisted code for repair progress created before provider-neutral naming.
  OneTimeKey: "aihubmixOneTimeKey",
  NoneAuth: "noneAuth",
  ProvisioningUnavailable: "provisioning-unavailable",
} as const

export type AccountKeyRepairSkipReason =
  (typeof ACCOUNT_KEY_REPAIR_SKIP_REASONS)[keyof typeof ACCOUNT_KEY_REPAIR_SKIP_REASONS]

export const ACCOUNT_KEY_REPAIR_ERRORS = {
  AccountNotFound: "account_not_found",
  InvalidResourceDeleteRequest: "invalid_resource_delete_request",
  InvalidDisplaySiteData: "invalid_display_site_data",
} as const

type ReconciliationRequirementResult =
  AccountKeyInventoryReconciliationResult["requirementResults"][number]

type ReconciliationCreatedRequirementResult = Extract<
  ReconciliationRequirementResult,
  { created: unknown }
>

/** Secret-free requirement result persisted by the repair runner. */
export type AccountKeyRepairRequirementResult =
  | Exclude<ReconciliationRequirementResult, { created: unknown }>
  | (Omit<ReconciliationCreatedRequirementResult, "created"> & {
      readonly created: { readonly ref: AccountKeyResourceRef }
    })

export interface AccountKeyRepairInvalidResource {
  accountId: string
  accountName: string
  siteType: AccountSiteType
  siteUrlOrigin: string
  ref: AccountKeyResourceRef
  displayLabel?: string
  groupLabel?: string
  reason: string
}

export const ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES = {
  Applied: "applied",
  Rejected: "rejected",
  Uncertain: "uncertain",
} as const

export type AccountKeyRepairInvalidResourceMutationResult =
  | {
      resource: AccountKeyRepairInvalidResource
      outcome: typeof ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied
      finishedAt: number
    }
  | {
      resource: AccountKeyRepairInvalidResource
      outcome: typeof ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Rejected
      failure: ResourceFailure
      finishedAt: number
    }
  | {
      resource: AccountKeyRepairInvalidResource
      outcome: typeof ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain
      failure: ResourceFailure
      finishedAt: number
    }

export interface AccountKeyRepairDeleteInvalidResourcesRequest {
  /** Bind the selection to its displayed result. Older callers omit this. */
  jobId?: string
  resources: AccountKeyRepairInvalidResource[]
  cleanupLinkedChannels?: boolean
}

export interface AccountKeyRepairDeleteInvalidResourcesResult {
  results: AccountKeyRepairInvalidResourceMutationResult[]
}

export interface AccountKeyRepairStartOptions {
  /** Recovery must still refer to the job displayed by the caller. */
  sourceJobId?: string
  /** Only a manual full check may replace a pending verification result shown in the dialog. */
  replaceUncertainJobId?: string
  renameAutoTemplateTokens?: boolean
  /** Omitted for all enabled accounts; an explicit selection never expands to all accounts. */
  accountIds?: string[]
}

export type AccountKeyRepairRenameResult =
  | {
      ref: AccountKeyResourceRef
      outcome: typeof ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied
    }
  | {
      ref: AccountKeyResourceRef
      outcome: typeof ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Rejected
      failure: ResourceFailure
    }
  | {
      ref: AccountKeyResourceRef
      outcome: typeof ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain
      failure: ResourceFailure
    }

export const ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES = {
  Created: "created",
  AlreadyPresent: "already-present",
  Failed: "failed",
  Uncertain: "uncertain",
} as const

export type AccountKeyRepairManagedSiteImportStatus =
  (typeof ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES)[keyof typeof ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES]

export interface AccountKeyRepairManagedSiteImportResultItem {
  resourceRef: AccountKeyResourceRef
  status: AccountKeyRepairManagedSiteImportStatus
}

export interface AccountKeyRepairRecordManagedSiteImportResultsRequest {
  jobId: string
  targetFingerprint: string
  items: AccountKeyRepairManagedSiteImportResultItem[]
}

export interface AccountKeyRepairManagedSiteImportReceipt extends AccountKeyRepairManagedSiteImportResultItem {
  targetFingerprint: string
  updatedAt: number
}

export interface AccountKeyRepairTarget {
  accountId: string
  siteType: AccountSiteType
  siteUrlOrigin: string
  /** Normalized deployment path, excluding credentials, query and fragment. */
  siteUrlPath?: string
  /** Older results have no provider identity and cannot authorize recovery. */
  userId?: string
}

export interface AccountKeyRepairAccountResult extends AccountKeyRepairTarget {
  accountName: string
  outcome: AccountKeyRepairOutcome
  skipReason?: AccountKeyRepairSkipReason
  /** Stopped after a possible write, before a definitive result was saved. */
  interruptedWrite?: boolean
  timedOut?: boolean
  /** Controlled account-key resource failure retained for repair UI disclosure. */
  failure?: ResourceFailure
  /** Fallback for non-resource exceptions. */
  errorMessage?: string
  inventoryStatus?: AccountKeyInventoryReconciliationResult["inventoryStatus"]
  inventoryIssues?: AccountKeyInventoryReconciliationResult["inventoryIssues"]
  partialFailure?: ResourceFailure
  requirementResults: AccountKeyRepairRequirementResult[]
  createdRefs: AccountKeyResourceRef[]
  invalidResources: AccountKeyRepairInvalidResource[]
  renameResults: AccountKeyRepairRenameResult[]
  finishedAt: number
}

export interface AccountKeyRepairProgress {
  schemaVersion: typeof ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION
  jobId: string
  state: AccountKeyRepairJobState
  /** Recovery may sync key names only if the original job allowed it. */
  renameAutoTemplateTokens?: boolean
  /** Mixed recovery scopes default to denied except for these original targets. */
  renameAllowedAccountIds?: string[]
  /** A persisted running job lost its background worker. */
  interrupted?: boolean
  /** Occupied origin queues at the last scheduling boundary. */
  activeOrigins?: number
  /** Unfinished accounts with no attempted writes. Never infer safety from a missing result. */
  resumableAccounts?: AccountKeyRepairTarget[]
  /** Only account identity and display name, never a key or a request. */
  pendingWrites?: Array<AccountKeyRepairTarget & { accountName: string }>
  startedAt?: number
  updatedAt?: number
  finishedAt?: number
  totals: {
    enabledAccounts: number
    eligibleAccounts: number
    processedAccounts: number
  }
  summary: {
    complete: number
    partial: number
    blocked: number
    skipped: number
    failed: number
    requirements: number
    coveredRequirements: number
    createdRequirements: number
    blockedRequirements: number
    rejectedRequirements: number
    uncertainRequirements: number
    invalidResources: number
    renameApplied: number
    renameRejected: number
    renameUncertain: number
    deleteApplied: number
    deleteRejected: number
    deleteUncertain: number
  }
  results: AccountKeyRepairAccountResult[]
  managedSiteImportReceipts?: AccountKeyRepairManagedSiteImportReceipt[]
  lastError?: string
}
