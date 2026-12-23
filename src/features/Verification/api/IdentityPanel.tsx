import { useTranslation } from "react-i18next"

import { Heading6, InlineMessage, Progress } from "~/components/ui"
import {
  IDENTITY_TEST_ID,
  IDENTITY_SAMPLE_COUNT as TOTAL,
} from "~/services/verification/modelQuality/identityConstants"

import { IdentityEvidenceRows } from "./IdentityEvidenceRows"
import { getIdentityPresentation } from "./identityPresentation"
import { IdentityRequestRows } from "./IdentityRequestRows"
import type { IdentityController } from "./useIdentityCheck"
import { VerificationProbeDetails } from "./VerificationProbeDetails"
import { VerificationProbeIntroduction } from "./VerificationProbeIntroduction"
import { VerificationResultMessage } from "./VerificationResultMessage"
import { VerificationRunAction } from "./VerificationRunAction"
import { VerificationStatusBadge } from "./VerificationStatusBadge"
import { VerificationTestLabel } from "./VerificationTestLabel"

/** One action and one result. The technical comparison is local to the completed run. */
export function IdentityPanel({
  controller,
}: {
  controller: IdentityController
}) {
  const { t } = useTranslation("aiApiVerification")
  const { modelId, running, report, completed, stopped, canRun, run, stop } =
    controller
  const title = t("verifyDialog.tools.identity.title")
  const {
    idle,
    failure,
    unsupported,
    suspect,
    status,
    statusVariant,
    label,
    tone,
    summary,
    blocked,
    showCost,
    hasEvidence,
  } = getIdentityPresentation(controller, t)
  const requests = report?.requests
  const model = (
    <span className="min-w-0 wrap-anywhere">
      {t("verifyDialog.meta.model")} · <code dir="auto">{modelId || "—"}</code>
    </span>
  )
  const cost = blocked
    ? t("verifyDialog.tools.identity.conditionalCost")
    : t("verifyDialog.tools.identity.cost")
  const runLabel = idle
    ? t("verifyDialog.tools.identity.run")
    : t("verifyDialog.tools.identity.rerun")
  const action = { running, canRun, onRun: run, onStop: stop, runLabel }
  return (
    <section aria-label={title}>
      <VerificationProbeDetails
        testId={IDENTITY_TEST_ID}
        label={title}
        heading={
          <Heading6 className="text-sm text-foreground">
            <VerificationTestLabel testId={IDENTITY_TEST_ID}>
              {title}
            </VerificationTestLabel>
          </Heading6>
        }
        running={running}
        status={
          <VerificationStatusBadge
            status={status}
            label={label}
            warning={suspect}
          />
        }
        statusLabel={label}
        statusVariant={statusVariant}
        idleContent={
          idle ? (
            <VerificationProbeIntroduction
              probeId={IDENTITY_TEST_ID}
              title={title}
              onRun={run}
              disabled={!canRun}
              note={
                <>
                  {model}
                  <br />
                  {cost}
                </>
              }
            />
          ) : undefined
        }
        action={
          <VerificationRunAction
            {...action}
            title={running ? t("verifyDialog.tools.stop") : cost}
          />
        }
        inlineDetailAction={blocked}
        detailAction={
          !idle && !running ? (
            <div className="flex flex-wrap items-center gap-density-2">
              <VerificationRunAction
                {...action}
                variant={unsupported ? "outline" : "default"}
              >
                {runLabel}
              </VerificationRunAction>
              {showCost && (
                <span className="text-xs text-muted-foreground">{cost}</span>
              )}
            </div>
          ) : undefined
        }
        resultSummary={!idle ? model : undefined}
        detailsContent={
          !idle ? (
            <div className="min-w-0 space-y-density-3 text-sm leading-relaxed wrap-anywhere">
              {(running || stopped) && (
                <p
                  role="status"
                  className="text-xs text-muted-foreground tabular-nums"
                >
                  {t("verifyDialog.tools.identity.progress", {
                    completed,
                    total: TOTAL,
                  })}
                </p>
              )}
              {running ? (
                <Progress
                  aria-label={title}
                  className="h-1.5 bg-muted"
                  max={TOTAL}
                  value={completed}
                />
              ) : (
                <VerificationResultMessage tone={tone} message={summary}>
                  {requests && report && (
                    <p className="mt-1 tabular-nums">
                      {t("verifyDialog.tools.identity.samples")} {report.valid}{" "}
                      / {TOTAL}
                    </p>
                  )}
                  {suspect && <p>{t("verifyDialog.tools.identity.limit")}</p>}
                </VerificationResultMessage>
              )}
              {hasEvidence && report && (
                <IdentityEvidenceRows report={report} modelId={modelId} />
              )}
              {!running && requests && (
                <IdentityRequestRows requests={requests} />
              )}
            </div>
          ) : undefined
        }
      >
        {!canRun && !running && !failure && (
          <InlineMessage role="note">
            {!modelId.trim()
              ? t("verifyDialog.requiresModelId")
              : t("verifyDialog.tools.identity.retryHint")}
          </InlineMessage>
        )}
      </VerificationProbeDetails>
    </section>
  )
}
