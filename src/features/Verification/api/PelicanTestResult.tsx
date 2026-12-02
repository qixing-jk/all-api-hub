import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { CollapsibleSection, InlineMessage } from "~/components/ui"
import { AgentTestResult } from "~/features/Verification/api/AgentTestResult"
import type { PelicanTestResult as PelicanResult } from "~/services/verification/modelQuality/pelican"

import type { SanitizedPelicanSvg } from "./pelicanSvgSanitizer"
import { VerificationOutputText } from "./VerificationOutputText"

/** Inline preview of a model-drawn SVG, rendered as an image so scripts never run. */
function PelicanSvgPreview({
  svg,
  sanitizeSvg,
}: {
  svg: string
  sanitizeSvg: (svg: string) => Promise<SanitizedPelicanSvg | null>
}) {
  const { t } = useTranslation("aiApiVerification")
  const [sanitization, setSanitization] = useState<{
    source: string
    svg?: string
    removedContent?: boolean
    failed?: true
  } | null>(null)
  useEffect(() => {
    let active = true
    setSanitization(null)
    setFailedSrc(null)
    void sanitizeSvg(svg)
      .then((result) => {
        if (active && result) {
          setSanitization({
            source: svg,
            svg: result.svg,
            removedContent: result.removedContent,
          })
        } else if (active) {
          setSanitization({ source: svg, failed: true })
        }
      })
      .catch(() => {
        if (active) setSanitization({ source: svg, failed: true })
      })
    return () => {
      active = false
    }
  }, [svg, sanitizeSvg])
  const currentSanitization = sanitization?.source === svg ? sanitization : null
  const src = currentSanitization?.svg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(currentSanitization.svg)}`
    : null

  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  if (currentSanitization?.failed) {
    return (
      <InlineMessage tone="warning" role="alert">
        <p>{t("verifyDialog.tools.pelican.previewFailed")}</p>
      </InlineMessage>
    )
  }
  if (src !== null && failedSrc === src) {
    return (
      <InlineMessage tone="warning" role="alert">
        <p>{t("verifyDialog.tools.pelican.previewFailed")}</p>
      </InlineMessage>
    )
  }
  if (!src) return null

  return (
    <div className="space-y-density-2">
      {currentSanitization?.removedContent ? (
        <InlineMessage tone="warning" role="status">
          <p>{t("verifyDialog.tools.pelican.contentRemoved")}</p>
        </InlineMessage>
      ) : null}
      <img
        src={src}
        onError={() => setFailedSrc(src)}
        alt={t("verifyDialog.tools.pelican.previewAlt")}
        className="max-h-80 w-full rounded-lg border border-border-subtle bg-surface-subtle object-contain p-3"
        data-testid="pelican-svg-preview"
      />
    </div>
  )
}

/** Render transient drawing evidence without owning request or history state. */
export function PelicanTestResult({
  pelican,
  showAgentCalls = true,
  showPreview = true,
  sanitizeSvg,
}: {
  pelican: PelicanResult
  showAgentCalls?: boolean
  showPreview?: boolean
  sanitizeSvg?: (svg: string) => Promise<SanitizedPelicanSvg | null>
}) {
  const { t } = useTranslation("aiApiVerification")
  return (
    <div className="space-y-density-3" data-testid="pelican-result">
      {pelican.svg && showPreview && sanitizeSvg ? (
        <PelicanSvgPreview svg={pelican.svg} sanitizeSvg={sanitizeSvg} />
      ) : null}
      <div className="text-xs text-muted-foreground">
        {pelican.svg
          ? t("verifyDialog.tools.pelican.analysis", {
              shapes: pelican.analysis.shapeCount,
              wheels: pelican.analysis.wheelClues,
              viewBox: pelican.analysis.viewBox ?? "-",
            })
          : t("verifyDialog.tools.pelican.noSvg")}
      </div>
      {pelican.agent ? (
        <AgentTestResult
          agent={pelican.agent}
          latencyMs={pelican.latencyMs}
          showCalls={showAgentCalls}
        />
      ) : null}
      <CollapsibleSection
        title={t("verifyDialog.tools.pelican.raw")}
        buttonClassName="border-border-subtle rounded-md border px-3 py-2"
      >
        <VerificationOutputText text={pelican.text} />
      </CollapsibleSection>
    </div>
  )
}
