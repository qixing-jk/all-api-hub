import type { TFunction } from "i18next"

import {
  ACCOUNT_KEY_RESOURCE_EDITOR_MODES as editorModes,
  type AccountKeyResourceEditorMode,
} from "~/features/KeyManagement/constants"
import { ACCOUNT_KEY_AUTOMATIC_NAME_KINDS } from "~/features/KeyManagement/presentation/accountKeyResourceEditorPresentation"
import { RESOURCE_FIELD_TYPES } from "~/services/apiAdapters/contracts/resourceNative"
import {
  TRUSTED_ROUTER_KEY_FIELDS as fields,
  TRUSTED_ROUTER_KEY_LIMIT_FIELDS,
} from "~/services/apiAdapters/trustedrouter/keys/keyResourceFields"

import type { AccountKeyResourceFieldConfiguration } from "./accountKeyResourceEditorPresentation"
import { expiryField, issues, name } from "./nativeKeyResourceFieldPrimitives"

/** The editor and the key card name each limit the same way. */
export const trustedRouterKeyLimitLabels = {
  [fields.Limit]: (t: TFunction) =>
    t("keyManagement:native.editor.totalQuotaUsd"),
  [fields.LimitDaily]: (t: TFunction) =>
    t("keyManagement:native.editor.budgetDay"),
  [fields.LimitWeekly]: (t: TFunction) =>
    t("keyManagement:native.editor.budgetWeek"),
  [fields.LimitMonthly]: (t: TFunction) =>
    t("keyManagement:native.editor.budgetMonth"),
}

export const buildTrustedRouterFields = (
  mode: AccountKeyResourceEditorMode,
): AccountKeyResourceFieldConfiguration => ({
  automaticName: { kind: ACCOUNT_KEY_AUTOMATIC_NAME_KINDS.Fixed },
  fields: [
    name,
    ...TRUSTED_ROUTER_KEY_LIMIT_FIELDS.map((fieldId, index) => ({
      fieldId,
      section: "spending" as const,
      order: (index + 1) * 10,
      renderer: RESOURCE_FIELD_TYPES.Number,
      resolveLabel: trustedRouterKeyLimitLabels[fieldId],
      ...(index === 0
        ? {
            resolveHelp: (t: TFunction) =>
              t("keyManagement:native.editor.trustedRouterLimitHelp"),
          }
        : {}),
      issueLabelResolvers: issues,
    })),
    // Expiry is fixed when the key is created.
    ...(mode === editorModes.Create ? [expiryField(fields.ExpiresAt)] : []),
  ],
})
