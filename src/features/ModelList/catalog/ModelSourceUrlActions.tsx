import { ChevronDown, Copy, Funnel, Globe, X } from "lucide-react"
import { useContext, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Button, IconButton } from "~/components/ui"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import {
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementItemSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { LocalModelActions } from "~/features/ModelList/presentation/ModelCardActions"
import { useProductAnalyticsActionTracking } from "~/hooks/analytics/useProductAnalyticsActionTracking"
import { useMediaQuery } from "~/hooks/useMediaQuery"
import toast from "~/lib/notify"
import { cn } from "~/lib/utils"
import { PRODUCT_ANALYTICS_ACTION_IDS } from "~/services/productAnalytics/contracts"
import { createTab } from "~/utils/browser/tabs"
import { tryParseUrl } from "~/utils/core/urlParsing"

/** Provides the site address commands for an account or saved credential. */
export function ModelSourceUrlActions({
  source,
  accountFilter,
  sourceBadge,
  showOpenLabel = false,
  segmented = false,
  iconOnlyActions = false,
}: {
  source: ModelManagementItemSource
  accountFilter?: { label: string; active: boolean; onToggle: () => void }
  sourceBadge?: { label: string; title?: string }
  showOpenLabel?: boolean
  segmented?: boolean
  iconOnlyActions?: boolean
}) {
  const { t } = useTranslation(["modelList", "common"])
  const isAccount = source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
  const url = !useContext(LocalModelActions)
    ? (isAccount ? source.account.baseUrl : source.profile.baseUrl)?.trim()
    : undefined
  const parsedUrl = tryParseUrl(url)
  const canOpen =
    parsedUrl?.protocol === "http:" || parsedUrl?.protocol === "https:"
  const copyAction = isAccount
    ? PRODUCT_ANALYTICS_ACTION_IDS.CopyAccountSiteUrl
    : PRODUCT_ANALYTICS_ACTION_IDS.CopyBaseUrl
  const openAction = isAccount
    ? PRODUCT_ANALYTICS_ACTION_IDS.OpenAccountSite
    : undefined
  const copyTracking = useProductAnalyticsActionTracking({
    actionId: copyAction,
  })
  const openTracking = useProductAnalyticsActionTracking({
    actionId: openAction,
  })
  const isCoarsePointer = useMediaQuery("(hover: none), (pointer: coarse)")
  const [isPopoverOpen, setIsPopoverOpen] = useState(false)
  const openReasonRef = useRef<"hover" | "activation" | null>(null)
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current)
    }
  }, [])

  const handleHoverEnter = () => {
    if (isCoarsePointer) return
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current)
      closeTimeoutRef.current = null
    }
    if (!isPopoverOpen) openReasonRef.current = "hover"
    setIsPopoverOpen(true)
  }

  const handleHoverLeave = () => {
    if (isCoarsePointer || openReasonRef.current !== "hover") return
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current)
    closeTimeoutRef.current = setTimeout(() => {
      setIsPopoverOpen(false)
    }, 120)
  }
  const handlePopoverOpenChange = (open: boolean) => {
    setIsPopoverOpen(open)
    if (open && openReasonRef.current === null) {
      openReasonRef.current = "activation"
    } else if (!open) {
      openReasonRef.current = null
      if (closeTimeoutRef.current) {
        clearTimeout(closeTimeoutRef.current)
        closeTimeoutRef.current = null
      }
    }
  }
  const copy = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      toast.success(t("messages.siteUrlCopied"))
    } catch {
      toast.error(t("common:feedback.copyFailed"))
    }
  }
  const open = () => {
    if (canOpen) void createTab(parsedUrl.toString(), true)
  }

  if (!accountFilter && !sourceBadge && !url) return null

  if (!showOpenLabel && (accountFilter || sourceBadge)) {
    const label = accountFilter?.label ?? sourceBadge!.label
    const title = accountFilter ? url || label : (sourceBadge!.title ?? label)
    const capsuleClassName = cn(
      "inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-full px-2 text-2xs font-medium whitespace-nowrap transition-colors",
      accountFilter
        ? cn(
            "focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none",
            accountFilter.active
              ? "border border-primary/35 bg-primary/12 text-primary hover:bg-primary/15"
              : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground",
          )
        : "border border-border bg-muted/40 text-muted-foreground",
      // Reserve the site name's natural width up to half the header row.
      segmented &&
        "h-full max-w-[50cqw] shrink-0 rounded-e-none border-0 px-2.25 text-xs",
      segmented &&
        !accountFilter?.active &&
        "bg-transparent text-secondary-foreground hover:bg-surface-subtle",
    )

    if (!accountFilter && !url) {
      return (
        <span data-slot="badge" className={capsuleClassName} title={title}>
          <Globe aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
      )
    }

    const triggerContent = (
      <>
        {accountFilter?.active ? (
          <Funnel aria-hidden="true" className="size-2.5 shrink-0" />
        ) : (
          <Globe aria-hidden="true" className="size-3 shrink-0" />
        )}
        <span className="truncate">{label}</span>
        {accountFilter?.active ? (
          <span
            role="button"
            tabIndex={0}
            aria-label={t("common:actions.clear")}
            className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full hover:bg-primary/20"
            onClick={(event) => {
              event.stopPropagation()
              accountFilter.onToggle()
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault()
                event.stopPropagation()
                accountFilter.onToggle()
              }
            }}
          >
            <X aria-hidden="true" className="size-2.5" />
          </span>
        ) : (
          <ChevronDown
            aria-hidden="true"
            className="size-2.5 shrink-0 opacity-70"
          />
        )}
      </>
    )

    return (
      <Popover open={isPopoverOpen} onOpenChange={handlePopoverOpenChange}>
        <PopoverTrigger asChild>
          {accountFilter ? (
            <button
              type="button"
              aria-pressed={accountFilter.active}
              className={capsuleClassName}
              title={title}
              onFocusCapture={() => {
                openReasonRef.current = "activation"
              }}
              onKeyDownCapture={(event) => {
                if (event.key === "Enter" || event.key === " ")
                  openReasonRef.current = "activation"
              }}
              onMouseEnter={handleHoverEnter}
              onMouseLeave={handleHoverLeave}
              onClick={(event) => {
                // Keyboard activation opens the commands; desktop clicks filter.
                if (!isCoarsePointer && event.detail > 0) {
                  event.preventDefault()
                  accountFilter.onToggle()
                } else {
                  openReasonRef.current = "activation"
                }
              }}
            >
              {triggerContent}
            </button>
          ) : (
            <button
              type="button"
              data-slot="badge"
              className={cn(
                capsuleClassName,
                "cursor-default focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none",
              )}
              title={title}
              onFocusCapture={() => {
                openReasonRef.current = "activation"
              }}
              onKeyDownCapture={(event) => {
                if (event.key === "Enter" || event.key === " ")
                  openReasonRef.current = "activation"
              }}
              onMouseEnter={handleHoverEnter}
              onMouseLeave={handleHoverLeave}
              onClick={() => {
                openReasonRef.current = "activation"
              }}
            >
              {triggerContent}
            </button>
          )}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-auto max-w-64 min-w-40 overflow-hidden p-0"
          onMouseEnter={handleHoverEnter}
          onMouseLeave={handleHoverLeave}
          onOpenAutoFocus={
            openReasonRef.current === "hover"
              ? (event) => event.preventDefault()
              : undefined
          }
        >
          {url && (
            <div className="truncate border-b border-border px-2.5 py-1.5 font-mono text-2xs text-muted-foreground">
              {url}
            </div>
          )}
          <div className="flex items-center divide-x divide-border">
            {accountFilter && (
              <button
                type="button"
                aria-pressed={accountFilter.active}
                aria-label={accountFilter.label}
                title={accountFilter.label}
                className={cn(
                  "flex h-8 flex-1 items-center justify-center px-3 transition-colors hover:bg-accent hover:text-accent-foreground",
                  accountFilter.active
                    ? "bg-primary/10 text-primary"
                    : "text-foreground",
                )}
                onClick={() => {
                  accountFilter.onToggle()
                  setIsPopoverOpen(false)
                }}
              >
                <Funnel aria-hidden="true" className="size-3.5" />
              </button>
            )}
            {url && (
              <button
                type="button"
                {...copyTracking.getActionTrackingProps()}
                aria-label={t("actions.copySiteUrl")}
                title={t("actions.copySiteUrl")}
                className="flex h-8 flex-1 items-center justify-center px-3 text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={(event) => {
                  copyTracking.getActionTrackingProps().onClick(event)
                  void copy()
                  setIsPopoverOpen(false)
                }}
              >
                <Copy aria-hidden="true" className="size-3.5" />
              </button>
            )}
            {canOpen && (
              <button
                type="button"
                {...openTracking.getActionTrackingProps()}
                aria-label={t("actions.openSite")}
                title={t("actions.openSite")}
                className="flex h-8 flex-1 items-center justify-center px-3 text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={(event) => {
                  openTracking.getActionTrackingProps().onClick(event)
                  open()
                  setIsPopoverOpen(false)
                }}
              >
                <WorkflowTransitionIcon
                  aria-hidden="true"
                  className="size-3.5"
                />
              </button>
            )}
          </div>
        </PopoverContent>
      </Popover>
    )
  }

  return (
    <div className="inline-flex min-w-0 items-center gap-0.5">
      <IconButton
        variant="ghost"
        size={iconOnlyActions ? "none" : showOpenLabel ? "sm" : "xs"}
        className={iconOnlyActions ? "size-8" : undefined}
        title={t("actions.copySiteUrl")}
        aria-label={t("actions.copySiteUrl")}
        onClick={copy}
        analyticsAction={copyAction}
      >
        <Copy className="size-3.5 text-muted-foreground" />
      </IconButton>
      {canOpen &&
        (showOpenLabel && !iconOnlyActions ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="shrink-0 whitespace-nowrap"
            rightIcon={<WorkflowTransitionIcon className="size-3.5" />}
            onClick={open}
            analyticsAction={openAction}
          >
            {t("actions.openSite")}
          </Button>
        ) : (
          <IconButton
            variant="ghost"
            size={iconOnlyActions ? "none" : "xs"}
            className={iconOnlyActions ? "size-8" : undefined}
            title={t("actions.openSite")}
            aria-label={t("actions.openSite")}
            onClick={open}
            analyticsAction={openAction}
          >
            <WorkflowTransitionIcon className="size-3.5 text-muted-foreground" />
          </IconButton>
        ))}
    </div>
  )
}
