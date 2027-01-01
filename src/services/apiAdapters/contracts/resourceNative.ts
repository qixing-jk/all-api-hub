import type { ApiOperationContext } from "~/services/apiTransport/operationContext"
import type { RequestOutcome } from "~/types/requestHistory"

export const RESOURCE_FIELD_TYPES = {
  Text: "text",
  Textarea: "textarea",
  Number: "number",
  Boolean: "boolean",
  Select: "select",
  MultiSelect: "multi-select",
  Secret: "secret",
  SecretList: "secret-list",
  DateTime: "date-time",
} as const

export const RESOURCE_FIELD_OPTION_LOAD_TRIGGERS = {
  Automatic: "automatic",
  Manual: "manual",
} as const

export const RESOURCE_SECRET_STATES = {
  Available: "available",
  Masked: "masked",
  Unavailable: "unavailable",
  PermissionHidden: "permission-hidden",
} as const

export const RESOURCE_SECRET_EDIT_INTENT_KINDS = {
  Unchanged: "unchanged",
  Replace: "replace",
  Clear: "clear",
} as const

export const RESOURCE_DISPLAY_FACT_KINDS = {
  Text: "text",
  Number: "number",
  Boolean: "boolean",
  List: "list",
  Secret: "secret",
} as const

export const RESOURCE_FAILURE_CODES = {
  ConfigurationRequired: "configuration_required",
  InvalidConfiguration: "invalid_configuration",
  AuthenticationFailed: "authentication_failed",
  PermissionDenied: "permission_denied",
  ValidationFailed: "validation_failed",
  ResourceChanged: "resource_changed",
  InheritedGroupChanged: "inherited_group_changed",
  NotFound: "not_found",
  MutationStateUncertain: "mutation_state_uncertain",
  Unavailable: "unavailable",
  UpstreamRejected: "upstream_rejected",
  Aborted: "aborted",
  Unexpected: "unexpected",
} as const

export const RESOURCE_FAILURE_RECOVERY_HINTS = {
  ConfigurationReadFailed: "configuration_read_failed",
  InteractiveVerification: "interactive_verification",
  KeyRevealPermission: "key_reveal_permission",
} as const

export const RESOURCE_FIELD_ISSUE_CODES = {
  Required: "required",
  InvalidValue: "invalid_value",
  OutOfRange: "out_of_range",
  UnsupportedOption: "unsupported_option",
  InconsistentValue: "inconsistent_value",
} as const

export const RESOURCE_SECRET_REPLACEMENT_BLOCK_REASONS = {
  MultipleCredentials: "multiple_credentials",
} as const

export type ResourceSecretReplacementBlockReason =
  (typeof RESOURCE_SECRET_REPLACEMENT_BLOCK_REASONS)[keyof typeof RESOURCE_SECRET_REPLACEMENT_BLOCK_REASONS]

export type ResourceOperationOptions = {
  signal?: AbortSignal
  /** Only guards admission to a write. Never cancel a dispatched request or its readback. */
  beforeDispatchSignal?: AbortSignal
  operationContext?: ApiOperationContext
}

export type ResourceListQuery = {
  cursor?: string
  limit?: number
  search?: string
}

export type ResourceSecretState =
  (typeof RESOURCE_SECRET_STATES)[keyof typeof RESOURCE_SECRET_STATES]

export type ResourceDisplayFact =
  | {
      fieldId: string
      kind: typeof RESOURCE_DISPLAY_FACT_KINDS.Text
      value: string
    }
  | {
      fieldId: string
      kind: typeof RESOURCE_DISPLAY_FACT_KINDS.Number
      value: number
    }
  | {
      fieldId: string
      kind: typeof RESOURCE_DISPLAY_FACT_KINDS.Boolean
      value: boolean
    }
  | {
      fieldId: string
      kind: typeof RESOURCE_DISPLAY_FACT_KINDS.List
      value: readonly string[]
    }
  | {
      fieldId: string
      kind: typeof RESOURCE_DISPLAY_FACT_KINDS.Secret
      state: ResourceSecretState
    }

export type SecretEditIntent =
  | { kind: typeof RESOURCE_SECRET_EDIT_INTENT_KINDS.Unchanged }
  | { kind: typeof RESOURCE_SECRET_EDIT_INTENT_KINDS.Replace; value: string }
  | { kind: typeof RESOURCE_SECRET_EDIT_INTENT_KINDS.Clear }

export type ResourceFieldValue =
  | null
  | string
  | number
  | boolean
  | readonly string[]
  | SecretEditIntent
  | ResourceSecretListValue

/** Editor-local row identities preserve saved credentials without exposing their values. */
export type ResourceSecretListEntry = {
  id: string
  secret: SecretEditIntent
  fields: Readonly<Record<string, string>>
}

export type ResourceSecretListValue = {
  kind: "secret-list"
  entries: readonly ResourceSecretListEntry[]
}

/** The adapter decides which saved rows can be revealed and which attributes are editable. */
export type ResourceSecretListDescriptor = ResourceFieldDescriptorBase & {
  type: "secret-list"
  minEntries?: number
  /** Split a multiline or separated paste into new, independently editable rows. */
  allowBulkPaste?: boolean
  savedEntries: readonly {
    id: string
    secretState: ResourceSecretState
    /** Opaque target accepted by the editor's existing loadSecret operation. */
    loadFieldId?: string
    canReplace?: boolean
    maskedValue?: string
  }[]
  entryFields: readonly {
    fieldId: string
    type: "text" | "number" | "boolean" | "select"
    options?: readonly ResourceFieldOption[]
    min?: number
    max?: number
  }[]
}

export type EditableResourceProjection = Readonly<
  Record<string, ResourceFieldValue>
>

export type ResourceFieldIssue = {
  fieldId: string
  code: (typeof RESOURCE_FIELD_ISSUE_CODES)[keyof typeof RESOURCE_FIELD_ISSUE_CODES]
}

export type ResourceValidationResult =
  { valid: true } | { valid: false; issues: readonly ResourceFieldIssue[] }

export type ResourceFieldOption = {
  value: string
  displayLabel?: string
  secondaryLabel?: string
  badgeLabel?: string
  description?: string
  /** Reported samples, oldest first. An empty array explicitly means no history. */
  requestHistory?: readonly RequestOutcome[]
  /** Keep actionable availability guidance visible even when details collapse. */
  disabledReason?: string
  /** Provider-neutral grouping and read-only choice facts for rich selection. */
  category?: { id: string; label: string; order?: number }
  facts?: Readonly<Record<string, string | number | boolean>>
  disabled?: boolean
  /** Prevent adding this option while allowing an existing selection to be removed. */
  selectionDisabled?: boolean
}

type ResourceFieldOptionLoadTrigger =
  (typeof RESOURCE_FIELD_OPTION_LOAD_TRIGGERS)[keyof typeof RESOURCE_FIELD_OPTION_LOAD_TRIGGERS]

export type ResourceFieldDescriptorBase = {
  fieldId: string
  required?: boolean
  nullable?: boolean
  readOnly?: boolean
}

type ResourceSelectFieldDescriptor = ResourceFieldDescriptorBase & {
  type:
    | (typeof RESOURCE_FIELD_TYPES)["Select"]
    | (typeof RESOURCE_FIELD_TYPES)["MultiSelect"]
  options: readonly ResourceFieldOption[]
  /** Allow typed multi-select values even when the loaded option list is empty. */
  allowCustom?: boolean
  optionLoader?: {
    dependsOn: readonly string[]
    /** Keep selections for adapter validation; clearing can broaden an access restriction. */
    preserveSelection?: boolean
    /** Select the new scope only after its options have loaded. */
    selectAllOnDependencyChange?: boolean
    /** Manual loading is useful when dependencies include credentials or remote probes. */
    trigger?: ResourceFieldOptionLoadTrigger
  }
}

export type ResourceFieldDescriptor =
  | ResourceSecretListDescriptor
  | (ResourceFieldDescriptorBase & {
      type:
        | (typeof RESOURCE_FIELD_TYPES)["Text"]
        | (typeof RESOURCE_FIELD_TYPES)["Textarea"]
        | (typeof RESOURCE_FIELD_TYPES)["DateTime"]
    })
  | (ResourceFieldDescriptorBase & {
      type: (typeof RESOURCE_FIELD_TYPES)["Number"]
      min?: number
      max?: number
      step?: number
    })
  | (ResourceFieldDescriptorBase & {
      type: (typeof RESOURCE_FIELD_TYPES)["Boolean"]
    })
  | ResourceSelectFieldDescriptor
  | (ResourceFieldDescriptorBase & {
      type: (typeof RESOURCE_FIELD_TYPES)["Secret"]
      secretState: ResourceSecretState
      /** Whether this provider can reveal the saved secret on demand. */
      canLoadSecret?: boolean
      canReplace: boolean
      replacementBlockReason?: ResourceSecretReplacementBlockReason
      allowClear: boolean
    })

export type ResourceFailure = {
  code: (typeof RESOURCE_FAILURE_CODES)[keyof typeof RESOURCE_FAILURE_CODES]
  recoveryHint?: (typeof RESOURCE_FAILURE_RECOVERY_HINTS)[keyof typeof RESOURCE_FAILURE_RECOVERY_HINTS]
  /** Resource identity required to resume an interactive verification. */
  recoveryResourceId?: string
  /** Adapter-sanitized diagnostic safe for the affected user's private UI. */
  message?: string
  /** Adapter-sanitized upstream identifier safe for the affected user's private UI. */
  upstreamCode?: string
  /** The transport reported HTTP 429, independently of the provider's own code. */
  rateLimited?: boolean
  fieldIssues?: readonly ResourceFieldIssue[]
}

export const NATIVE_RESOURCE_MUTATION_CERTAINTIES = {
  Applied: "applied",
  NotApplied: "not-applied",
  PossiblyApplied: "possibly-applied",
  PartiallyApplied: "partially-applied",
} as const

export type NativeResourceMutationResult<T, TFailure> =
  | { certainty: typeof NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied; value: T }
  | {
      certainty: typeof NATIVE_RESOURCE_MUTATION_CERTAINTIES.NotApplied
      failure: TFailure
    }
  | {
      certainty: typeof NATIVE_RESOURCE_MUTATION_CERTAINTIES.PossiblyApplied
      failure: TFailure
    }
  | {
      certainty: typeof NATIVE_RESOURCE_MUTATION_CERTAINTIES.PartiallyApplied
      failure: TFailure
    }
