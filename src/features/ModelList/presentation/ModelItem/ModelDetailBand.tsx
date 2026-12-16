import { useId, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { cn } from "~/lib/utils"

import { ModelExternalLink } from "../ModelCardActions"

/** A named section of the expanded card, numbered in visible reading order. */
export function ModelDetailBand({
  title,
  actions,
  divided,
  children,
  className,
  id,
}: {
  title: ReactNode
  actions?: ReactNode
  divided?: boolean
  children: ReactNode
  className?: string
  id?: string
}) {
  const heading = useId()
  return (
    <section
      id={id}
      aria-labelledby={heading}
      className={cn(
        "min-w-0 space-y-density-2 text-xs [counter-increment:model-band]",
        divided &&
          "not-first:border-t not-first:border-border-subtle not-first:pt-density-3",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-density-1-5">
        <h4
          id={heading}
          className="flex min-w-0 items-center gap-1.5 font-semibold wrap-anywhere text-secondary-foreground"
        >
          <span
            aria-hidden="true"
            className="inline-grid size-4 shrink-0 place-items-center rounded-full bg-primary-soft text-link before:content-[counter(model-band)]"
          />
          {title}
        </h4>
        {actions}
      </div>
      {children}
    </section>
  )
}

/** Keep the source action at the trailing edge of its own pricing scope. */
export function ModelPricingSource({
  url,
  collected,
  label,
}: {
  url?: string
  collected?: string
  label?: string
}) {
  const { t } = useTranslation("modelList")
  if (!url && !collected && !label) return null
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-density-1 text-xs text-muted-foreground">
      {label && <span className="wrap-anywhere">{label}</span>}
      {collected && (
        <span className="wrap-anywhere">
          {t("scenario.collected", { time: collected })}
        </span>
      )}
      {url && (
        <ModelExternalLink
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="ms-auto inline-flex items-center gap-1 text-link underline-offset-2 hover:underline"
        >
          {t("scenario.source")}
          <WorkflowTransitionIcon
            className="size-3 shrink-0"
            aria-hidden="true"
          />
        </ModelExternalLink>
      )}
    </div>
  )
}
