import {
  DEFAULT_AUTO_PROVISION_KEY_NAME,
  getDefaultAccountKeyName,
} from "~/services/accounts/keys/accountKeyNames"
import { MODEL_RESTRICTION_RECOVERY as recovery } from "~/services/apiAdapters/contracts/accountKeyResource"
import type {
  AccountKeyCreationIntent,
  EditableResourceProjection,
  ModelKeyGroupCheck,
  ResourceFieldOption,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  RESOURCE_FIELD_ISSUE_CODES,
  RESOURCE_FIELD_TYPES,
} from "~/services/apiAdapters/contracts/resourceNative"

import type { AccountKeyResourceEditorDefinition } from "./definition"

/** Resolve name-based creation hints while retaining exact provider group IDs. */
export function resolveKeyCreationGroupIntent<
  T extends { id: number; displayName: string },
>(groups: readonly T[] = [], intent?: AccountKeyCreationIntent) {
  const allowedNames = intent?.allowedGroups
  const allowedIds = allowedNames
    ? new Set(
        groups
          .filter((group) => allowedNames.includes(group.displayName))
          .map((group) => String(group.id)),
      )
    : null
  const matches = groups.filter((group) =>
    intent?.preferredGroup
      ? group.displayName === intent.preferredGroup
      : allowedNames?.length === 1 && group.displayName === allowedNames[0],
  )
  return {
    allowedIds,
    preferred: matches.length === 1 ? matches[0] : undefined,
  }
}

/**
 * Bind the provider's single group selector to the current model row. Personal
 * options come from the editor, never from prices. A missing preferred group
 * requires a choice even when the intersection contains just one replacement.
 */
export function bindModelKeyGroup<T>(
  editor: AccountKeyResourceEditorDefinition<T>,
  intent: AccountKeyCreationIntent | undefined,
  binding: {
    fieldId: string
    options: readonly ResourceFieldOption[]
    inheritedGroup?: string
    allowManualMismatch?: boolean
    modelAllowlist?: { fieldId: string; enabledFieldId?: string }
  },
): AccountKeyResourceEditorDefinition<T> {
  const scope = intent?.allowedGroups ?? intent?.modelSupportedGroups
  if (!scope) return editor
  const { fieldId, modelAllowlist } = binding
  let inheritedGroup = binding.inheritedGroup
  const matching = binding.options.filter((option) =>
    scope.includes(option.value),
  )
  const override = binding.allowManualMismatch && !intent?.allowedGroups
  const options = override ? binding.options : matching
  const nullable = matching.some((option) => option.value === inheritedGroup)
  const checkModelGroup = (
    values: EditableResourceProjection,
  ): ModelKeyGroupCheck => {
    const group = values[fieldId] ?? inheritedGroup
    const matches = matching.some((option) => option.value === group)
    const models = modelAllowlist && values[modelAllowlist.fieldId]
    const toggle = modelAllowlist?.enabledFieldId
    // With a switch, even an empty list is restrictive while enabled.
    // List-only editors instead restore unrestricted access on clear.
    const restricted =
      Array.isArray(models) &&
      (toggle ? values[toggle] === true : models.length > 0)
    return {
      fieldId,
      matching,
      matches,
      needsSelection: !matches && !values[fieldId],
      canSubmit:
        matches ||
        Boolean(override && options.some((option) => option.value === group)),
      modelRestriction: restricted
        ? {
            allowedModels: models,
            recovery: toggle ? recovery.Disable : recovery.Clear,
          }
        : undefined,
    }
  }
  const { loadOptions } = editor
  const initialValues = checkModelGroup(editor.initialValues).canSubmit
    ? editor.initialValues
    : {
        ...editor.initialValues,
        [fieldId]: null,
        ...(editor.initialValues.name ===
        getDefaultAccountKeyName(intent?.preferredGroup)
          ? { name: DEFAULT_AUTO_PROVISION_KEY_NAME }
          : {}),
      }
  return {
    ...editor,
    initialValues,
    checkModelGroup,
    invalidateInheritedGroup() {
      inheritedGroup = undefined
    },
    fields: editor.fields.map((field) =>
      field.fieldId === fieldId && field.type === RESOURCE_FIELD_TYPES.Select
        ? {
            ...field,
            nullable,
            options,
            required: !nullable,
            optionLoader: undefined,
          }
        : field,
    ),
    loadOptions:
      loadOptions &&
      (async (id, values, operation) =>
        id === fieldId ? options : loadOptions(id, values, operation)),
    validate(values) {
      if (!checkModelGroup(values).canSubmit)
        return {
          valid: false,
          issues: [{ fieldId, code: RESOURCE_FIELD_ISSUE_CODES.Required }],
        }
      return editor.validate(values)
    },
  }
}
