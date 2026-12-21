import type { ComponentType, ReactNode } from "react"

import { Heading2 } from "~/components/ui"
import { actionGroupClassName } from "~/components/ui/ActionGroup"
import { cn } from "~/lib/utils"

const bottomSpacing = {
  default: "mb-density-6",
  compact: "mb-density-4",
  none: "",
} as const

interface PageHeaderProps {
  icon: ComponentType<{ className?: string }>
  title: ReactNode
  children?: ReactNode
  titleActions?: ReactNode
  titleActionsTestId?: string
  description?: ReactNode
  showDescriptionOnMobile?: boolean
  actions?: ReactNode
  actionsBeforeChildren?: boolean
  spacing?: keyof typeof bottomSpacing
  className?: string
  iconClassName?: string
}

export const pageHeaderActionsClassName = actionGroupClassName(
  "wrap",
  "min-w-0 justify-start gap-1.5 sm:gap-2 [@container(min-width:42rem)]:justify-end",
)

/**
 * Shared section header for pages with icon, title, description, and action slots.
 * @param props Component props bundle.
 * @param props.icon Icon component rendered next to the title.
 * @param props.title Header title node.
 * @param props.children Responsive controls between the title and actions.
 * @param props.titleActions Optional compact action elements rendered next to the title.
 * @param props.titleActionsTestId Optional test id for the title action container.
 * @param props.description Optional helper text shown below the title.
 * @param props.showDescriptionOnMobile Keep controls and status messages visible on small screens.
 * @param props.actions Optional action elements rendered on the right.
 * @param props.actionsBeforeChildren Keep actions next to the title before full-width controls in tab order.
 * @param props.spacing Bottom spacing, or none when the parent sets the gap.
 * @param props.className Extra class names for the container.
 * @param props.iconClassName Extra class names passed to the icon.
 */
export function PageHeader({
  icon: Icon,
  title,
  children,
  titleActions,
  titleActionsTestId,
  description,
  showDescriptionOnMobile = false,
  actions,
  actionsBeforeChildren = false,
  spacing = "default",
  className,
  iconClassName,
}: PageHeaderProps) {
  const actionGroup = actions && (
    <div className={cn(pageHeaderActionsClassName, children && "ms-auto")}>
      {actions}
    </div>
  )

  return (
    <header
      data-page-motion-item
      className={cn(
        "[container-type:inline-size] flex flex-wrap items-center justify-between gap-2 [overflow-wrap:anywhere]",
        description && "sm:items-start",
        bottomSpacing[spacing],
        className,
      )}
    >
      <div
        className={cn(
          "flex min-w-0 items-center gap-3",
          !children && "[@container(min-width:42rem)]:flex-[1_1_30rem]",
        )}
      >
        <Icon
          aria-hidden
          className={cn(
            "hidden size-10 shrink-0 rounded-lg bg-primary-soft p-2 text-link sm:block",
            description && "mt-1 self-start",
            iconClassName,
          )}
        />
        <div className="min-w-0">
          <div
            className="max-sm:text-balance sm:flex sm:items-center"
            data-testid={titleActionsTestId}
          >
            <Heading2 className="min-w-0 text-[length:calc(1.375rem+var(--text-size-increment))] leading-(--font-size-xl--line-height) max-sm:inline max-sm:align-middle max-sm:font-bold max-sm:tracking-tight">
              {title}
            </Heading2>
            {titleActions && (
              <div className="ms-2 inline-flex shrink-0 items-center gap-2 align-middle">
                {titleActions}
              </div>
            )}
          </div>
          {description && (
            <p
              className={cn(
                "text-[length:calc(0.8125rem+var(--text-size-increment))] text-pretty text-muted-foreground",
                !showDescriptionOnMobile && "sr-only sm:not-sr-only",
              )}
            >
              {description}
            </p>
          )}
        </div>
      </div>
      {actionsBeforeChildren && actionGroup}
      {children}
      {!actionsBeforeChildren && actionGroup}
    </header>
  )
}
