import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type FocusEvent,
  type ReactNode,
} from "react"

import { Popover, PopoverAnchor, PopoverContent } from "~/components/ui/popover"

export interface HoverPopoverTriggerProps {
  "aria-expanded": boolean
  "aria-controls"?: string
  "aria-describedby"?: string
  "aria-haspopup": "dialog"
  onPointerEnter: () => void
  onPointerLeave: () => void
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void
  onFocus: () => void
  onBlur: (event: FocusEvent<HTMLElement>) => void
  onClick: () => void
}

export interface HoverPopoverProps {
  renderTrigger: (props: HoverPopoverTriggerProps) => ReactNode
  children: ReactNode
  side?: ComponentProps<typeof PopoverContent>["side"]
  align?: ComponentProps<typeof PopoverContent>["align"]
  sideOffset?: ComponentProps<typeof PopoverContent>["sideOffset"]
  contentClassName?: string
  contentAriaLabel?: string
  contentAriaLabelledBy?: string
  /** Optional delay before opening on pointer hover; useful in dense lists. */
  openDelayMs?: number
  /** Delay before closing after pointer/focus leaves so users can move into content. */
  closeDelayMs?: number
}

/**
 * Shared popover that supports hover preview, keyboard focus, click-to-pin,
 * outside-click, and Escape dismissal.
 */
export function HoverPopover({
  renderTrigger,
  children,
  side = "top",
  align = "start",
  sideOffset,
  contentClassName,
  contentAriaLabel,
  contentAriaLabelledBy,
  openDelayMs = 0,
  closeDelayMs = 120,
}: HoverPopoverProps) {
  const contentId = useId()
  const [open, setOpen] = useState(false)
  const pinnedRef = useRef(false)
  const pointerInsideRef = useRef(false)
  const triggerFocusedRef = useRef(false)
  const contentFocusedRef = useRef(false)
  const triggerElRef = useRef<HTMLElement | null>(null)
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearOpenTimer = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
  }, [])

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const scheduleClose = useCallback(() => {
    clearOpenTimer()
    clearCloseTimer()
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      if (
        !pointerInsideRef.current &&
        !triggerFocusedRef.current &&
        !contentFocusedRef.current &&
        !pinnedRef.current
      ) {
        setOpen(false)
      }
    }, closeDelayMs)
  }, [clearCloseTimer, clearOpenTimer, closeDelayMs])

  const openImmediately = useCallback(() => {
    clearOpenTimer()
    clearCloseTimer()
    setOpen(true)
  }, [clearCloseTimer, clearOpenTimer])

  const handleTriggerPointerEnter = useCallback(() => {
    pointerInsideRef.current = true
    clearCloseTimer()
    if (open || openDelayMs <= 0) {
      openImmediately()
      return
    }
    clearOpenTimer()
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null
      if (pointerInsideRef.current) {
        setOpen(true)
      }
    }, openDelayMs)
  }, [clearCloseTimer, clearOpenTimer, open, openDelayMs, openImmediately])

  const handleContentPointerEnter = useCallback(() => {
    pointerInsideRef.current = true
    openImmediately()
  }, [openImmediately])

  const releasePointer = useCallback(() => {
    pointerInsideRef.current = false
    clearOpenTimer()
    if (!pinnedRef.current) {
      scheduleClose()
    }
  }, [clearOpenTimer, scheduleClose])

  useEffect(() => {
    return () => {
      clearOpenTimer()
      clearCloseTimer()
    }
  }, [clearCloseTimer, clearOpenTimer])

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        clearOpenTimer()
        clearCloseTimer()
        setOpen(nextOpen)
        if (!nextOpen) {
          pinnedRef.current = false
        }
      }}
    >
      <PopoverAnchor asChild>
        {renderTrigger({
          "aria-expanded": open,
          "aria-controls": open ? contentId : undefined,
          "aria-describedby": open ? contentId : undefined,
          "aria-haspopup": "dialog",
          onPointerEnter: handleTriggerPointerEnter,
          onPointerLeave: releasePointer,
          onPointerDown: (event) => {
            triggerElRef.current = event.currentTarget
          },
          onFocus: () => {
            triggerFocusedRef.current = true
            openImmediately()
          },
          onBlur: (event) => {
            triggerFocusedRef.current = false
            if (pinnedRef.current) return
            if (
              !(event.relatedTarget instanceof Node) ||
              !event.currentTarget.contains(event.relatedTarget)
            ) {
              scheduleClose()
            }
          },
          onClick: () => {
            clearOpenTimer()
            clearCloseTimer()
            pinnedRef.current = !pinnedRef.current
            setOpen(pinnedRef.current)
          },
        })}
      </PopoverAnchor>
      <PopoverContent
        id={contentId}
        aria-label={contentAriaLabel}
        aria-labelledby={contentAriaLabelledBy}
        side={side}
        align={align}
        sideOffset={sideOffset}
        className={contentClassName}
        onPointerEnter={handleContentPointerEnter}
        onPointerLeave={releasePointer}
        onFocus={() => {
          contentFocusedRef.current = true
          openImmediately()
        }}
        onBlur={(event) => {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return
          contentFocusedRef.current = false
          if (!pinnedRef.current) scheduleClose()
        }}
        onFocusOutside={(event) => {
          // Focusing the hovered anchor is outside the portal, but still
          // inside this interaction. Keep its explanation open.
          if (triggerFocusedRef.current) event.preventDefault()
        }}
        onPointerDownOutside={(event) => {
          if (
            event.target instanceof Node &&
            triggerElRef.current?.contains(event.target)
          ) {
            event.preventDefault()
          }
        }}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
