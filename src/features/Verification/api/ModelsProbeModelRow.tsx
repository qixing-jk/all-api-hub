import { Check, ChevronDown, Copy } from "lucide-react"
import type { ReactNode, Ref } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import { ModelCapabilityBadges } from "~/features/ModelList/presentation/ModelItem/ModelCapabilityBadges"
import { formatContextTokens } from "~/features/Verification/api/contextTokenDisplay"
import type { ModelMetadata } from "~/services/models/modelMetadata/types"
import type { DiscoveredVerificationModel } from "~/services/verification/aiApiVerification/modelsProbeOutput"

/** Renders a model ledger row and its source-separated details. */
export function ModelsProbeModelRow({
  model,
  metadata,
  modalityLabel,
  vendor,
  vendorMark,
  showModality,
  copied,
  located,
  rowRef,
  expanded,
  selected,
  onToggle,
  onCopy,
  onSelect,
}: {
  model: DiscoveredVerificationModel
  metadata?: ModelMetadata
  modalityLabel: string
  vendor: string
  vendorMark: ReactNode
  showModality: boolean
  copied: boolean
  located: boolean
  rowRef: Ref<HTMLElement>
  expanded: boolean
  selected: boolean
  onToggle: () => void
  onCopy: () => void
  onSelect: () => void
}) {
  const { t } = useTranslation("aiApiVerification")
  const detailsId = `model-details-${encodeURIComponent(model.id)}`
  return (
    <article
      ref={rowRef}
      data-model-id={model.id}
      className={`${selected ? "border-l-2 border-primary bg-primary-soft/40 pl-2" : "px-2"} ${located ? "bg-primary-soft ring-2 ring-primary/50" : ""} transition-colors hover:bg-surface-subtle/80 motion-reduce:transition-none`}
    >
      <div className="@container/models-result grid min-w-0 grid-cols-[minmax(0,1fr)_2rem_minmax(4rem,auto)] items-center gap-x-1.5 py-1.5 @min-[24rem]/models-result:flex">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={onToggle}
          className="inline-flex min-w-0 items-center gap-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none @min-[24rem]/models-result:flex-1"
        >
          <ChevronDown
            aria-hidden="true"
            className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? "" : "-rotate-90"}`}
          />
          <span className="shrink-0 text-foreground" aria-label={vendor}>
            {vendorMark}
          </span>
          <span
            className="min-w-0 truncate font-mono text-xs font-medium"
            title={model.id}
          >
            {model.id}
          </span>
          {model.displayName && model.displayName !== model.id ? (
            <span className="hidden min-w-0 truncate text-xs text-muted-foreground @min-[38rem]/models-result:inline">
              {model.displayName}
            </span>
          ) : null}
        </button>
        {model.inputTokenLimit || metadata?.limits?.context ? (
          <span className="hidden text-xs text-muted-foreground tabular-nums @min-[24rem]/models-result:inline">
            {formatContextTokens(
              model.inputTokenLimit ?? metadata!.limits!.context!,
            )}
          </span>
        ) : null}
        {showModality ? (
          <span className="hidden text-xs text-muted-foreground @min-[24rem]/models-result:inline">
            {modalityLabel}
          </span>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="col-start-2 row-start-1 justify-self-center @min-[24rem]/models-result:col-auto @min-[24rem]/models-result:row-auto [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
          aria-label={t("modelsResult.copyModel", { model: model.id })}
          onClick={onCopy}
        >
          {copied ? (
            <Check
              aria-hidden="true"
              className="size-3.5 text-success-indicator"
            />
          ) : (
            <Copy aria-hidden="true" className="size-3.5" />
          )}
        </Button>
        {selected ? (
          <span
            aria-label={t("modelsResult.current")}
            className="col-start-3 row-start-1 inline-flex min-w-0 items-center justify-center gap-1 rounded-full bg-primary-soft px-1 py-1 text-xs font-medium text-primary-soft-foreground @min-[24rem]/models-result:col-auto @min-[24rem]/models-result:row-auto @min-[24rem]/models-result:min-w-[6.5rem] @min-[24rem]/models-result:px-2"
          >
            <Check aria-hidden="true" className="size-3.5" />
            <span className="hidden @min-[24rem]/models-result:inline">
              {t("modelsResult.current")}
            </span>
            <span className="@min-[24rem]/models-result:hidden">
              {t("modelsResult.currentShort")}
            </span>
          </span>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="col-start-3 row-start-1 min-w-0 justify-center px-1 @min-[24rem]/models-result:col-auto @min-[24rem]/models-result:row-auto @min-[24rem]/models-result:min-w-[6.5rem] @min-[24rem]/models-result:px-2 [@media(pointer:coarse)]:min-h-11"
            aria-label={t("modelsResult.useModel")}
            onClick={onSelect}
          >
            <span
              aria-hidden="true"
              className="hidden @min-[24rem]/models-result:inline"
            >
              {t("modelsResult.useModel")}
            </span>
            <span
              aria-hidden="true"
              className="@min-[24rem]/models-result:hidden"
            >
              {t("modelsResult.useModelShort")}
            </span>
          </Button>
        )}
      </div>
      {expanded ? (
        <div
          id={detailsId}
          className="space-y-2 border-t border-border-subtle bg-surface-subtle/50 px-3 py-2 text-xs"
        >
          <p className="font-medium">{t("modelsResult.upstreamFields")}</p>
          <dl className="grid min-w-0 gap-x-4 gap-y-1 sm:grid-cols-2">
            <Detail label="ID" value={model.id} />
            {model.ownedBy ? (
              <Detail label="owned_by" value={model.ownedBy} />
            ) : null}
            {model.created ? (
              <Detail
                label="created"
                value={new Date(
                  model.created < 1e12 ? model.created * 1000 : model.created,
                ).toLocaleString()}
              />
            ) : null}
            {model.displayName ? (
              <Detail label="display_name" value={model.displayName} />
            ) : null}
            {model.description ? (
              <Detail label="description" value={model.description} />
            ) : null}
            {model.inputTokenLimit ? (
              <Detail
                label="inputTokenLimit"
                value={model.inputTokenLimit.toLocaleString()}
              />
            ) : null}
            {model.outputTokenLimit ? (
              <Detail
                label="outputTokenLimit"
                value={model.outputTokenLimit.toLocaleString()}
              />
            ) : null}
            {model.supportedMethods?.length ? (
              <Detail
                label="supportedGenerationMethods"
                value={model.supportedMethods.join(", ")}
              />
            ) : null}
          </dl>
          {metadata ? (
            <div className="space-y-1 border-t border-border-subtle pt-2">
              <p className="font-medium">{t("modelsResult.localReference")}</p>
              <p>
                {metadata.modalities
                  ? `${t("modelsResult.input")}: ${metadata.modalities.input.join(" / ")} · ${t("modelsResult.output")}: ${metadata.modalities.output.join(" / ")}`
                  : t("modelsResult.referenceUnavailable")}
              </p>
              {metadata.limits?.context ? (
                <p>
                  {t("modelsResult.context")}:{" "}
                  {formatContextTokens(metadata.limits.context)}
                </p>
              ) : null}
              <ModelCapabilityBadges modelMetadata={metadata} />
              <p className="text-muted-foreground">
                {t("modelsResult.referenceNotice")}
              </p>
            </div>
          ) : (
            <p className="text-muted-foreground">
              {t("modelsResult.referenceUnavailable")}
            </p>
          )}
        </div>
      ) : null}
    </article>
  )
}

/** Renders one optional field in the model detail definition list. */
function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="inline text-muted-foreground">{label}: </dt>
      <dd className="inline break-words">{value}</dd>
    </div>
  )
}
