import type { TFunction } from "i18next"
import { Plus, X } from "lucide-react"
import { useId } from "react"

import { DateTime } from "~/components/DateTime"
import { Button, Input } from "~/components/ui"
import {
  MANAGED_RESOURCE_CHANNEL_FIELD_ROLES,
  type ManagedResourceFieldPresentation,
} from "~/features/ManagedSiteChannels/editor/managedResourceFieldPolicy"
import { ResourceFieldLabel } from "~/features/ResourceEditor/components/ResourceFieldLabel"
import { readResourceList } from "~/features/ResourceEditor/model/resourceEditorProjection"
import type {
  EditableResourceProjection,
  ResourceFieldDescriptor,
  ResourceFieldValue,
} from "~/services/apiAdapters/contracts/resourceNative"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

/** Renders reusable advanced channel controls without provider protocol knowledge. */
export function ManagedResourceAdvancedProjectionField({
  t,
  descriptor,
  presentation,
  values,
  disabled,
  errorMessage,
  onValueChange,
}: {
  t: TFunction
  descriptor: ResourceFieldDescriptor
  presentation: ManagedResourceFieldPresentation
  values: EditableResourceProjection
  disabled: boolean
  errorMessage?: string
  onValueChange: (id: string, value: ResourceFieldValue) => void
}) {
  const id = useId()
  const label = presentation.resolveLabel(t)
  const fieldId = descriptor.fieldId
  const role = presentation.channelFieldRole
  const list = readResourceList(values, fieldId)
  const suggestions = presentation.suggestionFieldId
    ? readResourceList(values, presentation.suggestionFieldId)
    : []
  const helpId = `${id}-help`
  const errorId = `${id}-error`
  const describedBy = [helpId, errorMessage ? errorId : undefined]
    .filter(Boolean)
    .join(" ")
  const help = (
    <p id={helpId} className="mt-density-1 text-xs text-muted-foreground">
      {presentation.resolveHelp?.(t)}
    </p>
  )
  const error = errorMessage ? (
    <p
      id={errorId}
      role="alert"
      className="mt-density-1 text-xs text-destructive-text"
    >
      {errorMessage}
    </p>
  ) : null
  if (
    role === MANAGED_RESOURCE_CHANNEL_FIELD_ROLES.Timestamp ||
    role === MANAGED_RESOURCE_CHANNEL_FIELD_ROLES.ModelSummary
  ) {
    const timestamp = values[fieldId]
    const text =
      role === MANAGED_RESOURCE_CHANNEL_FIELD_ROLES.Timestamp ? (
        <DateTime
          value={
            typeof timestamp === "number"
              ? new Date(timestamp * 1000)
              : undefined
          }
          mode={TIME_DISPLAY_MODES.Relative}
          fallback={t("managedSiteChannels:editor.advanced.neverChecked")}
        />
      ) : list.length ? (
        list.join(", ")
      ) : (
        t("managedSiteChannels:editor.advanced.noModels")
      )
    return (
      <div className="text-xs text-muted-foreground">
        <span className="font-medium">{label}: </span>
        <span className="break-all">{text}</span>
      </div>
    )
  }
  if (role !== MANAGED_RESOURCE_CHANNEL_FIELD_ROLES.StringMapping) return null
  const change = (index: number, value: string) => {
    const next = [...list]
    next[index] = value
    onValueChange(fieldId, next)
  }
  return (
    <div>
      <div className="mb-density-1-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-density-1">
        <ResourceFieldLabel className="mb-0">{label}</ResourceFieldLabel>
        <Button
          type="button"
          variant="dashed"
          size="sm"
          className="ml-auto"
          disabled={disabled}
          onClick={() => onValueChange(fieldId, [...list, "", ""])}
        >
          <Plus className="mr-1 size-4" aria-hidden />
          {t("managedSiteChannels:editor.advanced.mapping.add")}
        </Button>
      </div>
      {descriptor.readOnly ? (
        <p role="alert" className="text-xs text-muted-foreground">
          {t("managedSiteChannels:editor.advanced.invalidExisting")}
        </p>
      ) : null}
      <datalist id={`${id}-models`}>
        {suggestions.map((model) => (
          <option key={model} value={model} />
        ))}
      </datalist>
      <div className="space-y-density-2">
        {list.flatMap((source, index) =>
          index % 2
            ? []
            : [
                <div
                  key={index}
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2 gap-y-density-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                >
                  <div className="col-span-2 min-w-0 sm:col-span-1">
                    <ResourceFieldLabel
                      htmlFor={`${id}-source-${index}`}
                      className="text-xs"
                    >
                      {t(
                        "managedSiteChannels:editor.advanced.mapping.sourcePlaceholder",
                      )}
                    </ResourceFieldLabel>
                    <Input
                      id={`${id}-source-${index}`}
                      value={source}
                      list={`${id}-models`}
                      disabled={disabled}
                      aria-label={t(
                        "managedSiteChannels:editor.advanced.mapping.source",
                        { index: index / 2 + 1 },
                      )}
                      placeholder={t(
                        "managedSiteChannels:editor.advanced.mapping.sourcePlaceholder",
                      )}
                      onChange={(e) => change(index, e.target.value)}
                      aria-invalid={Boolean(errorMessage)}
                      aria-describedby={describedBy}
                    />
                  </div>
                  <div className="min-w-0">
                    <ResourceFieldLabel
                      htmlFor={`${id}-target-${index}`}
                      className="text-xs"
                    >
                      {t(
                        "managedSiteChannels:editor.advanced.mapping.targetPlaceholder",
                      )}
                    </ResourceFieldLabel>
                    <Input
                      id={`${id}-target-${index}`}
                      value={list[index + 1] ?? ""}
                      list={`${id}-models`}
                      disabled={disabled}
                      aria-label={t(
                        "managedSiteChannels:editor.advanced.mapping.target",
                        { index: index / 2 + 1 },
                      )}
                      placeholder={t(
                        "managedSiteChannels:editor.advanced.mapping.targetPlaceholder",
                      )}
                      onChange={(e) => change(index + 1, e.target.value)}
                      aria-invalid={Boolean(errorMessage)}
                      aria-describedby={describedBy}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled}
                    aria-label={t(
                      "managedSiteChannels:editor.advanced.mapping.remove",
                      { index: index / 2 + 1 },
                    )}
                    onClick={() =>
                      onValueChange(
                        fieldId,
                        list.filter((_, i) => i !== index && i !== index + 1),
                      )
                    }
                  >
                    <X className="size-4" aria-hidden />
                  </Button>
                </div>,
              ],
        )}
      </div>
      {help}
      {error}
    </div>
  )
}
