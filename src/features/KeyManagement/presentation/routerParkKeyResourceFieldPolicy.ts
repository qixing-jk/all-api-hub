import {
  ACCOUNT_KEY_RESOURCE_EDITOR_MODES as editorModes,
  type AccountKeyResourceEditorMode,
} from "~/features/KeyManagement/constants"
import { ACCOUNT_KEY_AUTOMATIC_NAME_KINDS } from "~/features/KeyManagement/presentation/accountKeyResourceEditorPresentation"
import { ROUTERPARK_KEY_EDITOR_FIELDS as routerParkKeyFields } from "~/services/apiAdapters/routerpark/keyResourceFields"

import { enabled, name, quotaField } from "./nativeKeyResourceFieldPrimitives"

/** Preserve the console's USD cap and create/edit field availability. */
export const buildRouterParkFields = (mode: AccountKeyResourceEditorMode) => ({
  automaticName: { kind: ACCOUNT_KEY_AUTOMATIC_NAME_KINDS.Fixed } as const,
  // Create has no enabled descriptor; presenting it crashes the dialog.
  fields: [
    name,
    ...(mode === editorModes.Edit
      ? [
          {
            ...enabled(routerParkKeyFields.Enabled),
            section: "basic" as const,
            order: 20,
          },
        ]
      : []),
    ...quotaField(
      routerParkKeyFields.Quota,
      routerParkKeyFields.Unlimited,
      (t) => t("keyManagement:native.editor.routerpark.quotaUsd"),
      (t) => t("keyManagement:native.editor.routerpark.quotaHelp"),
      null,
    ),
  ],
})
