import { RefreshCw } from "lucide-react"
import { useId } from "react"

import { Button } from "~/components/ui"
import {
  feedbackToneStyles,
  type FeedbackTone,
} from "~/components/ui/feedbackTone"
import { cn } from "~/lib/utils"

import {
  IDENTITY_BATCH_STATES,
  IDENTITY_ROW_QUALITIES,
  type IdentityBatch,
} from "./identityBatchPresentation"

/**
 * Batch state comes from how many samples were usable; tone follows the
 * verdict too, so a 3/3 batch that is suspicious or inconclusive does not show
 * a green success check beside a warning or neutral header badge.
 */
const BATCH_TONES: Record<IdentityBatch["state"], FeedbackTone> = {
  [IDENTITY_BATCH_STATES.Complete]: "success",
  [IDENTITY_BATCH_STATES.Partial]: "warning",
  [IDENTITY_BATCH_STATES.Retry]: "destructive",
}

/** One slot per sample, colored by that request's own response quality. */
const SLOT_TONES = {
  [IDENTITY_ROW_QUALITIES.Valid]: "bg-success-indicator",
  [IDENTITY_ROW_QUALITIES.Noncompliant]: "bg-warning-indicator",
  [IDENTITY_ROW_QUALITIES.Transport]: "bg-destructive-indicator",
} as const

/**
 * The centered batch conclusion above the request list. A usable model result
 * takes the primary line when one exists; batch counts and retry stay
 * secondary. Tone stays in the icon, the sample slots and the retry action,
 * without a filled background panel.
 */
export function IdentityBatchSummary({
  batch,
  title,
  count,
  result,
  summary,
  note,
  hint,
  verdictTone,
  retry,
}: {
  batch: IdentityBatch
  title: string
  count: string
  /** The usable model result shown ahead of the batch status, when present. */
  result?: string
  summary?: string
  note?: string
  /** Additional limitation text shown under the conclusion. */
  hint?: string
  /** The verdict's own tone, overriding the batch state when they differ. */
  verdictTone?: FeedbackTone
  retry?: {
    label: string
    /** Secondary explanation, e.g. how many requests a retry resends. */
    note?: string
    onRetry: () => void
    disabled: boolean
  }
}) {
  const retryNoteId = useId()
  // A partial or retried batch always keeps its state tone; a complete batch
  // adopts the verdict tone (warning for suspicious, neutral for inconclusive).
  const tone =
    batch.state === IDENTITY_BATCH_STATES.Complete && verdictTone
      ? verdictTone
      : BATCH_TONES[batch.state]
  // Match VerificationResultMessage: only a destructive outcome is an alert.
  const alert = tone === "destructive"
  const { Icon, indicator } = feedbackToneStyles[tone]
  const slots = (
    <span aria-hidden="true" className="flex items-center gap-x-1">
      {batch.qualities.map((quality, index) => (
        <span
          key={index}
          className={cn("h-1.5 w-4 rounded-full", SLOT_TONES[quality])}
        />
      ))}
    </span>
  )
  return (
    <div
      role={alert ? "alert" : "status"}
      aria-live={alert ? "assertive" : "polite"}
      aria-atomic="true"
      data-verification-message=""
      data-tone={tone}
      data-batch-state={batch.state}
      className="flex flex-col items-center gap-y-density-2 py-density-4 text-center text-sm leading-relaxed"
    >
      <Icon aria-hidden="true" className={cn("size-6 shrink-0", indicator)} />
      {result ? (
        <>
          <p className="max-w-[60ch] text-base font-semibold text-foreground">
            {result}
          </p>
          <p className="flex flex-wrap items-center justify-center gap-x-density-2 gap-y-density-1 text-xs text-muted-foreground tabular-nums">
            <span>
              {title} · {count}
            </span>
            {slots}
          </p>
        </>
      ) : (
        <>
          <p className="text-base font-semibold text-foreground">{title}</p>
          <p className="flex flex-wrap items-center justify-center gap-x-density-2 gap-y-density-1 text-secondary-foreground tabular-nums">
            <span>{count}</span>
            {slots}
          </p>
        </>
      )}
      {summary ? (
        <p className="max-w-[60ch] text-muted-foreground">{summary}</p>
      ) : null}
      {hint ? (
        <p className="max-w-[60ch] text-xs text-muted-foreground">{hint}</p>
      ) : null}
      {retry ? (
        <div className="mt-density-1 flex flex-wrap items-center justify-center gap-x-density-2 gap-y-density-1">
          <Button
            type="button"
            size="sm"
            leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
            disabled={retry.disabled}
            onClick={retry.onRetry}
            title={retry.note}
            aria-describedby={retry.note ? retryNoteId : undefined}
            data-batch-retry=""
          >
            {retry.label}
          </Button>
          {retry.note ? (
            <span id={retryNoteId} className="text-xs text-muted-foreground">
              {retry.note}
            </span>
          ) : null}
        </div>
      ) : null}
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  )
}
