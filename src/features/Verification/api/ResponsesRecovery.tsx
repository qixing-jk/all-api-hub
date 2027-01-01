import { useContext, useState } from "react"
import { useTranslation } from "react-i18next"

import { Button, NoticeActionButton } from "~/components/ui"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_STATUSES,
  type ApiVerificationApiType,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification/types"

import { getProbeHttpStatus } from "./probeResultPresentation"
import { VerificationResultMessage } from "./VerificationResultMessage"
import {
  VERIFICATION_SETTINGS_TARGETS,
  VerificationSelectionContext,
} from "./VerificationSelectionContext"

export type VerificationProtocol = {
  apiType: ApiVerificationApiType
  disabled: boolean
  /** Required when a workspace keeps live results across target edits. */
  matchesTarget?: (result: ApiVerificationProbeResult) => boolean
  switchToResponses: (result: ApiVerificationProbeResult) => void
}

const BAD_REQUEST = 400

/** Only generation probes carry a mode. Match the actual failed request, never a draft. */
function isResponsesOnlyFailure(result: ApiVerificationProbeResult) {
  const { input, output, summary } = result
  if (
    result.status !== API_VERIFICATION_PROBE_STATUSES.Fail ||
    !result.mode ||
    !input ||
    typeof input !== "object" ||
    !("apiType" in input) ||
    input.apiType !== API_TYPES.OPENAI_COMPATIBLE
  )
    return false
  const status = getProbeHttpStatus(result)
  if (
    status !== undefined
      ? status !== BAD_REQUEST
      : !/^\s*(?:HTTP\s+)?400\b/i.test(summary)
  )
    return false

  // A gateway can mention Responses only to forbid it. Never offer a switch
  // when the same guidance explicitly says that the endpoint must not be used.
  if (
    /\b(?:cannot|can't|can’t|do not|don't|don’t|must not|should not|may not)\s+use\s+(?:the\s+)?(?:openai\s+)?(?:responses\b|\/v1\/responses\b)/i.test(
      summary,
    )
  )
    return false

  // A parameter error may mention both endpoints. Require an explicit
  // restriction on the protocol, not just a reference to its path.
  const chatDisabled =
    /(?:已(?:经|經)?(?:停用|禁用|关闭|關閉)|不再支持)\s*Chat(?:[\s_-]+Completions)?\b/i.test(
      summary,
    ) ||
    /\bChat(?:[\s_-]+Completions)?\s*(?:已(?:经|經)?(?:停用|禁用|关闭|關閉)|不再支持)/i.test(
      summary,
    ) ||
    /\bChat(?:[\s_-]+Completions)?(?:\s+(?:API|endpoint))?\s+(?:(?:is|are|has been|have been)\s+)?(?:disabled|no longer supported)\b/i.test(
      summary,
    )
  const useResponses =
    /(?:请|請)(?:改用|使用|切换(?:到|至)?|切換(?:到|至)?)\s*(?:OpenAI\s*)?(?:Responses\b|\/v1\/responses\b)/i.test(
      summary,
    ) ||
    /\b(?:use|switch to)\s+(?:the\s+)?(?:OpenAI\s+)?(?:Responses\b|\/v1\/responses\b)/i.test(
      summary,
    )
  return (
    (output !== null &&
      typeof output === "object" &&
      "upstreamCode" in output &&
      output.upstreamCode === "chat_completions_disabled") ||
    (chatDisabled && useResponses) ||
    /(?:仅|只)(?:允许|开放|支持|接受|能使用)\s*(?:OpenAI\s*)?(?:Responses\b|\/v1\/responses\b)/i.test(
      summary,
    ) ||
    /\bonly (?:supports?|allows?|accepts?|exposes?) (?:the )?(?:openai )?(?:responses (?:api|protocol|endpoint)|\/v1\/responses)\b/i.test(
      summary,
    ) ||
    /\bonly (?:the )?(?:openai )?(?:responses (?:api|protocol|endpoint)|\/v1\/responses) is (?:supported|available|allowed|enabled|accepted)\b/i.test(
      summary,
    )
  )
}

/** Keep the confirmation with the row that switched, until its next run or protocol change. */
export function useResponsesRecovery({
  result,
  protocol,
  historical,
  isRunning,
}: {
  result: ApiVerificationProbeResult | null
  protocol?: VerificationProtocol
  historical: boolean
  isRunning: boolean
}) {
  const [switched, setSwitched] = useState(false)
  if (switched && (isRunning || protocol?.apiType !== API_TYPES.OPENAI)) {
    setSwitched(false)
  }
  const recovery =
    !historical &&
    !isRunning &&
    protocol?.apiType === API_TYPES.OPENAI_COMPATIBLE &&
    result &&
    isResponsesOnlyFailure(result) ? (
      <ResponsesRecovery
        message={result.summary}
        disabled={protocol.disabled}
        onSwitch={
          protocol.matchesTarget && !protocol.matchesTarget(result)
            ? undefined
            : () => {
                protocol.switchToResponses(result)
                setSwitched(true)
              }
        }
      />
    ) : null
  return { recovery, switched }
}

/** Keep the gateway's sanitized reason with the action for this test session. */
function ResponsesRecovery({
  message,
  disabled,
  onSwitch,
}: {
  message: string
  disabled: boolean
  onSwitch?: () => void
}) {
  const workspace = useContext(VerificationSelectionContext)
  const { t } = useTranslation("aiApiVerification")
  const httpStatus = /^\s*HTTP\s+400\b/i.test(message) ? undefined : BAD_REQUEST
  if (!onSwitch)
    return (
      <VerificationResultMessage message={message} httpStatus={httpStatus} />
    )
  return (
    <VerificationResultMessage
      message={t("verifyDialog.responsesOnly.title")}
      httpStatus={httpStatus}
    >
      <p className="mt-1 text-muted-foreground">
        {t("verifyDialog.responsesOnly.guidance")}
      </p>
      <blockquote className="my-3 border-l-2 border-border pl-3">
        <p className="text-xs text-muted-foreground">
          {t("verifyDialog.responsesOnly.gateway")}
        </p>
        <p
          dir="auto"
          className="[overflow-wrap:anywhere] whitespace-pre-line text-foreground"
        >
          {message}
        </p>
      </blockquote>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={onSwitch}
        >
          {t("verifyDialog.responsesOnly.switch")}
        </Button>
        {workspace?.openSettings && !workspace.settingsOpen && (
          <NoticeActionButton
            onClick={() =>
              workspace.openSettings?.(VERIFICATION_SETTINGS_TARGETS.ApiType)
            }
          >
            {t("verifyDialog.responsesOnly.goToApiType")}
          </NoticeActionButton>
        )}
      </div>
    </VerificationResultMessage>
  )
}
