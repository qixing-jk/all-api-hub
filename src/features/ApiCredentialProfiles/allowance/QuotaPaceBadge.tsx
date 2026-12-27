import { useTranslation } from "react-i18next"

import { Badge } from "~/components/ui"

import { QUOTA_PACE, type quotaPace } from "./quotaPace"

/** Same pace vocabulary for the compact header and each expanded window. */
export function QuotaPaceBadge({
  pace,
}: {
  pace: ReturnType<typeof quotaPace>
}) {
  const { t } = useTranslation("apiCredentialProfiles")
  if (!pace) return null
  const labels = {
    [QUOTA_PACE.Fast]: t("apiCredentialProfiles:pace.fast"),
    [QUOTA_PACE.Ahead]: t("apiCredentialProfiles:pace.ahead"),
    [QUOTA_PACE.Normal]: t("apiCredentialProfiles:pace.normal"),
    [QUOTA_PACE.Roomy]: t("apiCredentialProfiles:pace.roomy"),
    [QUOTA_PACE.Idle]: t("apiCredentialProfiles:pace.idle"),
  }
  const tone =
    pace.status === QUOTA_PACE.Fast
      ? "danger"
      : pace.status === QUOTA_PACE.Ahead
        ? "warning"
        : pace.status === QUOTA_PACE.Idle
          ? "outline"
          : "success"
  return (
    <Badge
      variant={tone}
      size="sm"
      title={
        pace.elapsedPercent !== undefined
          ? t("apiCredentialProfiles:pace.detail", {
              used: pace.usedPercent,
              elapsed: pace.elapsedPercent,
            })
          : undefined
      }
    >
      {labels[pace.status]}
    </Badge>
  )
}
