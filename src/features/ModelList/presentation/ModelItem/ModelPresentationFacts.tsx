import { Badge } from "~/components/ui"
import { cn } from "~/lib/utils"
import {
  MODEL_DISPLAY_FACT_TYPES,
  MODEL_DISPLAY_NUMBER_UNITS,
  MODEL_DISPLAY_PRICE_UNITS,
  MODEL_PRESENTATION_SUMMARY_LAYOUTS,
  type ModelDisplayFact,
  type ModelPresentation,
} from "~/services/models/modelDisplayFacts"

import { ModelExternalLink } from "../ModelCardActions"
import { ModelDetailBand } from "./ModelDetailBand"
import { ModelPriceTable } from "./ModelPriceTable"
import { ModelRateGrid } from "./ModelQuoteLayout"
import { useModelDisplayFactText } from "./useModelDisplayFactText"

/** Renders one typed model display fact value. */
function ModelDisplayFactValue({ fact }: { fact: ModelDisplayFact }) {
  const {
    formatDate,
    formatDuration,
    formatNumber,
    formatPercent,
    formatPrice,
    formatPriceCondition,
    resolveLabel,
    t,
  } = useModelDisplayFactText()

  switch (fact.type) {
    case MODEL_DISPLAY_FACT_TYPES.PriceTable:
      return <ModelPriceTable fact={fact} />
    case MODEL_DISPLAY_FACT_TYPES.Text:
      return (
        <span className="break-words">
          {typeof fact.value === "string"
            ? fact.value
            : resolveLabel(fact.value)}
          {fact.unit === MODEL_DISPLAY_PRICE_UNITS.Request &&
            `/${t("modelList:scenario.requestUnit")}`}
        </span>
      )
    case MODEL_DISPLAY_FACT_TYPES.TokenQuantity:
      return (
        <span>
          {t("modelList:displayFacts.tokenCount", {
            count: fact.value,
            formattedCount: formatNumber(fact.value),
          })}
        </span>
      )
    case MODEL_DISPLAY_FACT_TYPES.StringList:
      return (
        <ul className="flex min-w-0 flex-wrap gap-x-1 gap-y-density-1">
          {fact.values.map((value) => (
            <li key={value} className="max-w-full min-w-0">
              <Badge
                variant={value === fact.currentValue ? "default" : "secondary"}
                size="sm"
                className="max-w-full break-all"
              >
                {value === fact.currentValue
                  ? t("modelList:displayFacts.currentValue", { value })
                  : value}
              </Badge>
            </li>
          ))}
        </ul>
      )
    case MODEL_DISPLAY_FACT_TYPES.Boolean:
      return (
        <span>
          {fact.value
            ? t("modelList:displayFacts.boolean.yes", { defaultValue: "Yes" })
            : t("modelList:displayFacts.boolean.no", { defaultValue: "No" })}
        </span>
      )
    case MODEL_DISPLAY_FACT_TYPES.Number:
      if (fact.unit === MODEL_DISPLAY_NUMBER_UNITS.Percent)
        return <span>{formatPercent(fact.value)}</span>
      if (fact.unit === MODEL_DISPLAY_NUMBER_UNITS.Millisecond)
        return <span>{formatDuration(fact.value)}</span>
      return <span>{formatNumber(fact.value)}</span>
    case MODEL_DISPLAY_FACT_TYPES.Date:
      return <time dateTime={fact.value}>{formatDate(fact.value)}</time>
    case MODEL_DISPLAY_FACT_TYPES.Link:
      return (
        <ModelExternalLink
          href={fact.href}
          target="_blank"
          rel="noreferrer noopener"
          className="break-all text-theme-600 underline-offset-2 hover:underline dark:text-theme-400"
        >
          {resolveLabel(fact.text)}
        </ModelExternalLink>
      )
    case MODEL_DISPLAY_FACT_TYPES.CurrencyPrice:
      return <span>{formatPrice(fact)}</span>
    case MODEL_DISPLAY_FACT_TYPES.PriceOverrides:
      return (
        <ol className="space-y-density-3">
          {fact.overrides.map((override, index) => (
            <li
              key={`${override.conditions.map(formatPriceCondition).join(":")}:${index}`}
              className="rounded-md border border-warning-border bg-warning-soft px-2 py-density-2"
            >
              <ul className="mb-density-1 list-disc space-y-0.5 pl-5 text-xs text-warning-text">
                {override.conditions.map((condition) => {
                  const conditionText = formatPriceCondition(condition)
                  return <li key={conditionText}>{conditionText}</li>
                })}
              </ul>
              <ul className="space-y-density-1">
                {override.prices.map((price) => (
                  <li
                    key={`${price.label.translationKey ?? price.label.fallback}:${price.unit}`}
                    className="flex min-w-0 flex-wrap justify-between gap-x-3"
                  >
                    <span className="break-words">
                      {resolveLabel(price.label)}
                    </span>
                    <span className="font-medium break-all">
                      {formatPrice(price)}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )
    case MODEL_DISPLAY_FACT_TYPES.BenchmarkList:
      return (
        <div className="max-w-full overflow-x-auto">
          <table
            aria-label={resolveLabel(fact.label)}
            className="w-full min-w-[32rem] border-collapse text-left text-xs"
          >
            <thead className="whitespace-nowrap">
              <tr>
                <th className="pr-3 pb-density-1">
                  {t("modelList:displayFacts.benchmarkTable.arena", {
                    defaultValue: "Arena",
                  })}
                </th>
                <th className="pr-3 pb-density-1">
                  {t("modelList:displayFacts.benchmarkTable.category", {
                    defaultValue: "Category",
                  })}
                </th>
                <th className="pr-3 pb-density-1">
                  {t("modelList:displayFacts.benchmarkTable.score", {
                    defaultValue: "Score",
                  })}
                </th>
                <th className="pr-3 pb-density-1">
                  {t("modelList:displayFacts.benchmarkTable.rank", {
                    defaultValue: "Rank",
                  })}
                </th>
                <th className="pb-density-1">
                  {t("modelList:displayFacts.benchmarkTable.winRate", {
                    defaultValue: "Win rate",
                  })}
                </th>
              </tr>
            </thead>
            <tbody>
              {fact.entries.map((entry) => (
                <tr key={`${entry.arena}:${entry.category}`}>
                  <td className="border-t py-density-1 pr-3 wrap-anywhere">
                    {entry.arena}
                  </td>
                  <td className="border-t py-density-1 pr-3 wrap-anywhere">
                    {entry.category}
                  </td>
                  <td className="border-t py-density-1 pr-3">
                    {formatNumber(entry.score)}
                  </td>
                  <td className="border-t py-density-1 pr-3">
                    {formatNumber(entry.rank)}
                  </td>
                  <td className="border-t py-density-1">
                    {formatPercent(entry.winRatePercent)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

/** Renders one labelled model display fact. */
function ModelDisplayFactItem({
  fact,
  inline = false,
  details = false,
}: {
  fact: ModelDisplayFact
  inline?: boolean
  details?: boolean
}) {
  const { resolveLabel } = useModelDisplayFactText()

  const fullWidth =
    fact.type === MODEL_DISPLAY_FACT_TYPES.PriceTable ||
    (details &&
      (fact.type === MODEL_DISPLAY_FACT_TYPES.BenchmarkList ||
        fact.type === MODEL_DISPLAY_FACT_TYPES.PriceOverrides ||
        (fact.type === MODEL_DISPLAY_FACT_TYPES.StringList &&
          fact.values.length > 3)))

  return (
    <div
      data-testid="model-display-fact"
      className={
        inline
          ? "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-density-1"
          : cn("min-w-0 space-y-density-1", fullWidth && "col-span-full")
      }
    >
      <dt
        className={
          fact.type === MODEL_DISPLAY_FACT_TYPES.PriceTable
            ? "sr-only"
            : "shrink-0 text-xs font-medium text-muted-foreground"
        }
      >
        {resolveLabel(fact.label)}
      </dt>
      <dd
        className={cn(
          "min-w-0 text-secondary-foreground",
          details ? "wrap-anywhere tabular-nums" : "text-sm",
        )}
      >
        <ModelDisplayFactValue fact={fact} />
      </dd>
    </div>
  )
}

/** Renders provider-selected summary facts for a model row. */
export function ModelPresentationSummary({
  presentation,
}: {
  presentation?: ModelPresentation
}) {
  const facts = presentation?.summaryFacts ?? []
  if (facts.length === 0) return null
  const inline =
    presentation?.summaryLayout === MODEL_PRESENTATION_SUMMARY_LAYOUTS.Inline

  return (
    <dl
      className={
        inline
          ? "mt-density-2 flex min-w-0 flex-wrap gap-x-4 gap-y-density-2"
          : "mt-density-2 grid min-w-0 grid-cols-1 gap-x-2 gap-y-density-2 sm:grid-cols-2 lg:grid-cols-3"
      }
    >
      {facts.map((fact, index) => (
        <ModelDisplayFactItem
          key={`${fact.label.translationKey ?? fact.label.fallback}:${index}`}
          fact={fact}
          inline={inline}
        />
      ))}
    </dl>
  )
}

/** Renders provider-selected detail sections for an expanded model row. */
export function ModelPresentationDetails({
  presentation,
}: {
  presentation?: ModelPresentation
}) {
  const { resolveLabel } = useModelDisplayFactText()
  const sections = (presentation?.sections ?? []).filter(
    (section) => section.facts.length > 0,
  )
  if (sections.length === 0) return null

  return (
    <div
      data-testid="model-presentation-details"
      className="flex flex-wrap gap-x-6 gap-y-density-3"
    >
      {sections.map((section) => {
        const hasTable = section.facts.some(
          ({ type }) =>
            type === MODEL_DISPLAY_FACT_TYPES.PriceTable ||
            type === MODEL_DISPLAY_FACT_TYPES.BenchmarkList,
        )
        return (
          <ModelDetailBand
            key={section.id}
            title={resolveLabel(section.label)}
            className={cn(
              "basis-full border-t border-border-subtle pt-density-3",
              !hasTable && "@min-[720px]/disclosure:flex-[1_1_45%]",
            )}
          >
            <ModelRateGrid facts>
              {section.facts.map((fact, index) => (
                <ModelDisplayFactItem
                  key={`${fact.label.translationKey ?? fact.label.fallback}:${index}`}
                  fact={fact}
                  details
                />
              ))}
            </ModelRateGrid>
          </ModelDetailBand>
        )
      })}
    </div>
  )
}
