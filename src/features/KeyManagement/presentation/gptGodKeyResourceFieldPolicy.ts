import { ACCOUNT_KEY_AUTOMATIC_NAME_KINDS } from "~/features/KeyManagement/presentation/accountKeyResourceEditorPresentation"
import { RESOURCE_FIELD_TYPES } from "~/services/apiAdapters/contracts/resourceNative"

import type { AccountKeyResourceFieldConfiguration } from "./accountKeyResourceEditorPresentation"
import {
  group,
  ips,
  issues,
  models,
  name,
  quotaField,
} from "./nativeKeyResourceFieldPrimitives"

/**
 * GPT-GOD keys carry a remaining credit budget (`0` is exhausted), a group that scopes the
 * callable models, a model allow-list, a caller IP allow-list and the console's
 * own "Admin Permission" switch.
 */
export const buildGptGodFields = (): AccountKeyResourceFieldConfiguration => ({
  automaticName: { kind: ACCOUNT_KEY_AUTOMATIC_NAME_KINDS.Fixed },
  fields: [
    name,
    ...quotaField(
      "credits",
      "unlimited_credits",
      (t) => t("keyManagement:native.editor.quotaCredits"),
      (t) => t("keyManagement:native.editor.quotaCreditsHelp"),
    ),
    // The console always assigns a group, so the option list has no null entry.
    group("group_code", false, false, false),
    models("models"),
    ips("ip_whitelist"),
    {
      fieldId: "is_admin",
      section: "advanced",
      order: 30,
      renderer: RESOURCE_FIELD_TYPES.Boolean,
      resolveLabel: (t) => t("keyManagement:native.editor.adminPermission"),
      resolveHelp: (t) => t("keyManagement:native.editor.adminPermissionHelp"),
      issueLabelResolvers: issues,
    },
  ],
})
