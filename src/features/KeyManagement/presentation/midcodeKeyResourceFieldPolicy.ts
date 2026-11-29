import {
  ACCOUNT_KEY_RESOURCE_EDITOR_MODES as editorModes,
  type AccountKeyResourceEditorMode,
} from "~/features/KeyManagement/constants"
import { ACCOUNT_KEY_AUTOMATIC_NAME_KINDS } from "~/features/KeyManagement/presentation/accountKeyResourceEditorPresentation"
import { RESOURCE_MULTI_SELECT_LAYOUTS } from "~/features/ResourceEditor/model/resourceFieldPolicy"
import { MIDCODE_KEY_EDITOR_FIELDS as midcodeFields } from "~/services/apiAdapters/midcode/keyResourceFields"
import { MIDCODE_OFFICIAL_PRICE_STATUSES } from "~/services/apiService/midcode/constants"

import type { AccountKeyResourceFieldConfiguration } from "./accountKeyResourceEditorPresentation"
import { group, name } from "./nativeKeyResourceFieldPrimitives"

/** MidCode routes in selected group order; names are create-only. */
export const buildMidcodeFields = (
  mode: AccountKeyResourceEditorMode,
): AccountKeyResourceFieldConfiguration => ({
  requireFreshOptions: true,
  automaticName: { kind: ACCOUNT_KEY_AUTOMATIC_NAME_KINDS.Fixed },
  fields: [
    ...(mode === editorModes.Create ? [name] : []),
    {
      ...group(midcodeFields.Groups, true),
      ordered: true,
      multiSelectLayout: RESOURCE_MULTI_SELECT_LAYOUTS.GroupedOrdered,
      resolveOptionPresentation: (t, option) => {
        const ratio = option.facts?.officialPriceRatio
        const status = option.facts?.officialPriceStatus
        const count = option.facts?.modelCount
        return {
          ...option,
          category: option.category && {
            ...option.category,
            label:
              option.category.label ||
              t("keyManagement:native.editor.midcode.unassignedProvider"),
          },
          badgeLabel:
            status === MIDCODE_OFFICIAL_PRICE_STATUSES.Available &&
            typeof ratio === "number"
              ? t("keyManagement:native.editor.midcode.officialPriceRatio", {
                  percent: (ratio * 100).toLocaleString(undefined, {
                    maximumFractionDigits: 2,
                  }),
                })
              : status === MIDCODE_OFFICIAL_PRICE_STATUSES.Inconsistent
                ? t("keyManagement:native.editor.midcode.inconsistentDiscount")
                : t("keyManagement:native.editor.midcode.noOfficialPrice"),
          secondaryLabel: [
            option.facts?.code,
            typeof count === "number"
              ? t("keyManagement:native.editor.midcode.modelCount", { count })
              : undefined,
          ]
            .filter(Boolean)
            .join(" · "),
          disabledReason: option.disabled
            ? t("keyManagement:native.editor.midcode.unavailableGroup")
            : option.selectionDisabled
              ? t("keyManagement:native.editor.midcode.inactiveGroup")
              : undefined,
        }
      },
      resolveHelp: (t) =>
        t("keyManagement:native.editor.midcode.groupOrderHelp"),
    },
  ],
})
