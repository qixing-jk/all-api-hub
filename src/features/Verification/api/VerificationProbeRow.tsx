import type { ComponentProps } from "react"
import { useTranslation } from "react-i18next"

import { ModelsProbeResult } from "~/features/Verification/api/ModelsProbeResult"
import { ProbeStatusBadge } from "~/features/Verification/api/ProbeStatusBadge"
import { VERIFICATION_RAIL_STATUS_VARIANTS } from "~/features/Verification/api/types"
import type { VerificationToolsController } from "~/features/Verification/api/useVerificationTools"
import { VerificationProbeDetails } from "~/features/Verification/api/VerificationProbeDetails"
import { VerificationProbeIntroduction } from "~/features/Verification/api/VerificationProbeIntroduction"
import { VerificationRunButton } from "~/features/Verification/api/VerificationRunButton"
import { VerificationTestLabel } from "~/features/Verification/api/VerificationTestLabel"
import type {
  ApiVerificationProbeId,
  ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"
import type { VerificationGenerationProgress } from "~/services/verification/aiApiVerification/generationProgress"
import { getApiVerificationProbeLabel } from "~/services/verification/aiApiVerification/i18n"
import {
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
} from "~/services/verification/aiApiVerification/types"

import { getCliRetries, type CliRetry } from "./cliRetry"
import { CliRetryActions, CliRetryComparison } from "./CliRetryActions"
import { getVerificationProbeStatusLabel } from "./ProbeStatusBadge"
import {
  useResponsesRecovery,
  type VerificationProtocol,
} from "./ResponsesRecovery"
import { VERIFICATION_PROBE_INTERRUPTION_STATUSES } from "./types"
import { useVerificationRunPrompt } from "./useVerificationRunPrompt"
import { VerificationResultMessage } from "./VerificationResultMessage"
import { VerificationStatusBadge } from "./VerificationStatusBadge"

/** Shared test presentation; each workspace retains request and cancellation ownership. */
export function VerificationProbeRow({
  controller,
  protocol,
  cliRetry,
  onCliRetry,
  probeId,
  result,
  previousTargetError,
  summary,
  runButtonProps,
  isRunning = false,
  progress,
  startedAt,
  historical = false,
  onManageModelKey,
  canSwitchClientSimulation,
}: {
  protocol?: VerificationProtocol
  cliRetry?: CliRetry
  onCliRetry?: (retry: CliRetry) => void
  controller?: VerificationToolsController
  probeId: ApiVerificationProbeId
  result: ApiVerificationProbeResult | null
  previousTargetError?: string
  summary?: string | null
  runButtonProps: ComponentProps<typeof VerificationRunButton> & {
    "data-testid"?: string
  }
  progress?: VerificationGenerationProgress
  startedAt?: number
  isRunning?: boolean
  historical?: boolean
  onManageModelKey?: () => void
  canSwitchClientSimulation?: boolean
}) {
  const { t } = useTranslation("aiApiVerification")
  const { recovery: responsesRecovery, switched } = useResponsesRecovery({
    result: cliRetry ? null : result,
    protocol,
    historical,
    isRunning,
  })
  const options =
    result &&
    !historical &&
    !isRunning &&
    !cliRetry &&
    protocol &&
    (!protocol.matchesTarget || protocol.matchesTarget(result))
      ? getCliRetries(result)
      : []
  const recovery =
    responsesRecovery ??
    (options.length && protocol && onCliRetry ? (
      <CliRetryActions
        options={options}
        apiType={protocol.apiType}
        disabled={
          protocol.disabled ||
          Boolean(runButtonProps.disabled || runButtonProps.loading)
        }
        onRetry={onCliRetry}
      />
    ) : null)
  const label = getApiVerificationProbeLabel(t, probeId)
  const input = !isRunning ? result?.input : undefined
  const recordedPrompt =
    input && typeof input === "object"
      ? "prompt" in input && typeof input.prompt === "string"
        ? input.prompt
        : "input" in input && typeof input.input === "string"
          ? input.input
          : undefined
      : undefined
  const question = useVerificationRunPrompt({
    running: isRunning,
    startedAt,
    draft:
      cliRetry?.request.probePromptOverrides[probeId] ||
      controller?.promptDraft[probeId]?.trim() ||
      controller?.getDefaultPrompt(probeId) ||
      undefined,
    resultPrompt: recordedPrompt,
  })
  const idle = !result && !isRunning && !question
  const conciseSuccess =
    !historical &&
    result?.status === API_VERIFICATION_PROBE_STATUSES.Pass &&
    result.summaryKey === "verifyDialog.summaries.textGenerationSucceeded" &&
    Boolean(progress?.text || result.output)
  return (
    <VerificationProbeDetails
      promptAction={runButtonProps}
      controller={controller}
      probeId={probeId}
      testId={probeId}
      running={isRunning}
      statusLabel={
        isRunning
          ? t("verifyDialog.actions.running")
          : result
            ? getVerificationProbeStatusLabel(t, result)
            : t("verifyDialog.status.pending")
      }
      statusVariant={
        isRunning
          ? VERIFICATION_RAIL_STATUS_VARIANTS.Running
          : result?.status === API_VERIFICATION_PROBE_STATUSES.Pass
            ? VERIFICATION_RAIL_STATUS_VARIANTS.Success
            : result?.status === API_VERIFICATION_PROBE_STATUSES.Fail
              ? VERIFICATION_RAIL_STATUS_VARIANTS.Danger
              : result?.status ===
                    API_VERIFICATION_PROBE_STATUSES.Unsupported ||
                  result?.status ===
                    VERIFICATION_PROBE_INTERRUPTION_STATUSES.Stopped ||
                  result?.status ===
                    VERIFICATION_PROBE_INTERRUPTION_STATUSES.Timeout
                ? VERIFICATION_RAIL_STATUS_VARIANTS.Warning
                : undefined
      }
      label={label}
      result={isRunning ? null : result}
      detailsContent={
        probeId === API_VERIFICATION_PROBE_IDS.Models &&
        result &&
        !isRunning &&
        !historical ? (
          <ModelsProbeResult
            key={startedAt}
            result={result}
            onRetry={
              runButtonProps.disabled || runButtonProps.loading
                ? undefined
                : runButtonProps.onClick
            }
            onManageModelKey={onManageModelKey}
            canSwitchClientSimulation={canSwitchClientSimulation}
          />
        ) : undefined
      }
      question={question}
      generation={
        isRunning || progress || recovery
          ? {
              failureContent: recovery,
              progress,
              running: isRunning,
              startedAt,
              partial:
                !isRunning &&
                result?.status !== API_VERIFICATION_PROBE_STATUSES.Pass,
            }
          : undefined
      }
      idleContent={
        idle || (historical && !isRunning) ? (
          <VerificationProbeIntroduction
            probeId={probeId}
            title={label}
            onRun={runButtonProps.onClick}
            disabled={runButtonProps.disabled || runButtonProps.loading}
            note={
              historical
                ? probeId === API_VERIFICATION_PROBE_IDS.Models &&
                  typeof result?.summaryParams?.count === "number"
                  ? t("modelsResult.historical", {
                      total: result.summaryParams.count,
                      count: result.summaryParams.count,
                    })
                  : t("verifyDialog.history.storage.probe")
                : undefined
            }
          />
        ) : undefined
      }
      heading={
        <div className="min-w-0 text-sm font-medium text-foreground">
          <VerificationTestLabel testId={probeId}>
            {label}
          </VerificationTestLabel>
        </div>
      }
      resultSummary={
        !isRunning
          ? conciseSuccess
            ? ""
            : probeId === API_VERIFICATION_PROBE_IDS.Models &&
                result &&
                !historical &&
                result.status !== API_VERIFICATION_PROBE_STATUSES.Pass
              ? ""
              : (summary ?? result?.summary)
          : undefined
      }
      action={<VerificationRunButton {...runButtonProps} />}
      status={
        !isRunning && result ? (
          <ProbeStatusBadge result={result} historical={historical} />
        ) : (
          <VerificationStatusBadge
            label={
              isRunning
                ? t("verifyDialog.actions.running")
                : t("verifyDialog.status.pending")
            }
          />
        )
      }
      statusInteractive={!isRunning && Boolean(result) && historical}
      detailAction={
        probeId === API_VERIFICATION_PROBE_IDS.Models &&
        !idle &&
        !historical &&
        !isRunning ? (
          <VerificationRunButton
            {...runButtonProps}
            variant={
              result?.status === API_VERIFICATION_PROBE_STATUSES.Unsupported
                ? "outline"
                : "default"
            }
          />
        ) : null
      }
    >
      {previousTargetError && (
        <VerificationResultMessage
          role="alert"
          tone="warning"
          message={t("verifyDialog.history.previousTargetError")}
        >
          <p
            dir="auto"
            className="mt-1 [overflow-wrap:anywhere] whitespace-pre-line"
          >
            {previousTargetError}
          </p>
        </VerificationResultMessage>
      )}
      {cliRetry && protocol && (
        <CliRetryComparison retry={cliRetry} apiType={protocol.apiType} />
      )}
      {switched && (
        <VerificationResultMessage
          tone="info"
          message={t("verifyDialog.responsesOnly.switched")}
        />
      )}
    </VerificationProbeDetails>
  )
}
