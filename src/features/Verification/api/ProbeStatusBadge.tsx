import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"

import { VerificationRequestProfileBadge } from "~/features/Verification/api/VerificationRequestProfile"
import {
  getVerificationStatusLabel,
  VerificationStatusBadge,
} from "~/features/Verification/api/VerificationStatusBadge"
import type { ApiVerificationProbeResult } from "~/services/verification/aiApiVerification"
import { REQUEST_TIMEOUT_SUMMARY_KEY } from "~/services/verification/aiApiVerification/types"

import { VERIFICATION_HISTORY_KINDS } from "./VerificationHistoryBadge"

/** Use the same outcome in compact navigation and the full result badge. */
export function getVerificationProbeStatusLabel(
  t: TFunction<"aiApiVerification">,
  result: ApiVerificationProbeResult,
) {
  return result.summaryKey === "verifyDialog.summaries.stopped"
    ? t("verifyDialog.status.stopped")
    : result.summaryKey === REQUEST_TIMEOUT_SUMMARY_KEY
      ? t("verifyDialog.status.timeout")
      : getVerificationStatusLabel(t, result.status)
}

/**
 * Render the probe status alongside its recorded generation mode and latency.
 */
export function ProbeStatusBadge({
  result,
  historical = false,
}: {
  result: ApiVerificationProbeResult
  historical?: boolean
}) {
  const { t } = useTranslation("aiApiVerification")
  return (
    <>
      <VerificationStatusBadge
        historyKind={historical ? VERIFICATION_HISTORY_KINDS.Probe : undefined}
        status={result.status}
        latencyMs={result.latencyMs}
        mode={result.mode}
        label={getVerificationProbeStatusLabel(t, result)}
      />
      <VerificationRequestProfileBadge
        profile={result.requestProfile}
        enhanced={result.requestProfileEnhanced}
      />
    </>
  )
}
