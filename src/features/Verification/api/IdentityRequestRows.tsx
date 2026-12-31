import { RefreshCw } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Button, Heading6 } from "~/components/ui"
import { IDENTITY_SAMPLE_COUNT } from "~/services/verification/modelQuality/identityConstants"
import type { IdentityExchange } from "~/services/verification/modelQuality/modelAuthenticity"

import {
  classifyIdentityRequest,
  IDENTITY_ROW_QUALITIES,
  type IdentityRowQuality,
} from "./identityBatchPresentation"
import { VerificationRequestDetails } from "./VerificationRequestDetails"

const QUALITY_TONES = {
  [IDENTITY_ROW_QUALITIES.Valid]: "success",
  [IDENTITY_ROW_QUALITIES.Noncompliant]: "warning",
  [IDENTITY_ROW_QUALITIES.Transport]: "destructive",
} as const

/**
 * Keep each request visible and independently expandable. Response-quality
 * problems are classified apart from transfer failures and opened by default,
 * so the reason and a retry are reachable directly from the evidence.
 */
export function IdentityRequestRows({
  requests,
  onRetry,
  canRun,
}: {
  requests: IdentityExchange[]
  onRetry: () => void
  canRun: boolean
}) {
  const { t } = useTranslation("aiApiVerification")
  const qualityLabel = (quality: IdentityRowQuality) =>
    quality === IDENTITY_ROW_QUALITIES.Noncompliant
      ? t("verifyDialog.tools.identity.qualityNoncompliant")
      : t("verifyDialog.tools.identity.qualityTransport")
  const reason = (request: IdentityExchange, quality: IdentityRowQuality) => {
    if (quality === IDENTITY_ROW_QUALITIES.Valid) return
    return quality === IDENTITY_ROW_QUALITIES.Noncompliant
      ? t("verifyDialog.tools.identity.noncompliantReason", {
          status: request.output.status,
        })
      : t("verifyDialog.tools.identity.transportReason")
  }
  return (
    <div className="mt-density-4 border-t border-border-subtle pt-density-3">
      <Heading6 className="mb-density-1 text-xs text-muted-foreground">
        {t("verifyDialog.generation.requestDetails")}
      </Heading6>
      <div className="divide-y divide-border-subtle">
        {requests.map((request) => {
          const quality = classifyIdentityRequest(request)
          const explanation = reason(request, quality)
          return (
            <VerificationRequestDetails
              // A new batch starts from its own default disclosure state.
              key={`${request.sample}:${request.latencyMs}:${request.message}`}
              label={t("verifyDialog.tools.identity.request", {
                number: request.sample,
              })}
              preview={{
                failed: request.failed,
                latencyMs: request.latencyMs,
                status: request.output.status,
                message: request.message,
                tone: QUALITY_TONES[quality],
                badge:
                  quality === IDENTITY_ROW_QUALITIES.Valid ? undefined : (
                    <span className="rounded-full bg-surface-subtle px-density-2 py-0.5 text-xs font-medium whitespace-nowrap text-secondary-foreground">
                      {qualityLabel(quality)}
                    </span>
                  ),
              }}
              // Only unusual replies open by default; usable ones stay compact.
              defaultOpen={quality !== IDENTITY_ROW_QUALITIES.Valid}
              input={request.input}
              output={request.output}
              footer={
                explanation ? (
                  <div className="flex flex-wrap items-start justify-between gap-x-density-3 gap-y-density-2 text-xs leading-relaxed text-muted-foreground">
                    <p className="min-w-0 flex-1">{explanation}</p>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-density-2 gap-y-density-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        leftIcon={
                          <RefreshCw aria-hidden="true" className="size-3.5" />
                        }
                        disabled={!canRun}
                        onClick={onRetry}
                        title={t("verifyDialog.tools.identity.retryNote", {
                          total: IDENTITY_SAMPLE_COUNT,
                        })}
                        data-identity-row-retry=""
                      >
                        {t("verifyDialog.tools.identity.retryRequest")}
                      </Button>
                      <span className="text-xs text-muted-foreground">
                        {t("verifyDialog.tools.identity.retryNote", {
                          total: IDENTITY_SAMPLE_COUNT,
                        })}
                      </span>
                    </div>
                  </div>
                ) : undefined
              }
            />
          )
        })}
      </div>
    </div>
  )
}
