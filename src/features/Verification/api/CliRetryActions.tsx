import type { TFunction } from "i18next"
import { Info, RotateCw } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import {
  getApiVerificationApiTypeLabel,
  getApiVerificationModeLabel,
} from "~/services/verification/aiApiVerification/i18n"
import {
  API_TYPES,
  API_VERIFICATION_REQUEST_PROFILES,
  type ApiVerificationApiType,
} from "~/services/verification/aiApiVerification/types"

import type { CliRetry } from "./cliRetry"
import { getProbeHttpStatus } from "./probeResultPresentation"
import { VerificationRequestDetails } from "./VerificationRequestDetails"
import { getRequestProfileLabel } from "./VerificationRequestProfile"
import { VerificationResultMessage } from "./VerificationResultMessage"

/** Distinguish Responses from Chat Completions throughout a one-off retry. */
function getRetryProtocolLabel(t: TFunction, apiType: ApiVerificationApiType) {
  return apiType === API_TYPES.OPENAI
    ? "OpenAI Responses"
    : getApiVerificationApiTypeLabel(t, apiType)
}

/** A single candidate takes one click. Ambiguous requirements offer each supported choice. */
export function CliRetryActions({
  options,
  apiType,
  disabled,
  onRetry,
}: {
  options: CliRetry[]
  apiType: ApiVerificationApiType
  disabled: boolean
  onRetry: (retry: CliRetry) => void
}) {
  const { t } = useTranslation("aiApiVerification")
  const { original, request } = options[0]!
  const mode = getApiVerificationModeLabel(t, request.mode)
  const title =
    options.length === 1
      ? t("verifyDialog.cliRetry.single", { mode })
      : t("verifyDialog.cliRetry.title", { mode })
  const changesProtocol = options.some(
    (option) => option.request.apiType !== apiType,
  )

  return (
    <>
      <VerificationResultMessage
        message={original.summary}
        httpStatus={getProbeHttpStatus(original)}
      />
      <section
        aria-label={title}
        className="@container/retry mt-3 overflow-hidden rounded-lg border border-border bg-card text-xs"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border-subtle bg-surface-subtle px-3 py-2.5">
          <span className="font-semibold text-foreground">{title}</span>
          <span className="text-muted-foreground">
            {changesProtocol
              ? t("verifyDialog.cliRetry.from", {
                  protocol: getRetryProtocolLabel(t, apiType),
                })
              : t("verifyDialog.cliRetry.same")}
          </span>
        </div>
        <div className="divide-y divide-border-subtle">
          {options.map((option) => {
            const { apiType: next, requestProfile } = option.request
            return (
              <Button
                key={requestProfile}
                size="sm"
                variant="ghost"
                type="button"
                className="group grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 rounded-none px-3 py-2 text-left focus-visible:ring-inset @md/retry:grid-cols-[7rem_minmax(0,1fr)_auto]"
                disabled={disabled}
                onClick={() => onRetry(option)}
              >
                <span className="font-semibold">
                  {getRequestProfileLabel(t, requestProfile)}
                </span>{" "}
                <span className="col-start-1 text-xs font-normal text-muted-foreground @md/retry:col-auto">
                  {apiType !== next && <span aria-hidden="true">→ </span>}
                  {getRetryProtocolLabel(t, next)}
                </span>{" "}
                <span className="col-start-2 row-span-2 row-start-1 inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs group-hover:border-primary/50 group-hover:text-primary @md/retry:col-auto @md/retry:row-auto">
                  <RotateCw aria-hidden="true" className="size-3" />
                  {t("common:actions.retry")}
                </span>
              </Button>
            )
          })}
        </div>
        <p className="flex items-start gap-1.5 border-t border-border-subtle bg-surface-subtle px-3 py-2 text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {t("verifyDialog.cliRetry.cost")}
        </p>
      </section>
    </>
  )
}

/** Keep the original exchange accessible while the comparison runs and after it settles. */
export function CliRetryComparison({
  retry,
  apiType,
}: {
  retry: CliRetry
  apiType: ApiVerificationApiType
}) {
  const { t } = useTranslation("aiApiVerification")
  const { original, request } = retry
  return (
    <div className="min-w-0 space-y-1 text-xs text-muted-foreground">
      <p>
        {t("verifyDialog.cliRetry.comparison", {
          client: getRequestProfileLabel(t, request.requestProfile),
          protocol: getRetryProtocolLabel(t, request.apiType),
        })}
      </p>
      <VerificationRequestDetails
        label={t("verifyDialog.cliRetry.original", {
          client: getRequestProfileLabel(
            t,
            original.requestProfile ??
              API_VERIFICATION_REQUEST_PROFILES.Default,
          ),
          protocol: getRetryProtocolLabel(t, apiType),
        })}
        preview={{
          failed: true,
          message: original.summary,
          status: getProbeHttpStatus(original),
          latencyMs: original.latencyMs,
        }}
        input={original.input}
        output={{
          summary: original.summary,
          output: original.output,
          generation: original.generation,
        }}
      />
    </div>
  )
}
