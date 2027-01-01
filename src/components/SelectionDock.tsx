import { X } from "lucide-react"
import { useContext, type ReactNode, type Ref } from "react"

import { TooltipPortalContext } from "~/components/Tooltip"
import { IconButton, type IconButtonProps } from "~/components/ui/IconButton"
import { Z_INDEX } from "~/constants/designTokens"
import { cn } from "~/lib/utils"

export const SELECTION_DOCK_BREAKPOINTS = {
  Narrow: 380,
  Default: 440,
} as const

type SelectionDockBreakpoint =
  (typeof SELECTION_DOCK_BREAKPOINTS)[keyof typeof SELECTION_DOCK_BREAKPOINTS]

/** Each list owns its selection, eligibility and any confirmation steps. */
export function SelectionDock({
  label,
  className,
  summary,
  compactCount,
  compactBelow = SELECTION_DOCK_BREAKPOINTS.Default,
  children,
  closeLabel,
  onClose,
  closeDisabled,
  closeRef,
  testId,
  hint,
  reserveSpace = true,
}: {
  label: string
  className?: string
  summary?: ReactNode
  compactCount?: number
  compactBelow?: SelectionDockBreakpoint
  children: ReactNode
  closeLabel: string
  onClose: () => void
  closeDisabled?: boolean
  closeRef?: Ref<HTMLButtonElement>
  testId?: string
  hint?: ReactNode
  /** Pages with trailing content can reserve this space after their footer. */
  reserveSpace?: boolean
}) {
  const narrow = compactBelow === SELECTION_DOCK_BREAKPOINTS.Narrow
  // Inline hints inherit the fixed dock's stacking context and can be painted
  // under the star prompt. Keep any enclosing dialog's portal when available.
  const tooltipHost = useContext(TooltipPortalContext) ?? document.body
  // Leave room below the last row. The static horizontal position centers the
  // fixed group in its list (including a side sheet), not across the sidebar.
  return (
    <div
      className={cn(
        "flex shrink-0 justify-center",
        reserveSpace && (hint ? "h-28" : "h-20"),
      )}
    >
      <TooltipPortalContext.Provider value={tooltipHost}>
        <div
          data-slot="selection-dock"
          role="group"
          aria-label={label}
          data-testid={testId}
          className={cn(
            Z_INDEX.pageHeader,
            "fixed bottom-3 flex max-w-[calc(100vw-1rem)] items-center gap-1 rounded-full bg-popover p-1.5 text-popover-foreground shadow-xl ring-1 ring-border max-[360px]:gap-0.5 max-[360px]:px-1",
            className,
          )}
        >
          {hint && (
            <p
              data-slot="selection-dock-hint"
              role="status"
              className="absolute bottom-full left-1/2 mb-1 w-max max-w-[min(92vw,460px)] -translate-x-1/2 rounded-2xl border border-warning-border bg-warning-soft px-3 py-1 text-center text-xs text-warning-soft-foreground shadow-md"
            >
              {hint}
            </p>
          )}
          {summary ?? (
            <span
              role="status"
              title={label}
              className={cn(
                "min-w-0 truncate rounded-full bg-primary-soft px-3 text-sm leading-9 font-medium text-primary-soft-foreground tabular-nums",
                narrow && "min-[380px]:max-[440px]:px-2",
              )}
            >
              {compactCount == null ? (
                label
              ) : (
                <>
                  <span
                    className={
                      narrow
                        ? "max-[380px]:sr-only min-[380px]:max-[440px]:text-xs"
                        : "max-[440px]:sr-only"
                    }
                  >
                    {label}
                  </span>
                  <span
                    aria-hidden="true"
                    className={
                      narrow ? "min-[380px]:hidden" : "min-[440px]:hidden"
                    }
                  >
                    {compactCount}
                  </span>
                </>
              )}
            </span>
          )}
          {children}
          <span
            className="mx-0.5 h-5 w-px shrink-0 bg-border max-[360px]:mx-0"
            aria-hidden="true"
          />
          <SelectionDockAction
            ref={closeRef}
            aria-label={closeLabel}
            disabled={closeDisabled}
            onClick={onClose}
          >
            <X className="size-4" />
          </SelectionDockAction>
        </div>
      </TooltipPortalContext.Provider>
    </div>
  )
}

/** Use a consistent hit area and expose the action label on hover and focus. */
export function SelectionDockAction({
  className,
  ...props
}: IconButtonProps & { ref?: Ref<HTMLButtonElement> }) {
  return (
    <IconButton
      type="button"
      size="none"
      variant="ghost"
      className={cn("size-9 shrink-0 rounded-full", className)}
      {...props}
    />
  )
}
