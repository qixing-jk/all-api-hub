import { Compass } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Button, Heading6, InlineMessage, Progress } from "~/components/ui"
import {
  IDENTITY_TEST_ID,
  IDENTITY_MODES as MODE,
  IDENTITY_SAMPLE_COUNT as TOTAL,
} from "~/services/verification/modelQuality/identityConstants"

import { IdentityBatchSummary } from "./IdentityBatchSummary"
import { FingerprintRows, IdentityEvidenceRows } from "./IdentityEvidenceRows"
import { getIdentityPresentation } from "./identityPresentation"
import { IdentityRequestRows } from "./IdentityRequestRows"
import type { IdentityController } from "./useIdentityCheck"
import { VerificationProbeDetails } from "./VerificationProbeDetails"
import { VerificationProbeIntroduction } from "./VerificationProbeIntroduction"
import { VerificationResultMessage } from "./VerificationResultMessage"
import { VerificationRunAction } from "./VerificationRunAction"
import { VerificationStatusBadge } from "./VerificationStatusBadge"
import { VerificationTestLabel } from "./VerificationTestLabel"

/** Keep zero-generation coverage checks separate from each paid batch. */
export function IdentityPanel({
  controller,
}: {
  controller: IdentityController
}) {
  const { t } = useTranslation("aiApiVerification")
  const {
    modelId,
    running,
    report,
    retryFailed,
    completed,
    total,
    stopped,
    canRun,
    run,
    retry,
    retrySample,
    stop,
  } = controller
  const title = t("verifyDialog.tools.identity.title")
  const {
    exploring,
    coverageOnly,
    showExploration,
    canExplore,
    single,
    covered,
    idle,
    failure,
    suspect,
    partial,
    retry: needsRetry,
    batch,
    batchTitle,
    batchCount,
    batchSummary,
    batchResult,
    batchHint,
    status,
    statusVariant,
    label,
    tone,
    summary,
    showUnknownExploration,
    blocked,
    recheck,
    showCost,
    hasEvidence,
  } = getIdentityPresentation(controller, t)
  const requests = report?.requests
  const progressTotal = total ?? TOTAL
  const retryBatch = () => run(recheck ? MODE.Coverage : undefined)
  const model = (
    <span className="min-w-0 wrap-anywhere">
      {t("verifyDialog.meta.model")} · <code dir="auto">{modelId || "—"}</code>
    </span>
  )
  const cost = blocked
    ? t("verifyDialog.tools.identity.conditionalCost")
    : t("verifyDialog.tools.identity.cost")
  const runLabel = recheck
    ? t("verifyDialog.tools.identity.recheck")
    : idle || covered
      ? t("verifyDialog.tools.identity.run")
      : t("verifyDialog.tools.identity.rerun")
  const action = {
    running,
    canRun,
    onRun: retryBatch,
    onStop: stop,
    runLabel,
  }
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
            warning={!running && !stopped && (suspect || partial)}
          />
        }
        statusLabel={label}
        statusVariant={statusVariant}
        idleContent={
          idle ? (
            <VerificationProbeIntroduction
              probeId={IDENTITY_TEST_ID}
              title={title}
              onRun={action.onRun}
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
            title={
              running ? t("verifyDialog.tools.stop") : recheck ? runLabel : cost
            }
          />
        }
        inlineDetailAction={blocked || showExploration}
        detailAction={
          !idle && !running ? (
            <div className="flex flex-wrap items-center gap-density-2">
              <VerificationRunAction
                {...action}
                variant={recheck ? "outline" : "default"}
              >
                {runLabel}
              </VerificationRunAction>
              {canExplore && (
                <SimilarityAction
                  controller={controller}
                  exploring={exploring}
                  single={single}
                />
              )}
              {!recheck && showCost && (
                <span className="text-xs text-muted-foreground">{cost}</span>
              )}
            </div>
          ) : undefined
        }
        resultSummary={!idle ? model : undefined}
        detailsContent={
          !idle ? (
            <div className="min-w-0 space-y-density-3 text-sm leading-relaxed wrap-anywhere">
              {showExploration && (
                <Heading6 className="text-xs text-muted-foreground">
                  {t("verifyDialog.tools.identity.routine")}
                </Heading6>
              )}
              {exploring && (
                <Heading6 className="border-t border-border-subtle pt-density-2 text-sm">
                  {t("verifyDialog.tools.identity.exploreTitle")}
                </Heading6>
              )}
              {!coverageOnly && (running || stopped) && (
                <p
                  role="status"
                  className="text-xs text-muted-foreground tabular-nums"
                >
                  {t("verifyDialog.tools.identity.progress", {
                    completed,
                    total: progressTotal,
                  })}
                </p>
              )}
              {running && coverageOnly ? (
                <p role="status">
                  {t("verifyDialog.tools.identity.checkingCoverage")}
                </p>
              ) : (
                <>
                  {running && (
                    <Progress
                      aria-label={title}
                      className="h-1.5 bg-muted"
                      max={progressTotal}
                      value={completed}
                    />
                  )}
                  {batch && batchTitle && batchCount ? (
                    <IdentityBatchSummary
                      batch={batch}
                      title={batchTitle}
                      count={batchCount}
                      result={batchResult}
                      summary={batchSummary}
                      hint={batchHint}
                      verdictTone={tone}
                      retry={
                        (partial || needsRetry) && canRun
                          ? {
                              label: t(
                                partial
                                  ? "verifyDialog.tools.identity.retryPartial"
                                  : "verifyDialog.tools.identity.retryRequest",
                              ),
                              onRetry: retry,
                              disabled: false,
                            }
                          : undefined
                      }
                    />
                  ) : !idle && (!running || report) ? (
                    <VerificationResultMessage tone={tone} message={summary}>
                      {exploring && single && (
                        <p>{t("verifyDialog.tools.identity.single")}</p>
                      )}
                      {stopped && controller.lastSingle && (
                        <p>{t("verifyDialog.tools.identity.lastSingle")}</p>
                      )}
                      {showUnknownExploration && (
                        <p>{t("verifyDialog.tools.identity.unknown")}</p>
                      )}
                      {requests && report && (
                        <p className="mt-1 tabular-nums">
                          {t("verifyDialog.tools.identity.samples")}{" "}
                          {report.valid} / {TOTAL}
                        </p>
                      )}
                      {suspect && (
                        <p>{t("verifyDialog.tools.identity.limit")}</p>
                      )}
                    </VerificationResultMessage>
                  ) : null}
                </>
              )}
              {retryFailed && (
                <InlineMessage role="alert" tone="warning">
                  {t("verifyDialog.tools.identity.retryFailed")}
                </InlineMessage>
              )}
              {report && (exploring || blocked || covered) && (
                <FingerprintRows report={report} inline />
              )}
              {hasEvidence && report && (
                <IdentityEvidenceRows
                  report={report}
                  modelId={modelId}
                  exploring={exploring}
                />
              )}
              {requests && (
                <IdentityRequestRows
                  requests={requests}
                  onRetry={retrySample}
                  canRun={canRun}
                />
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

/** Show the cost and single-library limitation before opting in. */
function SimilarityAction({
  controller,
  exploring,
  single,
}: {
  controller: Pick<IdentityController, "canRun" | "run">
  exploring: boolean
  single: boolean
}) {
  const { t } = useTranslation("aiApiVerification")
  return (
    <>
      {!exploring && (
        <div className="w-full space-y-density-2 border-t border-border-subtle pt-density-3 text-sm leading-relaxed">
          <Heading6 className="text-sm">
            {t("verifyDialog.tools.identity.exploreTitle")}
          </Heading6>
          <p>{t("verifyDialog.tools.identity.exploreHint")}</p>
          {single && (
            <InlineMessage role="note">
              {t("verifyDialog.tools.identity.single")}
            </InlineMessage>
          )}
        </div>
      )}
      <Button
        type="button"
        size="sm"
        leftIcon={
          <Compass
            aria-hidden="true"
            className={
              exploring ? "[@container(min-width:52rem)]:hidden" : undefined
            }
          />
        }
        disabled={!controller.canRun}
        onClick={() => controller.run(MODE.Explore)}
      >
        {t("verifyDialog.tools.identity.explore")}
      </Button>
    </>
  )
}
