import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import Tooltip from "~/components/Tooltip"
import { useCurrentTime } from "~/hooks/useCurrentTime"
import { cn } from "~/lib/utils"
import {
  getTimeDisplay,
  TIME_DISPLAY_MODES,
  type TimeDisplayMode,
  type TimeInput,
} from "~/utils/core/timeDisplay"

export const DATE_TIME_DISCLOSURES = {
  Tooltip: "tooltip",
  Inline: "inline",
} as const

interface DateTimeProps {
  value: TimeInput
  /** Auto switches at seven days; relative is for freshness; absolute for deadlines. */
  mode?: TimeDisplayMode
  fallback?: string
  className?: string
  /** Optional context for the exact timestamp shown on hover, focus or tap. */
  label?: string
  /** Domain-specific formatting for the disclosed local date and time. */
  absoluteText?: string
  /** Set false in live regions to describe the timestamp only on disclosure. */
  includeAccessibleDescription?: boolean
  /** Existing tooltips expose exact details inline, without a nested control. */
  disclosure?: (typeof DATE_TIME_DISCLOSURES)[keyof typeof DATE_TIME_DISCLOSURES]
  children?: (text: string) => ReactNode
}

/** A compact timestamp with accessible, touch-friendly access to its exact value. */
export function DateTime({
  value,
  mode = TIME_DISPLAY_MODES.Auto,
  fallback = "—",
  className,
  label,
  absoluteText,
  includeAccessibleDescription = true,
  disclosure = DATE_TIME_DISCLOSURES.Tooltip,
  children,
}: DateTimeProps) {
  const { i18n } = useTranslation()
  const now = useCurrentTime()
  const display = getTimeDisplay(value, { mode, now, locale: i18n.language })
  const text = display?.text ?? fallback
  const content = children ? children(text) : text
  if (!display) return <span className={className}>{content}</span>

  const absolute = absoluteText ?? display.absolute
  const exact = label ? `${label}: ${absolute}` : absolute
  if (disclosure === DATE_TIME_DISCLOSURES.Inline) {
    return (
      <time dateTime={display.dateTime} title={exact} className={className}>
        {content} ({absolute})
      </time>
    )
  }
  return (
    <Tooltip
      content={exact}
      anchorAsChild
      openOnClick
      positionStrategy="fixed"
      includeAccessibleDescription={
        includeAccessibleDescription ? true : "whenOpen"
      }
    >
      <time
        dateTime={display.dateTime}
        title={absolute}
        tabIndex={0}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
        className={cn(
          "inline-block cursor-help rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          className,
        )}
      >
        {content}
      </time>
    </Tooltip>
  )
}
