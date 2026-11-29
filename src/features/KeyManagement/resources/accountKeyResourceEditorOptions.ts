import type { TFunction } from "i18next"

import type { AccountKeyResourceEditorPresentation } from "~/features/KeyManagement/presentation/accountKeyResourceEditorPresentation"
import type { AccountKeyResourceEditorDialogState } from "~/features/KeyManagement/resources/AccountKeyResourceEditorDialog"
import { feedbackDescription } from "~/features/KeyManagement/resources/accountKeyResourceEditorFeedback"
import {
  RESOURCE_OPTION_LOAD_STATUSES,
  type ResourceEditorControlledOptionState,
} from "~/features/ResourceEditor/options/useLoadedResourceOptions"
import {
  RESOURCE_FIELD_OPTION_LOAD_TRIGGERS,
  type EditableResourceProjection,
} from "~/services/apiAdapters/contracts/resourceNative"

type DynamicOptionField = Extract<
  AccountKeyResourceEditorDialogState["fields"][number],
  { options: unknown }
>

/** Project controller-owned options and submission readiness without owning React state. */
export function resolveAccountKeyEditorOptionState({
  editor,
  presentation,
  dynamicOptionFields,
  values,
  initialValues,
  canLoadOptions,
  t,
}: {
  editor: AccountKeyResourceEditorDialogState
  presentation: AccountKeyResourceEditorPresentation
  dynamicOptionFields: readonly DynamicOptionField[]
  values: EditableResourceProjection
  initialValues: EditableResourceProjection
  canLoadOptions: boolean
  t: TFunction
}) {
  const controlledOptionStates:
    Readonly<Record<string, ResourceEditorControlledOptionState>> | undefined =
    canLoadOptions
      ? Object.fromEntries(
          dynamicOptionFields.map(
            (descriptor): [string, ResourceEditorControlledOptionState] => {
              const options = editor.optionsByField?.[descriptor.fieldId]
              const failure = editor.optionFailuresByField?.[descriptor.fieldId]
              const isLoading = editor.loadingFieldIds?.includes(
                descriptor.fieldId,
              )
              const isManual =
                descriptor.optionLoader?.trigger ===
                RESOURCE_FIELD_OPTION_LOAD_TRIGGERS.Manual
              const feedback = presentation.getOptionFeedback?.(
                descriptor,
                options,
                failure,
                t,
              )
              const ignoreFailure = feedback?.ignoreFailure === true
              return [
                descriptor.fieldId,
                {
                  status: isLoading
                    ? RESOURCE_OPTION_LOAD_STATUSES.Loading
                    : failure
                      ? ignoreFailure
                        ? RESOURCE_OPTION_LOAD_STATUSES.Ready
                        : RESOURCE_OPTION_LOAD_STATUSES.Error
                      : options || isManual
                        ? RESOURCE_OPTION_LOAD_STATUSES.Ready
                        : RESOURCE_OPTION_LOAD_STATUSES.Loading,
                  options: options ?? [],
                  ...(failure && !ignoreFailure
                    ? { errorMessage: feedbackDescription(failure, t) }
                    : {}),
                  ...(feedback?.emptyMessage
                    ? { emptyMessage: feedback.emptyMessage }
                    : {}),
                },
              ]
            },
          ),
        )
      : undefined
  const hasUnresolvedDependentOptions = dynamicOptionFields.some(
    (descriptor) => {
      const state = controlledOptionStates?.[descriptor.fieldId]
      if (!state || state.status === RESOURCE_OPTION_LOAD_STATUSES.Ready)
        return false
      const value = values[descriptor.fieldId]
      const hasSelectedValue = Array.isArray(value)
        ? value.length > 0
        : value !== null && value !== undefined && value !== ""
      if (presentation.requireFreshOptions)
        return descriptor.required || hasSelectedValue
      const isUnchanged =
        JSON.stringify(value) ===
        JSON.stringify(initialValues[descriptor.fieldId])
      return (
        (descriptor.required && !hasSelectedValue) ||
        (hasSelectedValue && !isUnchanged)
      )
    },
  )
  return { controlledOptionStates, hasUnresolvedDependentOptions }
}
