import type { ReactNode } from "react"

import { HelpHintIcon } from "~/components/icons/productIcons"
import { HoverPopover } from "~/components/ui/HoverPopover"
import { cn } from "~/lib/utils"

/**
 * A compact field-level help affordance that supports hover, focus, click,
 * outside-click, and Escape dismissal without adding permanent page noise.
 */
export function FieldHelpPopover({
  label,
  content,
  contentClassName,
}: {
  label: string
  content: ReactNode
  contentClassName?: string
}) {
  return (
    <HoverPopover
      side="top"
      align="start"
      contentAriaLabel={label}
      contentClassName={cn(
        "w-80 max-w-[calc(100vw-2rem)] text-sm leading-5",
        contentClassName,
      )}
      renderTrigger={(triggerProps) => (
        <button
          type="button"
          aria-label={label}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          {...triggerProps}
        >
          <HelpHintIcon className="size-4" aria-hidden="true" />
        </button>
      )}
    >
      {content}
    </HoverPopover>
  )
}
