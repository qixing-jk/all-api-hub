import { DEFAULT_AUTO_PROVISION_KEY_NAME } from "~/services/accounts/keys/accountKeyNames"
import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import {
  RESOURCE_FIELD_ISSUE_CODES,
  RESOURCE_FIELD_TYPES,
  type EditableResourceProjection,
  type ResourceFieldDescriptor,
  type ResourceFieldIssue,
  type ResourceValidationResult,
} from "~/services/apiAdapters/contracts/resourceNative"
import type {
  TrustedRouterCreateKeyInput,
  TrustedRouterKey,
  TrustedRouterKeyLimits,
  TrustedRouterUpdateKeyInput,
} from "~/services/apiService/trustedrouter"
import { TRUSTED_ROUTER_MICRODOLLARS_PER_USD } from "~/services/apiService/trustedrouter/constants"

import {
  TRUSTED_ROUTER_KEY_FIELDS as fields,
  TRUSTED_ROUTER_KEY_LIMIT_FIELDS as limitFields,
} from "./keyResourceFields"

/** The API rejects longer names. */
const MAX_NAME_LENGTH = 120

const readText = (value: unknown) =>
  typeof value === "string" ? value.trim() : ""

const isBlank = (value: unknown) =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.trim() === "")

const readLimit = (value: unknown): number | undefined => {
  if (isBlank(value)) return undefined
  const limit = Number(value)
  return Number.isFinite(limit) && limit >= 0 ? limit : undefined
}

const savedLimit = (
  key: TrustedRouterKey,
  field: (typeof limitFields)[number],
): number | undefined => {
  const microdollars = key[`${field}_microdollars`]
  return microdollars == null
    ? undefined
    : microdollars / TRUSTED_ROUTER_MICRODOLLARS_PER_USD
}

const nameField: ResourceFieldDescriptor = {
  fieldId: fields.Name,
  type: RESOURCE_FIELD_TYPES.Text,
  required: true,
}

const limitDescriptors = limitFields.map(
  (fieldId): ResourceFieldDescriptor => ({
    fieldId,
    type: RESOURCE_FIELD_TYPES.Number,
    min: 0,
    step: 0.01,
  }),
)

const validateKey = (
  values: EditableResourceProjection,
  detail?: TrustedRouterKey,
): ResourceValidationResult => {
  const issues: ResourceFieldIssue[] = []
  const name = readText(values[fields.Name])
  if (!name) {
    issues.push({
      fieldId: fields.Name,
      code: RESOURCE_FIELD_ISSUE_CODES.Required,
    })
  } else if (name.length > MAX_NAME_LENGTH && name !== detail?.name) {
    issues.push({
      fieldId: fields.Name,
      code: RESOURCE_FIELD_ISSUE_CODES.OutOfRange,
    })
  }
  for (const fieldId of limitFields) {
    const value = values[fieldId]
    if (isBlank(value)) {
      // The API keeps the old limit when asked to clear it, so an emptied
      // field must fail here instead of looking saved.
      if (detail && savedLimit(detail, fieldId) !== undefined) {
        issues.push({ fieldId, code: RESOURCE_FIELD_ISSUE_CODES.Required })
      }
    } else if (readLimit(value) === undefined) {
      issues.push({ fieldId, code: RESOURCE_FIELD_ISSUE_CODES.InvalidValue })
    }
  }
  const expiry = readText(values[fields.ExpiresAt])
  if (!detail && expiry) {
    const expiresAt = Date.parse(expiry)
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      issues.push({
        fieldId: fields.ExpiresAt,
        code: RESOURCE_FIELD_ISSUE_CODES.InvalidValue,
      })
    }
  }
  return issues.length ? { valid: false, issues } : { valid: true }
}

/** Creates the full editor; empty limits mean unlimited. */
export function createTrustedRouterKeyEditor(
  nameHint?: string,
): AccountKeyResourceEditorDefinition<TrustedRouterCreateKeyInput> {
  return {
    fields: [
      nameField,
      ...limitDescriptors,
      {
        fieldId: fields.ExpiresAt,
        type: RESOURCE_FIELD_TYPES.DateTime,
        nullable: true,
      },
    ],
    initialValues: {
      [fields.Name]: nameHint?.trim() || DEFAULT_AUTO_PROVISION_KEY_NAME,
      ...Object.fromEntries(limitFields.map((fieldId) => [fieldId, ""])),
      [fields.ExpiresAt]: "",
    },
    validate: (values) => validateKey(values),
    buildCommand: (values) => {
      const limits: TrustedRouterKeyLimits = {}
      for (const fieldId of limitFields) {
        const limit = readLimit(values[fieldId])
        if (limit !== undefined) limits[fieldId] = limit
      }
      const expiry = readText(values[fields.ExpiresAt])
      return {
        name: readText(values[fields.Name]),
        ...limits,
        ...(expiry ? { expires_at: new Date(expiry).toISOString() } : {}),
      }
    },
  }
}

/** Name and limits are editable; expiry is fixed when the key is created. */
export function editTrustedRouterKeyEditor(
  detail: TrustedRouterKey,
): AccountKeyResourceEditorDefinition<TrustedRouterUpdateKeyInput> {
  return {
    fields: [nameField, ...limitDescriptors],
    initialValues: {
      [fields.Name]: detail.name,
      ...Object.fromEntries(
        limitFields.map((fieldId) => [
          fieldId,
          savedLimit(detail, fieldId) ?? "",
        ]),
      ),
    },
    validate: (values) => validateKey(values, detail),
    buildCommand: (values) => {
      const command: TrustedRouterUpdateKeyInput = {}
      const name = readText(values[fields.Name])
      if (name !== detail.name) command.name = name
      for (const fieldId of limitFields) {
        const limit = readLimit(values[fieldId])
        if (limit !== undefined && limit !== savedLimit(detail, fieldId)) {
          command[fieldId] = limit
        }
      }
      return command
    },
  }
}
