import type { TFunction } from "i18next"
import { ChevronDown, Copy, Locate, Search } from "lucide-react"
import {
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEventHandler,
} from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  CollapsibleSection,
  Heading6,
  InlineMessage,
  Input,
  SegmentedControl,
} from "~/components/ui"
import { ModelVendorMark } from "~/features/ModelList/presentation/ModelVendorMark"
import { useVerificationModel } from "~/features/Verification/api/VerificationModelContext"
import { VerificationOutputText } from "~/features/Verification/api/VerificationOutputText"
import { MODEL_VENDOR_EVIDENCE_KINDS } from "~/services/models/modelDescriptor"
import { modelMetadataService } from "~/services/models/modelMetadata"
import {
  aggregateModelVendors,
  resolveModelVendorCandidate,
} from "~/services/models/modelVendor"
import { getApiVerificationApiTypeLabel } from "~/services/verification/aiApiVerification/i18n"
import {
  MODEL_TEST_MODALITIES,
  resolveModelTestModality,
  type ModelTestModality,
} from "~/services/verification/aiApiVerification/modelModality"
import {
  MODEL_IDS_PREVIEW_LIMIT,
  MODEL_LIST_FAILURE_KINDS,
  readModelsProbeOutput,
  type ModelsProbeOutput,
} from "~/services/verification/aiApiVerification/modelsProbeOutput"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_STATUSES,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification/types"
import { sanitizeSensitiveErrorText } from "~/utils/core/sanitizeSensitiveErrorText"

import { getModelsProbeFailurePresentation } from "./modelsProbeFailurePresentation"
import { ModelsProbeModelRow } from "./ModelsProbeModelRow"
import { VerificationSelectionContext } from "./VerificationSelectionContext"

const MODELS_PER_PAGE = 50
const FIRST_GROUP_PREVIEW = 5
const GROUPING_OPTIONS = ["modality", "vendor", "source"] as const

const MODALITIES: ModelTestModality[] = [
  MODEL_TEST_MODALITIES.Text,
  MODEL_TEST_MODALITIES.Image,
  MODEL_TEST_MODALITIES.Embedding,
  MODEL_TEST_MODALITIES.Rerank,
  MODEL_TEST_MODALITIES.Video,
  MODEL_TEST_MODALITIES.Decision,
]

const MODALITY_COLOR_VARS: Record<ModelTestModality, string> = {
  text: "--chart-1",
  image: "--chart-2",
  embedding: "--chart-3",
  video: "--chart-4",
  rerank: "--chart-5",
  decision: "--neutral-indicator",
}

/** Presents live model inventory data and actions in the shared probe detail. */
export function ModelsProbeResult({
  result,
  onRetry,
  onManageModelKey,
}: {
  result: ApiVerificationProbeResult
  onRetry?: MouseEventHandler<HTMLButtonElement>
  onManageModelKey?: () => void
}) {
  const { t } = useTranslation("aiApiVerification")
  const modelContext = useVerificationModel()
  const selection = useContext(VerificationSelectionContext)
  const rowRefs = useRef(new Map<string, HTMLElement>())
  const requestDetailsRef = useRef<HTMLDivElement>(null)
  const [locatedModel, setLocatedModel] = useState<string | null>(null)
  const [copiedModel, setCopiedModel] = useState<{ id: string } | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const output = useMemo(
    () => readModelsProbeOutput(result.output),
    [result.output],
  )
  const { models, suggestedModelId } = output
  const [query, setQuery] = useState("")
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase())
  const [modality, setModality] = useState<ModelTestModality | "all">("all")
  const [grouping, setGrouping] =
    useState<(typeof GROUPING_OPTIONS)[number]>("modality")
  const groupingLabels = {
    modality: t("modelsResult.group.modality"),
    vendor: t("modelsResult.group.vendor"),
    source: t("modelsResult.group.source"),
  }
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [manualModelId, setManualModelId] = useState("")
  const [feedback, setFeedback] = useState("")
  const [groupViews, setGroupViews] = useState<
    Record<string, { open: boolean; limit: number }>
  >({})
  const protocolType =
    result.input &&
    typeof result.input === "object" &&
    "apiType" in result.input
      ? String(result.input.apiType)
      : "API"
  const apiType = Object.values(API_TYPES).find(
    (value) => value === protocolType,
  )
  const protocol = apiType
    ? getApiVerificationApiTypeLabel(t, apiType)
    : protocolType

  const enriched = useMemo(() => {
    const candidates = models.map((model) => {
      const identity = modelMetadataService.resolveModelIdentity(model.id)
      const metadata =
        identity.state === "resolved" ? identity.metadata : undefined
      const resolvedModality = resolveModelTestModality({
        modelId: model.id,
        modalities: metadata?.modalities,
        presentationKind: metadata?.type,
      })
      return {
        model,
        metadata,
        modality: resolvedModality,
        vendorCandidate: resolveModelVendorCandidate(
          {
            id: model.id,
            ...(model.ownedBy
              ? {
                  vendorEvidence: {
                    kind: MODEL_VENDOR_EVIDENCE_KINDS.RoutingProvider,
                    name: model.ownedBy,
                  },
                }
              : {}),
          },
          identity,
        ),
        vendor:
          model.ownedBy || metadata?.provider_id || t("modelsResult.other"),
      }
    })
    const { resolved } = aggregateModelVendors(
      candidates.map(({ vendorCandidate }) => vendorCandidate),
    )
    return candidates.map((entry, index) => {
      const resolvedVendor = resolved[index] ?? { state: "unknown" as const }
      return {
        ...entry,
        resolvedVendor,
        vendor:
          resolvedVendor.state === "resolved"
            ? resolvedVendor.label
            : entry.vendor,
      }
    })
  }, [models, t])

  const filtered = enriched.filter(
    ({ model, modality: itemModality, vendor }) => {
      const matchesQuery =
        !deferredQuery ||
        [model.id, model.displayName, model.ownedBy, vendor].some((value) =>
          value?.toLocaleLowerCase().includes(deferredQuery),
        )
      return matchesQuery && (modality === "all" || modality === itemModality)
    },
  )
  const grouped = (() => {
    if (grouping === "source")
      return [{ label: t("modelsResult.sourceOrder"), entries: filtered }]
    const groups = new Map<string, typeof filtered>()
    for (const entry of filtered) {
      const key = grouping === "modality" ? entry.modality : entry.vendor
      const entries = groups.get(key)
      if (entries) entries.push(entry)
      else groups.set(key, [entry])
    }
    return [...groups.entries()]
      .sort((left, right) => {
        const leftOther = left[0] === t("modelsResult.other")
        const rightOther = right[0] === t("modelsResult.other")
        return leftOther !== rightOther
          ? leftOther
            ? 1
            : -1
          : right[1].length - left[1].length
      })
      .map(([label, entries]) => ({ label, entries }))
  })()
  const isFiltering = Boolean(query.trim()) || modality !== "all"
  const groupHasHeading = grouping !== "source" && grouped.length > 1
  const visibleGroups = grouped.map((group, index) => {
    const view = groupViews[group.label]
    return {
      ...group,
      open:
        !groupHasHeading ||
        (view?.open ??
          (isFiltering || enriched.length <= MODELS_PER_PAGE || index === 0)),
      limit:
        view?.limit ??
        (groupHasHeading &&
        !isFiltering &&
        enriched.length > MODELS_PER_PAGE &&
        index === 0
          ? FIRST_GROUP_PREVIEW
          : MODELS_PER_PAGE),
    }
  })
  const visibleEntries = visibleGroups.flatMap(({ open, entries, limit }) =>
    open ? entries.slice(0, limit) : [],
  )

  useEffect(() => {
    if (!locatedModel || deferredQuery) return
    const row = rowRefs.current.get(locatedModel)
    if (!row) return
    row.scrollIntoView?.({ block: "center" })
    const timer = window.setTimeout(() => setLocatedModel(null), 1200)
    return () => window.clearTimeout(timer)
  }, [deferredQuery, locatedModel])

  useEffect(() => {
    if (!copiedModel) return
    const timer = window.setTimeout(() => setCopiedModel(null), 1500)
    return () => window.clearTimeout(timer)
  }, [copiedModel])

  const counts = MODALITIES.map((value) => ({
    value,
    count: enriched.filter((entry) => entry.modality === value).length,
  })).filter(({ count }) => count > 0)

  const toggleModality = (value: ModelTestModality | "all") => {
    setModality(value === modality ? "all" : value)
    setGroupViews({})
  }

  const copy = async (ids: string[]) => {
    try {
      await navigator.clipboard.writeText(ids.join("\n"))
      setFeedback(t("modelsResult.copied", { amount: ids.length }))
      return true
    } catch {
      setFeedback(t("modelsResult.copyFailed"))
      return false
    }
  }

  const locateModel = (modelId: string) => {
    const entry = enriched.find(({ model }) => model.id === modelId)
    if (!entry) return
    const label =
      grouping === "source"
        ? t("modelsResult.sourceOrder")
        : grouping === "vendor"
          ? entry.vendor
          : entry.modality
    const index = enriched
      .filter(
        (candidate) =>
          grouping === "source" ||
          (grouping === "vendor"
            ? candidate.vendor === entry.vendor
            : candidate.modality === entry.modality),
      )
      .indexOf(entry)
    setQuery("")
    setModality("all")
    setGroupViews((views) => ({
      ...views,
      [label]: {
        open: true,
        limit: Math.max(
          views[label]?.limit ?? MODELS_PER_PAGE,
          Math.ceil((index + 1) / MODELS_PER_PAGE) * MODELS_PER_PAGE,
        ),
      },
    }))
    setLocatedModel(modelId)
  }

  const selectModel = (modelId: string) => {
    modelContext?.onModelChange(modelId)
    setFeedback(t("modelsResult.selected", { model: modelId }))
  }
  const selectManualModel = () => {
    selectModel(manualModelId.trim())
    setManualModelId("")
  }
  const clearFilters = () => {
    setQuery("")
    setModality("all")
    setGroupViews({})
  }
  const openRequestDetails = () => {
    setDetailsOpen(true)
    requestDetailsRef.current?.scrollIntoView?.({ block: "nearest" })
  }
  const requestDetails = (
    <div ref={requestDetailsRef}>
      <RequestDetails
        result={result}
        output={output}
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
      />
    </div>
  )
  const settingsRecovery = (
    <div className="flex flex-wrap gap-1">
      <SettingsRecovery onOpen={selection?.openSettings} t={t} />
      {onManageModelKey ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onManageModelKey}
        >
          {t("verifyDialog.actions.manageModelKey")}
        </Button>
      ) : null}
    </div>
  )

  const empty =
    result.status === API_VERIFICATION_PROBE_STATUSES.Fail &&
    output.failureKind === MODEL_LIST_FAILURE_KINDS.Empty
  const manualInput = (
    <ManualModelInput
      value={manualModelId}
      onChange={setManualModelId}
      onSubmit={selectManualModel}
    />
  )

  if (result.summaryKey === "verifyDialog.summaries.stopped")
    return (
      <InlineMessage tone="neutral" role="status">
        <p className="font-medium text-foreground">
          {t("verifyDialog.summaries.stopped")}
        </p>
      </InlineMessage>
    )

  if (result.status === API_VERIFICATION_PROBE_STATUSES.Unsupported)
    return (
      <div className="space-y-2 text-sm">
        <InlineMessage tone="neutral" role="note">
          <p className="font-medium text-foreground">
            {t("modelsResult.unsupported")}
          </p>
          <p className="mt-1 text-muted-foreground">
            {t("modelsResult.switchApiType")}
          </p>
        </InlineMessage>
        {manualInput}
        {settingsRecovery}
        <SelectionFeedback feedback={feedback} />
        {requestDetails}
      </div>
    )

  if (result.status === API_VERIFICATION_PROBE_STATUSES.Fail && !empty) {
    const failure = getModelsProbeFailurePresentation(
      result,
      output,
      protocol,
      apiType === API_TYPES.OPENAI_COMPATIBLE || apiType === API_TYPES.OPENAI,
      t,
    )
    return (
      <div className="space-y-2 text-sm">
        <InlineMessage
          tone={
            output.failureKind === MODEL_LIST_FAILURE_KINDS.Timeout
              ? "warning"
              : "destructive"
          }
          role="alert"
        >
          <p className="font-medium text-foreground">{failure.title}</p>
          <p className="mt-1 text-muted-foreground">{failure.recovery}</p>
          {failure.diagnostic ? (
            <p className="mt-1 break-words">{failure.diagnostic}</p>
          ) : null}
        </InlineMessage>
        {failure.allowManualInput ? manualInput : null}
        <div className="flex flex-wrap items-center gap-1">
          {settingsRecovery}
          {failure.showRequestDetails ? (
            <Button size="sm" variant="outline" onClick={openRequestDetails}>
              {t("modelsResult.viewRequestDetails")}
            </Button>
          ) : null}
        </div>
        <SelectionFeedback feedback={feedback} />
        {requestDetails}
      </div>
    )
  }

  if (empty || models.length === 0)
    return (
      <div className="space-y-3 text-sm">
        <InlineMessage tone="warning" role="status">
          <p className="font-medium text-foreground">
            {t("modelsResult.empty", { latency: result.latencyMs })}
          </p>
        </InlineMessage>
        <p className="text-muted-foreground">
          {t("modelsResult.emptyReasons")}
        </p>
        {manualInput}
        {settingsRecovery}
        <SelectionFeedback feedback={feedback} />
        {requestDetails}
      </div>
    )

  const selectedIncluded = enriched.some(
    ({ model }) => model.id === modelContext?.modelId,
  )
  const baseUrl =
    output.resolvedBaseUrl ??
    (result.input &&
    typeof result.input === "object" &&
    "baseUrl" in result.input
      ? String(result.input.baseUrl)
      : "")
  const displayBaseUrl = sanitizeSensitiveErrorText(baseUrl)
  const endpointPath =
    protocolType === API_TYPES.GOOGLE
      ? "/v1beta/models"
      : displayBaseUrl.includes("/v1")
        ? "/v1/models"
        : "/models"

  return (
    <div className="@container/models-result min-w-0 space-y-3 text-sm">
      <header className="space-y-2 border-b border-border-subtle pb-3">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <strong className="text-2xl font-semibold tabular-nums">
            {output.pagination?.truncated
              ? `${output.modelCount.toLocaleString()}+`
              : output.modelCount.toLocaleString()}
          </strong>
          <span className="text-muted-foreground">
            {t("modelsResult.available")}
          </span>
          <span
            className="min-w-0 basis-full text-xs break-words text-muted-foreground @min-[34rem]/models-result:ml-auto @min-[34rem]/models-result:basis-auto @min-[34rem]/models-result:text-right"
            title={displayBaseUrl}
          >
            {protocol} · GET {endpointPath}
            {output.fallbackApplied?.pathFallback
              ? ` · ${t("modelsResult.pathFallback")}`
              : ""}
            {output.fallbackApplied?.authFallback
              ? ` · ${t("modelsResult.authFallback")}`
              : ""}
          </span>
        </div>
        {counts.length > 1 ? (
          <div
            className="flex h-1.5 overflow-hidden rounded-full bg-surface-subtle"
            aria-label={t("modelsResult.modalityDistribution")}
          >
            {counts.map(({ value, count }) => (
              <button
                key={value}
                type="button"
                className="min-w-0 border-0 p-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                aria-label={getModalityLabel(value, t)}
                aria-pressed={modality === value}
                onClick={() => toggleModality(value)}
                style={{
                  width: `${(count / enriched.length) * 100}%`,
                  backgroundColor: `var(${MODALITY_COLOR_VARS[value]})`,
                  opacity: modality === "all" || modality === value ? 1 : 0.35,
                }}
              />
            ))}
          </div>
        ) : null}
        {counts.length > 1 ? (
          <div className="relative">
            <div
              className="flex gap-1 overflow-x-auto pb-1"
              aria-label={t("modelsResult.filterByModality")}
            >
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="shrink-0 rounded-full whitespace-nowrap aria-pressed:border-primary-soft-border aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-foreground"
                aria-pressed={modality === "all"}
                onClick={() => toggleModality("all")}
              >
                {t("modelsResult.all", { total: enriched.length })}
              </Button>
              {counts.map(({ value, count }) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="shrink-0 rounded-full whitespace-nowrap aria-pressed:border-primary-soft-border aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-foreground"
                  aria-pressed={modality === value}
                  onClick={() => toggleModality(value)}
                >
                  <span
                    aria-hidden="true"
                    className="mr-1.5 inline-block size-2 rounded-full"
                    style={{
                      backgroundColor: `var(${MODALITY_COLOR_VARS[value]})`,
                    }}
                  />
                  {getModalityLabel(value, t)} {count}
                </Button>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-background to-transparent @min-[24rem]/models-result:hidden"
            />
          </div>
        ) : null}
        {modelContext?.modelId ? (
          <div className="flex flex-wrap items-center gap-2 text-xs break-all text-muted-foreground">
            {selectedIncluded
              ? t("modelsResult.currentIncluded", {
                  model: modelContext.modelId,
                })
              : t("modelsResult.currentMissing", {
                  model: modelContext.modelId,
                })}
            {selectedIncluded ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => locateModel(modelContext!.modelId)}
              >
                <Locate aria-hidden="true" className="size-3.5" />
                {t("modelsResult.locate")}
              </Button>
            ) : null}
          </div>
        ) : suggestedModelId ? (
          <p className="flex flex-wrap items-center gap-2 text-xs">
            {t("modelsResult.suggested", { model: suggestedModelId })}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => selectModel(suggestedModelId)}
            >
              {t("modelsResult.useModel")}
            </Button>
          </p>
        ) : null}
      </header>

      {output.pagination?.partialError ? (
        <InlineMessage tone="warning" role="status" size="sm">
          <p className="font-medium text-foreground">
            {t("modelsResult.partialError", {
              pages: output.pagination.pagesFetched,
              failedPage:
                output.pagination.failedPage ??
                output.pagination.pagesFetched + 1,
            })}
          </p>
          {output.pagination.failureReason ? (
            <p className="break-all">
              {sanitizeSensitiveErrorText(output.pagination.failureReason)}
            </p>
          ) : null}
          <div className="mt-1 flex flex-wrap gap-1">
            {onRetry ? (
              <Button size="sm" variant="outline" onClick={onRetry}>
                {t("modelsResult.retryFullList")}
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={openRequestDetails}>
              {t("modelsResult.viewRequestDetails")}
            </Button>
          </div>
        </InlineMessage>
      ) : null}
      {output.pagination?.truncated ? (
        <InlineMessage tone="warning" role="status" size="sm">
          <p className="font-medium text-foreground">
            {t("modelsResult.truncated", { total: output.modelCount })}
          </p>
          {manualInput}
          {settingsRecovery}
        </InlineMessage>
      ) : null}
      {output.sanitization && output.sanitization.droppedInvalidCount > 0 ? (
        <p className="text-xs text-muted-foreground" role="status">
          {t("modelsResult.invalidItems", {
            dropped: output.sanitization.droppedInvalidCount,
          })}
        </p>
      ) : null}

      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <Input
          aria-label={t("modelsResult.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setQuery("")
          }}
          placeholder={t("modelsResult.search")}
          leftIcon={<Search className="size-3.5" />}
          onClear={() => setQuery("")}
          clearButtonLabel={t("modelsResult.clearSearch")}
          containerClassName="col-span-2 row-start-1 min-w-0 @min-[24rem]/models-result:col-span-1"
          size="sm"
        />
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="col-start-2 row-start-2 justify-self-end @min-[24rem]/models-result:row-start-1"
          aria-label={
            isFiltering
              ? t("modelsResult.copyFiltered", { total: filtered.length })
              : t("modelsResult.copyAll", { total: filtered.length })
          }
          onClick={() => void copy(filtered.map(({ model }) => model.id))}
        >
          <Copy aria-hidden="true" className="size-3.5" />
          <span className="hidden @min-[24rem]/models-result:inline">
            {isFiltering
              ? t("modelsResult.copyFiltered", { total: filtered.length })
              : t("modelsResult.copyAll", { total: filtered.length })}
          </span>
        </Button>
        <div className="col-span-1 col-start-1 row-start-2 flex min-w-0 flex-wrap items-center justify-between gap-2 @min-[24rem]/models-result:col-span-2 @min-[24rem]/models-result:row-start-2">
          <SegmentedControl
            value={grouping}
            options={GROUPING_OPTIONS.map((value) => ({
              value,
              label: groupingLabels[value],
            }))}
            onValueChange={(value) => {
              setGrouping(value)
              setGroupViews({})
            }}
            size="sm"
            layout="fit"
            className="flex-nowrap rounded-lg border border-border-subtle bg-muted/70 p-0.5"
          />
          {isFiltering ||
          filtered.length < enriched.length ||
          visibleGroups.some(
            ({ entries, open, limit }) => open && entries.length > limit,
          ) ? (
            <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
              {t("modelsResult.displaying", {
                shown: visibleEntries.length,
                total: enriched.length,
              })}
              {isFiltering ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    clearFilters()
                  }}
                >
                  {t("modelsResult.clearFilters")}
                </Button>
              ) : null}
            </span>
          ) : null}
        </div>
      </div>

      <div className="min-w-0">
        {visibleGroups.map(({ label, entries, open, limit }) => (
          <section key={label}>
            {groupHasHeading ? (
              <Heading6>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() =>
                    setGroupViews((views) => ({
                      ...views,
                      [label]: { open: !open, limit },
                    }))
                  }
                  className="flex w-full items-center justify-between border-y border-border-subtle bg-surface-subtle/70 px-2 py-1.5 text-left text-xs font-semibold text-secondary-foreground"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {grouping === "vendor" ? (
                      <ModelVendorMark
                        vendor={
                          entries[0]?.resolvedVendor ?? { state: "unknown" }
                        }
                        variant="compact"
                      />
                    ) : null}
                    {grouping === "modality"
                      ? getModalityLabel(label as ModelTestModality, t)
                      : label}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="text-2xs font-medium text-muted-foreground tabular-nums">
                      {entries.length}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-3.5 transition-transform ${open ? "" : "-rotate-90"}`}
                    />
                  </span>
                </button>
              </Heading6>
            ) : null}
            <div className="divide-y divide-border-subtle">
              {open
                ? entries
                    .slice(0, limit)
                    .map(
                      ({
                        model,
                        metadata,
                        modality: itemModality,
                        vendor,
                        resolvedVendor,
                      }) => (
                        <ModelsProbeModelRow
                          key={model.id}
                          model={model}
                          metadata={metadata}
                          modalityLabel={getModalityLabel(itemModality, t)}
                          vendor={vendor}
                          vendorMark={
                            <ModelVendorMark
                              vendor={resolvedVendor}
                              variant="compact"
                            />
                          }
                          showModality={grouping !== "modality"}
                          copied={copiedModel?.id === model.id}
                          located={locatedModel === model.id}
                          rowRef={(element) => {
                            if (element) rowRefs.current.set(model.id, element)
                            else rowRefs.current.delete(model.id)
                          }}
                          expanded={expanded.has(model.id)}
                          selected={modelContext?.modelId === model.id}
                          onToggle={() =>
                            setExpanded((current) => {
                              const next = new Set(current)
                              if (next.has(model.id)) {
                                next.delete(model.id)
                              } else {
                                next.add(model.id)
                              }
                              return next
                            })
                          }
                          onCopy={async () => {
                            if (await copy([model.id]))
                              setCopiedModel({ id: model.id })
                          }}
                          onSelect={() => selectModel(model.id)}
                        />
                      ),
                    )
                : null}
            </div>
            {open && entries.length > limit ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setGroupViews((views) => ({
                    ...views,
                    [label]: {
                      open: true,
                      limit: limit + nextGroupPageSize(limit),
                    },
                  }))
                }
              >
                {t("modelsResult.showMoreGroup", {
                  amount: Math.min(
                    nextGroupPageSize(limit),
                    entries.length - limit,
                  ),
                  group:
                    grouping === "modality"
                      ? getModalityLabel(label as ModelTestModality, t)
                      : label,
                })}
              </Button>
            ) : null}
          </section>
        ))}
        {filtered.length === 0 ? (
          <div className="py-6 text-center text-muted-foreground">
            <p>{t("modelsResult.noMatches", { query })}</p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={clearFilters}
            >
              {t("modelsResult.clearFilters")}
            </Button>
          </div>
        ) : null}
      </div>
      <SelectionFeedback feedback={feedback} />
      {visibleEntries.some(({ metadata }) => metadata) ? (
        <p className="text-xs text-muted-foreground">
          {t("modelsResult.referenceNotice")}
        </p>
      ) : null}
      {requestDetails}
    </div>
  )
}

/** Fill the current 50-model page after a short initial preview. */
function nextGroupPageSize(limit: number) {
  return MODELS_PER_PAGE - (limit % MODELS_PER_PAGE)
}

/** Keeps compact request and output diagnostics behind the existing disclosure. */
function RequestDetails({
  result,
  output,
  open,
  onOpenChange,
}: {
  result: ApiVerificationProbeResult
  output: ModelsProbeOutput
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation("aiApiVerification")
  return (
    <CollapsibleSection
      title={t("verifyDialog.generation.requestDetails")}
      open={open}
      onOpenChange={onOpenChange}
      buttonClassName="px-0 py-2"
      panelClassName="space-y-3 rounded-none border-0 bg-transparent px-0"
    >
      {result.input !== undefined ? (
        <section className="space-y-1">
          <Heading6 className="text-xs text-muted-foreground">
            {t("verifyDialog.details.input")}
          </Heading6>
          <VerificationOutputText
            text={JSON.stringify(result.input, null, 2)}
          />
        </section>
      ) : null}
      <section className="space-y-1">
        <Heading6 className="text-xs text-muted-foreground">
          {t("verifyDialog.details.output")}
        </Heading6>
        <VerificationOutputText
          text={JSON.stringify(
            {
              modelCount: output.modelCount,
              suggestedModelId: output.suggestedModelId,
              modelIdsPreview: output.modelIdsPreview.slice(
                0,
                MODEL_IDS_PREVIEW_LIMIT,
              ),
              omittedCount: Math.max(
                0,
                output.modelCount - output.modelIdsPreview.length,
              ),
              failureKind: output.failureKind,
              inferredHttpStatus: output.inferredHttpStatus,
              pagination: output.pagination,
              sanitization: output.sanitization,
              fallbackApplied: output.fallbackApplied,
            },
            null,
            2,
          )}
        />
      </section>
    </CollapsibleSection>
  )
}

/** Announces selection and clipboard feedback. */
function SelectionFeedback({ feedback }: { feedback: string }) {
  return feedback ? (
    <p
      className="text-xs text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      {feedback}
    </p>
  ) : null
}

/** Provides the workspace-owned configuration recovery action when available. */
function SettingsRecovery({
  onOpen,
  t,
}: {
  onOpen?: () => void
  t: TFunction<"aiApiVerification">
}) {
  return onOpen ? (
    <Button type="button" size="sm" variant="outline" onClick={onOpen}>
      {t("modelsResult.openSettings")}
    </Button>
  ) : null
}

/** Lets users proceed with an explicit model ID when discovery cannot help. */
function ManualModelInput({
  value,
  onChange,
  onSubmit,
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
}) {
  const { t } = useTranslation("aiApiVerification")
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (value.trim()) onSubmit()
      }}
    >
      <Input
        aria-label={t("modelsResult.manualModelId")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t("modelsResult.manualModelId")}
        className="min-w-0 flex-1"
      />
      <Button type="submit" size="sm" disabled={!value.trim()}>
        {t("modelsResult.useManual")}
      </Button>
    </form>
  )
}

/** Translates the shared modality taxonomy used by this probe and other tests. */
function getModalityLabel(
  modality: ModelTestModality,
  translate: TFunction<"aiApiVerification">,
) {
  switch (modality) {
    case MODEL_TEST_MODALITIES.Text:
      return translate("modelsResult.modalities.text")
    case MODEL_TEST_MODALITIES.Image:
      return translate("modelsResult.modalities.image")
    case MODEL_TEST_MODALITIES.Embedding:
      return translate("modelsResult.modalities.embedding")
    case MODEL_TEST_MODALITIES.Rerank:
      return translate("modelsResult.modalities.rerank")
    case MODEL_TEST_MODALITIES.Video:
      return translate("modelsResult.modalities.video")
    case MODEL_TEST_MODALITIES.Decision:
      return translate("modelsResult.modalities.decision")
  }
}
