import { useContext, type ComponentProps, type ReactNode } from "react"

import {
  getProbeResultPresentation,
  type ProbeDetailsResult,
} from "./probeResultPresentation"
import { VerificationGenerationOutput } from "./VerificationGenerationOutput"
import { VerificationMediaPreview } from "./VerificationMediaPreview"
import { VerificationResultCard } from "./VerificationResultCard"
import { VerificationDetailContext } from "./VerificationSelectionContext"

export type { ProbeDetailsResult } from "./probeResultPresentation"
export type ProbeGenerationState = Pick<
  ComponentProps<typeof VerificationGenerationOutput>,
  "failureContent" | "progress" | "running" | "startedAt" | "partial"
>

/** Keep conclusions visible alongside the ordered process and optional diagnostics. */
export function VerificationProbeResult({
  result,
  resultSummary,
  detailsContent,
  generation,
  status,
  selected,
  question,
}: {
  result?: ProbeDetailsResult | null
  resultSummary?: ReactNode
  detailsContent?: ReactNode
  generation?: ProbeGenerationState
  status?: ReactNode
  selected: boolean
  question?: string
}) {
  const detail = useContext(VerificationDetailContext)
  if (!(result || detailsContent || generation || resultSummary || question))
    return null
  const { text, hasMedia, requestDetails, progress, failure, partial } =
    getProbeResultPresentation(result, generation, Boolean(detailsContent))
  const summary =
    resultSummary ?? (!detailsContent ? result?.summary : undefined)
  // Keep the raw message for matching a duplicate stream error. The localized
  // summary can also include guidance alongside the original HTTP diagnostic.
  const displayedFailure =
    failure && typeof summary === "string" && summary
      ? { ...failure, displayMessage: summary }
      : failure
  const hasEvidence = Boolean(
    question || detailsContent || generation || requestDetails || hasMedia,
  )
  const hasDetails = hasEvidence || Boolean(result?.metrics?.length)
  return (
    <VerificationResultCard
      bodyHidden={Boolean(detail?.headerTarget) && !hasEvidence}
      status={status}
      summary={failure ? undefined : summary}
    >
      {hasDetails
        ? (detailsContent ?? (
            <VerificationGenerationOutput
              {...generation}
              partial={partial}
              progress={progress}
              question={question}
              text={generation?.running ? undefined : text}
              metrics={result?.metrics}
              failure={displayedFailure}
              requestDetails={requestDetails}
            >
              {hasMedia ? (
                <VerificationMediaPreview
                  output={result?.output}
                  media={result?.media}
                  active={selected}
                />
              ) : null}
            </VerificationGenerationOutput>
          ))
        : null}
    </VerificationResultCard>
  )
}
