import { ChevronDown, ChevronRight } from "lucide-react"
import { useRef, useState } from "react"

import type { SiteType } from "~/constants/siteType"
import { cn } from "~/lib/utils"

import {
  ALL_SOURCES,
  CARD_SCOPE_KINDS,
  directory,
  shapes,
  sources,
  type CardScope,
} from "./modelCardInventory"
import { mixedSamples } from "./modelCardScenarios"

/** The rail always exposes the whole inventory, even from a focused preset. */
export function ModelCardDirectory({
  scope,
  counts,
  select,
}: {
  scope?: CardScope
  counts: Map<SiteType, number>
  select: (scope: CardScope) => void
}) {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const source =
    !scope || scope.kind === CARD_SCOPE_KINDS.SAMPLES
      ? ALL_SOURCES
      : scope.source
  const allSites =
    (scope?.kind === CARD_SCOPE_KINDS.SAMPLES &&
      scope.samples === mixedSamples) ||
    (scope?.kind === CARD_SCOPE_KINDS.SOURCE && source === ALL_SOURCES)
  const choose = (value: CardScope) => {
    select(value)
    setOpen(false)
    if (open) toggle.current?.focus()
  }
  return (
    <nav
      aria-label="Site directory"
      className="min-w-0 text-xs @min-[860px]:sticky @min-[860px]:top-(--directory-top) @min-[860px]:max-h-[calc(100dvh-var(--directory-top)-1rem)] @min-[860px]:overflow-y-auto @min-[860px]:border-r @min-[860px]:pr-3"
    >
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between rounded-md border bg-card px-3 py-2 font-medium @min-[860px]:hidden"
      >
        Site directory · {directory.length} sites{" "}
        <ChevronDown className="size-4" />
      </button>
      <div
        className={cn("space-y-3 py-2 @min-[860px]:block", !open && "hidden")}
      >
        <div className="flex flex-wrap gap-1">
          {sources.map((name) => {
            const count = directory.filter(
              (site) => name === ALL_SOURCES || site.source === name,
            ).length
            return (
              <button
                key={name}
                type="button"
                aria-pressed={name === ALL_SOURCES ? allSites : source === name}
                className="rounded-full bg-muted px-2.5 py-1.5 hover:bg-accent aria-pressed:bg-primary-soft aria-pressed:text-link"
                onClick={() =>
                  choose({ kind: CARD_SCOPE_KINDS.SOURCE, source: name })
                }
              >
                {name} ({count})
              </button>
            )
          })}
        </div>
        <div>
          <p className="mb-1 flex justify-between px-2 text-muted-foreground">
            <span>Card shape</span>
            <span>Sites / cards</span>
          </p>
          {shapes.map(({ id, label, sites }) => {
            const entries = sites.filter(
              (entry) => source === ALL_SOURCES || entry.source === source,
            )
            if (!entries.length) return null
            const selected =
              scope?.kind === CARD_SCOPE_KINDS.SHAPE && scope.value === id
            const focused =
              scope?.kind === CARD_SCOPE_KINDS.SITE &&
              entries.some((entry) => entry.site === scope.value)
            return (
              <details key={id} open={selected || focused} className="group">
                <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md py-2 pr-1 hover:bg-accent">
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground group-open:rotate-90" />
                  <span className="font-mono text-muted-foreground">{id}</span>
                  <span
                    className={cn(
                      "flex-1 font-medium",
                      (selected || focused) && "text-link",
                    )}
                  >
                    {label}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {entries.length} /{" "}
                    {entries.reduce(
                      (sum, entry) => sum + (counts.get(entry.site) ?? 0),
                      0,
                    )}
                  </span>
                </summary>
                <div className="ml-3 border-l pl-2">
                  <button
                    type="button"
                    aria-pressed={selected}
                    className="w-full rounded px-2 py-1.5 text-left text-link hover:bg-accent"
                    onClick={() =>
                      choose({
                        kind: CARD_SCOPE_KINDS.SHAPE,
                        value: id,
                        source,
                      })
                    }
                  >
                    Show shape {id}
                  </button>
                  {entries.map(({ site, source: route, reason }) => (
                    <button
                      key={site}
                      type="button"
                      aria-label={site}
                      aria-pressed={
                        scope?.kind === CARD_SCOPE_KINDS.SITE &&
                        scope.value === site
                      }
                      className="flex w-full items-center justify-between gap-1 rounded px-2 py-1.5 text-left wrap-anywhere hover:bg-accent aria-pressed:bg-primary-soft aria-pressed:text-link"
                      onClick={() =>
                        choose({
                          kind: CARD_SCOPE_KINDS.SITE,
                          value: site,
                          source,
                        })
                      }
                    >
                      {site}
                      <span className="text-muted-foreground">
                        {reason ? "No cards" : route}
                      </span>
                    </button>
                  ))}
                </div>
              </details>
            )
          })}
        </div>
      </div>
    </nav>
  )
}
