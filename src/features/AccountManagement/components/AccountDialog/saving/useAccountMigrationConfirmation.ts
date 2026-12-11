import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

import type { DialogMode } from "~/constants/dialogModes"
import type { useAccountDialog } from "~/features/AccountManagement/components/AccountDialog/workspace/useAccountDialog"
import toast from "~/lib/notify"
import type { DisplaySiteData } from "~/types"
import {
  ACCOUNT_SAVE_CONFIRMATIONS,
  type AccountMigrationConfirmation,
  type AccountSaveResponse,
} from "~/types/serviceResponse"

type MigrationState = Pick<
  ReturnType<typeof useAccountDialog>["state"],
  "url" | "siteType" | "userId" | "authType" | "accessToken"
>

/** Bind a delayed toast action to the submitted identity and dialog lifetime. */
export function useAccountMigrationConfirmation({
  account,
  isOpen,
  mode,
  state,
  saveAccountForm,
}: {
  account?: DisplaySiteData | null
  isOpen: boolean
  mode: DialogMode
  state: MigrationState
  saveAccountForm: (options?: {
    migrationConfirmation: AccountMigrationConfirmation
  }) => Promise<AccountSaveResponse | null | undefined>
}) {
  const { t } = useTranslation("accountDialog")
  const migrationSnapshotRef = useRef("")
  migrationSnapshotRef.current = JSON.stringify([
    mode,
    account?.id,
    account?.siteType,
    account?.baseUrl,
    String(account?.userId ?? ""),
    account?.token,
    state.url,
    state.siteType,
    state.userId,
    state.authType,
    state.accessToken,
  ])
  const isDialogOpenRef = useRef(isOpen)
  const dialogOpenGenerationRef = useRef(0)
  if (isDialogOpenRef.current && !isOpen) dialogOpenGenerationRef.current += 1
  isDialogOpenRef.current = isOpen
  const isDialogMountedRef = useRef(true)

  const saveAccountFormRef = useRef(saveAccountForm)
  saveAccountFormRef.current = saveAccountForm

  useEffect(() => {
    isDialogMountedRef.current = true
    return () => {
      isDialogMountedRef.current = false
    }
  }, [])

  return async () => {
    const submittedSnapshot = migrationSnapshotRef.current
    const submittedGeneration = dialogOpenGenerationRef.current
    const result = await saveAccountForm()
    if (
      result?.confirmationRequired?.kind !==
      ACCOUNT_SAVE_CONFIRMATIONS.UnverifiedMigration
    )
      return

    const migrationConfirmation = result.confirmationRequired
    toast.warning(result.message, {
      action: {
        label: t("accessTokenValidation.continueMigration"),
        pendingLabel: t("common:status.saving"),
        onClick: async () => {
          if (
            !isDialogMountedRef.current ||
            !isDialogOpenRef.current ||
            dialogOpenGenerationRef.current !== submittedGeneration ||
            migrationSnapshotRef.current !== submittedSnapshot
          ) {
            toast.error(t("accessTokenValidation.migrationConfirmationExpired"))
            return
          }
          // Recheck current validity and include edits to non-identity fields.
          const retry = await saveAccountFormRef.current({
            migrationConfirmation,
          })
          // NotificationMessage retains rejected actions. A blocked form returns
          // undefined, while explicit cancellation returns null and dismisses it.
          if (retry === undefined)
            throw new Error("Account form submission blocked")
        },
      },
    })
  }
}
