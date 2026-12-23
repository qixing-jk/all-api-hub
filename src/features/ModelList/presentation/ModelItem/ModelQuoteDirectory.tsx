import { ChevronDown, ChevronUp, Maximize2, Search } from "lucide-react"
import { useId, useLayoutEffect, useRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog"
import type { PublishedModelOffer } from "~/services/modelList/pricingModel"

import { ChannelInfo } from "./ModelChannelInfo"
import {
  DIRECTORY_ESCAPE,
  DIRECTORY_INLINE,
  directoryCounts,
  directoryPriceRows,
  directoryRow,
  quickSwitchPreview,
  type DirectoryMode,
} from "./modelDirectory"
import { ModelDirectoryBrowser } from "./ModelDirectoryBrowser"
import { DirectoryRows, type DirectoryRowsProps } from "./ModelDirectoryRows"
import type { LedgerRow } from "./ModelRouteLedger"
import { getMeterMatrix } from "./RouteMeterMatrix"

export type DirectoryOptions = {
  mode: DirectoryMode
  setMode: (mode: DirectoryMode) => void
  groups: string[]
  publishedOffers?: readonly PublishedModelOffer[]
}

type DirectoryProps = DirectoryOptions &
  Pick<DirectoryRowsProps, "onSelect" | "routeMode"> & {
    pricing: ReactNode
    routes: LedgerRow[]
  }

/** Keep the active quote in place and leave the card details disclosure independent. */
export function ModelQuoteDirectory({
  mode,
  setMode,
  pricing,
  routes: raw,
  groups,
  publishedOffers,
  ...rest
}: DirectoryProps) {
  const { t, i18n } = useTranslation("modelList")
  const routes = raw.map((row) =>
    directoryRow(row, i18n.resolvedLanguage ?? i18n.language),
  )
  const current = routes.find((row) => row.selected)
  const counts = directoryCounts(routes, groups, publishedOffers)
  const matrix = getMeterMatrix(routes[0]?.columns ?? [])
  const props = { ...rest, routes, current, counts, matrix }
  const clearPanelSearch = useRef<(() => boolean) | null>(null)
  const clearInlineSearch = useRef<(() => boolean) | null>(null)
  const id = useId()
  const expand = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const label = t("groupQuotes.allRoutes")
  const preview = quickSwitchPreview(routes, current)
  const peek = routes.find((row) => !preview.includes(row))
  const collapse = () => {
    restoreFocus.current = true
    setMode({ inline: null, panel: false })
  }
  useLayoutEffect(() => {
    if (restoreFocus.current) {
      expand.current?.focus()
      restoreFocus.current = false
    }
  }, [mode.inline])
  const panelButton = (
    <DialogTrigger asChild>
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="min-h-8 rounded-full bg-card px-2"
      >
        <Maximize2
          aria-hidden
          className="hidden @min-[440px]/directory:block"
        />
        {t("directory.panel")}
      </Button>
    </DialogTrigger>
  )
  const title = (
    <div className="flex min-w-0 items-center gap-2 pb-1 text-muted-foreground">
      <span className="shrink-0">
        {label} ({groups.length})
      </span>
      {current && (
        <span className="ms-auto truncate" title={current.scope.id}>
          {t("groupQuotes.relativeToRoute", { group: current.scope.label })}
        </span>
      )}
    </div>
  )
  return (
    <Dialog
      open={mode.panel}
      onOpenChange={(panel) => {
        setMode({ ...mode, panel })
      }}
    >
      <div
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 text-xs @min-[720px]:grid-cols-[236px_minmax(0,1fr)]"
        onKeyDown={(event) => {
          if (
            !mode.inline ||
            mode.panel ||
            event.key !== DIRECTORY_ESCAPE ||
            event.defaultPrevented ||
            !event.currentTarget.contains(event.target as Node)
          )
            return
          event.preventDefault()
          event.stopPropagation()
          if (!clearInlineSearch.current?.()) collapse()
        }}
      >
        <div className="min-w-0 @min-[720px]:border-e @min-[720px]:border-border-subtle @min-[720px]:pe-4">
          {pricing}
          {current && <ChannelInfo current={current} counts={counts} />}
        </div>
        <div
          className="@container/directory min-w-0"
          role="group"
          aria-label={label}
          id={id}
        >
          {title}
          {mode.inline ? (
            <ModelDirectoryBrowser
              {...props}
              focusSearch={mode.inline === DIRECTORY_INLINE.SEARCH}
              label={label}
              clearSearchRef={clearInlineSearch}
              actions={
                <>
                  {panelButton}
                  <Button
                    type="button"
                    size="xs"
                    variant="link"
                    aria-expanded
                    aria-controls={id}
                    onClick={collapse}
                  >
                    {t("disclosure.collapse")}
                    <ChevronUp aria-hidden />
                  </Button>
                </>
              }
            />
          ) : (
            <>
              <DirectoryRows {...props} routes={preview} />
              <div className="relative isolate flex min-h-12 flex-wrap items-center justify-center gap-3">
                {peek && (
                  <div
                    aria-hidden
                    inert
                    className="pointer-events-none absolute inset-0 -z-10 overflow-hidden [mask-image:linear-gradient(black,transparent)] opacity-35 blur-[1px]"
                  >
                    <DirectoryRows {...props} routes={[peek]} peek />
                  </div>
                )}
                <Button
                  ref={expand}
                  type="button"
                  aria-controls={id}
                  aria-expanded={false}
                  variant="ghost"
                  size="xs"
                  className="min-h-8 rounded-full bg-primary-soft px-3 text-link"
                  onClick={() =>
                    setMode({ ...mode, inline: DIRECTORY_INLINE.LIST })
                  }
                >
                  {t("directory.expand")} ({groups.length}){" "}
                  <ChevronDown aria-hidden />
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="link"
                  className="min-h-8 px-1"
                  aria-controls={id}
                  onClick={() =>
                    setMode({ ...mode, inline: DIRECTORY_INLINE.SEARCH })
                  }
                >
                  <Search
                    aria-hidden
                    className="hidden @min-[440px]/directory:block"
                  />
                  {t("directory.search")}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
      <DialogContent
        onEscapeKeyDown={(event) => {
          if (clearPanelSearch.current?.()) event.preventDefault()
        }}
        aria-describedby={undefined}
        className="max-h-[94dvh] min-w-0 grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto p-4 text-xs max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none sm:max-w-[min(72rem,calc(100%-2rem))]"
      >
        <DialogTitle className="pe-8 text-base">
          {t("groupQuotes.compareRoutes")}
        </DialogTitle>
        {title}
        {current && (
          <div className="grid max-h-24 overflow-y-auto tabular-nums">
            {directoryPriceRows(routes, current).map(
              ({ scope, selected, entries }) => (
                <div
                  key={scope.id}
                  aria-hidden={!selected}
                  className="col-start-1 row-start-1 flex flex-wrap content-start gap-x-3 gap-y-1 aria-hidden:invisible"
                >
                  {entries.map((entry) => (
                    <span key={entry.key}>
                      {entry.label}{" "}
                      <span className={entry.className}>{entry.value}</span>
                    </span>
                  ))}
                </div>
              ),
            )}
          </div>
        )}
        <ModelDirectoryBrowser
          {...props}
          label={label}
          panel
          clearSearchRef={clearPanelSearch}
        />
      </DialogContent>
    </Dialog>
  )
}
