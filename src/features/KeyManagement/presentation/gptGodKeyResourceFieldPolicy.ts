import { DEFAULT_AUTO_PROVISION_KEY_NAME } from "~/services/accounts/keys/accountKeyNames"
import {
  RESOURCE_FIELD_TYPES,
  type ResourceFieldDescriptor,
} from "~/services/apiAdapters/contracts/resourceNative"

import type { AccountKeyResourceFieldConfiguration } from "./accountKeyResourceEditorPresentation"
import {
  group,
  groupNamePolicy,
  ips,
  issues,
  models,
  name,
  quotaField,
} from "./nativeKeyResourceFieldPrimitives"

const groupFieldId = "group_code"

/**
 * GPT-GOD keys carry a remaining credit budget (`0` is exhausted), a group that scopes the
 * callable models, a model allow-list, a caller IP allow-list and the console's
 * own "Admin Permission" switch.
 */
export const buildGptGodFields = (
  descriptors?: readonly ResourceFieldDescriptor[],
): AccountKeyResourceFieldConfiguration => {
  const groups = descriptors?.find((field) => field.fieldId === groupFieldId)
  return {
    automaticName: {
      ...groupNamePolicy(groupFieldId, true, DEFAULT_AUTO_PROVISION_KEY_NAME),
      staticOptions:
        groups?.type === RESOURCE_FIELD_TYPES.Select
          ? groups.options
          : undefined,
    },
    fields: [
      name,
      ...quotaField(
        "credits",
        "unlimited_credits",
        (t) => t("keyManagement:native.editor.quotaCredits"),
        (t) => t("keyManagement:native.editor.quotaCreditsHelp"),
      ),
      // The console always assigns a group, so the option list has no null entry.
      group(groupFieldId, false, false, false),
      models("models"),
      ips("ip_whitelist"),
      {
        fieldId: "is_admin",
        section: "advanced",
        order: 30,
        renderer: RESOURCE_FIELD_TYPES.Boolean,
        resolveLabel: (t) => t("keyManagement:native.editor.adminPermission"),
        resolveHelp: (t) =>
          t("keyManagement:native.editor.adminPermissionHelp"),
        issueLabelResolvers: issues,
      },
    ],
  }
}
