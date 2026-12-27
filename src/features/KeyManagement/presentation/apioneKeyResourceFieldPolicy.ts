import type { TFunction } from "i18next"

import {
  ACCOUNT_KEY_RESOURCE_EDITOR_MODES as editorModes,
  type AccountKeyResourceEditorMode,
} from "~/features/KeyManagement/constants"
import { APIONE_KEY_FIELD_IDS as ids } from "~/services/apiAdapters/apione/keyResourceFields"
import {
  RESOURCE_FIELD_TYPES,
  type ResourceFieldDescriptor,
} from "~/services/apiAdapters/contracts/resourceNative"

import {
  ACCOUNT_KEY_AUTOMATIC_NAME_KINDS,
  type AccountKeyResourceFieldConfiguration,
} from "./accountKeyResourceEditorPresentation"
import {
  enabled,
  expiry,
  group,
  issues,
  models,
  name,
} from "./nativeKeyResourceFieldPrimitives"

const noFixedExpiry = (t: TFunction) =>
  t("keyManagement:native.editor.apione.noFixedExpiry")

export const buildApioneFields = (
  mode: AccountKeyResourceEditorMode,
  descriptors?: readonly ResourceFieldDescriptor[],
): AccountKeyResourceFieldConfiguration => ({
  automaticName: { kind: ACCOUNT_KEY_AUTOMATIC_NAME_KINDS.Fixed },
  fields: [
    name,
    {
      ...group(ids.Group, false, false, false),
      ...(descriptors?.some(
        (field) => field.fieldId === ids.Group && field.readOnly,
      )
        ? {
            resolveHelp: (t: TFunction) =>
              t("keyManagement:native.editor.apione.lockedGroup"),
          }
        : {}),
    },
    models(ids.Models),
    {
      ...expiry,
      resolvePlaceholder: noFixedExpiry,
      dateTimePresets: [{ label: noFixedExpiry, value: () => "" }],
      resolveHelp: (t) => t("keyManagement:native.editor.apione.expiryHelp"),
    },
    {
      fieldId: ids.IdleDays,
      section: "lifecycle",
      order: 10,
      renderer: RESOURCE_FIELD_TYPES.Number,
      resolveLabel: (t) => t("keyManagement:native.editor.apione.idleDays"),
      visibleWhen: (values) => !values[ids.ExpiresAt],
      issueLabelResolvers: issues,
    },
    ...(mode === editorModes.Edit
      ? [{ ...enabled(ids.Enabled), order: 20 }]
      : []),
  ],
})
