import { useLayoutEffect, useMemo, useRef, useState } from "react"

import { Button } from "~/components/ui"
import { CURRENCIES } from "~/constants/money"
import { isAccountSiteType } from "~/constants/siteType"
import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import { LocalModelActions } from "~/features/ModelList/presentation/ModelCardActions"
import ModelItem from "~/features/ModelList/presentation/ModelItem"
import {
  getModelItemKey,
  type ModelListItem,
} from "~/features/ModelList/presentation/modelListItems"
import { PricePreview } from "~/features/ModelList/presentation/PricePreview"
import {
  previewTimeZone,
  publishedOfferRules,
} from "~/features/ModelList/presentation/priceSchedule"
import { resolveKnownAccountExchangeRate } from "~/features/ModelList/pricing/accountExchangeRate"
import { DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS } from "~/features/ModelList/pricing/priceComparison"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import type { CurrencyType } from "~/types"

import { modelCardChecks } from "./modelCardChecks"
import { ModelCardDirectory } from "./ModelCardDirectory"
import {
  CARD_SCOPE_KINDS,
  selectSamples,
  useSamples,
  type CardScope,
} from "./modelCardInventory"
import { loadModelCardSample } from "./modelCardLoaders"
import {
  modelCardFixtures,
  modelCardScenarios,
  type ModelCardSample,
} from "./modelCardScenarios"
import { modelCardUsage } from "./modelCardUsage"
import { SamplePricingAudit } from "./SamplePricingAudit"

const localActions = {
  saveLabel: "MOCK · Save in memory",
  saveDescription:
    "This change affects only this sample. Reset cards to restore the fixture.",
}
const weights = DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS

/** Empty protocol responses still have an expected outcome to verify. */
function SampleCheck({ id, checks }: { id: ModelCardSample; checks: boolean }) {
  const check = modelCardChecks[id]
  return !checks ? (
    <p className="text-xs text-muted-foreground">
      <span className="font-medium text-link">Try</span> · {check.action}
    </p>
  ) : (
    <div className="space-y-1 border-l-2 border-primary/30 pl-3 text-xs leading-relaxed">
      <p>
        <strong>Try</strong> · {check.action}
      </p>
      <p className="text-success-text">
        <strong>Expect</strong> · {check.expect}
      </p>
      <p className="text-destructive">
        <strong>Avoid</strong> · {check.avoid}
      </p>
    </div>
  )
}

/** Re-evaluate the current model independently when its local selection changes. */
function SampleCard({
  id,
  raw,
  variant,
  checks,
  currency,
  expanded,
  toggle,
  referenceExpansion,
}: {
  id: ModelCardSample
  variant: string
  checks: boolean
  currency?: CurrencyType
  raw: ModelListItem
  expanded: boolean
  toggle: () => void
  referenceExpansion: { expanded: boolean; onExpand: () => void }
}) {
  const [selected, setSelected] = useState<string>()
  const [current, setCurrent] = useState(raw)
  const fixture = modelCardFixtures[id]
  const usage = modelCardUsage(id, raw.model.model_name)
  const items = calculateModelListPrices({
    pricingScenario: usage?.scenario,
    rawItems: [current],
    getGroupCandidates: () => (selected ? [selected] : undefined),
    comparisonCurrency: currency ?? CURRENCIES.USD,
    priceComparisonWeights: weights,
  })
  const save = async (group: string) => {
    if (id !== "relay" || current.model.providerGroup?.locked)
      throw new Error("MOCK · Save rejected")
    const next = loadModelCardSample(id, group).items.find(
      (item) => getModelItemKey(item) === getModelItemKey(raw),
    )
    if (!next) throw new Error("MOCK · Reload failed")
    setCurrent(next)
  }
  return (
    <article data-sample={id} className="min-w-0 space-y-density-2">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <strong className="rounded bg-primary-soft px-1.5 py-0.5 text-link">
          MOCK
        </strong>
        <h2 className="font-semibold text-foreground">
          {fixture.title} · {variant}
        </h2>
        <span>
          {fixture.scope} · Protocol fixture ·{" "}
          {usage?.label ?? (
            <>
              {weights.input}% in / {weights.output}% out
            </>
          )}
        </span>
      </header>
      <SampleCheck id={id} checks={checks} />
      {items.map((item) => {
        return (
          <ModelItem
            key={getModelItemKey(item)}
            {...item}
            exchangeRate={resolveKnownAccountExchangeRate(
              item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
                ? item.source.account
                : undefined,
              item.model.price_metadata,
            )}
            showsOptimalGroup={item.hasUniquelyOptimalGroup}
            showEndpointTypes
            priceDisplay={{ target: currency, showReference: !currency }}
            selectedModelGroup={selected}
            onModelGroupChange={setSelected}
            onSaveProviderGroup={
              id === "relay" || id === "relay-error" ? save : undefined
            }
            referenceExpansion={
              item.referenceOfferIds?.length ? referenceExpansion : undefined
            }
            isExpanded={expanded}
            onToggleExpand={toggle}
          />
        )
      })}
    </article>
  )
}

/** Reference disclosures are independent of the main card disclosure. */
function referenceKey(key: string) {
  return "ref:" + key
}

/** Render a shape with its cards, parse failures and sites without fixtures. */
function SampleSection({
  section: { id, label, expected, results },
  expanded,
  toggle,
  checks,
  currency,
}: {
  section: ReturnType<typeof selectSamples>["sections"][number]
  expanded: readonly string[]
  toggle: (key: string) => void
  checks: boolean
  currency?: CurrencyType
}) {
  return (
    <section aria-label={label} className="space-y-3">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b pb-2">
        <h2 className="text-sm font-semibold">
          <span className="mr-2 font-mono text-link">{id}</span>
          {label}
        </h2>
        <span className="text-xs wrap-anywhere text-muted-foreground">
          {expected.map((entry) => entry.site).join(" · ")}
        </span>
      </header>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(26rem,45%)),1fr))] items-start gap-5">
        {results.map(({ id, title, variant, failed, status, cards }) =>
          failed ? (
            <p
              data-sample={id}
              key={id}
              role="alert"
              className="text-destructive"
            >
              MOCK · {title} · {status}
            </p>
          ) : !cards.length ? (
            <div key={id} data-sample={id} className="space-y-2 text-sm">
              <p>
                MOCK · {title} · {status}
              </p>
              {checks && <SampleCheck id={id} checks={checks} />}
            </div>
          ) : (
            cards.map(({ key, raw }) => (
              <SampleCard
                key={key}
                raw={raw}
                id={id}
                variant={variant}
                currency={currency}
                checks={checks}
                expanded={expanded.includes(key)}
                toggle={() => toggle(key)}
                referenceExpansion={{
                  expanded: expanded.includes(referenceKey(key)),
                  onExpand: () => toggle(referenceKey(key)),
                }}
              />
            ))
          ),
        )}
        {expected.map(({ site, reason, samples }) =>
          reason || !samples.length ? (
            <div
              key={site}
              className="space-y-1 border-l-2 border-muted-foreground/40 pl-3 text-xs"
            >
              <strong>
                {reason ?? "Missing response"} · {site}
              </strong>
              <p className="text-muted-foreground">
                {!reason
                  ? "A supported source needs a fixture."
                  : isAccountSiteType(site)
                    ? "This account type exposes no model catalog or pricing source."
                    : "This integration manages resources without an account model catalog."}
              </p>
            </div>
          ) : null,
        )}
      </div>
    </section>
  )
}

const control =
  "min-w-0 max-w-full rounded-md border bg-card px-2 py-1.5 text-xs"

/** Filters change the fixture scope. Display controls preserve local selections. */
export default function ModelCardSamples({
  samples,
}: {
  samples: readonly ModelCardSample[]
}) {
  const canvas = useRef<HTMLDivElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  // Control rows wrap independently of the directory breakpoint.
  useLayoutEffect(() => {
    const container = canvas.current
    const bar = toolbar.current
    if (!container || !bar) return
    const measure = () =>
      container.style.setProperty(
        "--preview-toolbar-height",
        bar.offsetHeight + "px",
      )
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])
  const { packets, counts } = useSamples()
  const [scope, setScope] = useState<CardScope>({
    kind: CARD_SCOPE_KINDS.SAMPLES,
    samples,
  })
  const [search, setSearch] = useState("")
  const [checks, setChecks] = useState(false)
  const [width, setWidth] = useState("")
  const [currency, setCurrency] = useState<CurrencyType>()
  const [expanded, setExpanded] = useState<string[]>([])
  const [reset, setReset] = useState(0)
  const query = search.trim().toLowerCase()
  const {
    sections,
    keys,
    failed,
    covered,
    missing,
    skipped,
    applicable,
    total,
    loading,
  } = useMemo(
    () => selectSamples(packets, scope, query),
    [packets, scope, query],
  )
  const toggle = (key: string) =>
    setExpanded((previous) =>
      previous.includes(key)
        ? previous.filter((k) => k !== key)
        : [...previous, key],
    )
  const clear = () => {
    setExpanded([])
    setReset((value) => value + 1)
  }
  const scrollToStart = () => {
    if (canvas.current && canvas.current.getBoundingClientRect().top < 0)
      canvas.current.scrollIntoView({ block: "start" })
  }
  const select = (next: CardScope) => {
    scrollToStart()
    setScope(next)
    setSearch("")
    clear()
  }
  return (
    <div
      ref={canvas}
      className="@container mx-auto w-full"
      style={{ maxWidth: width ? Number(width) : undefined }}
    >
      <div
        ref={toolbar}
        className="z-10 mb-3 space-y-2 border-b bg-background py-2 @min-[860px]:sticky @min-[860px]:top-(--options-header-height)"
      >
        <div className="flex flex-wrap items-center gap-1">
          {modelCardScenarios.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={
                !query &&
                scope.kind === CARD_SCOPE_KINDS.SAMPLES &&
                scope.samples === item.samples
              }
              onClick={() =>
                select({
                  kind: CARD_SCOPE_KINDS.SAMPLES,
                  samples: item.samples,
                })
              }
              className="rounded-full px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent aria-pressed:bg-primary-soft aria-pressed:text-link"
            >
              {item.label}
            </button>
          ))}
          <input
            ref={searchInput}
            type="search"
            aria-label="Search all samples"
            placeholder="Site, model or status…"
            className={control + " ml-auto min-w-36 flex-1"}
            value={search}
            onChange={(event) => {
              scrollToStart()
              setSearch(event.target.value)
              setExpanded([])
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Price currency"
            className={control}
            value={currency ?? ""}
            onChange={(event) =>
              setCurrency(
                event.target.value === CURRENCIES.CNY
                  ? CURRENCIES.CNY
                  : event.target.value === CURRENCIES.USD
                    ? CURRENCIES.USD
                    : undefined,
              )
            }
          >
            <option value="">Original + estimate</option>
            <option value={CURRENCIES.USD}>USD</option>
            <option value={CURRENCIES.CNY}>CNY</option>
          </select>
          <select
            aria-label="Canvas width"
            className={control}
            value={width}
            onChange={(event) => setWidth(event.target.value)}
          >
            <option value="">Fit width</option>
            {[1280, 720, 390].map((w) => (
              <option key={w} value={w}>
                {w}px
              </option>
            ))}
          </select>
          <label className="mr-auto flex cursor-pointer items-center gap-1.5 px-1 text-xs">
            <input
              type="checkbox"
              checked={checks}
              onChange={(event) => setChecks(event.target.checked)}
            />
            Check mode
          </label>
          <Button
            size="xs"
            variant="outline"
            disabled={loading || !keys.length}
            onClick={() =>
              setExpanded(keys.flatMap((key) => [key, referenceKey(key)]))
            }
          >
            Expand all
          </Button>
          <Button size="xs" variant="outline" onClick={() => setExpanded([])}>
            Collapse all
          </Button>
          <Button size="xs" variant="ghost" onClick={clear}>
            Reset cards
          </Button>
        </div>
      </div>
      <div className="grid items-start gap-4 [--directory-top:calc(var(--options-header-height)+var(--preview-toolbar-height)+0.75rem)] @min-[860px]:grid-cols-[238px_minmax(0,1fr)]">
        <ModelCardDirectory
          scope={query ? undefined : scope}
          counts={counts}
          select={select}
        />
        <div
          key={reset}
          className="min-w-0 space-y-5 @min-[860px]:[&_*]:scroll-mt-(--preview-toolbar-height)"
        >
          <p role="status" className="text-xs text-muted-foreground">
            {loading ? (
              "Loading mock responses…"
            ) : !sections.length ? (
              <>
                No matching sites or models.{" "}
                {query && (
                  <Button
                    size="xs"
                    variant="link"
                    onClick={() => {
                      setSearch("")
                      searchInput.current?.focus()
                    }}
                  >
                    Clear search
                  </Button>
                )}
              </>
            ) : (
              <>
                {total - failed}/{total}{" "}
                {total === 1 ? "scenario" : "scenarios"} loaded · {keys.length}{" "}
                {keys.length === 1 ? "card" : "cards"} · {covered}/{applicable}{" "}
                applicable {applicable === 1 ? "site" : "sites"} · {missing}{" "}
                missing · {failed} failed · {skipped} not applicable
              </>
            )}
          </p>
          {(import.meta.env.MODE === "development" ||
            import.meta.env.MODE === "test") &&
            !loading &&
            sections.length > 0 && (
              <SamplePricingAudit
                samples={sections.flatMap(({ results }) =>
                  results.map(({ id }) => id),
                )}
              />
            )}
          <PricePreview
            timeZone={previewTimeZone(
              sections.flatMap(({ results }) =>
                results.flatMap(({ cards }) =>
                  cards.flatMap(({ raw: { model } }) => [
                    ...(model.pricingPlan?.rules ?? []),
                    ...publishedOfferRules(model),
                  ]),
                ),
              ),
            )}
          >
            <LocalModelActions.Provider value={localActions}>
              {!loading &&
                sections.map((section) => (
                  <SampleSection
                    key={section.id}
                    section={section}
                    expanded={expanded}
                    toggle={toggle}
                    checks={checks}
                    currency={currency}
                  />
                ))}
            </LocalModelActions.Provider>
          </PricePreview>
        </div>
      </div>
    </div>
  )
}
