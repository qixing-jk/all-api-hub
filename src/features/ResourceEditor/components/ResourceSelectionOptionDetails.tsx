import type { TFunction } from "i18next"

import { Badge, Button } from "~/components/ui"
import type { ResourceFieldOption } from "~/services/apiAdapters/contracts/resourceNative"

const INLINE_DESCRIPTION_MAX_LENGTH = 100

/** Render choice information independently of membership, preserving the parent's disclosure state. */
export function ResourceSelectionOptionDetails({
  t,
  option,
  inputId,
  expanded,
  onToggleDescription,
}: {
  t: TFunction
  option: ResourceFieldOption
  inputId: string
  expanded: boolean
  onToggleDescription: () => void
}) {
  const expandable = Boolean(
    option.description &&
    (option.description.length > INLINE_DESCRIPTION_MAX_LENGTH ||
      option.description.includes("\n")),
  )
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={inputId} className="block cursor-pointer">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium break-words">
            {option.displayLabel ?? option.value}
          </span>
          {option.badgeLabel && (
            <Badge variant="secondary" size="sm">
              {option.badgeLabel}
            </Badge>
          )}
        </span>
        {option.secondaryLabel && (
          <span className="mt-1 block text-xs text-muted-foreground">
            {option.secondaryLabel}
          </span>
        )}
      </label>
      {option.disabledReason && (
        <p className="mt-1 text-xs text-muted-foreground">
          {option.disabledReason}
        </p>
      )}
      {expandable && (
        <Button
          type="button"
          variant="link"
          size="xs"
          className="px-0"
          aria-expanded={expanded}
          aria-controls={`${inputId}-description`}
          onClick={onToggleDescription}
        >
          {expanded
            ? t("ui:resourceSelection.hideDescription")
            : t("ui:resourceSelection.showDescription")}
        </Button>
      )}
      {option.description && (!expandable || expanded) && (
        <p
          id={`${inputId}-description`}
          className="mt-1 text-xs break-words whitespace-pre-line text-muted-foreground"
        >
          {option.description}
        </p>
      )}
    </div>
  )
}
