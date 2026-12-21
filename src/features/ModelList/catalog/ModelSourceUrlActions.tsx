import { ChevronDown, Copy, Funnel, Globe, X } from "lucide-react"
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { IconButton } from "~/components/ui"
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
import { tryParseHttpUrl } from "~/utils/core/urlParsing"

const OPEN_REASON = { HOVER: "hover", ACTIVATION: "activation" } as const
type OpenReason = (typeof OPEN_REASON)[keyof typeof OPEN_REASON]
const HOVER_CLOSE_DELAY_MS = 120

/** Match the trigger button's activation keys when intent is captured before click. */
function isActivationKey(key: string) {
  return key === "Enter" || key === " "
}

/** Provides the site address commands for an account or saved credential. */
export function ModelSourceUrlActions({
  source,
  accountFilter,
  sourceBadge,
  inSelector = false,
  segmented = false,
}: {
  source: ModelManagementItemSource
  accountFilter?: { label: string; active: boolean; onToggle: () => void }
  sourceBadge?: { label: string; title?: string }
  inSelector?: boolean
  segmented?: boolean
}) {
  const { t } = useTranslation(["modelList", "common"])
  const isAccount = source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
  const url = !useContext(LocalModelActions)
    ? (isAccount ? source.account.baseUrl : source.profile.baseUrl)?.trim()
    : undefined
  const siteUrl = tryParseHttpUrl(url)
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
  const openReasonRef = useRef<OpenReason | null>(null)
  const pressedHoverPreview = useRef(false)
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancelHoverClose = () => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current)
      closeTimeoutRef.current = null
    }
  }
  useEffect(() => cancelHoverClose, [])

  const handleHoverEnter = () => {
    if (isCoarsePointer) return
    cancelHoverClose()
    if (!isPopoverOpen) openReasonRef.current = OPEN_REASON.HOVER
    setIsPopoverOpen(true)
  }

  const handleHoverLeave = () => {
    if (isCoarsePointer || openReasonRef.current !== OPEN_REASON.HOVER) return
    cancelHoverClose()
    closeTimeoutRef.current = setTimeout(() => {
      setIsPopoverOpen(false)
    }, HOVER_CLOSE_DELAY_MS)
  }
  const handlePopoverOpenChange = (open: boolean) => {
    setIsPopoverOpen(open)
    if (open && openReasonRef.current === null) {
      openReasonRef.current = OPEN_REASON.ACTIVATION
    } else if (!open) {
      openReasonRef.current = null
      cancelHoverClose()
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
  const openSite = siteUrl
    ? () => void createTab(siteUrl.toString(), true)
    : undefined

  if (!accountFilter && !sourceBadge && !url) return null

  if (accountFilter || sourceBadge) {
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

    const triggerEvents = {
      onFocusCapture() {
        openReasonRef.current = OPEN_REASON.ACTIVATION
      },
      onKeyDownCapture(event: KeyboardEvent<HTMLButtonElement>) {
        if (isActivationKey(event.key))
          openReasonRef.current = OPEN_REASON.ACTIVATION
      },
      onMouseEnter: handleHoverEnter,
      onMouseLeave: handleHoverLeave,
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
              if (isActivationKey(event.key)) {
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
              {...triggerEvents}
              onClick={(event) => {
                // Keyboard activation opens the commands; desktop clicks filter.
                if (!isCoarsePointer && event.detail > 0) {
                  event.preventDefault()
                  accountFilter.onToggle()
                } else {
                  openReasonRef.current = OPEN_REASON.ACTIVATION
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
              onPointerDown={() => {
                // Focus changes the open reason before the click reaches Radix.
                pressedHoverPreview.current =
                  isPopoverOpen && openReasonRef.current === OPEN_REASON.HOVER
              }}
              {...triggerEvents}
              onClick={(event) => {
                if (event.detail > 0 && pressedHoverPreview.current) {
                  event.preventDefault()
                }
                openReasonRef.current = OPEN_REASON.ACTIVATION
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
            openReasonRef.current === OPEN_REASON.HOVER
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
            {openSite && (
              <button
                type="button"
                {...openTracking.getActionTrackingProps()}
                aria-label={t("actions.openSite")}
                title={t("actions.openSite")}
                className="flex h-8 flex-1 items-center justify-center px-3 text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={(event) => {
                  openTracking.getActionTrackingProps().onClick(event)
                  openSite()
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

  const actionProps = {
    variant: "ghost",
    size: inSelector ? "none" : "xs",
    className: inSelector ? "size-8" : undefined,
  } as const

  return (
    <div className="inline-flex min-w-0 items-center gap-0.5">
      <IconButton
        {...actionProps}
        aria-label={t("actions.copySiteUrl")}
        onClick={copy}
        analyticsAction={copyAction}
      >
        <Copy className="size-3.5 text-muted-foreground" />
      </IconButton>
      {openSite && (
        <IconButton
          {...actionProps}
          aria-label={t("actions.openSite")}
          onClick={openSite}
          analyticsAction={openAction}
        >
          <WorkflowTransitionIcon className="size-3.5 text-muted-foreground" />
        </IconButton>
      )}
    </div>
  )
}
