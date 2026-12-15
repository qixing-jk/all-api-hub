import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import { BANANAROUTER_KEY_EDITOR_FIELDS as fields } from "~/services/apiAdapters/bananarouter/keyResourceFields"
import {
  RESOURCE_FIELD_TYPES as fieldTypes,
  RESOURCE_FIELD_ISSUE_CODES as issueCodes,
} from "~/services/apiAdapters/contracts/resourceNative"
import type { ResourceFieldIssue } from "~/services/apiAdapters/contracts/resourceNative"
import { BANANAROUTER_QUOTA_MODES } from "~/services/apiService/bananarouter/constants"
import type {
  BananaRouterKey,
  BananaRouterKeyInput,
} from "~/services/apiService/bananarouter/keys"
import {
  getBananaRouterFixedCallPrice,
  type BananaRouterGroup,
} from "~/services/apiService/bananarouter/models"

export type BananaRouterKeyCommand = {
  payload: BananaRouterKeyInput
  /** Lifecycle-only toggle path: the console accepts a partial `{status}`. */
  statusOnly?: number
}

/** Groups are selected as an ordered routing list, exactly like the console. */
const groupOptions = (groups: readonly BananaRouterGroup[]) =>
  groups.map((group) => {
    const price = getBananaRouterFixedCallPrice(group)
    return {
      value: String(group.id),
      displayLabel: group.modelDisplayName || group.modelCode,
      secondaryLabel: group.name || group.code,
      ...(price === undefined ? {} : { badgeLabel: `¥${price}` }),
      ...(group.description ? { description: group.description } : {}),
    }
  })

const toEditorGroups = (key: BananaRouterKey) =>
  key.groups.map((group) => String(group.groupId))

/** ISO instant → the console's datetime-local value in the user's local zone. */
function toDateTimeLocal(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const pad = (value: number) => String(value).padStart(2, "0")
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

/** datetime-local value → the RFC3339 instant the console requires. */
function toRfc3339(value: string): string | null {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/**
 * Native editor mirroring the console's own token dialog: a name, one or more
 * routing groups, an expiry, a retry budget, a quota mode with either a
 * successful-request cap or a stored-amount cap, and a note.
 */
export function createBananaRouterKeyEditor(params: {
  groups: readonly BananaRouterGroup[]
  key?: BananaRouterKey
  nameHint?: string
  preferredGroup?: string
  allowedGroups?: readonly string[]
}): AccountKeyResourceEditorDefinition<BananaRouterKeyCommand> {
  const { groups, key, nameHint, preferredGroup, allowedGroups } = params
  const eligibleGroups =
    !key && allowedGroups !== undefined
      ? groups.filter((group) => allowedGroups.includes(group.code))
      : groups
  const options = groupOptions(eligibleGroups)
  const preferred = eligibleGroups.find(
    (group) => group.code === preferredGroup,
  )
  const knownGroupIds = new Set(options.map((option) => option.value))
  return {
    fields: [
      { fieldId: fields.Name, type: fieldTypes.Text, required: true },
      {
        fieldId: fields.Groups,
        type: fieldTypes.MultiSelect,
        required: true,
        options,
      },
      {
        fieldId: fields.ExpiresAt,
        type: fieldTypes.DateTime,
        nullable: true,
      },
      { fieldId: fields.MaxRetries, type: fieldTypes.Number, min: 0, step: 1 },
      {
        fieldId: fields.QuotaMode,
        type: fieldTypes.Select,
        required: true,
        options: [
          { value: BANANAROUTER_QUOTA_MODES.Count },
          { value: BANANAROUTER_QUOTA_MODES.Amount },
        ],
      },
      {
        fieldId: fields.RequestLimit,
        type: fieldTypes.Number,
        min: 0,
        step: 1,
      },
      {
        fieldId: fields.AmountLimit,
        type: fieldTypes.Number,
        min: 0,
        step: 0.01,
      },
      { fieldId: fields.Remark, type: fieldTypes.Textarea },
    ],
    initialValues: {
      [fields.Name]: key?.name ?? (nameHint?.trim() || ""),
      [fields.Groups]: key
        ? toEditorGroups(key)
        : preferred
          ? [String(preferred.id)]
          : [],
      [fields.ExpiresAt]: toDateTimeLocal(key?.expiredAt ?? null),
      [fields.MaxRetries]: key ? key.maxRetries : 3,
      [fields.QuotaMode]: key ? key.quotaMode : BANANAROUTER_QUOTA_MODES.Count,
      [fields.RequestLimit]: key ? key.quotaLimit : 0,
      [fields.AmountLimit]: key ? key.quotaAmountLimit : 0,
      [fields.Remark]: key?.remark ?? "",
    },
    validate(values) {
      const issues: ResourceFieldIssue[] = []
      const name = values[fields.Name]
      if (typeof name !== "string" || !name.trim())
        issues.push({ fieldId: fields.Name, code: issueCodes.Required })
      const selected = values[fields.Groups]
      if (
        !Array.isArray(selected) ||
        selected.length === 0 ||
        !selected.every(
          (groupId) =>
            typeof groupId === "string" && knownGroupIds.has(groupId),
        )
      )
        issues.push({ fieldId: fields.Groups, code: issueCodes.Required })
      const maxRetries = values[fields.MaxRetries]
      if (
        maxRetries !== undefined &&
        (typeof maxRetries !== "number" ||
          !Number.isSafeInteger(maxRetries) ||
          maxRetries < 0)
      )
        issues.push({ fieldId: fields.MaxRetries, code: issueCodes.OutOfRange })
      const mode = values[fields.QuotaMode]
      if (
        mode !== BANANAROUTER_QUOTA_MODES.Count &&
        mode !== BANANAROUTER_QUOTA_MODES.Amount
      )
        issues.push({
          fieldId: fields.QuotaMode,
          code: issueCodes.InvalidValue,
        })
      const limit =
        mode === BANANAROUTER_QUOTA_MODES.Amount
          ? values[fields.AmountLimit]
          : values[fields.RequestLimit]
      if (
        typeof limit !== "number" ||
        !Number.isFinite(limit) ||
        limit < 0 ||
        (mode === BANANAROUTER_QUOTA_MODES.Count &&
          !Number.isSafeInteger(limit))
      )
        issues.push({
          fieldId:
            mode === BANANAROUTER_QUOTA_MODES.Amount
              ? fields.AmountLimit
              : fields.RequestLimit,
          code: issueCodes.OutOfRange,
        })
      const expiresAt = values[fields.ExpiresAt]
      // The console's own dialog explains that an empty expiry never expires.
      if (
        expiresAt !== null &&
        expiresAt !== undefined &&
        expiresAt !== "" &&
        (typeof expiresAt !== "string" || !toRfc3339(expiresAt))
      )
        issues.push({
          fieldId: fields.ExpiresAt,
          code: issueCodes.InvalidValue,
        })
      return issues.length ? { valid: false, issues } : { valid: true }
    },
    buildCommand(values): BananaRouterKeyCommand {
      const mode = values[fields.QuotaMode] as BananaRouterKeyInput["quotaMode"]
      return {
        payload: {
          name: String(values[fields.Name] ?? "").trim(),
          groups: (values[fields.Groups] as string[]) ?? [],
          expiredAt:
            key && values[fields.ExpiresAt] === toDateTimeLocal(key.expiredAt)
              ? key.expiredAt
              : toRfc3339(String(values[fields.ExpiresAt] ?? "")),
          maxRetries: Number(values[fields.MaxRetries] ?? 0),
          quotaMode: mode,
          quotaLimit:
            mode === BANANAROUTER_QUOTA_MODES.Count
              ? Number(values[fields.RequestLimit] ?? 0)
              : 0,
          quotaAmountLimit:
            mode === BANANAROUTER_QUOTA_MODES.Amount
              ? Number(values[fields.AmountLimit] ?? 0)
              : 0,
          remark: String(values[fields.Remark] ?? ""),
        },
      }
    },
  }
}

/**
 * The console's edit form mirrors its own token dialog. Lifecycle toggles are
 * registered as `statusActions` on the capability instead of being handled
 * here, so this editor only ever renders the full-form fields.
 */
export function editBananaRouterKeyEditor(
  detail: BananaRouterKey & { editorGroups?: readonly BananaRouterGroup[] },
): AccountKeyResourceEditorDefinition<BananaRouterKeyCommand> {
  return createBananaRouterKeyEditor({
    groups:
      detail.editorGroups ??
      detail.groups.map((group) => ({
        id: group.groupId,
        code: group.groupCode,
        name: group.groupName,
        description: "",
        groupType: "public",
        providerName: "",
        modelId: 0,
        modelCode: group.modelCode,
        modelDisplayName: group.modelName || group.modelCode,
        pricingShape: "",
        billingType: "",
        prices: {},
      })),
    key: detail,
  })
}
