import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { InlineMessage, NoticeActionButton } from "~/components/ui"
import type { VerificationModelSwitch } from "~/features/Verification/api/useVerificationModelSwitch"
import { useVerificationModel } from "~/features/Verification/api/VerificationModelContext"
import {
  pickDefaultVerificationModelId,
  type ApiVerificationApiType,
} from "~/services/verification/aiApiVerification"
import { getApiVerificationApiTypeLabel } from "~/services/verification/aiApiVerification/i18n"

/** Compare aliases for suggestions only. Exact IDs retain case, prefix and suffix. */
function family(id: string) {
  return id
    .toLowerCase()
    .replace(/^[^/]+\//, "")
    .replaceAll(".", "-")
    .replace(/-(?:\d{4}-?\d{2}-?\d{2}|preview.*|latest)$/, "")
}

/** Prefer normalized aliases over broader dash-delimited family matches. */
function findVariants(id: string, ids: readonly string[]) {
  const target = family(id)
  if (!target) return []
  const aliases: string[] = []
  const related: string[] = []
  for (const candidate of ids) {
    const name = family(candidate)
    if (name === target) aliases.push(candidate)
    else if (
      related.length < 3 &&
      name &&
      (name.startsWith(target + "-") || target.startsWith(name + "-"))
    )
      related.push(candidate)
    if (aliases.length === 3) break
  }
  return [...aliases, ...related].slice(0, 3)
}

type ModelCheckProps = {
  apiType: ApiVerificationApiType
  modelId: string
  modelSwitch: VerificationModelSwitch
  ids: readonly string[]
  loading: boolean
  failed: boolean
  fetched: boolean
  labelOrdinaryLookup?: boolean
  incomplete?: boolean
  keySuggestions?: boolean
  hideStatus?: boolean
  disabled: boolean
  onChange: (id: string) => void
  onRetry?: () => void
  onBrowse?: () => void
}

/** Keep recommendations separate from the actual catalog, including its count and empty state. */
export function useVerificationModelPicker(
  props: Omit<ModelCheckProps, "onBrowse"> & { choices?: readonly string[] },
) {
  const { ids, choices = ids, modelSwitch, modelId } = props
  const { t } = useTranslation("aiApiVerification")
  const [open, onOpenChange] = useState(false)
  const variants = useMemo(
    () =>
      modelId.trim() && !choices.includes(modelId.trim())
        ? findVariants(modelId.trim(), choices)
        : [],
    [modelId, choices],
  )
  const options = useMemo(() => {
    const pinned = new Map<string, string>()
    if (modelSwitch.remembered)
      pinned.set(modelSwitch.remembered, t("verifyDialog.modelCheck.lastUsed"))
    for (const id of variants) {
      if (!pinned.has(id)) pinned.set(id, t("verifyDialog.modelCheck.related"))
    }
    return [
      ...Array.from(pinned, ([value, label]) => ({
        value,
        label: value,
        suffix: (
          <span className="shrink-0 text-xs text-muted-foreground">
            {label}
          </span>
        ),
      })),
      ...choices
        .filter((value) => !pinned.has(value))
        .map((value) => ({ value, label: value })),
    ]
  }, [choices, modelSwitch.remembered, t, variants])
  return {
    picker: {
      options,
      open,
      onOpenChange,
      // An unlisted ID is still the value that will be sent with the request.
      className: modelId.trim() ? "text-foreground" : undefined,
    },
    feedback: (
      <VerificationModelFeedback
        {...props}
        onBrowse={() => onOpenChange(true)}
        variants={choices === ids ? variants : undefined}
      />
    ),
  }
}

/** Show what the available list establishes without requiring a match to run. */
export function VerificationModelFeedback({
  apiType,
  modelId,
  modelSwitch,
  ids,
  loading,
  failed,
  fetched,
  labelOrdinaryLookup,
  incomplete,
  keySuggestions,
  disabled,
  onChange,
  onRetry,
  onBrowse,
  variants,
  hideStatus = false,
}: ModelCheckProps & { variants?: string[] }) {
  const { t } = useTranslation("aiApiVerification")
  const modelsOnly = useVerificationModel()?.modelsOnly
  const id = modelId.trim()
  const protocol = getApiVerificationApiTypeLabel(t, apiType)
  const args = {
    model: id,
    protocol:
      labelOrdinaryLookup && (failed || (fetched && !ids.length))
        ? `${protocol} (${t("verifyDialog.requestProfiles.default")})`
        : protocol,
  }
  const { carried, remembered } = modelSwitch
  const checkList = keySuggestions && onRetry && (
    <NoticeActionButton disabled={disabled} onClick={onRetry}>
      {t("verifyDialog.modelCheck.check")}
    </NoticeActionButton>
  )

  /** A missing model is actionable only when a list was actually returned. */
  function status() {
    if (hideStatus) return null
    // A truncated list may have returned no usable ID to prefill.
    if (!id && (!incomplete || failed || loading)) return null
    if (loading && carried !== id) return null
    if (loading)
      return (
        <InlineMessage size="sm" tone="info">
          {t("verifyDialog.modelCheck.loading", args)}
        </InlineMessage>
      )
    const empty = !ids.length && !incomplete
    if (failed || (fetched && empty)) {
      return (
        <InlineMessage
          size="sm"
          role={failed ? "alert" : "status"}
          tone={failed ? "warning" : "neutral"}
        >
          {modelsOnly
            ? failed
              ? t("verifyDialog.modelCheck.inventoryFailed", args)
              : t("verifyDialog.summaries.noModelsReturned")
            : failed
              ? t("verifyDialog.modelCheck.failed", args)
              : t("verifyDialog.modelCheck.empty", args)}{" "}
          {onRetry && (
            <NoticeActionButton disabled={disabled} onClick={onRetry}>
              {t("verifyDialog.modelCheck.retry")}
            </NoticeActionButton>
          )}
        </InlineMessage>
      )
    }
    if (empty) {
      return carried && checkList ? (
        <InlineMessage size="sm" tone="info">
          {t("verifyDialog.modelCheck.unchecked", args)} {checkList}
        </InlineMessage>
      ) : null
    }
    if (ids.includes(id)) {
      if (!keySuggestions) return null
      return carried === id || checkList ? (
        <InlineMessage size="sm" tone="info">
          {t("verifyDialog.modelCheck.suggested", args)} {checkList}
        </InlineMessage>
      ) : null
    }
    const variant = (variants ?? findVariants(id, ids))[0]
    const suggestion = variant ?? pickDefaultVerificationModelId(ids)
    return (
      <InlineMessage size="sm" tone="warning">
        {incomplete &&
          labelOrdinaryLookup &&
          `(${t("verifyDialog.requestProfiles.default")}) `}
        {incomplete
          ? t("modelsResult.truncated", { total: ids.length })
          : keySuggestions
            ? t("verifyDialog.modelCheck.notSuggested", args)
            : modelsOnly
              ? t("modelsResult.inventoryMissing", args)
              : variant && variant !== remembered
                ? t("verifyDialog.modelCheck.variant", args)
                : t("verifyDialog.modelCheck.missing", args)}
        <div className="flex flex-wrap gap-x-3">
          {suggestion && suggestion !== remembered && (
            <NoticeActionButton
              className="min-w-0 text-start wrap-anywhere"
              disabled={disabled}
              onClick={() => onChange(suggestion)}
            >
              {t("verifyDialog.modelCheck.use", { model: suggestion })}
            </NoticeActionButton>
          )}
          {checkList}
          {incomplete && onRetry && (
            <NoticeActionButton disabled={disabled} onClick={onRetry}>
              {t("verifyDialog.modelCheck.retry")}
            </NoticeActionButton>
          )}
          {onBrowse && ids.length > 0 && (
            <NoticeActionButton disabled={disabled} onClick={onBrowse}>
              {t("verifyDialog.modelCheck.browse")}
            </NoticeActionButton>
          )}
        </div>
      </InlineMessage>
    )
  }

  return (
    <>
      {status()}
      {remembered && (
        <InlineMessage size="sm" tone="info">
          {t("verifyDialog.modelCheck.previous", { protocol })}{" "}
          <NoticeActionButton
            className="max-w-full text-start wrap-anywhere"
            disabled={disabled}
            onClick={() => onChange(remembered)}
          >
            {remembered}
          </NoticeActionButton>
        </InlineMessage>
      )}
    </>
  )
}

/** Explain only the test state that the switch actually cleared. */
export function VerificationResetNote({
  resultsReset,
  enhancementReset,
}: VerificationModelSwitch) {
  const { t } = useTranslation("aiApiVerification")
  if (!resultsReset && !enhancementReset) return null
  return (
    <InlineMessage size="sm" className="mt-density-2">
      {resultsReset && t("verifyDialog.modelCheck.resultsReset")}{" "}
      {enhancementReset && t("verifyDialog.modelCheck.enhancementReset")}
    </InlineMessage>
  )
}
