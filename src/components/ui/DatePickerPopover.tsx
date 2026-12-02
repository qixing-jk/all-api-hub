import type { ComponentProps, ReactNode } from "react"

import { Button } from "./button"
import { Calendar } from "./calendar"
import { PopoverContent } from "./popover"

/** Calendar surface for date-only and date-time controls, including content-script portals. */
export function DatePickerPopover({
  calendar,
  children,
  container,
  label,
}: {
  calendar: ComponentProps<typeof Calendar>
  children?: ReactNode
  container?: HTMLElement | null
  label: string
}) {
  return (
    <PopoverContent
      aria-label={label}
      align="start"
      collisionPadding={8}
      className="max-h-(--radix-popover-content-available-height) w-72 max-w-(--radix-popover-content-available-width) overflow-y-auto overscroll-contain p-0"
      container={container ?? undefined}
    >
      <Calendar className="w-full" {...calendar} />
      {children}
    </PopoverContent>
  )
}

/** Displays the shortcuts supplied by the current field's expiry policy. */
export function DatePickerPresets({
  actions,
}: {
  actions: readonly { label: string; onSelect: () => void }[]
}) {
  return (
    <div className="grid grid-cols-2 gap-x-1 gap-y-density-1 border-t border-border px-2 py-density-2">
      {actions.map(({ label, onSelect }) => (
        <Button
          key={label}
          type="button"
          variant="ghost"
          size="sm"
          className="last:odd:col-span-2"
          onClick={onSelect}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}
