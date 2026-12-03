import { useCallback } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button, WorkflowTransitionButton } from "~/components/ui"
import { cn } from "~/lib/utils"
import { openAccountManagerWithSearch } from "~/utils/navigation"

interface AccountLinkButtonProps {
  accountId: string
  accountName: string
  label?: ReactNode
  className?: string
  onClick?: () => void
}

/**
 * A button that links to the account manager page with the given account ID.
 * @param props - The properties of the button.
 * @param props.accountId - The ID of the account to link to.
 * @param props.accountName - The name of the account to display.
 * @param [props.label] - Optional visible text for the account action.
 * @param [props.className] - The CSS class name to apply to the button.
 * @param [props.onClick] - Optional in-place action to use instead of navigation.
 */
export default function AccountLinkButton({
  accountId,
  accountName,
  label,
  className,
  onClick,
}: AccountLinkButtonProps) {
  const { t } = useTranslation("account")
  const handleClick = useCallback(async () => {
    if (onClick) {
      onClick()
      return
    }
    await openAccountManagerWithSearch(accountId)
  }, [accountId, onClick])

  const buttonProps = {
    type: "button" as const,
    size: "xs" as const,
    variant: "link" as const,
    className: cn("max-w-full min-w-0", className),
    onClick: handleClick,
    title: accountName,
    "aria-label": t("actions.reviewAccountNamed", { name: accountName }),
  }

  return onClick ? (
    <Button {...buttonProps}>{label ?? accountName}</Button>
  ) : (
    <WorkflowTransitionButton {...buttonProps}>
      {label ?? accountName}
    </WorkflowTransitionButton>
  )
}
