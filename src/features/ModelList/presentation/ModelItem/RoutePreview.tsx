import { startTransition, type ReactNode } from "react"

import {
  HoverPopover,
  type HoverPopoverProps,
} from "~/components/ui/HoverPopover"

const PREVIEW_DELAY_MS = 150

/** Keep the same focus and hover behavior for rate icons, the legend and price deltas. */
export function RoutePreview({
  label,
  align,
  className,
  contentClassName,
  trigger,
  children,
}: {
  label: string
  align: HoverPopoverProps["align"]
  className: string
  contentClassName: string
  trigger: ReactNode
  children: ReactNode
}) {
  return (
    <HoverPopover
      openDelayMs={PREVIEW_DELAY_MS}
      align={align}
      contentAriaLabel={label}
      contentClassName={contentClassName}
      renderTrigger={(props) => (
        <button
          {...props}
          type="button"
          // Let focusin bubble past the Radix anchor before mounting the popover.
          onFocus={() => startTransition(props.onFocus)}
          aria-label={label}
          className={className}
        >
          {trigger}
        </button>
      )}
    >
      {children}
    </HoverPopover>
  )
}
