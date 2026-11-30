import { DEFAULT_AUTO_PROVISION_KEY_NAME } from "~/services/accounts/keys/accountKeyNames"
import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import type { AccountKeyCreationIntent } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  RESOURCE_FIELD_ISSUE_CODES,
  RESOURCE_FIELD_TYPES,
  type ResourceFieldDescriptor,
  type ResourceFieldIssue,
} from "~/services/apiAdapters/contracts/resourceNative"
import {
  ROUTERPARK_CENTS_PER_USD,
  ROUTERPARK_KEY_MAX_QUOTA_CENTS,
  ROUTERPARK_KEY_STATUSES,
  type RouterParkKeyStatus,
} from "~/services/apiService/routerpark/constants"

import { ROUTERPARK_KEY_EDITOR_FIELDS as fields } from "./keyResourceFields"

export type RouterParkKeyCommand = {
  name: string
  unlimited: boolean
  /** USD with cent precision. */
  quotaUsd: number
  enabled?: boolean
}

const MAX_QUOTA_USD = ROUTERPARK_KEY_MAX_QUOTA_CENTS / ROUTERPARK_CENTS_PER_USD

/** Cents are integers; the editor's USD input accepts at most two decimals. */
const toQuotaCents = (quotaUsd: number): number =>
  Math.round(quotaUsd * ROUTERPARK_CENTS_PER_USD)

const USD_PATTERN = /^\d+(\.\d{1,2})?$/

/**
 * The native create dialog: required name and a quota that defaults to the
 * console's own maximum ($100). Verified live 2026-11-03: submitting with only
 * a name POSTs `{quota: 10000, unlimitedQuota: false}`, and typing `0` is the
 * dialog's own way to ask for unlimited. Edit adds the site's enable/disable
 * state.
 */
export function createRouterParkKeyEditor(
  key?: {
    name: string
    quota: number | null
    unlimitedQuota: boolean
    status: RouterParkKeyStatus
  },
  intent?: AccountKeyCreationIntent,
): AccountKeyResourceEditorDefinition<RouterParkKeyCommand> {
  const editing = key !== undefined
  const keyFields: ResourceFieldDescriptor[] = [
    {
      fieldId: fields.Name,
      type: RESOURCE_FIELD_TYPES.Text,
      required: true,
    },
    {
      fieldId: fields.Unlimited,
      type: RESOURCE_FIELD_TYPES.Boolean,
    },
    {
      fieldId: fields.Quota,
      type: RESOURCE_FIELD_TYPES.Number,
      min: 0,
      max: MAX_QUOTA_USD,
      step: 1 / ROUTERPARK_CENTS_PER_USD,
    },
    ...(editing
      ? [
          {
            fieldId: fields.Enabled,
            type: RESOURCE_FIELD_TYPES.Boolean,
          },
        ]
      : []),
  ]
  return {
    fields: keyFields,
    initialValues: {
      [fields.Name]: editing
        ? key.name
        : intent?.nameHint?.trim() || DEFAULT_AUTO_PROVISION_KEY_NAME,
      // The console's own create dialog opens with the $100 cap filled in.
      [fields.Unlimited]: key ? key.unlimitedQuota : false,
      [fields.Quota]:
        key && !key.unlimitedQuota && key.quota !== null
          ? key.quota / ROUTERPARK_CENTS_PER_USD
          : MAX_QUOTA_USD,
      ...(editing
        ? { [fields.Enabled]: key.status === ROUTERPARK_KEY_STATUSES.Active }
        : {}),
    },
    validate(values) {
      const issues: ResourceFieldIssue[] = []
      const name = values[fields.Name]
      if (typeof name !== "string" || !name.trim())
        issues.push({
          fieldId: fields.Name,
          code: RESOURCE_FIELD_ISSUE_CODES.Required,
        })
      const unlimited = values[fields.Unlimited] === true
      const quota = values[fields.Quota]
      if (
        !unlimited &&
        (typeof quota !== "number" ||
          !Number.isFinite(quota) ||
          // `quota: 0` is the console's own unlimited sentinel, so it is not a
          // usable cap; a finite cap must be positive and within $100.
          quota <= 0 ||
          !USD_PATTERN.test(String(quota)) ||
          toQuotaCents(quota) > ROUTERPARK_KEY_MAX_QUOTA_CENTS)
      )
        issues.push({
          fieldId: fields.Quota,
          code: RESOURCE_FIELD_ISSUE_CODES.OutOfRange,
        })
      return issues.length ? { valid: false, issues } : { valid: true }
    },
    buildCommand: (values) => {
      const unlimited = values[fields.Unlimited] === true
      return {
        name: String(values[fields.Name]).trim(),
        unlimited,
        quotaUsd: unlimited ? 0 : Number(values[fields.Quota] ?? 0),
        ...(editing ? { enabled: values[fields.Enabled] !== false } : {}),
      }
    },
  }
}

/** Map the editor command onto the console's cents payload. */
export function toQuotaPayload(command: RouterParkKeyCommand): {
  quota: number
  unlimitedQuota: boolean
} {
  return command.unlimited
    ? { quota: 0, unlimitedQuota: true }
    : { quota: toQuotaCents(command.quotaUsd), unlimitedQuota: false }
}
