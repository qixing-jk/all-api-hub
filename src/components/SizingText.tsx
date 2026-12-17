import { cn } from "~/lib/utils"

/** Reserve space for localized text without adding a second label to the DOM or accessibility tree. */
export function SizingText({
  text,
  className,
}: {
  text: string
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("invisible before:content-[attr(data-text)]", className)}
      data-text={text}
    />
  )
}
