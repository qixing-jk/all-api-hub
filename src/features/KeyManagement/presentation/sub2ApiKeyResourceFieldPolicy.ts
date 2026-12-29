import {
  ACCOUNT_KEY_RESOURCE_EDITOR_MODES as editorModes,
  type AccountKeyResourceEditorMode,
} from "~/features/KeyManagement/constants"
import {
  RESOURCE_FIELD_TYPES,
  type ResourceFieldDescriptor,
} from "~/services/apiAdapters/contracts/resourceNative"
import { SUB2API_KEY_FIELD_IDS as ids } from "~/services/apiAdapters/sub2api/keys/keyResourceFields"

import type { AccountKeyResourceFieldConfiguration } from "./accountKeyResourceEditorPresentation"
import {
  enabled,
  expiry,
  group,
  groupNamePolicy,
  ips,
  issues,
  name,
  quota,
} from "./nativeKeyResourceFieldPrimitives"

export const buildSub2ApiFields = (
  mode: AccountKeyResourceEditorMode,
  descriptors?: readonly ResourceFieldDescriptor[],
): AccountKeyResourceFieldConfiguration => {
  const groupField = descriptors?.find((field) => field.fieldId === ids.Group)
  return {
    automaticName: {
      ...groupNamePolicy(ids.Group, true),
      staticOptions:
        groupField && "options" in groupField ? groupField.options : undefined,
    },
    fields: [
      name,
      group(ids.Group, false, false, groupField?.nullable),
      ...quota(ids.Quota, ids.Unlimited, true),
      mode === editorModes.Edit
        ? expiry
        : {
            fieldId: ids.ExpiresInDays,
            section: "lifecycle",
            order: 0,
            renderer: RESOURCE_FIELD_TYPES.Number,
            resolveLabel: (t) => t("keyManagement:native.editor.expiryDays"),
            resolveHelp: (t) => t("keyManagement:dialog.expirationPlaceholder"),
            issueLabelResolvers: issues,
          },
      ...(mode === editorModes.Edit ? [enabled(ids.Enabled)] : []),
      ips(ids.IpWhitelist),
    ],
  }
}
