import { useTranslation } from "react-i18next"

import { Button, Card } from "~/components/ui"
import {
  ACCOUNT_SETUP_STATES,
  type AccountSetupState,
} from "~/features/AutoCheckin/workspace/accountSetupState"

interface EmptyResultsProps {
  hasHistory: boolean
  setupState?: AccountSetupState
  onOpenAccounts?: () => void
}

/**
 * Shown when no auto-checkin runs or history exist yet.
 * @param props Props container for the component.
 * @param props.hasHistory Toggles messaging between past runs and first-time state.
 * @param props.setupState Current account prerequisite state for auto check-in.
 * @param props.onOpenAccounts Navigates to account management when setup is incomplete.
 */
export default function EmptyResults({
  hasHistory,
  setupState = ACCOUNT_SETUP_STATES.Ready,
  onOpenAccounts,
}: EmptyResultsProps) {
  const { t } = useTranslation("autoCheckin")
  const needsAccountSetup = setupState !== ACCOUNT_SETUP_STATES.Ready
  const title = needsAccountSetup
    ? setupState === ACCOUNT_SETUP_STATES.NoAccounts
      ? t("execution.empty.noAccounts")
      : t("execution.empty.noDetectionAccounts")
    : hasHistory
      ? t("execution.empty.noResults")
      : t("execution.empty.noHistory")
  const description = needsAccountSetup
    ? setupState === ACCOUNT_SETUP_STATES.NoAccounts
      ? t("execution.empty.noAccountsDesc")
      : t("execution.empty.noDetectionAccountsDesc")
    : hasHistory
      ? t("execution.empty.noResultsDesc")
      : t("execution.empty.noHistoryDesc")

  return (
    <Card className="flex flex-col items-center justify-center gap-x-4 gap-y-density-4 py-density-16">
      <div className="text-center">
        <h3 className="text-lg font-semibold text-foreground">{title}</h3>
        <p className="mt-density-2 text-sm text-muted-foreground">
          {description}
        </p>
      </div>
      {needsAccountSetup && onOpenAccounts ? (
        <Button type="button" onClick={onOpenAccounts}>
          {setupState === ACCOUNT_SETUP_STATES.NoAccounts
            ? t("execution.empty.addAccount")
            : t("execution.empty.openAccounts")}
        </Button>
      ) : null}
    </Card>
  )
}
