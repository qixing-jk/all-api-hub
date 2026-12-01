import { getDefaultAccountKeyName } from "~/services/accounts/keys/accountKeyNames"
import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import {
  RESOURCE_FIELD_TYPES as fieldTypes,
  RESOURCE_FIELD_ISSUE_CODES as issueCodes,
  type EditableResourceProjection,
  type ResourceFieldIssue,
} from "~/services/apiAdapters/contracts/resourceNative"
import type {
  MidcodeKey,
  MidcodeKeyInput,
  MidcodeModelGroup,
} from "~/services/apiService/midcode/keys"

import { MIDCODE_KEY_EDITOR_FIELDS as fields } from "./keyResourceFields"

/** The console caps key names at 64 characters (`binding:"required,max=64"`). */
const MIDCODE_KEY_NAME_MAX_LENGTH = 64

const groupOptions = (groups: readonly MidcodeModelGroup[]) =>
  groups.map((group) => ({
    value: String(group.id),
    displayLabel: group.name,
    secondaryLabel: group.modelProvider,
    category: {
      id: group.modelProviderId
        ? String(group.modelProviderId)
        : `legacy:${group.modelProvider}`,
      label: group.modelProvider,
      order: group.modelProviderOrder,
    },
    description: group.description,
    disabled: !group.modelProviderActive,
    selectionDisabled: !group.isActive,
    facts: {
      code: group.code,
      modelCount: group.modelCount,
      officialPriceStatus: group.officialPriceStatus,
      ...(group.officialPriceRatio !== undefined
        ? { officialPriceRatio: group.officialPriceRatio }
        : {}),
    },
  }))

/** Builds the shared validation and ordered-group command for both editor modes. */
function buildMidcodeKeyEditor({
  groups,
  initialValues,
  fixedName,
  preservedGroups = [],
}: {
  groups: readonly MidcodeModelGroup[]
  initialValues: EditableResourceProjection
  fixedName?: string
  preservedGroups?: readonly number[]
}): AccountKeyResourceEditorDefinition<MidcodeKeyInput> {
  const preservedIds = new Set(preservedGroups)
  const selectableValues = new Set(
    groups
      .filter(
        (group) =>
          (group.modelProviderActive && group.isActive) ||
          preservedIds.has(group.id),
      )
      .map((group) => String(group.id)),
  )
  const preservedValues = preservedGroups.map(String)
  return {
    fields: [
      ...(fixedName === undefined
        ? [{ fieldId: fields.Name, type: fieldTypes.Text }]
        : []),
      {
        fieldId: fields.Groups,
        type: fieldTypes.MultiSelect,
        options: groupOptions(groups),
      },
    ],
    initialValues,
    validate(values) {
      const issues: ResourceFieldIssue[] = []
      const name = values[fields.Name]
      if (typeof name !== "string" || !name.trim())
        issues.push({ fieldId: fields.Name, code: issueCodes.Required })
      else if (name.trim().length > MIDCODE_KEY_NAME_MAX_LENGTH)
        issues.push({ fieldId: fields.Name, code: issueCodes.OutOfRange })
      const selected = values[fields.Groups]
      // Native rule: "请至少选择一个模型分组" — a key without groups is rejected.
      if (!Array.isArray(selected) || selected.length === 0)
        issues.push({ fieldId: fields.Groups, code: issueCodes.Required })
      else if (
        !selected.every(
          (value) => typeof value === "string" && selectableValues.has(value),
        )
      )
        issues.push({
          fieldId: fields.Groups,
          code: issueCodes.UnsupportedOption,
        })
      if (
        Array.isArray(selected) &&
        preservedIds.size > 0 &&
        JSON.stringify(
          selected.filter((value) => preservedIds.has(Number(value))),
        ) !== JSON.stringify(preservedValues)
      )
        issues.push({
          fieldId: fields.Groups,
          code: issueCodes.UnsupportedOption,
        })
      return issues.length ? { valid: false, issues } : { valid: true }
    },
    buildCommand(values): MidcodeKeyInput {
      const groupValues = values[fields.Groups]
      const selected = Array.isArray(groupValues) ? groupValues : []
      return {
        name: fixedName ?? String(values[fields.Name] ?? "").trim(),
        groupIds: selected.flatMap((value) => {
          const id = Number(value)
          return Number.isSafeInteger(id) && id > 0 ? [id] : []
        }),
      }
    },
  }
}

/** Creation requires a name and at least one ordered routing group. */
export function createMidcodeKeyEditor({
  groups,
  nameHint,
}: {
  groups: readonly MidcodeModelGroup[]
  nameHint?: string
}): AccountKeyResourceEditorDefinition<MidcodeKeyInput> {
  return buildMidcodeKeyEditor({
    groups,
    initialValues: {
      [fields.Name]: nameHint?.trim() || getDefaultAccountKeyName(),
      [fields.Groups]: [],
    },
  })
}

/** Editing replaces the whole ordered group list; the name stays as created. */
export function editMidcodeKeyEditor(
  detail: MidcodeKey,
  groups: readonly MidcodeModelGroup[],
): AccountKeyResourceEditorDefinition<MidcodeKeyInput> {
  const allGroups = [...groups]
  const availableIds = new Set(groups.map((group) => group.id))
  for (const binding of detail.groups) {
    if (binding.group && !availableIds.has(binding.groupId)) {
      allGroups.push(binding.group)
      availableIds.add(binding.group.id)
    }
  }
  const disabledProviderIds = new Set(
    allGroups
      .filter((group) => !group.modelProviderActive)
      .map((group) => group.id),
  )
  const preservedGroups = detail.groups
    .filter((binding) => disabledProviderIds.has(binding.groupId))
    .map((binding) => binding.groupId)
  return buildMidcodeKeyEditor({
    groups: allGroups,
    fixedName: detail.name,
    preservedGroups,
    initialValues: {
      [fields.Name]: detail.name,
      [fields.Groups]: detail.groups.map((group) => String(group.groupId)),
    },
  })
}
