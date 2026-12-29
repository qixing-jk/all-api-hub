import { getDefaultAccountKeyName } from "~/services/accounts/keys/accountKeyNames"
import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import {
  bindModelKeyGroup,
  resolveKeyCreationGroupIntent,
} from "~/services/apiAdapters/accountKeyResources/groupCreationIntent"
import type { AccountKeyCreationIntent } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  RESOURCE_FIELD_ISSUE_CODES as issueCodes,
  RESOURCE_FIELD_TYPES,
  type ResourceFieldIssue,
} from "~/services/apiAdapters/contracts/resourceNative"
import { fetchSub2ApiGroupDescriptors } from "~/services/apiService/sub2api/account/groups"
import type {
  Sub2ApiCreateKeyPayload,
  Sub2ApiNativeKey,
} from "~/services/apiService/sub2api/type"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { normalizeToMs } from "~/utils/core/formatters"

import { SUB2API_KEY_FIELD_IDS as field } from "./keyResourceFields"

export type Sub2ApiKeyEditable = {
  name: string
  group_id: number | null
  quota: number
  expires_at: string
  ip_whitelist: string[]
  status: string
}

export type Sub2ApiKeyEditorCommand = {
  baseline: Sub2ApiKeyEditable
  values: Sub2ApiKeyEditable
  create: Sub2ApiCreateKeyPayload
}

/** Normalize editable values without converting USD into another provider's quota. */
export function toSub2ApiKeyEditable(
  key: Sub2ApiNativeKey,
): Sub2ApiKeyEditable {
  const expiry = normalizeToMs(key.expires_at)
  return {
    name: key.name,
    group_id: key.group_id ?? null,
    quota: Number(key.quota) || 0,
    expires_at: expiry && expiry > 0 ? new Date(expiry).toISOString() : "",
    ip_whitelist: Array.isArray(key.ip_whitelist)
      ? key.ip_whitelist
      : (key.ip_whitelist ?? "")
          .split(/[,\n]/)
          .map((ip) => ip.trim())
          .filter(Boolean),
    status:
      key.status === 1
        ? "active"
        : key.status === 0 || key.status === 2
          ? "inactive"
          : String(key.status ?? "unknown"),
  }
}

/** Sub2API owns group IDs, total USD quota, and create-time expiry in whole days. */
export function createSub2ApiKeyEditor(
  request: ApiServiceRequest,
  key?: Sub2ApiNativeKey,
  intent?: AccountKeyCreationIntent,
  groups?: Awaited<ReturnType<typeof fetchSub2ApiGroupDescriptors>>,
): AccountKeyResourceEditorDefinition<Sub2ApiKeyEditorCommand> {
  // Plaza and key-rate rows carry numeric IDs. Preserve the older name-only
  // intent, but never resolve a missing ID to a different group named like it.
  const creation = key ? undefined : intent
  const ids = creation?.allowedGroups
  const byId = ids?.some((value) => /^\d+$/.test(value))
  const named = resolveKeyCreationGroupIntent(
    groups,
    byId ? undefined : creation,
  )
  const preferred = byId
    ? groups?.find(
        (group) =>
          String(group.id) ===
          (creation?.preferredGroup ??
            (ids?.length === 1 ? ids[0] : undefined)),
      )
    : named.preferred
  const groupOptions = (available: NonNullable<typeof groups>) =>
    available.map((group) => ({
      value: String(group.id),
      displayLabel: group.displayName,
      secondaryLabel: `${group.description} · #${group.id}`,
    }))
  const baseline = key
    ? toSub2ApiKeyEditable(key)
    : {
        name:
          intent?.nameHint?.trim() ||
          getDefaultAccountKeyName(preferred?.displayName ?? ""),
        group_id: preferred?.id ?? null,
        quota: 0,
        expires_at: "",
        ip_whitelist: [],
        status: "active",
      }
  const editor: AccountKeyResourceEditorDefinition<Sub2ApiKeyEditorCommand> = {
    fields: [
      { fieldId: field.Name, type: RESOURCE_FIELD_TYPES.Text, required: true },
      {
        fieldId: field.Group,
        type: RESOURCE_FIELD_TYPES.Select,
        nullable: true,
        options: key?.group_id
          ? [{ value: String(key.group_id), displayLabel: key.group_name }]
          : [],
        optionLoader: { dependsOn: [] },
      },
      { fieldId: field.Unlimited, type: RESOURCE_FIELD_TYPES.Boolean },
      {
        fieldId: field.Quota,
        type: RESOURCE_FIELD_TYPES.Number,
        min: 0,
        step: 0.000001,
      },
      key
        ? {
            fieldId: field.ExpiresAt,
            type: RESOURCE_FIELD_TYPES.DateTime,
            nullable: true,
          }
        : {
            fieldId: field.ExpiresInDays,
            type: RESOURCE_FIELD_TYPES.Number,
            min: 1,
            step: 1,
            nullable: true,
          },
      ...(key
        ? [
            {
              fieldId: field.Enabled,
              type: RESOURCE_FIELD_TYPES.Boolean,
            } as const,
          ]
        : []),
      { fieldId: field.IpWhitelist, type: RESOURCE_FIELD_TYPES.Textarea },
    ],
    initialValues: {
      name: baseline.name,
      group_id: baseline.group_id == null ? null : String(baseline.group_id),
      unlimited: baseline.quota <= 0,
      quota: baseline.quota,
      ...(key
        ? {
            expires_at: baseline.expires_at,
            enabled: baseline.status === "active",
          }
        : { expires_in_days: null }),
      ip_whitelist: baseline.ip_whitelist.join("\n"),
    },
    validate(values) {
      const issues: ResourceFieldIssue[] = []
      if (typeof values.name !== "string" || !values.name.trim())
        issues.push({ fieldId: field.Name, code: issueCodes.Required })
      if (typeof values.unlimited !== "boolean")
        issues.push({ fieldId: field.Unlimited, code: issueCodes.InvalidValue })
      if (named.allowedIds && !named.allowedIds.has(String(values.group_id)))
        issues.push({ fieldId: field.Group, code: issueCodes.Required })
      if (
        !values.unlimited &&
        (typeof values.quota !== "number" ||
          !Number.isFinite(values.quota) ||
          values.quota <= 0)
      )
        issues.push({ fieldId: field.Quota, code: issueCodes.OutOfRange })
      if (
        values.group_id != null &&
        (typeof values.group_id !== "string" ||
          !/^[1-9]\d*$/.test(values.group_id) ||
          !Number.isSafeInteger(Number(values.group_id)))
      )
        issues.push({ fieldId: field.Group, code: issueCodes.InvalidValue })
      if (typeof values.ip_whitelist !== "string")
        issues.push({
          fieldId: field.IpWhitelist,
          code: issueCodes.InvalidValue,
        })
      if (key) {
        if (
          values.expires_at &&
          (typeof values.expires_at !== "string" ||
            !Number.isFinite(Date.parse(values.expires_at)))
        )
          issues.push({
            fieldId: field.ExpiresAt,
            code: issueCodes.InvalidValue,
          })
        if (typeof values.enabled !== "boolean")
          issues.push({ fieldId: field.Enabled, code: issueCodes.InvalidValue })
      } else if (
        values.expires_in_days != null &&
        (!Number.isSafeInteger(values.expires_in_days) ||
          Number(values.expires_in_days) <= 0)
      )
        issues.push({
          fieldId: field.ExpiresInDays,
          code: issueCodes.OutOfRange,
        })
      return issues.length ? { valid: false, issues } : { valid: true }
    },
    async loadOptions(fieldId, _values, options) {
      if (fieldId !== field.Group) return []
      const availableGroups =
        groups ??
        (await fetchSub2ApiGroupDescriptors({
          ...request,
          ...(options?.signal ? { abortSignal: options.signal } : {}),
        }))
      return groupOptions(availableGroups).filter(
        ({ value }) => !named.allowedIds || named.allowedIds.has(value),
      )
    },
    buildCommand(values) {
      const name = (values.name as string).trim()
      const group_id = values.group_id == null ? null : Number(values.group_id)
      const quota = values.unlimited ? 0 : (values.quota as number)
      const ip_whitelist = (values.ip_whitelist as string)
        .split(/[,\n]/)
        .map((ip) => ip.trim())
        .filter(Boolean)
      const expires_at = values.expires_at
        ? new Date(values.expires_at as string).toISOString()
        : ""
      const status =
        key && values.enabled !== (baseline.status === "active")
          ? values.enabled
            ? "active"
            : "inactive"
          : baseline.status
      return {
        baseline,
        values: { name, group_id, quota, ip_whitelist, expires_at, status },
        create: {
          name,
          group_id,
          quota,
          // Some deployments reject a payload that merely mentions an IP
          // whitelist, so an empty one is left out instead of sent as [].
          ...(ip_whitelist.length ? { ip_whitelist } : {}),
          ...(values.expires_in_days == null
            ? {}
            : { expires_in_days: values.expires_in_days as number }),
        },
      }
    },
  }
  if (named.allowedIds) return editor
  return bindModelKeyGroup(editor, creation, {
    fieldId: field.Group,
    options: groupOptions(groups ?? []),
  })
}
