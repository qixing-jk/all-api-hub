import type { TFunction } from "i18next"
import { ShieldCheck } from "lucide-react"
import type { ReactNode } from "react"

import { Alert, Card, CardContent } from "~/components/ui"

interface RepairMissingKeysSetupCardProps {
  accountScope?: ReactNode
  previousResultSummary?: ReactNode
  renameOption: ReactNode
  t: TFunction
}

/**
 * Shows the pre-run setup state before starting a repair job.
 */
export function RepairMissingKeysSetupCard({
  accountScope,
  previousResultSummary,
  renameOption,
  t,
}: RepairMissingKeysSetupCardProps) {
  return (
    <Card variant="outlined" className="overflow-hidden">
      <CardContent padding="default" className="space-y-density-4">
        {accountScope}
        <div className="flex items-start gap-x-3 gap-y-density-3">
          <div className="shrink-0 rounded-lg bg-primary-soft px-2 py-density-2 text-primary-soft-foreground">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="pt-density-1 text-sm leading-6 text-secondary-foreground">
            {t("keyManagement:repairMissingKeys.initialNotice")}
          </p>
        </div>
        <Alert
          variant="warning"
          compact
          description={t("keyManagement:repairMissingKeys.remoteWriteNotice")}
        />
        {renameOption}
        {previousResultSummary}
      </CardContent>
    </Card>
  )
}
