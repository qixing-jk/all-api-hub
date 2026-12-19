import type { LucideIcon } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { SheetContent, SheetFooter, SheetHeader } from "~/components/ui/sheet"
import { cn } from "~/lib/utils"

/** Keep the title, scrollable content and actions on the same horizontal insets. */
export function BridgeDialog({
  icon: Icon,
  title,
  description,
  headerAction,
  footer,
  children,
  className,
  bodyClassName,
  footerClassName,
  sheet = false,
  ...props
}: ComponentProps<typeof DialogContent> & {
  icon: LucideIcon
  title: string
  description: ReactNode
  headerAction?: ReactNode
  footer: ReactNode
  bodyClassName?: string
  footerClassName?: string
  sheet?: boolean
}) {
  const Header = sheet ? SheetHeader : DialogHeader
  const Footer = sheet ? SheetFooter : DialogFooter
  const content = (
    <>
      <Header className="gap-1 border-b px-4 py-3.5 text-left group-data-[close-button]/sheet:pr-4 sm:px-6 sm:py-4 sm:group-data-[close-button]/sheet:pr-6">
        <div className="flex items-start gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground sm:size-9">
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start justify-between gap-2 pr-9">
              <DialogTitle className="leading-tight">{title}</DialogTitle>
              {headerAction}
            </div>
            <DialogDescription>{description}</DialogDescription>
          </div>
        </div>
      </Header>
      <div
        className={cn(
          "min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5",
          bodyClassName,
        )}
      >
        {children}
      </div>
      <Footer
        className={cn(
          "border-t px-4 py-3 sm:px-6 sm:py-4",
          !sheet && "sm:items-center",
          footerClassName,
        )}
      >
        {footer}
      </Footer>
    </>
  )
  const layout = cn(
    "grid max-h-[94dvh] grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 text-sm wrap-anywhere [&>button:last-child]:absolute [&>button:last-child]:top-3.5 [&>button:last-child]:right-3 [&>button:last-child]:inline-flex [&>button:last-child]:size-8 [&>button:last-child]:items-center [&>button:last-child]:justify-center sm:[&>button:last-child]:top-4 sm:[&>button:last-child]:right-5",
    className,
  )
  return sheet ? (
    <SheetContent side="bottom" className={layout} {...props}>
      {content}
    </SheetContent>
  ) : (
    <DialogContent className={cn("sm:max-w-xl", layout)} {...props}>
      {content}
    </DialogContent>
  )
}

/** The header close button remains available when the narrow footer omits Cancel. */
export function BridgeCancel({
  disabled = false,
  close = false,
}: {
  disabled?: boolean
  close?: boolean
}) {
  const { t } = useTranslation("common")
  return (
    <DialogClose asChild>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        className="hidden sm:inline-flex"
      >
        {close ? t("actions.close") : t("actions.cancel")}
      </Button>
    </DialogClose>
  )
}
