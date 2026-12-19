import { useTranslation } from "react-i18next"

import { HelpHintIcon } from "~/components/icons/productIcons"
import { IconButton } from "~/components/ui"

const riskHintStyles = {
  inline: {
    variant: "ghost",
    size: "xs",
    className: "shrink-0 text-faint-foreground",
  },
  header: { variant: "outline", size: "sm" },
} as const

/** Shared, compact risk disclosure beside check-in controls. */
export function AutoCheckinRiskHint({
  placement = "inline",
}: {
  placement?: keyof typeof riskHintStyles
}) {
  const { t } = useTranslation("autoCheckin")

  return (
    <IconButton
      type="button"
      {...riskHintStyles[placement]}
      aria-label={t("riskNotice.label")}
      tooltip={t("riskNotice.description")}
    >
      <HelpHintIcon className="h-4 w-4" aria-hidden="true" />
    </IconButton>
  )
}
