import { cva, type VariantProps } from "class-variance-authority"
import React from "react"

import { Heading5 } from "~/components/ui/Typography"
import { cn } from "~/lib/utils"

import { feedbackToneStyles } from "./feedbackTone"

const alertVariants = cva(
  "relative w-full rounded-lg border px-4 py-density-4",
  {
    variants: {
      variant: {
        default: "bg-card text-foreground border-border",
        // Emphasized guidance uses the theme; info is reserved for information states.
        primary:
          "bg-primary-soft text-primary-soft-foreground border-primary-soft-border",
        destructive:
          "bg-destructive-soft text-destructive-soft-foreground border-destructive-border",
        success:
          "bg-success-soft text-success-soft-foreground border-success-border",
        warning:
          "bg-warning-soft text-warning-soft-foreground border-warning-border",
        info: "bg-info-soft text-info-soft-foreground border-info-border",
      },
      compact: {
        false: "",
        true: "grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-density-3 px-3 py-density-3",
      },
    },
    defaultVariants: {
      variant: "default",
      compact: false,
    },
  },
)

export interface AlertProps
  extends
    React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  title?: string
  description?: string
  action?: React.ReactNode
  showIcon?: boolean
}

const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  (
    {
      className,
      variant,
      compact,
      title,
      description,
      showIcon = true,
      action,
      children,
      ...props
    },
    ref,
  ) => {
    const getIcon = () => {
      if (!showIcon) return null

      const iconClassName = cn(
        "h-4 w-4 shrink-0",
        compact && !action && "mt-0.5",
      )

      const Icon =
        feedbackToneStyles[
          variant === "primary" ? "default" : (variant ?? "neutral")
        ].Icon
      return <Icon className={iconClassName} />
    }

    const icon = getIcon()
    const content = (
      <>
        {icon && action ? (
          <span
            aria-hidden="true"
            className={cn(
              "flex h-[1lh] items-center",
              title ? "text-base leading-none" : "text-sm leading-normal",
            )}
          >
            {icon}
          </span>
        ) : (
          icon
        )}
        <div
          data-slot="alert-content"
          className="ml-0 min-w-0 space-y-density-1-5"
        >
          {title && (
            <Heading5 className="leading-none tracking-tight">{title}</Heading5>
          )}
          {description && (
            <div className="text-sm [&_p]:leading-relaxed">{description}</div>
          )}
          {children}
        </div>
      </>
    )

    return (
      <div
        ref={ref}
        role="alert"
        data-slot="alert"
        className={cn(
          alertVariants({ variant, compact }),
          action
            ? "grid grid-cols-1 items-center gap-x-3 gap-y-density-3 md:grid-cols-[minmax(0,1fr)_auto]"
            : showIcon
              ? "grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3"
              : "block",
          className,
        )}
        {...props}
      >
        {action ? (
          <div
            className={cn(
              "min-w-0",
              showIcon &&
                "grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3",
            )}
          >
            {content}
          </div>
        ) : (
          content
        )}
        {action && (
          <div
            className={cn(
              "min-w-0 md:col-start-2 md:row-start-1",
              showIcon && "ms-7 md:ms-0",
            )}
          >
            {action}
          </div>
        )}
      </div>
    )
  },
)
Alert.displayName = "Alert"

const AlertTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h5
    data-slot="alert-title"
    ref={ref}
    className={cn(
      "mb-density-1 leading-none font-medium tracking-tight",
      className,
    )}
    {...props}
  />
))
AlertTitle.displayName = "AlertTitle"

const AlertDescription = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-slot="alert-description"
    className={cn("text-sm [&_p]:leading-relaxed", className)}
    {...props}
  />
))
AlertDescription.displayName = "AlertDescription"

/** Groups alert actions while allowing localized labels to wrap. */
function AlertAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-action"
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-density-2",
        className,
      )}
      {...props}
    />
  )
}

export { AlertAction, Alert, AlertTitle, AlertDescription }
