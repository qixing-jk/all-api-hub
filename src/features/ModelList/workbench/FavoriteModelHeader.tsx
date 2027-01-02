import {
  Check,
  Copy,
  Database,
  Ellipsis,
  Pencil,
  RefreshCw,
  StarOff,
  TrendingDown,
  Wrench,
} from "lucide-react"
import { Popover as RadixPopover } from "radix-ui"
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import Tooltip from "~/components/Tooltip"
import { Button, IconButton, Input } from "~/components/ui"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import { cn } from "~/lib/utils"
import type { FavoriteModelIndexEntry } from "~/services/modelList/workbench"
import type { ResolvedModelVendor } from "~/services/models/modelMetadata/types"

import { useCopyQuoteId } from "../presentation/ModelItem/ModelQuoteControls"
import { ModelVendorMark } from "../presentation/ModelVendorMark"
import { hasFavoriteVendor } from "./favoriteEntry"

const COPY_FEEDBACK_DURATION_MS = 1500

export interface FavoriteActions {
  onView: (id: string, compare?: boolean) => void
  onRename: (id: string, name: string) => Promise<boolean>
  onRemoveFavorite: (favorite: FavoriteModelIndexEntry) => void
  canCompare: boolean
}

/** Keep the icon close to its text and the hint below both. */
function TitleAction({
  label,
  ref,
  children,
  onClick,
  hideHint,
}: {
  label: string
  ref?: Ref<HTMLButtonElement>
  children: ReactNode
  onClick: () => void
  hideHint?: boolean
}) {
  return (
    <Tooltip
      content={label}
      className="font-sans font-normal wrap-anywhere"
      position="bottom"
      anchorAsChild
      includeAccessibleDescription={false}
      disabled={hideHint}
    >
      <IconButton
        ref={ref}
        type="button"
        variant="ghost"
        size="none"
        className="relative ms-2 size-6 align-middle text-muted-foreground after:absolute after:-inset-1"
        aria-label={label}
        onClick={onClick}
      >
        {children}
      </IconButton>
    </Tooltip>
  )
}

/** Anchor confirmation to the action that opened it, including the empty-state shortcut. */
export function FavoriteRefreshButton({
  primary,
  refreshing,
  accountCount,
  onRefresh,
  empty = false,
}: {
  primary: boolean
  refreshing: boolean
  accountCount: number
  onRefresh: () => void
  empty?: boolean
}) {
  const { t } = useTranslation("modelList")
  const [confirming, setConfirming] = useState(false)
  return (
    <Popover open={confirming} onOpenChange={setConfirming}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant={!primary ? "secondary" : "default"}
          className="max-sm:flex-1"
          disabled={refreshing}
          leftIcon={
            <RefreshCw className={refreshing ? "animate-spin" : undefined} />
          }
        >
          {refreshing
            ? t("favorites.fetchingPrices")
            : empty
              ? t("favorites.getPrices")
              : t("favorites.refreshPrice")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={t("favorites.refreshPrice")}
        className="w-72 max-w-[calc(100vw-1.5rem)] text-sm"
        collisionPadding={12}
      >
        <RadixPopover.Arrow
          className="fill-popover stroke-border"
          width={14}
          height={7}
        />
        <p>{t("favorites.refreshConfirmation", { accounts: accountCount })}</p>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setConfirming(false)}
          >
            {t("common:actions.cancel")}
          </Button>
          <Button
            size="sm"
            disabled={refreshing}
            onClick={() => {
              setConfirming(false)
              onRefresh()
            }}
          >
            {t("favorites.confirmRefresh")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** Keep the catalog link next to the ID, separate from network actions. */
export function FavoriteModelHeader({
  resolvedVendor,
  favorite,
  onView,
  onRename,
  onRemoveFavorite,
  canCompare,
  refreshButton,
  onTest,
  showActions,
  reasonId,
  testUnavailableReason,
  onShowSources,
}: FavoriteActions & {
  resolvedVendor?: ResolvedModelVendor
  favorite: FavoriteModelIndexEntry
  refreshButton?: ReactNode
  onTest?: () => void
  showActions: boolean
  reasonId?: string
  onShowSources?: () => void
  testUnavailableReason?: string
}) {
  const { t } = useTranslation("modelList")
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const { id, name, vendor, type } = favorite
  const copy = useCopyQuoteId()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPY_FEEDBACK_DURATION_MS)
    return () => clearTimeout(timer)
  }, [copied])
  const copyAction = (
    <TitleAction
      label={t("favorites.copyId", { id })}
      hideHint={copied}
      onClick={async () => {
        // Keep the narrow favorite dialog's bottom action clear after copying.
        setCopied(await copy(id, true))
      }}
    >
      {copied ? (
        <Check aria-hidden className="size-4 text-success-text" />
      ) : (
        <Copy aria-hidden className="size-3.5" />
      )}
    </TitleAction>
  )
  const editButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  useEffect(() => {
    if (draft === null && returnFocus.current) {
      returnFocus.current = false
      editButton.current?.focus()
    }
  }, [draft])
  const finishEditing = () => {
    returnFocus.current = true
    setDraft(null)
  }
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-3",
        showActions && "flex-wrap",
      )}
    >
      <div className="flex max-w-full min-w-0 items-start gap-2.5">
        {hasFavoriteVendor(resolvedVendor) &&
          resolvedVendor.label === vendor && (
            <ModelVendorMark
              vendor={resolvedVendor}
              variant="badge"
              className="mt-1"
            />
          )}
        <div className="min-w-0">
          {draft === null ? (
            <div className="text-xl wrap-anywhere">
              {/* Reserve only the last text fragment's action space (ms-2 + size-6
                  per button and pe-1 for the hit area), then pull the icons into it. */}
              <h3
                className={`inline font-semibold ${id === name ? "me-17" : "me-9"}`}
              >
                {name}
              </h3>
              <span
                className={`inline-block pe-1 whitespace-nowrap ${id === name ? "-ms-17" : "-ms-9"}`}
              >
                {id === name && copyAction}
                <TitleAction
                  ref={editButton}
                  label={t("favorites.rename")}
                  onClick={() => setDraft(name)}
                >
                  <Pencil aria-hidden className="size-3.5" />
                </TitleAction>
              </span>
            </div>
          ) : (
            <form
              className="flex flex-wrap items-center gap-1"
              onSubmit={async (event) => {
                event.preventDefault()
                if (saving) return
                setSaving(true)
                if (await onRename(id, draft)) finishEditing()
                setSaving(false)
              }}
            >
              <Input
                autoFocus
                containerClassName="min-w-28 flex-1"
                value={draft}
                aria-label={t("favorites.displayName")}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") finishEditing()
                }}
              />
              <Button type="submit" size="sm" loading={saving}>
                {t("common:actions.save")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={finishEditing}
              >
                {t("common:actions.cancel")}
              </Button>
            </form>
          )}
          {(id !== name || draft !== null) && (
            <p className="mt-0.5 font-mono text-xs wrap-anywhere text-muted-foreground">
              <span className="me-9">{id}</span>
              <span className="-ms-9 inline-block pe-1">{copyAction}</span>
            </p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {(vendor || type) && <span>{vendor ?? type} ·</span>}
            <button
              type="button"
              onClick={() => onView(id)}
              className="inline-flex items-center gap-0.5 text-link hover:underline"
            >
              {t("favorites.view")}
              <WorkflowTransitionIcon aria-hidden className="size-3" />
            </button>
          </div>
        </div>
      </div>
      <div
        className={cn(
          "flex items-center gap-1.5",
          showActions ? "flex-wrap max-sm:w-full" : "shrink-0",
          showActions &&
            refreshButton &&
            "max-sm:grid max-sm:grid-cols-[1fr_1fr_auto]",
        )}
      >
        {showActions && (
          <>
            {refreshButton}
            <Button
              size="sm"
              className="max-sm:flex-1"
              variant={onTest ? "default" : "secondary"}
              disabled={!onTest}
              title={!onTest ? testUnavailableReason : undefined}
              aria-describedby={reasonId}
              onClick={onTest}
              leftIcon={<Wrench />}
            >
              {t("favorites.testModel")}
            </Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              size="sm"
              variant="ghost"
              aria-label={t("common:actions.more")}
            >
              <Ellipsis className="size-4" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onShowSources && (
              <DropdownMenuItem onSelect={onShowSources}>
                <Database />
                {t("favorites.bySource")}
              </DropdownMenuItem>
            )}
            {canCompare && (
              <>
                <DropdownMenuItem onSelect={() => onView(id, true)}>
                  <TrendingDown />
                  {t("favorites.compare")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => onRemoveFavorite(favorite)}
            >
              <StarOff />
              {t("favorites.removeFromWorkbench")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
