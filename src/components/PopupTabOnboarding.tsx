import { Plus } from "lucide-react"
import type React from "react"
import type { ComponentType, ReactNode } from "react"

import { Button } from "~/components/ui"
import { cn } from "~/lib/utils"

export interface PopupTabOnboardingAction {
  label: string
  onClick: () => void
  leftIcon?: ReactNode
  analyticsAction?: React.ComponentProps<typeof Button>["analyticsAction"]
  testId?: string
}

export interface PopupTabOnboardingProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "title"
> {
  icon: ComponentType<{
    className?: string
    "aria-hidden"?: boolean | "true" | "false"
  }>
  title: ReactNode
  titleId?: string
  description: ReactNode
  action?: PopupTabOnboardingAction
  extra?: ReactNode
  sponsors?: ReactNode
  padded?: boolean
  /** De-emphasize the badge at the same breakpoint that PageHeader shows its icon. */
  hasPageHeader?: boolean
}

/**
 * First-use guidance shared by management pages, popup tabs and the side panel.
 */
export function PopupTabOnboarding({
  icon: Icon,
  title,
  titleId,
  description,
  action,
  extra,
  sponsors,
  padded = true,
  hasPageHeader = false,
  className,
  ...props
}: PopupTabOnboardingProps) {
  return (
    <div
      className={cn(
        "space-y-density-3",
        padded && "px-3 py-density-3 sm:px-4 sm:py-density-4",
        className,
      )}
      {...props}
    >
      <div className="flex flex-col gap-y-density-3">
        <div className="flex flex-col gap-y-density-1-5">
          <div className="flex items-center gap-x-2">
            <div
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-soft-foreground",
                hasPageHeader &&
                  "sm:w-auto sm:bg-transparent sm:text-muted-foreground",
              )}
            >
              <Icon aria-hidden="true" className="size-3.5" />
            </div>
            <h2
              id={titleId}
              className="text-sm leading-snug font-semibold text-foreground sm:text-base"
            >
              {title}
            </h2>
          </div>
          <p className="text-xs leading-5 text-muted-foreground sm:text-sm dark:text-secondary-foreground">
            {description}
          </p>
        </div>
        {(action || extra) && (
          <div className="flex flex-col gap-y-density-2">
            {action && (
              <Button
                className="self-start"
                onClick={action.onClick}
                leftIcon={
                  action.leftIcon ?? (
                    <Plus aria-hidden="true" className="size-4" />
                  )
                }
                size="sm"
                analyticsAction={action.analyticsAction}
                data-testid={action.testId}
              >
                {action.label}
              </Button>
            )}
            {extra}
          </div>
        )}
      </div>
      {sponsors}
    </div>
  )
}
