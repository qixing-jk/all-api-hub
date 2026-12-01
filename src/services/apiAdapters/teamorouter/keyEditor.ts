import { DEFAULT_AUTO_PROVISION_KEY_NAME } from "~/services/accounts/keys/accountKeyNames"
import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import {
  RESOURCE_FIELD_TYPES as fieldTypes,
  RESOURCE_FIELD_ISSUE_CODES as issueCodes,
} from "~/services/apiAdapters/contracts/resourceNative"

/** Native editor identities shared by the create descriptor and its command. */
export const TEAMO_ROUTER_KEY_FIELDS = {
  Name: "name",
  OwnerEmail: "owner_email",
  RequestCount: "request_used",
} as const

export type TeamorouterKeyCreateCommand = {
  name: string
}

/**
 * Name-only editor for the currently adapted create contract. Optional native
 * policy fields need separately verified editor and read/write contracts.
 */
export function createTeamorouterKeyEditor(
  nameHint?: string,
): AccountKeyResourceEditorDefinition<TeamorouterKeyCreateCommand> {
  return {
    fields: [
      {
        fieldId: TEAMO_ROUTER_KEY_FIELDS.Name,
        type: fieldTypes.Text,
        required: true,
      },
    ],
    initialValues: {
      [TEAMO_ROUTER_KEY_FIELDS.Name]:
        nameHint?.trim() || DEFAULT_AUTO_PROVISION_KEY_NAME,
    },
    validate(values) {
      const name = values[TEAMO_ROUTER_KEY_FIELDS.Name]
      return typeof name === "string" && name.trim()
        ? { valid: true }
        : {
            valid: false,
            issues: [
              {
                fieldId: TEAMO_ROUTER_KEY_FIELDS.Name,
                code: issueCodes.Required,
              },
            ],
          }
    },
    buildCommand(values) {
      return {
        name: String(values[TEAMO_ROUTER_KEY_FIELDS.Name] ?? "").trim(),
      }
    },
  }
}
