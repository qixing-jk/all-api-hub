import type { TFunction } from "i18next"

import {
  ACCOUNT_KEY_EDITOR_NOTICE_PLACEMENTS as placements,
  ACCOUNT_KEY_EDITOR_NOTICE_VARIANTS as variants,
} from "~/features/KeyManagement/constants"
import type {
  AccountKeyResourceEditorDialogProps,
  AccountKeyResourceEditorDialogState,
} from "~/features/KeyManagement/resources/AccountKeyResourceEditorDialog"
import {
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failureCodes,
  MODEL_RESTRICTION_RECOVERY as recovery,
} from "~/services/apiAdapters/contracts/accountKeyResource"

/** Describe the same personal choices and draft that gate quick creation. */
export function modelGroupNotice(
  t: TFunction,
  modelId: string,
  { values, checkModelGroup, feedback }: AccountKeyResourceEditorDialogState,
): AccountKeyResourceEditorDialogProps["notice"] {
  const check = checkModelGroup?.(values)
  if (!check) return
  const { matching, matches, modelRestriction, needsSelection } = check
  if (needsSelection && feedback?.code === failureCodes.InheritedGroupChanged)
    return
  if (!matching.length)
    return {
      variant: variants.Warning,
      description: t("modelList:keyDialog.groupUnavailable", { modelId }),
    }
  if (!matches)
    return {
      variant: variants.Warning,
      description: t(
        needsSelection
          ? "modelList:keyDialog.groupChoose"
          : "modelList:keyDialog.groupMismatch",
        {
          modelId,
          groups: matching
            .map(({ displayLabel, value }) =>
              displayLabel && displayLabel !== value
                ? `${displayLabel} (${value})`
                : value,
            )
            .join(", "),
        },
      ),
    }
  return modelRestriction &&
    !modelRestriction.allowedModels.includes(modelId.trim())
    ? {
        variant: variants.Warning,
        placement: placements.Footer,
        description:
          modelRestriction.recovery === recovery.Disable
            ? t("modelList:keyDialog.modelLimitsExcluded", { modelId })
            : t("modelList:keyDialog.modelExcluded", { modelId }),
      }
    : {
        variant: variants.Default,
        description: t("modelList:keyDialog.groupMatch", { modelId }),
      }
}
