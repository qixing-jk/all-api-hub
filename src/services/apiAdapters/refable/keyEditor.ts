import { DEFAULT_AUTO_PROVISION_KEY_NAME } from "~/services/accounts/keys/accountKeyNames"
import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import {
  RESOURCE_FIELD_TYPES as fieldTypes,
  RESOURCE_FIELD_ISSUE_CODES as issueCodes,
} from "~/services/apiAdapters/contracts/resourceNative"
import type {
  EditableResourceProjection,
  ResourceFieldIssue,
} from "~/services/apiAdapters/contracts/resourceNative"
import {
  REFABLE_GROUP_BILLING_MODES,
  REFABLE_KEY_STATUSES,
} from "~/services/apiService/refable/constants"
import type {
  RefableGroup,
  RefableKey,
  RefableKeyInput,
  RefableKeyStatus,
  RefableModelOption,
} from "~/services/apiService/refable/keys"
import { t } from "~/utils/i18n/core"

import { REFABLE_KEY_EDITOR_FIELDS as fields } from "./keyResourceFields"

/** Expiry presets mirroring the console's own dialog. */
export const REFABLE_EXPIRY_MODES = {
  Never: "never",
  Days7: "7d",
  Days30: "30d",
  Days90: "90d",
  Keep: "keep",
} as const

export type RefableExpiryMode =
  (typeof REFABLE_EXPIRY_MODES)[keyof typeof REFABLE_EXPIRY_MODES]

const DAY_MS = 24 * 60 * 60 * 1000

export type RefableKeyCommand = RefableKeyInput & {
  status?: RefableKeyStatus
}

const toModelOption = (model: RefableModelOption) => ({
  value: model.name,
  displayLabel: model.displayName,
  ...(model.providerType ? { secondaryLabel: model.providerType } : {}),
})

const parseIps = (value: unknown): string[] =>
  typeof value === "string"
    ? [
        ...new Set(
          value
            .split(/[,\n]/)
            .map((entry) => entry.trim())
            .filter(Boolean),
        ),
      ]
    : []

const expiryFromMode = (
  mode: string,
  baseline: RefableKey | undefined,
): string | null => {
  if (mode === REFABLE_EXPIRY_MODES.Keep) return baseline?.expiresAt ?? null
  if (mode === REFABLE_EXPIRY_MODES.Never) return null
  const days =
    mode === REFABLE_EXPIRY_MODES.Days7
      ? 7
      : mode === REFABLE_EXPIRY_MODES.Days30
        ? 30
        : mode === REFABLE_EXPIRY_MODES.Days90
          ? 90
          : 0
  return days > 0 ? new Date(Date.now() + days * DAY_MS).toISOString() : null
}

/**
 * The console's own key dialog: name, one billing/route group, allowed models
 * (empty selection means every model the group serves), a USD spending cap with
 * an unlimited switch, RPM, concurrency, an IP/CIDR allowlist and an expiry
 * preset. The plaintext secret is create-only, so this editor never offers a
 * reveal control.
 */
export function createRefableKeyEditor(params: {
  groups: readonly RefableGroup[]
  models: readonly RefableModelOption[]
  modelsByGroup?: Readonly<Record<string, readonly string[]>>
  detail?: RefableKey
  nameHint?: string
}): AccountKeyResourceEditorDefinition<RefableKeyCommand> {
  const { groups, models, modelsByGroup, detail, nameHint } = params
  const isEdit = detail !== undefined
  const preservesUngroupedKey = detail?.groupId === null
  const groupOptions = groups.map((group) => ({
    value: String(group.id),
    displayLabel: group.name,
    badgeLabel:
      group.billingMode === REFABLE_GROUP_BILLING_MODES.PerRequest
        ? t("ui:billing.perCall")
        : t("ui:billing.tokenBased"),
    secondaryLabel:
      group.billingMode === REFABLE_GROUP_BILLING_MODES.PerRequest
        ? group.perCallPrice
          ? group.perCallPrice.min === group.perCallPrice.max
            ? `$${group.perCallPrice.min}`
            : `$${group.perCallPrice.min}–$${group.perCallPrice.max}`
          : undefined
        : `${group.rateMultiplier}×`,
    ...(group.description ? { description: group.description } : {}),
    ...(group.requestHistory ? { requestHistory: group.requestHistory } : {}),
  }))
  // The console filters the model chooser by the selected group, falling back
  // to the full catalogue when the deployment publishes no mapping.
  const initialGroup = detail?.groupId == null ? null : String(detail.groupId)
  const modelsForGroup = (groupId: unknown): readonly RefableModelOption[] => {
    const allowed =
      typeof groupId === "string" ? modelsByGroup?.[groupId] : undefined
    const available = allowed
      ? models.filter((model) => allowed.includes(model.name))
      : [...models]
    // A removed catalogue entry must not erase an existing restriction when
    // editing unrelated fields. Keep saved models in their original group.
    if (detail && groupId === initialGroup)
      for (const name of detail.modelIds)
        if (!available.some((model) => model.name === name))
          available.push({ name, displayName: name, providerType: "" })
    return available
  }
  const modelOptions = modelsForGroup(initialGroup).map(toModelOption)
  const initialExpiryMode: RefableExpiryMode = isEdit
    ? REFABLE_EXPIRY_MODES.Keep
    : REFABLE_EXPIRY_MODES.Never
  const expiryOptions = [
    ...(isEdit ? [REFABLE_EXPIRY_MODES.Keep] : []),
    REFABLE_EXPIRY_MODES.Never,
    REFABLE_EXPIRY_MODES.Days7,
    REFABLE_EXPIRY_MODES.Days30,
    REFABLE_EXPIRY_MODES.Days90,
  ]

  return {
    fields: [
      { fieldId: fields.Name, type: fieldTypes.Text, nullable: true },
      {
        fieldId: fields.Group,
        type: fieldTypes.Select,
        required: !preservesUngroupedKey,
        options: groupOptions,
      },
      { fieldId: fields.Unlimited, type: fieldTypes.Boolean },
      {
        fieldId: fields.Quota,
        type: fieldTypes.Number,
        min: 0,
        step: 0.01,
      },
      {
        fieldId: fields.Models,
        type: fieldTypes.MultiSelect,
        allowCustom: false,
        options: modelOptions,
        optionLoader: { dependsOn: [fields.Group], preserveSelection: true },
      },
      {
        fieldId: fields.Rpm,
        type: fieldTypes.Number,
        min: 0,
        step: 1,
      },
      {
        fieldId: fields.Concurrency,
        type: fieldTypes.Number,
        min: 0,
        step: 1,
      },
      { fieldId: fields.IpWhitelist, type: fieldTypes.Textarea },
      {
        fieldId: fields.ExpiresAt,
        type: fieldTypes.Select,
        options: expiryOptions.map((value) => ({ value })),
      },
      ...(isEdit
        ? [{ fieldId: fields.Enabled, type: fieldTypes.Boolean }]
        : []),
    ],
    initialValues: {
      [fields.Name]:
        detail?.name ?? (nameHint?.trim() || DEFAULT_AUTO_PROVISION_KEY_NAME),
      [fields.Group]: initialGroup,
      [fields.Unlimited]: detail ? detail.quotaLimitUsd === null : true,
      [fields.Quota]: detail?.quotaLimitUsd ?? 0,
      [fields.Models]: detail ? [...detail.modelIds] : [],
      [fields.Rpm]: detail?.rpmLimit ?? 0,
      [fields.Concurrency]: detail?.concurrencyLimit ?? 0,
      [fields.IpWhitelist]: (detail?.ipWhitelist ?? []).join("\n"),
      [fields.ExpiresAt]: initialExpiryMode,
      [fields.Enabled]: detail
        ? detail.status === REFABLE_KEY_STATUSES.Active
        : true,
    },
    /**
     * Choices follow the billing group, while selected restrictions remain
     * until the user explicitly changes them. Validation rejects models the
     * new group cannot serve; an empty restriction would grant every model.
     */
    loadOptions: async (fieldId, values) => {
      if (fieldId !== fields.Models) return []
      return modelsForGroup(values[fields.Group]).map(toModelOption)
    },
    validate(values: EditableResourceProjection) {
      const issues: ResourceFieldIssue[] = []
      if (
        values[fields.Name] !== null &&
        typeof values[fields.Name] !== "string"
      )
        issues.push({ fieldId: fields.Name, code: issueCodes.InvalidValue })
      const group = values[fields.Group]
      if (typeof group !== "string" || !group) {
        if (!(preservesUngroupedKey && group === null))
          issues.push({ fieldId: fields.Group, code: issueCodes.Required })
      } else if (!groups.some((known) => String(known.id) === group))
        issues.push({
          fieldId: fields.Group,
          code: issueCodes.UnsupportedOption,
        })
      if (typeof values[fields.Unlimited] !== "boolean")
        issues.push({
          fieldId: fields.Unlimited,
          code: issueCodes.InvalidValue,
        })
      if (
        values[fields.Unlimited] !== true &&
        (typeof values[fields.Quota] !== "number" ||
          !Number.isFinite(values[fields.Quota]) ||
          (values[fields.Quota] as number) <= 0)
      )
        issues.push({ fieldId: fields.Quota, code: issueCodes.OutOfRange })
      const selected = values[fields.Models]
      if (
        !Array.isArray(selected) ||
        !selected.every((model) => typeof model === "string")
      )
        issues.push({ fieldId: fields.Models, code: issueCodes.InvalidValue })
      else {
        const allowed = new Set(
          modelsForGroup(group).map((model) => model.name),
        )
        if (selected.some((model) => !allowed.has(model)))
          issues.push({
            fieldId: fields.Models,
            code: issueCodes.UnsupportedOption,
          })
      }
      for (const fieldId of [fields.Rpm, fields.Concurrency]) {
        const amount = values[fieldId]
        if (
          typeof amount !== "number" ||
          !Number.isSafeInteger(amount) ||
          amount < 0
        )
          issues.push({ fieldId, code: issueCodes.OutOfRange })
      }
      if (typeof values[fields.IpWhitelist] !== "string")
        issues.push({
          fieldId: fields.IpWhitelist,
          code: issueCodes.InvalidValue,
        })
      if (
        typeof values[fields.ExpiresAt] !== "string" ||
        !expiryOptions.includes(values[fields.ExpiresAt] as RefableExpiryMode)
      )
        issues.push({
          fieldId: fields.ExpiresAt,
          code: issueCodes.UnsupportedOption,
        })
      if (isEdit && typeof values[fields.Enabled] !== "boolean")
        issues.push({ fieldId: fields.Enabled, code: issueCodes.InvalidValue })
      return issues.length ? { valid: false, issues } : { valid: true }
    },
    buildCommand(values: EditableResourceProjection): RefableKeyCommand {
      const selected = Array.isArray(values[fields.Models])
        ? (values[fields.Models] as string[])
        : []
      return {
        name: String(values[fields.Name] ?? "").trim(),
        groupId:
          values[fields.Group] === null ? null : Number(values[fields.Group]),
        modelIds: [...selected],
        quotaLimitUsd:
          values[fields.Unlimited] === true
            ? null
            : Number(values[fields.Quota]),
        rpmLimit: Number(values[fields.Rpm] ?? 0),
        concurrencyLimit: Number(values[fields.Concurrency] ?? 0),
        ipWhitelist: parseIps(values[fields.IpWhitelist]),
        expiresAt: expiryFromMode(String(values[fields.ExpiresAt]), detail),
        status: isEdit
          ? values[fields.Enabled] === false
            ? REFABLE_KEY_STATUSES.Disabled
            : REFABLE_KEY_STATUSES.Active
          : undefined,
      }
    },
  }
}
