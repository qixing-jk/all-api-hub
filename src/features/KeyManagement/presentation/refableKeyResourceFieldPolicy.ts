import type { TFunction } from "i18next"

import {
  ACCOUNT_KEY_RESOURCE_EDITOR_MODES as editorModes,
  type AccountKeyResourceEditorMode,
} from "~/features/KeyManagement/constants"
import { ACCOUNT_KEY_AUTOMATIC_NAME_KINDS } from "~/features/KeyManagement/presentation/accountKeyResourceEditorPresentation"
import { RESOURCE_FIELD_TYPES } from "~/services/apiAdapters/contracts/resourceNative"
import { REFABLE_EXPIRY_MODES } from "~/services/apiAdapters/refable/keyEditor"
import { REFABLE_KEY_EDITOR_FIELDS as refableFields } from "~/services/apiAdapters/refable/keyResourceFields"

import type { AccountKeyResourceFieldConfiguration } from "./accountKeyResourceEditorPresentation"
import {
  enabled,
  group,
  issues,
  name,
  quota,
} from "./nativeKeyResourceFieldPrimitives"

/**
 * Refable's native dialog: name, one billing/route group, allowed models
 * (empty means every model the group serves), a USD spending cap with an
 * unlimited switch, RPM, concurrency, an IP/CIDR allowlist and an expiry
 * preset. Plaintext is create-only, so no reveal control is offered.
 */
export const buildRefableFields = (
  mode: AccountKeyResourceEditorMode,
): AccountKeyResourceFieldConfiguration => ({
  requireFreshOptions: true,
  automaticName: { kind: ACCOUNT_KEY_AUTOMATIC_NAME_KINDS.Fixed },
  fields: [
    name,
    group(refableFields.Group, false, false, false),
    ...quota(refableFields.Quota, refableFields.Unlimited, true),
    {
      fieldId: refableFields.Models,
      section: "advanced",
      order: 10,
      renderer: RESOURCE_FIELD_TYPES.MultiSelect,
      resolveLabel: (t: TFunction) =>
        t("keyManagement:native.editor.refable.allowedModels"),
      resolveHelp: (t: TFunction) =>
        t("keyManagement:native.editor.refable.allowedModelsHelp"),
      issueLabelResolvers: issues,
    },
    {
      fieldId: refableFields.Rpm,
      section: "limits",
      order: 0,
      width: "half",
      renderer: RESOURCE_FIELD_TYPES.Number,
      resolveLabel: (t: TFunction) =>
        t("keyManagement:native.editor.refable.rpm"),
      issueLabelResolvers: issues,
    },
    {
      fieldId: refableFields.Concurrency,
      section: "limits",
      order: 10,
      width: "half",
      renderer: RESOURCE_FIELD_TYPES.Number,
      resolveLabel: (t: TFunction) =>
        t("keyManagement:native.editor.refable.concurrency"),
      issueLabelResolvers: issues,
    },
    {
      fieldId: refableFields.IpWhitelist,
      section: "advanced",
      order: 20,
      rows: 2,
      renderer: RESOURCE_FIELD_TYPES.Textarea,
      resolveLabel: (t: TFunction) =>
        t("keyManagement:native.editor.refable.ipWhitelist"),
      resolveHelp: (t: TFunction) =>
        t("keyManagement:native.editor.allowlistHelp"),
      issueLabelResolvers: issues,
    },
    {
      fieldId: refableFields.ExpiresAt,
      section: "lifecycle",
      order: 0,
      width: "half",
      renderer: RESOURCE_FIELD_TYPES.Select,
      resolveLabel: (t: TFunction) => t("keyManagement:dialog.expiration"),
      optionLabelResolvers: {
        [REFABLE_EXPIRY_MODES.Keep]: (t: TFunction) =>
          t("keyManagement:native.editor.refable.expiry.keep"),
        [REFABLE_EXPIRY_MODES.Never]: (t: TFunction) =>
          t("keyManagement:native.editor.refable.expiry.never"),
        [REFABLE_EXPIRY_MODES.Days7]: (t: TFunction) =>
          t("keyManagement:native.editor.refable.expiry.days7"),
        [REFABLE_EXPIRY_MODES.Days30]: (t: TFunction) =>
          t("keyManagement:native.editor.refable.expiry.days30"),
        [REFABLE_EXPIRY_MODES.Days90]: (t: TFunction) =>
          t("keyManagement:native.editor.refable.expiry.days90"),
      },
      issueLabelResolvers: issues,
    },
    ...(mode === editorModes.Edit
      ? [
          {
            ...enabled(refableFields.Enabled),
            section: "lifecycle",
            order: 10,
            width: "half" as const,
          },
        ]
      : []),
  ],
})
