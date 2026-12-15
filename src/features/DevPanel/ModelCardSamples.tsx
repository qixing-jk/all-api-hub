import { useEffect, useMemo, useState } from "react"

import { Button } from "~/components/ui"
import { CURRENCIES } from "~/constants/money"
import { isAccountSiteType, type SiteType } from "~/constants/siteType"
import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import { LocalModelActions } from "~/features/ModelList/presentation/ModelCardActions"
import ModelItem from "~/features/ModelList/presentation/ModelItem"
import {
  getModelItemKey,
  type ModelListItem,
} from "~/features/ModelList/presentation/modelListItems"
import { resolveKnownAccountExchangeRate } from "~/features/ModelList/pricing/accountExchangeRate"
import { DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS } from "~/features/ModelList/pricing/priceComparison"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import {
  MODEL_LIST_ACCOUNT_SOURCE_ROUTES,
  resolveModelListAccountSourceReadiness,
} from "~/services/modelList/accountSources/readiness"

import {
  loadModelCardSample,
  type LoadedModelCardSample,
} from "./modelCardLoaders"
import {
  mixedSamples,
  modelCardFixtures,
  modelCardShapes,
  type ModelCardSample,
} from "./modelCardScenarios"
import { modelCardUsage } from "./modelCardUsage"

const localActions = {
  saveLabel: "MOCK · Save in memory",
  saveDescription:
    "This change affects only this sample. Reset cards to restore the fixture.",
}
const weights = DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS
const shapes = Object.entries(modelCardShapes)
const sites: SiteType[] = shapes.flatMap(([, shape]) => shape.sites).sort()

/** Re-evaluate the current model independently when its local selection changes. */
function SampleCard({
  id,
  raw,
  variant,
  expanded,
  toggle,
  referenceExpansion,
}: {
  id: ModelCardSample
  variant: string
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
    comparisonCurrency: CURRENCIES.USD,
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
            showEndpointTypes
            priceDisplay={{ showReference: true }}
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

/** Hold the main and reference disclosure state by fixture and model identity. */
function SampleGrid({
  samples,
  expected,
}: {
  samples: readonly ModelCardSample[]
  expected: SiteType[]
}) {
  const [expanded, setExpanded] = useState<string[]>([])
  // The grid is remounted on scope changes and reset. Wait for native async
  // replays before enabling bulk expansion so every card participates.
  const [responses, setResponses] = useState(() =>
    samples.map((id) => loadModelCardSample(id)),
  )
  const results = useMemo(() => {
    if (
      !responses.every(
        (result): result is LoadedModelCardSample =>
          !(result instanceof Promise),
      )
    )
      return null
    return responses.map((result) => {
      const cards = result.items.map((raw) => ({
        raw,
        key: result.id + ":" + getModelItemKey(raw),
      }))
      return { ...result, cards }
    })
  }, [responses])
  useEffect(() => {
    if (!results) void Promise.all(responses).then(setResponses)
  }, [results, responses])
  if (!results) return <p role="status">Loading mock responses…</p>
  const keys = results.flatMap((result) => result.cards.map((card) => card.key))
  const toggle = (key: string) =>
    setExpanded((previous) =>
      previous.includes(key)
        ? previous.filter((k) => k !== key)
        : [...previous, key],
    )
  const failures = results.filter((result) => result.failed)
  const covered = new Set(
    results
      .filter((result) => result.items.length)
      .map((result) => result.site),
  )
  const missing: SiteType[] = []
  const unsupported: SiteType[] = []
  const managed: SiteType[] = []
  for (const site of expected) {
    if (!isAccountSiteType(site)) managed.push(site)
    else if (
      resolveModelListAccountSourceReadiness({ siteType: site }).route ===
      MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported
    )
      unsupported.push(site)
    else if (!results.some((result) => result.site === site)) missing.push(site)
  }
  const notApplicable = unsupported.length + managed.length
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm">
          {results.length - failures.length}/{results.length}{" "}
          {results.length === 1 ? "scenario" : "scenarios"} loaded ·{" "}
          {keys.length} {keys.length === 1 ? "card" : "cards"} · {covered.size}/
          {expected.length - notApplicable} applicable{" "}
          {expected.length - notApplicable === 1 ? "site" : "sites"} ·{" "}
          {missing.length} missing · {failures.length} failed · {notApplicable}{" "}
          not applicable
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setExpanded(keys.flatMap((key) => [key, "ref:" + key]))
            }
          >
            Expand all
          </Button>
          <Button size="sm" variant="outline" onClick={() => setExpanded([])}>
            Collapse all
          </Button>
        </div>
      </div>
      <LocalModelActions.Provider value={localActions}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(28rem,45%)),1fr))] items-start gap-4">
          {results.map(({ id, title, variant, failed, cards }) =>
            failed ? (
              <p
                data-sample={id}
                key={id}
                role="alert"
                className="text-destructive"
              >
                MOCK · {title} · Parse failed ({id})
              </p>
            ) : !cards.length ? (
              <p data-sample={id} key={id}>
                MOCK · {title} · Expected empty catalog
              </p>
            ) : (
              cards.map(({ key, raw }) => (
                <SampleCard
                  key={key}
                  id={id}
                  raw={raw}
                  variant={variant}
                  expanded={expanded.includes(key)}
                  toggle={() => toggle(key)}
                  referenceExpansion={{
                    expanded: expanded.includes("ref:" + key),
                    onExpand: () => toggle("ref:" + key),
                  }}
                />
              ))
            ),
          )}
        </div>
      </LocalModelActions.Provider>
      <div className="space-y-1 text-xs wrap-anywhere text-muted-foreground">
        {unsupported.length > 0 && (
          <p>MOCK · No account model source · {unsupported.join(", ")}</p>
        )}
        {managed.length > 0 && (
          <p>MOCK · Management only · {managed.join(", ")}</p>
        )}
        {missing.length > 0 && (
          <p>MOCK · Missing response · {missing.join(", ")}</p>
        )}
      </div>
    </>
  )
}

/** Scope changes remount local card state. A site filter searches across all shapes. */
export default function ModelCardSamples({
  samples,
}: {
  samples: readonly ModelCardSample[]
}) {
  const [shape, setShape] = useState("")
  const [site, setSite] = useState("")
  const [reset, setReset] = useState(0)
  const selected = shapes.find(([id]) => id === shape)
  const expected = site
    ? sites.filter((value) => value === site)
    : selected
      ? selected[1].sites
      : samples === mixedSamples
        ? sites
        : [...new Set(samples.map((id) => modelCardFixtures[id].site))]
  const visible =
    site || selected
      ? mixedSamples.filter((id) =>
          expected.includes(modelCardFixtures[id].site),
        )
      : samples
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select
          aria-label="Mock card shape"
          className="max-w-full rounded-md border bg-card px-2 py-1"
          value={site ? "focused" : shape}
          onChange={(event) => {
            setShape(event.target.value)
            setSite("")
          }}
        >
          {site && (
            <option value="focused" disabled>
              All shapes for site
            </option>
          )}
          <option value="">
            {samples === mixedSamples ? "All shapes" : "Selected samples"}
          </option>
          {shapes.map(([id, { label }]) => (
            <option key={id} value={id}>
              {id} · {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Mock site"
          className="max-w-full rounded-md border bg-card px-2 py-1"
          value={site}
          onChange={(event) => setSite(event.target.value)}
        >
          <option value="">All sites</option>
          {sites.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setReset((value) => value + 1)}
        >
          Reset cards
        </Button>
      </div>
      <SampleGrid
        key={[shape, site, reset].join(":")}
        samples={visible}
        expected={expected}
      />
    </>
  )
}
