import type { LucideIcon } from "lucide-react"
import type { Ref } from "react"

import Tooltip from "~/components/Tooltip"
import { HoverPopover } from "~/components/ui/HoverPopover"
import { cn } from "~/lib/utils"

type ChartChoice<Value> = {
  value: Value
  label: string
  icon: LucideIcon
  disabledReason?: string
  disabledRef?: Ref<HTMLButtonElement>
}

/** Keep an unavailable chart focusable so its explanation is reachable by touch and keyboard. */
export function BalanceHistoryChartSwitch<Value extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: Value
  onChange: (value: Value) => void
  options: [ChartChoice<Value>, ChartChoice<Value>]
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex shrink-0 rounded-lg border border-border bg-background"
    >
      {options.map(
        (
          { icon: Icon, value: choice, label, disabledReason, disabledRef },
          index,
        ) => {
          const selected = value === choice
          const className = cn(
            "relative flex h-7 w-8 items-center justify-center focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            index === 0
              ? "rounded-s-[inherit]"
              : "box-content rounded-e-[inherit] border-s border-border",
            disabledReason
              ? "cursor-not-allowed text-disabled-foreground bg-[repeating-linear-gradient(45deg,transparent_0_4px,var(--border-subtle)_4px_5px)]"
              : selected
                ? "bg-primary-soft text-primary-soft-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )
          return disabledReason ? (
            <HoverPopover
              key={choice}
              side="bottom"
              align="end"
              contentClassName="w-60 max-w-(--radix-popover-content-available-width) p-3 text-sm"
              contentAriaLabel={label}
              renderTrigger={(props) => (
                <button
                  {...props}
                  ref={disabledRef}
                  type="button"
                  aria-label={label}
                  aria-disabled="true"
                  aria-pressed={false}
                  className={className}
                >
                  <Icon aria-hidden className="size-4" />
                  <span
                    aria-hidden
                    className="absolute h-0.5 w-5 -rotate-45 rounded-full bg-muted-foreground ring-1 ring-background"
                  />
                </button>
              )}
            >
              {disabledReason}
            </HoverPopover>
          ) : (
            <Tooltip
              key={choice}
              content={label}
              anchorAsChild
              includeAccessibleDescription={false}
            >
              <button
                type="button"
                aria-label={label}
                aria-pressed={selected}
                className={className}
                onClick={() => onChange(choice)}
              >
                <Icon aria-hidden className="size-4" />
              </button>
            </Tooltip>
          )
        },
      )}
    </div>
  )
}
