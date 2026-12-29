import { DEFAULT_AUTO_PROVISION_KEY_NAME } from "~/services/accounts/keys/accountKeyNames"
import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import { bindModelKeyGroup } from "~/services/apiAdapters/accountKeyResources/groupCreationIntent"
import type { AccountKeyCreationIntent } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  RESOURCE_FIELD_TYPES as field,
  RESOURCE_FIELD_ISSUE_CODES as issue,
  type ResourceFieldDescriptor,
} from "~/services/apiAdapters/contracts/resourceNative"
import { fetchSquare } from "~/services/apiService/apione/catalog"
import {
  APIONE_MODEL_ACCESS,
  listGroups,
  type ApioneKey,
  type ApioneKeyChanges,
} from "~/services/apiService/apione/keys"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { APIONE_KEY_FIELD_IDS as ids } from "./keyResourceFields"

export const SECONDS_PER_DAY = 86_400
const DEFAULT_IDLE_DAYS = 10

/** A PATCH only carries deliberate edits, leaving projects and existing scopes alone. */
export async function keyEditor(
  request: ApiServiceRequest,
  key?: ApioneKey,
  intent?: AccountKeyCreationIntent,
): Promise<AccountKeyResourceEditorDefinition<ApioneKeyChanges>> {
  // Reserve the shared budget for the required lookup first. Releasing its
  // slot can start a queued catalogue read before a failure reaches us.
  const groups = await listGroups(request)
  const square = await fetchSquare(request).catch(() => [])
  // Personal keys use the API default when offered. Keep the site's key
  // default as a fallback for accounts with a restricted group list.
  const defaultGroup = groups.items.some(
    (group) => group.id === groups.apiDefaultId,
  )
    ? groups.apiDefaultId
    : groups.keyDefaultId || groups.apiDefaultId
  const initialGroup = String(
    key?.pricingGroupId || key?.effectivePricingGroupId || defaultGroup,
  )
  const options = groups.items.map((group) => ({
    value: String(group.id),
    displayLabel: group.name,
  }))
  if (key && !options.some((o) => o.value === initialGroup))
    options.push({ value: initialGroup, displayLabel: initialGroup })
  const existing = key?.allowedModels ?? []
  const models = [...new Set([...existing, ...square.map((m) => m.id)])]
  const fields: ResourceFieldDescriptor[] = [
    { fieldId: ids.Name, type: field.Text, required: true },
    {
      fieldId: ids.Group,
      type: field.Select,
      required: true,
      readOnly: key?.pricingGroupLocked,
      options: key?.pricingGroupLocked
        ? options.filter((o) => o.value === initialGroup)
        : options,
    },
    {
      fieldId: ids.Models,
      type: field.MultiSelect,
      options: models.map((value) => ({ value, displayLabel: value })),
    },
    { fieldId: ids.ExpiresAt, type: field.DateTime, nullable: true },
    { fieldId: ids.IdleDays, type: field.Number, min: 0, step: 1 },
  ]
  if (key) fields.push({ fieldId: ids.Enabled, type: field.Boolean })
  const idleDays = key
    ? key.inactiveExpirySeconds / SECONDS_PER_DAY
    : DEFAULT_IDLE_DAYS
  const editor: AccountKeyResourceEditorDefinition<ApioneKeyChanges> = {
    fields,
    initialValues: {
      [ids.Name]:
        key?.name ?? intent?.nameHint ?? DEFAULT_AUTO_PROVISION_KEY_NAME,
      [ids.Group]: initialGroup,
      [ids.Models]: existing,
      [ids.ExpiresAt]: key?.expiresAt ?? null,
      [ids.IdleDays]: idleDays,
      ...(key ? { [ids.Enabled]: key.enabled } : {}),
    },
    validate(values) {
      if (!String(values[ids.Name] ?? "").trim())
        return {
          valid: false,
          issues: [{ fieldId: ids.Name, code: issue.Required }],
        }
      if (!options.some((o) => o.value === values[ids.Group]))
        return {
          valid: false,
          issues: [{ fieldId: ids.Group, code: issue.UnsupportedOption }],
        }
      if (
        !values[ids.ExpiresAt] &&
        (!String(values[ids.IdleDays] ?? "").trim() ||
          !Number.isInteger(Number(values[ids.IdleDays])) ||
          Number(values[ids.IdleDays]) < 0)
      )
        return {
          valid: false,
          issues: [{ fieldId: ids.IdleDays, code: issue.InvalidValue }],
        }
      return { valid: true }
    },
    buildCommand(values) {
      const body: ApioneKeyChanges = {}
      const name = String(values[ids.Name]).trim()
      if (key?.name !== name) body.name = name
      if (!key || values[ids.Group] !== initialGroup)
        body.pricingGroupId = Number(values[ids.Group])
      if (key && key.enabled !== values[ids.Enabled])
        body.enabled = values[ids.Enabled] as boolean
      const allowed = values[ids.Models] as string[]
      if (!key || JSON.stringify(existing) !== JSON.stringify(allowed)) {
        body.modelAccessMode = allowed.length
          ? APIONE_MODEL_ACCESS.Allowlist
          : APIONE_MODEL_ACCESS.All
        body.allowedModels = allowed
      }
      if (
        !key ||
        values[ids.ExpiresAt] !== key.expiresAt ||
        Number(values[ids.IdleDays]) !== idleDays
      ) {
        body.expiresAt = values[ids.ExpiresAt]
          ? new Date(String(values[ids.ExpiresAt])).toISOString()
          : null
        body.inactiveExpirySeconds = body.expiresAt
          ? 0
          : Number(values[ids.IdleDays]) * SECONDS_PER_DAY
      }
      return body
    },
  }
  return bindModelKeyGroup(editor, intent, {
    fieldId: ids.Group,
    options,
    allowManualMismatch: true,
    modelAllowlist: { fieldId: ids.Models },
  })
}
