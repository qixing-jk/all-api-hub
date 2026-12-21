import { X } from "lucide-react"
import { useState, type ReactElement, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui/button"
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet"
import { useIsSmallScreen } from "~/hooks/useMediaQuery"
import { cn } from "~/lib/utils"

export const SCENARIO_LAYOUTS = {
  ROUTES: "routes",
  OFFERS: "offers",
} as const

/** One editor for both layouts. Keep the trigger accessible when the list scrolls. */
export function ControlDisclosure({
  label,
  trigger,
  children,
  open,
  onOpenChange,
  onOpenAutoFocus,
  scenarioLayout,
}: {
  label: string
  trigger: ReactElement
  children: ReactNode
  scenarioLayout?: (typeof SCENARIO_LAYOUTS)[keyof typeof SCENARIO_LAYOUTS]
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onOpenAutoFocus?: (event: Event) => void
}) {
  const routes = scenarioLayout === SCENARIO_LAYOUTS.ROUTES
  const mobile = useIsSmallScreen()
  const { t } = useTranslation("common")
  const [localOpen, setLocalOpen] = useState(false)
  // Do not open the first control's tooltip over the rest of the editor.
  const focusEditor = (event: Event) => {
    onOpenAutoFocus?.(event)
    if (!event.defaultPrevented && event.target instanceof HTMLElement) {
      event.preventDefault()
      event.target.focus({ preventScroll: true })
    }
  }
  const state = {
    open: open ?? localOpen,
    onOpenChange: onOpenChange ?? setLocalOpen,
  }
  if (mobile)
    return (
      <Sheet {...state}>
        <SheetTrigger asChild>{trigger}</SheetTrigger>
        <SheetContent
          side="bottom"
          className="max-h-[72dvh] gap-3 rounded-t-xl p-4"
          aria-describedby={undefined}
          onOpenAutoFocus={focusEditor}
        >
          <SheetTitle className="pr-8">{label}</SheetTitle>
          <div className="overflow-y-auto overscroll-contain p-1">
            {children}
          </div>
        </SheetContent>
      </Sheet>
    )
  return (
    <Popover {...state}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      {/* Route rows put names and prices at opposite edges. Account offers put both on the left. */}
      {scenarioLayout && (
        <PopoverAnchor
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0",
            routes && "xl:left-[10%]",
          )}
        />
      )}
      <PopoverContent
        align={routes ? "center" : "end"}
        collisionPadding={12}
        aria-label={label}
        onOpenAutoFocus={focusEditor}
        className={cn(
          "max-h-(--radix-popover-content-available-height) overflow-y-auto overscroll-contain",
          scenarioLayout
            ? "@container w-[min(40rem,48vw)]"
            : "w-[min(26rem,90vw)]",
          routes && "w-[min(25rem,42vw)]",
        )}
      >
        <div className="mb-3 flex items-center justify-between gap-2 text-sm font-semibold">
          {label}
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t("actions.close")}
            onClick={() => state.onOpenChange(false)}
          >
            <X className="size-4" />
          </Button>
        </div>
        {children}
      </PopoverContent>
    </Popover>
  )
}
