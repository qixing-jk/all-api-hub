import type { ManagedSiteType } from "~/constants/siteType"
import type { ManagedResourceKind } from "~/services/accountSiteDefinitions/contracts"
import {
  type EditableResourceProjection,
  type ResourceOperationOptions as NativeOperationOptions,
  type ResourceDisplayFact,
  type ResourceFailure,
  type ResourceFieldDescriptor,
  type ResourceFieldOption,
  type ResourceListQuery,
  type ResourceValidationResult,
} from "~/services/apiAdapters/contracts/resourceNative"
import type { ManagedSiteMutationResult } from "~/services/managedSites/mutations/contracts"
import type { ManagedSiteModelSource } from "~/types/managedSiteChannelDraft"

export {
  RESOURCE_DISPLAY_FACT_KINDS as MANAGED_RESOURCE_DISPLAY_FACT_KINDS,
  RESOURCE_FAILURE_CODES as MANAGED_RESOURCE_FAILURE_CODES,
  RESOURCE_FAILURE_RECOVERY_HINTS as MANAGED_RESOURCE_FAILURE_RECOVERY_HINTS,
  RESOURCE_FIELD_ISSUE_CODES as MANAGED_RESOURCE_FIELD_ISSUE_CODES,
  RESOURCE_FIELD_OPTION_LOAD_TRIGGERS as MANAGED_RESOURCE_FIELD_OPTION_LOAD_TRIGGERS,
  RESOURCE_FIELD_TYPES as MANAGED_RESOURCE_FIELD_TYPES,
  RESOURCE_SECRET_EDIT_INTENT_KINDS as MANAGED_RESOURCE_SECRET_EDIT_INTENT_KINDS,
  RESOURCE_SECRET_REPLACEMENT_BLOCK_REASONS as MANAGED_RESOURCE_SECRET_REPLACEMENT_BLOCK_REASONS,
  RESOURCE_SECRET_STATES as MANAGED_RESOURCE_SECRET_STATES,
} from "~/services/apiAdapters/contracts/resourceNative"
export type {
  EditableResourceProjection,
  ResourceDisplayFact,
  ResourceFailure,
  ResourceFieldDescriptor,
  ResourceFieldIssue,
  ResourceFieldOption,
  ResourceFieldValue,
  ResourceListQuery,
  ResourceSecretReplacementBlockReason,
  ResourceSecretState,
  ResourceValidationResult,
  SecretEditIntent,
} from "~/services/apiAdapters/contracts/resourceNative"

export type ResourceOperationOptions = NativeOperationOptions & {
  /** Linked cleanup only. Each native request gets its own admission deadline. */
  linkedKeyCleanup?: { queueTimeoutMs: number }
  /** Source endpoint during linked-key discovery and subsequent target cleanup. */
  linkedKeyCleanupBaseUrl?: string
  /** Task-scoped collection names. Successful reads add evidence even for empty lists. */
  linkedKeyCleanupCollections?: Set<string>
  /** Persist a newly readable CLIProxyAPI collection before sibling reads finish. */
  linkedKeyCleanupCollectionRead?: (kind: string) => Promise<void>
  /** Request a same-endpoint final inventory proof after a linked cleanup attempt. */
  linkedKeyCleanupVerifyAbsence?: boolean
  linkedKeyCleanupProof?: {
    verifyAbsence(
      rows: readonly { resourceId: string; keys: string[] }[],
      targetResourceId?: string,
    ): Promise<void>
    /** Record the unselected slots from the locked write plan before dispatch. */
    retainSlots(
      keys: readonly string[],
      removedKeys: readonly string[],
    ): Promise<void>
    /** Check the complete group, even when its old locator no longer resolves. */
    verifySlots(keys: readonly string[]): Promise<void>
  }
}

export type ManagedResourceRef = {
  siteType: ManagedSiteType
  kind: ManagedResourceKind
  scopeKey: string
  resourceId: string
}

/** Validates an untrusted public resource ref before any adapter capability access. */
export const isManagedResourceRef = (
  value: unknown,
): value is ManagedResourceRef => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.siteType === "string" &&
    typeof candidate.kind === "string" &&
    typeof candidate.scopeKey === "string" &&
    candidate.scopeKey.length > 0 &&
    candidate.scopeKey.length <= 2048 &&
    typeof candidate.resourceId === "string" &&
    candidate.resourceId.length > 0 &&
    candidate.resourceId.length <= 512
  )
}

/** Validates a public ref against the operation-owned identity and optional scope. */
export const isManagedResourceRefFor = (
  value: unknown,
  expected: Pick<ManagedResourceRef, "siteType" | "kind"> & {
    scopeKey?: string
  },
): value is ManagedResourceRef =>
  isManagedResourceRef(value) &&
  value.siteType === expected.siteType &&
  value.kind === expected.kind &&
  (expected.scopeKey === undefined || value.scopeKey === expected.scopeKey)

export const MANAGED_RESOURCE_STATUSES = {
  Enabled: "enabled",
  Disabled: "disabled",
  ManuallyDisabled: "manually-disabled",
  Archived: "archived",
  AutoDisabled: "auto-disabled",
  Unknown: "unknown",
} as const

export type ResourceDisplayFacts = {
  ref: ManagedResourceRef
  displayName: string
  status: (typeof MANAGED_RESOURCE_STATUSES)[keyof typeof MANAGED_RESOURCE_STATUSES]
  fields: readonly ResourceDisplayFact[]
  /** Safe, non-rendered values used by the shared local search index. */
  searchValues?: readonly string[]
  /** All known upstream URLs for key cleanup. Absent or empty requires reading detail; display fields are not cleanup evidence. */
  keyCleanupBaseUrls?: readonly string[]
  actions: {
    canUpdate: boolean
    canDelete: boolean
    /** Safe channel identity facts used by optional product-owned actions. */
    channel?: ManagedResourceChannelActionFacts
  }
}

export type ManagedResourceChannelActionFacts = {
  channelType: string | number
  canSyncModels: boolean
  canOpenModelSync: boolean
  canConfigureModelFilters: boolean
}

export type ResourcePage = {
  items: readonly ResourceDisplayFacts[]
  total?: number
  nextCursor?: string
}

export const MANAGED_RESOURCE_CREATE_SEED_KINDS = {
  ManagedChannelImport: "managed-channel-import",
} as const

export type ManagedResourceCreateSeedKind =
  (typeof MANAGED_RESOURCE_CREATE_SEED_KINDS)[keyof typeof MANAGED_RESOURCE_CREATE_SEED_KINDS]

/** Common import facts; native editors own routing settings and defaults. */
export type ManagedChannelImportCreateSeed = {
  kind: typeof MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport
  name: string
  channelType: string
  credential: string
  credentials?: readonly string[]
  baseUrl: string
  enabled: boolean
  models: readonly string[]
  modelSource?: ManagedSiteModelSource
  notes: string
}

export type ManagedResourceCreateSeed = ManagedChannelImportCreateSeed

export type ResourceCreateEditorOptions = ResourceOperationOptions & {
  seed?: ManagedResourceCreateSeed
}

export class ManagedResourceError extends Error {
  constructor(
    readonly failure: ResourceFailure,
    options?: { privateMessage?: string },
  ) {
    super(options?.privateMessage ?? (failure.message?.trim() || failure.code))
    this.name = "ManagedResourceError"
  }
}

export interface ResourceEditor {
  readonly fields: readonly ResourceFieldDescriptor[]
  readonly initialValues: EditableResourceProjection
  validate(values: EditableResourceProjection): ResourceValidationResult
  /** Optionally loads a saved secret into the editor's field-local input state. */
  loadSecret?: (
    fieldId: string,
    options?: ResourceOperationOptions,
  ) => Promise<string>
  /** Loads provider-owned options without coupling the shared editor to a protocol. */
  loadOptions?: (
    fieldId: string,
    values: EditableResourceProjection,
    options?: ResourceOperationOptions,
  ) => Promise<readonly ResourceFieldOption[]>
  submit(
    values: EditableResourceProjection,
    options?: ResourceOperationOptions,
  ): Promise<ManagedSiteMutationResult<ResourceDisplayFacts>>
}

export interface ManagedResourceWorkspace {
  /** Provider-confirmed creation for import consumers that do not need resource identity. */
  readonly createImportOutcome?: {
    supports(seed: ManagedChannelImportCreateSeed): boolean
    submit(
      seed: ManagedChannelImportCreateSeed,
      options?: ResourceOperationOptions,
    ): Promise<ManagedSiteMutationResult<void>>
  }
  /** Imported credentials may use the source's auth form instead of its stored value. */
  readonly cleanupKeyComparison?: "source"
  /** Opt in only when every native cleanup request bounds queue admission and transport. */
  readonly cleanupTimeout?: "per-request"
  /** Require fresh key inventory proof before retiring native cleanup work. */
  readonly cleanupSuccessRequiresReadback?: boolean
  appendImportCredentials?(
    ref: ManagedResourceRef,
    seed: ManagedChannelImportCreateSeed,
    options?: ResourceOperationOptions,
  ): Promise<ManagedSiteMutationResult<ResourceDisplayFacts>>
  /** Complete native credentials, read afresh for explicit linked-key cleanup. */
  openKeyCleanup?: (
    ref: ManagedResourceRef,
    options?: ResourceOperationOptions,
  ) => Promise<ManagedResourceKeyCleanup>
  readonly capabilities: {
    canSearch: boolean
    canCreate: boolean
    canUpdate: boolean
    canDelete: boolean
  }
  list(
    query?: ResourceListQuery,
    options?: ResourceOperationOptions,
  ): Promise<ResourcePage>
  get(
    ref: ManagedResourceRef,
    options?: ResourceOperationOptions,
  ): Promise<ResourceDisplayFacts>
  openCreateEditor(
    options?: ResourceCreateEditorOptions,
  ): Promise<ResourceEditor>
  openEditEditor(
    ref: ManagedResourceRef,
    options?: ResourceOperationOptions,
  ): Promise<ResourceEditor>
  delete(
    ref: ManagedResourceRef,
    options?: ResourceOperationOptions,
  ): Promise<ManagedSiteMutationResult<void>>
}

export interface ManagedResourceKeyCleanup {
  /** null means the resource exists but its endpoint could not be resolved. */
  baseUrls: readonly string[] | null
  keys: readonly string[]
  /** Native fingerprints. When present, remove also owns the last-key decision. */
  keyRefs?: readonly string[]
  /** An authoritative empty pool has no matches, unlike an unreadable secret. */
  confirmedEmpty?: boolean
  /** Native pools can remove their final credential while retaining the resource. */
  removeWholeChannel?: boolean
  /** Match literal credentials against both raw and auth forms allowed by the source. */
  matchSourceKeyFormats?: boolean
  /** Blank entries are anonymous credentials, not missing inventory data. */
  allowEmptyKeys?: boolean
  /** Removes selected entries while preserving all other native attributes. */
  remove(
    indices: readonly number[],
    options?: ResourceOperationOptions,
  ): Promise<ManagedSiteMutationResult<unknown>>
}

export interface ManagedResourceRegistration {
  readonly canAppendImportCredentials?: boolean
  readonly siteType: ManagedSiteType
  readonly kind: ManagedResourceKind
  readonly createSeedKinds?: readonly ManagedResourceCreateSeedKind[]
  supportsMultipleImportCredentials?(
    seed: ManagedChannelImportCreateSeed,
  ): boolean
  /** Checks an import without opening a workspace; issue fields refer to the input seed. */
  validateCreateSeed?(seed: ManagedResourceCreateSeed): ResourceValidationResult
  open(options?: ResourceOperationOptions): Promise<ManagedResourceWorkspace>
}
