import { addDays, format } from "date-fns"
import type { TFunction } from "i18next"

import { DEFAULT_AUTO_PROVISION_KEY_NAME } from "~/services/accounts/keys/accountKeyNames"
import { BANANAROUTER_KEY_EDITOR_FIELDS as bananaRouterFields } from "~/services/apiAdapters/bananarouter/keyResourceFields"
import { RESOURCE_FIELD_TYPES } from "~/services/apiAdapters/contracts/resourceNative"
import { BANANAROUTER_QUOTA_MODES } from "~/services/apiService/bananarouter/constants"

import type { AccountKeyResourceFieldConfiguration } from "./accountKeyResourceEditorPresentation"
import {
  expiryField,
  group,
  groupNamePolicy,
  issues,
  name,
} from "./nativeKeyResourceFieldPrimitives"

/** Ordered routing groups and native request or CNY caps match the console editor. */
export function buildBananaRouterKeyFields(): AccountKeyResourceFieldConfiguration {
  return {
    requireFreshOptions: true,
    sections: { advanced: { defaultOpen: false } },
    automaticName: groupNamePolicy(
      bananaRouterFields.Groups,
      true,
      DEFAULT_AUTO_PROVISION_KEY_NAME,
    ),
    fields: [
      name,
      {
        ...group(bananaRouterFields.Groups, true, false, false),
        ordered: true,
        resolveHelp: (t: TFunction) =>
          t("keyManagement:native.editor.bananarouter.groupOrderHelp"),
      },
      {
        fieldId: bananaRouterFields.QuotaMode,
        section: "spending",
        order: 5,
        renderer: RESOURCE_FIELD_TYPES.Select,
        resolveLabel: (t: TFunction) =>
          t("keyManagement:native.editor.bananarouter.quotaMode"),
        resolveHelp: (t: TFunction) =>
          t("keyManagement:native.editor.bananarouter.quotaModeHelp"),
        optionLabelResolvers: {
          [BANANAROUTER_QUOTA_MODES.Count]: (t) =>
            t("keyManagement:native.editor.bananarouter.quotaModeCount"),
          [BANANAROUTER_QUOTA_MODES.Amount]: (t) =>
            t("keyManagement:native.editor.bananarouter.quotaModeAmount"),
        },
        issueLabelResolvers: issues,
      },
      {
        fieldId: bananaRouterFields.RequestLimit,
        section: "spending",
        order: 10,
        renderer: RESOURCE_FIELD_TYPES.Number,
        visibleWhen: (values) =>
          values[bananaRouterFields.QuotaMode] !==
          BANANAROUTER_QUOTA_MODES.Amount,
        resolveLabel: (t: TFunction) =>
          t("keyManagement:native.editor.bananarouter.requestLimit"),
        resolveHelp: (t: TFunction) =>
          t("keyManagement:native.editor.bananarouter.requestLimitHelp"),
        issueLabelResolvers: issues,
      },
      {
        fieldId: bananaRouterFields.AmountLimit,
        section: "spending",
        order: 11,
        renderer: RESOURCE_FIELD_TYPES.Number,
        visibleWhen: (values) =>
          values[bananaRouterFields.QuotaMode] ===
          BANANAROUTER_QUOTA_MODES.Amount,
        resolveLabel: (t: TFunction) =>
          t("keyManagement:native.editor.bananarouter.amountLimit"),
        resolveHelp: (t: TFunction) =>
          t("keyManagement:native.editor.bananarouter.amountLimitHelp"),
        issueLabelResolvers: issues,
      },
      {
        fieldId: bananaRouterFields.MaxRetries,
        section: "advanced",
        order: 0,
        renderer: RESOURCE_FIELD_TYPES.Number,
        resolveLabel: (t: TFunction) =>
          t("keyManagement:native.editor.bananarouter.maxRetries"),
        resolveHelp: (t: TFunction) =>
          t("keyManagement:native.editor.bananarouter.maxRetriesHelp"),
        issueLabelResolvers: issues,
      },
      {
        ...expiryField(bananaRouterFields.ExpiresAt),
        dateTimePresets: [
          {
            label: (t) =>
              t("keyManagement:native.editor.emrank.expirationOptions.never"),
            value: () => null,
          },
          {
            label: (t) =>
              t("keyManagement:native.editor.emrank.expirationOptions.day"),
            value: () => format(addDays(new Date(), 1), "yyyy-MM-dd'T'HH:mm"),
          },
          {
            label: (t) =>
              t("keyManagement:native.editor.bananarouter.expiryWeek"),
            value: () => format(addDays(new Date(), 7), "yyyy-MM-dd'T'HH:mm"),
          },
          {
            label: (t) =>
              t("keyManagement:native.editor.emrank.expirationOptions.month"),
            value: () => format(addDays(new Date(), 30), "yyyy-MM-dd'T'HH:mm"),
          },
        ],
      },
      {
        fieldId: bananaRouterFields.Remark,
        section: "advanced",
        order: 30,
        renderer: RESOURCE_FIELD_TYPES.Textarea,
        resolveLabel: (t: TFunction) => t("keyManagement:keyDetails.note"),
        issueLabelResolvers: issues,
      },
    ],
  }
}
