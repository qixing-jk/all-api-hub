import { LocateFixed, Undo2 } from "lucide-react"
import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import { cn } from "~/lib/utils"

import { ChannelInfo } from "./ModelChannelInfo"
import {
  ALL_OFFERS,
  directoryFilters,
  ROUTE_FILTERS,
  searchDirectory,
  type directoryCounts,
  type DirectoryFilter,
  type DirectoryRow,
} from "./modelDirectory"
import { DirectoryRows, type DirectoryRowsProps } from "./ModelDirectoryRows"
import { CopyQuoteId, QuoteSearchInput } from "./ModelQuoteControls"
import { RouteMeterLegend } from "./RouteMeterMatrix"

/** Keep the full provider ID available even when the displayed name is truncated. */
function Selection({ row }: { row: DirectoryRow }) {
  const { id, label } = row.scope
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <span className="truncate" title={id}>
        {label === id ? id : label + " · " + id}
      </span>
      <CopyQuoteId id={id} />
    </div>
  )
}

const LOCATE_CURRENT = "current"
type ScrollTarget = number | typeof LOCATE_CURRENT

type BrowserProps = DirectoryRowsProps & {
  focusSearch?: boolean
  label: string
  actions?: ReactNode
  panel?: boolean
  clearSearchRef: RefObject<(() => boolean) | null>
  counts: ReturnType<typeof directoryCounts>
}

/** Local search never changes model selection or account-level exclusions. */
export function ModelDirectoryBrowser({
  label,
  focusSearch,
  actions,
  panel,
  clearSearchRef,
  counts,
  ...props
}: BrowserProps) {
  const { t } = useTranslation("modelList")
  const { routes, current } = props
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<DirectoryFilter>(ALL_OFFERS)
  const [back, setBack] = useState<{
    query: string
    filter: DirectoryFilter
    top: number
  }>()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const scroll = useRef<ScrollTarget | null>(null)
  const labels = {
    all: t("directory.all"),
    has: t("directory.has"),
    both: t("directory.both"),
    latency: t("directory.latency"),
    hit: t("directory.hit"),
    none: t("directory.none"),
  }
  const results = searchDirectory(
    routes.filter(directoryFilters[filter]),
    query,
  )
  useLayoutEffect(() => {
    if (!panel)
      (focusSearch ? input.current : list.current)?.focus({
        preventScroll: true,
      })
  }, [focusSearch, panel])
  useLayoutEffect(() => {
    const el = list.current
    if (!el || scroll.current === null) return
    if (scroll.current === LOCATE_CURRENT) {
      const active = el.querySelector<HTMLButtonElement>(
        'button[aria-pressed="true"]',
      )
      if (active) {
        el.scrollTop +=
          active.getBoundingClientRect().top -
          el.getBoundingClientRect().top -
          el.clientHeight / 2
        active.focus({ preventScroll: true })
      }
    } else el.scrollTop = scroll.current
    scroll.current = null
  })
  /** Apply scroll after React renders the newly filtered list. */
  function update(
    query: string,
    filter: DirectoryFilter,
    top: ScrollTarget = 0,
  ) {
    setQuery(query)
    setFilter(filter)
    setBack(undefined)
    scroll.current = top
  }
  /** Restore the previous filters and scroll offset after visiting the selected row. */
  function locate() {
    if (back) {
      update(back.query, back.filter, back.top)
    } else {
      const top = list.current?.scrollTop ?? 0
      update("", ALL_OFFERS, LOCATE_CURRENT)
      setBack({ query, filter, top })
    }
  }
  useLayoutEffect(() => {
    clearSearchRef.current = () => {
      if (!query) return false
      update("", filter)
      return true
    }
    return () => {
      clearSearchRef.current = null
    }
  })
  const viewport = cn(
    "[scrollbar-gutter:stable] overflow-y-auto overscroll-contain outline-none",
    panel ? "h-[min(48dvh,30rem)]" : "h-56 @min-[500px]/directory:h-88",
  )
  return (
    <div
      className={cn(
        "grid min-w-0 gap-3",
        panel && "lg:grid-cols-[minmax(0,1fr)_15rem]",
      )}
    >
      <div className="@container/directory min-w-0 space-y-2">
        <div
          className={cn("flex items-center gap-1", panel && "max-sm:flex-wrap")}
        >
          <QuoteSearchInput
            ref={input}
            value={query}
            panel={panel}
            onChange={(value) => update(value, filter)}
          />
          {current && (
            <Button type="button" size="xs" variant="ghost" onClick={locate}>
              {back ? <Undo2 aria-hidden /> : <LocateFixed aria-hidden />}
              {t(back ? "directory.back" : "directory.locate")}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          {ROUTE_FILTERS.map((key) => (
            <Button
              type="button"
              size="xs"
              key={key}
              variant={key === filter ? "secondary" : "ghost"}
              className="shrink-0 whitespace-nowrap"
              aria-current={key === filter}
              onClick={() => update(query, key)}
            >
              {labels[key]} {counts[key]}
            </Button>
          ))}
          {props.matrix && <RouteMeterLegend matrix={props.matrix} t={t} />}
        </div>
        <div
          ref={list}
          tabIndex={-1}
          role="region"
          aria-label={label}
          className={cn(
            viewport,
            "scroll-fade-b-5 supports-[animation-timeline:scroll()]:scroll-fade-b",
          )}
        >
          <DirectoryRows {...props} results={results} />
          {!results.length && (
            <div className="grid place-content-center gap-2 pt-16 text-center text-muted-foreground">
              {t("ui:searchableSelect.empty")}
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => update("", ALL_OFFERS)}
              >
                {t("emptySource.clearAll")}
              </Button>
            </div>
          )}
        </div>
        <div className="flex min-h-8 flex-wrap items-center gap-2">
          <span role="status" className="shrink-0 tabular-nums">
            {results.length} / {routes.length}
          </span>
          {current && <Selection row={current} />}
          <div className="ms-auto flex shrink-0 items-center justify-end gap-1 empty:hidden @max-[440px]/directory:basis-full">
            {actions}
          </div>
        </div>
      </div>
      {panel && current && (
        <div className="order-first min-w-0 lg:order-last lg:border-s lg:ps-3">
          <ChannelInfo current={current} counts={counts} panel />
        </div>
      )}
    </div>
  )
}
