import {
  DEFAULT_AUTO_PROVISION_KEY_NAME,
  getDefaultAccountKeyName,
} from "~/services/accounts/keys/accountKeyNames"
import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import type { AccountKeyCreationIntent } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  RESOURCE_FIELD_TYPES as fieldTypes,
  RESOURCE_FIELD_ISSUE_CODES as issueCodes,
  type ResourceFieldDescriptor,
  type ResourceFieldIssue,
} from "~/services/apiAdapters/contracts/resourceNative"
import {
  fetchGptGodGroups,
  fetchGptGodModelIds,
} from "~/services/apiService/gptgod/keys"
import {
  joinGptGodList,
  joinGptGodModels,
  splitGptGodList,
  type GptGodApiKey,
  type GptGodApiKeyWrite,
  type GptGodGroup,
} from "~/services/apiService/gptgod/type"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

export const GPTGOD_KEY_FIELD_IDS = {
  Name: "name",
  Unlimited: "unlimited_credits",
  Credits: "credits",
  Group: "group_code",
  Models: "models",
  IpWhitelist: "ip_whitelist",
  /** The console's own "Admin Permission" switch; explicit, never implicit. */
  Admin: "is_admin",
} as const

const field = GPTGOD_KEY_FIELD_IDS

const MAX_IP_WHITELIST_ENTRIES = 100

/**
 * The console validates IP allow-list entries client-side and the deployment
 * rejects them server-side (HTTP 400) with the same rule: a single address or a
 * CIDR range, at most 100 entries.
 */
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/
const isValidIpv4 = (entry: string) => {
  const match = IPV4.exec(entry)
  if (!match) return false
  const octets = match.slice(1, 5).map(Number)
  if (octets.some((octet) => octet > 255)) return false
  const prefix = match[5]
  return prefix === undefined || Number(prefix) <= 32
}

/** IPv6 is accepted with an optional prefix; the server performs the deep check. */
const isValidIpEntry = (entry: string) =>
  isValidIpv4(entry) ||
  (/^[0-9a-f:.]+(?:\/\d{1,3})?$/i.test(entry) && entry.includes(":"))

/**
 * Provider-shaped key state used for drift detection between the form baseline
 * and the submitted values.
 *
 * The supported editor fields are a name, a credit budget (or none),
 * a group, a model allow-list, a caller IP allow-list and admin permission.
 */
export type GptGodKeySnapshot = {
  name: string
  /** `tokens === null` on the wire: the key draws on the whole account. */
  unlimited: boolean
  /** Remaining budget of a limited key; `0` is exhausted. */
  credits: number
  groupCode: string
  models: readonly string[]
  ipWhitelist: string
  /** The console's "Admin Permission" switch. */
  admin: boolean
}

export type GptGodKeyEditCommand = {
  baseline: GptGodKeySnapshot
  values: GptGodKeySnapshot
}

export const toGptGodKeySnapshot = (key: GptGodApiKey): GptGodKeySnapshot => ({
  name: key.title.trim(),
  unlimited: key.tokens === null,
  credits: key.tokens === null ? 0 : key.tokens,
  groupCode: key.group_code.trim(),
  models: splitGptGodList(key.models),
  ipWhitelist: joinGptGodList([key.ip_whitelist]),
  admin: key.is_admin === 1,
})

export const toGptGodKeyWrite = (
  values: GptGodKeySnapshot,
): GptGodApiKeyWrite => ({
  title: values.name.trim(),
  tokens: values.unlimited ? null : values.credits,
  // Management permission is a native, user-owned field: an edit keeps what the
  // key already has, and a create starts from the console's own default (off).
  is_admin: values.admin ? 1 : 0,
  group_code: values.groupCode,
  models: joinGptGodModels(values.models),
  ip_whitelist: joinGptGodList([values.ipWhitelist]),
})

const groupOptions = (groups: readonly GptGodGroup[]) =>
  groups.map((group) => ({
    value: group.code,
    displayLabel: group.name,
    secondaryLabel: `(${group.code})`,
  }))

/**
 * Model ids a group can serve. `["*"]` is the console's "every model" marker,
 * so those groups fall back to the account-wide catalogue.
 */
const modelsForGroup = (groups: readonly GptGodGroup[], code: string) => {
  const group = groups.find((entry) => entry.code === code)
  if (!group) return []
  return group.models.includes("*") ? null : group.models
}

/**
 * Key editor for GPT-GOD.
 *
 * A key is unlimited or carries a remaining credit budget; `0` is exhausted.
 * The group decides which models the key
 * may call, so the model allow-list offers that group's own catalogue while
 * still accepting typed ids.
 */
export function createGptGodKeyEditor(params: {
  request: ApiServiceRequest
  groups: readonly GptGodGroup[]
  key?: GptGodApiKey
  intent?: AccountKeyCreationIntent
}): AccountKeyResourceEditorDefinition<GptGodKeyEditCommand> {
  const { request, groups, key, intent } = params
  const allowedGroups = key ? undefined : intent?.allowedGroups
  const availableGroups = groups.filter(
    (group) => !allowedGroups || allowedGroups.includes(group.code),
  )
  const preferredGroup = intent?.preferredGroup?.trim()
  const defaultGroup = preferredGroup
    ? availableGroups.find((group) => group.code === preferredGroup)
    : (availableGroups.find((group) => group.isDefault) ?? availableGroups[0])

  const baseline: GptGodKeySnapshot = key
    ? toGptGodKeySnapshot(key)
    : {
        name:
          intent?.nameHint?.trim() ||
          (defaultGroup
            ? getDefaultAccountKeyName(defaultGroup.name)
            : DEFAULT_AUTO_PROVISION_KEY_NAME),
        unlimited: true,
        credits: 0,
        groupCode:
          defaultGroup?.code ??
          (preferredGroup || allowedGroups !== undefined ? "" : "default"),
        models: intent?.modelContext?.modelId
          ? [intent.modelContext.modelId]
          : [],
        ipWhitelist: "",
        admin: false,
      }

  const fields: ResourceFieldDescriptor[] = [
    { fieldId: field.Name, type: fieldTypes.Text, required: true },
    { fieldId: field.Unlimited, type: fieldTypes.Boolean },
    { fieldId: field.Credits, type: fieldTypes.Number, min: 0 },
    {
      fieldId: field.Group,
      type: fieldTypes.Select,
      required: true,
      options: groupOptions(availableGroups),
    },
    {
      fieldId: field.Models,
      type: fieldTypes.MultiSelect,
      options: (modelsForGroup(groups, baseline.groupCode) ?? []).map(
        (value) => ({ value, displayLabel: value }),
      ),
      allowCustom: true,
      optionLoader: { dependsOn: [field.Group], trigger: "automatic" },
    },
    { fieldId: field.IpWhitelist, type: fieldTypes.Textarea },
    { fieldId: field.Admin, type: fieldTypes.Boolean },
  ]

  return {
    fields,
    initialValues: {
      [field.Name]: baseline.name,
      [field.Unlimited]: baseline.unlimited,
      [field.Credits]: baseline.credits,
      [field.Group]: baseline.groupCode,
      [field.Models]: [...baseline.models],
      [field.IpWhitelist]: baseline.ipWhitelist,
      [field.Admin]: baseline.admin,
    },
    validate(values) {
      const issues: ResourceFieldIssue[] = []

      const name = values[field.Name]
      if (typeof name !== "string" || !name.trim())
        issues.push({ fieldId: field.Name, code: issueCodes.Required })

      const unlimited = values[field.Unlimited]
      if (typeof unlimited !== "boolean")
        issues.push({ fieldId: field.Unlimited, code: issueCodes.InvalidValue })
      else if (unlimited !== true) {
        const credits = values[field.Credits]
        // `0` is the console's own "disabled" state, so the bound is inclusive.
        if (
          typeof credits !== "number" ||
          !Number.isFinite(credits) ||
          credits < 0
        )
          issues.push({ fieldId: field.Credits, code: issueCodes.OutOfRange })
      }

      const selectedGroup = values[field.Group]
      if (typeof selectedGroup !== "string" || !selectedGroup.trim())
        issues.push({ fieldId: field.Group, code: issueCodes.Required })
      else if (!availableGroups.some((entry) => entry.code === selectedGroup))
        issues.push({
          fieldId: field.Group,
          code: issueCodes.UnsupportedOption,
        })

      const models = values[field.Models]
      if (
        models !== undefined &&
        (!Array.isArray(models) ||
          models.some((entry) => typeof entry !== "string" || !entry.trim()))
      )
        issues.push({ fieldId: field.Models, code: issueCodes.InvalidValue })

      const ipWhitelist = values[field.IpWhitelist]
      if (ipWhitelist !== undefined) {
        if (typeof ipWhitelist !== "string")
          issues.push({
            fieldId: field.IpWhitelist,
            code: issueCodes.InvalidValue,
          })
        else {
          const entries = splitGptGodList(ipWhitelist)
          if (entries.length > MAX_IP_WHITELIST_ENTRIES)
            issues.push({
              fieldId: field.IpWhitelist,
              code: issueCodes.OutOfRange,
            })
          else if (entries.some((entry) => !isValidIpEntry(entry)))
            issues.push({
              fieldId: field.IpWhitelist,
              code: issueCodes.InvalidValue,
            })
        }
      }

      const admin = values[field.Admin]
      if (admin !== undefined && typeof admin !== "boolean")
        issues.push({ fieldId: field.Admin, code: issueCodes.InvalidValue })

      return issues.length ? { valid: false, issues } : { valid: true }
    },
    async loadOptions(fieldId, values, options) {
      if (fieldId !== field.Models) return []
      const currentNode = values[field.Group]
      const code = typeof currentNode === "string" ? currentNode : ""
      const scoped = {
        ...request,
        ...(options?.signal ? { abortSignal: options.signal } : {}),
      }
      const loaded = await fetchGptGodGroups(scoped)
      const models = modelsForGroup(loaded, code)
      const ids = models ?? (await fetchGptGodModelIds(scoped))
      return ids.map((value) => ({ value, displayLabel: value }))
    },
    buildCommand(values) {
      const models = Array.isArray(values[field.Models])
        ? (values[field.Models] as string[])
        : baseline.models
      return {
        baseline,
        values: {
          name: String(values[field.Name] ?? "").trim(),
          unlimited: values[field.Unlimited] === true,
          credits:
            values[field.Unlimited] === true
              ? baseline.credits
              : Number(values[field.Credits] ?? 0),
          groupCode: String(values[field.Group] ?? "").trim(),
          models,
          ipWhitelist: joinGptGodList([
            String(values[field.IpWhitelist] ?? ""),
          ]),
          admin: values[field.Admin] === true,
        },
      }
    },
  }
}
