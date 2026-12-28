import { useState } from "react"
import { useTranslation } from "react-i18next"

import { CollapsibleSection } from "~/components/ui"
import {
  IDENTITY_SAMPLE_COUNT,
  IDENTITY_VERDICTS,
  FINGERPRINT_STATUSES as STATUS,
} from "~/services/verification/modelQuality/identityConstants"
import type { IdentityReport } from "~/services/verification/modelQuality/modelAuthenticity"

/** Dates and availability stay visible even when the selected route is absent. */
export function FingerprintRows({
  report,
  inline = false,
}: {
  report: IdentityReport
  inline?: boolean
}) {
  const { t } = useTranslation("aiApiVerification")
  const labels = {
    [STATUS.Covered]: t("verifyDialog.tools.identity.covered"),
    [STATUS.Ranked]: t("verifyDialog.tools.identity.ranked"),
    [STATUS.Partial]: t("verifyDialog.tools.identity.insufficient"),
    [STATUS.Rejected]: t("verifyDialog.tools.identity.abstained"),
    [STATUS.Invalid]: t("verifyDialog.tools.identity.abstained"),
    [STATUS.Close]: t("verifyDialog.tools.identity.ambiguous"),
    [STATUS.Unavailable]: t("verifyDialog.tools.identity.offline"),
    [STATUS.Unsupported]: t("verifyDialog.tools.identity.absent"),
  }
  return (
    <div
      className={
        inline
          ? "grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-x-5 gap-y-2 text-xs leading-relaxed text-muted-foreground"
          : "space-y-density-3"
      }
    >
      {Object.entries({
        Dubias: report.dubias,
        ModelTrace: report.modelTrace,
      }).map(([name, result]) => (
        <div
          key={name}
          className={
            inline
              ? "space-y-density-1"
              : "space-y-density-1 border-t border-border-subtle pt-density-2"
          }
        >
          <div
            className={
              inline
                ? "grid"
                : "flex flex-wrap items-baseline justify-between gap-x-2"
            }
          >
            <strong className="font-medium text-foreground">
              {name} ·{" "}
              {result.status === STATUS.Unavailable && result.version
                ? t("verifyDialog.tools.identity.scoringFailed")
                : labels[result.status]}
            </strong>
            {result.version && (
              <time dateTime={result.version} title={result.version}>
                {t("verifyDialog.tools.identity.libraryDate", {
                  date: result.version.slice(0, 10),
                })}
              </time>
            )}
          </div>
          {result.ranking?.length ? (
            <ol
              className={
                inline
                  ? "space-y-1 font-mono text-foreground"
                  : "flex flex-wrap gap-x-4 gap-y-1 font-mono text-foreground"
              }
            >
              {result.ranking.map((model, index) => (
                <li key={model}>
                  {index + 1}. {model}
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ))}
    </div>
  )
}

/** A single disclosure, including per-engine abstention and unavailable references. */
export function IdentityEvidenceRows({
  report,
  modelId,
  exploring,
}: {
  report: IdentityReport
  modelId: string
  exploring?: boolean
}) {
  const { t } = useTranslation("aiApiVerification")
  const [open, setOpen] = useState(false)
  return (
    <CollapsibleSection
      title={
        open
          ? t("verifyDialog.tools.identity.hideDetails")
          : exploring
            ? t("verifyDialog.tools.identity.responseDetails")
            : t("verifyDialog.tools.identity.details")
      }
      open={open}
      onOpenChange={setOpen}
      className="verification-disclosure -mx-2"
      buttonClassName="py-1 text-link"
      panelClassName="mt-2 space-y-density-3 rounded-none border-0 bg-transparent py-2 text-xs leading-relaxed text-muted-foreground"
    >
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
        <dt>{t("verifyDialog.tools.identity.samples")}</dt>
        <dd className="text-foreground tabular-nums">
          {report.valid} / {IDENTITY_SAMPLE_COUNT}
        </dd>
        {report.ids.length > 0 && (
          <>
            {!exploring && (
              <>
                <dt>{t("verifyDialog.tools.identity.expected")}</dt>
                <dd className="font-mono text-foreground" dir="auto">
                  {modelId}
                </dd>
              </>
            )}
            <dt>{t("verifyDialog.tools.identity.response")}</dt>
            <dd>
              {report.ids.map(({ model, hidden, match, count }, index) => (
                <div key={model ?? `#${index}`}>
                  {model ? (
                    <code className="text-foreground" dir="auto">
                      {model}
                    </code>
                  ) : (
                    <span>
                      {hidden
                        ? t("verifyDialog.tools.identity.hidden", {
                            index: index + 1,
                          })
                        : t("verifyDialog.tools.identity.missing")}
                    </span>
                  )}{" "}
                  × {count}
                  {(model || hidden) &&
                    " · " +
                      (match
                        ? t("verifyDialog.tools.identity.match")
                        : t("verifyDialog.tools.identity.different"))}
                </div>
              ))}
            </dd>
          </>
        )}
      </dl>
      {!exploring && <FingerprintRows report={report} />}
      {report.verdict !== IDENTITY_VERDICTS.Suspect && (
        <p>{t("verifyDialog.tools.identity.limit")}</p>
      )}
    </CollapsibleSection>
  )
}
