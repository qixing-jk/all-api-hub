import { isEqual } from "lodash-es"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import type { DialogAccountActions } from "~/features/AccountManagement/dialogs/useDialogStateContext"
import toast from "~/lib/notify"
import {
  resolveLoginProviderClaims,
  type LoginClaimTarget,
  type LoginProviderClaimConflict,
} from "~/services/accountLogin/providerClaims"
import { loginProviderEvidence } from "~/services/accountLogin/providerEvidence"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import type { DisplaySiteData } from "~/types"

import { ACCOUNT_FORM_SECTIONS } from "../form/accountFormSections"
import type { AccountDialogDraft } from "../models"

/** Guard navigation to an occupied method without changing how the draft is saved. */
export function useLoginClaimNavigation({
  editableAccountId,
  showAccountForm,
  claimTarget,
  claimedLoginProviders,
  draft,
  displayData,
  openEditAccount,
}: {
  editableAccountId?: string
  showAccountForm: boolean
  claimTarget: LoginClaimTarget
  claimedLoginProviders: readonly LoginProviderClaimConflict[]
  draft: AccountDialogDraft
  displayData: readonly DisplaySiteData[]
  openEditAccount: DialogAccountActions["openEditAccount"]
}) {
  const { t } = useTranslation("accountDialog")
  const url = claimTarget.site_url
  const [pendingClaimOwner, setPendingClaimOwner] =
    useState<LoginProviderClaimConflict>()
  const request = useRef<symbol | null>(null)
  // A late read must never replace a newer draft or reopen a closed dialog.
  useEffect(
    () => () => {
      request.current = null
    },
    [draft, url, editableAccountId, showAccountForm],
  )
  // Compare the hydrated form only on navigation. A new or restored draft
  // has no clean saved baseline and must not be silently discarded.
  const initialEditor = useRef<{
    id: string
    url: string
    draft: AccountDialogDraft
  } | null>(null)
  useEffect(() => {
    if (editableAccountId === undefined) {
      initialEditor.current = null
    } else if (
      showAccountForm &&
      initialEditor.current?.id !== editableAccountId
    ) {
      initialEditor.current = {
        id: editableAccountId,
        url,
        draft,
      }
    }
  }, [editableAccountId, showAccountForm, draft, url])

  const openClaimOwner = async (claim: LoginProviderClaimConflict) => {
    setPendingClaimOwner(undefined)
    const owner = displayData.find(
      (candidate) => candidate.id === claim.owner.id,
    )
    const token = Symbol()
    request.current = token
    try {
      const [accounts, evidence] = await Promise.all([
        accountQueries.getAllAccountsOrThrow(),
        loginProviderEvidence.readAllOrThrow(),
      ])
      if (request.current !== token) return
      const current = resolveLoginProviderClaims({
        accounts,
        target: claimTarget,
        evidence,
      })
      if (
        !owner ||
        !current.some(
          (item) =>
            item.owner.id === owner.id && item.provider === claim.provider,
        )
      ) {
        toast.error(t("login.ownerChanged"))
        return
      }
      openEditAccount(owner, { focusSection: ACCOUNT_FORM_SECTIONS.LOGIN })
    } catch {
      if (request.current === token) toast.error(t("messages.loadFailed"))
    }
  }
  const requestClaimOwnerEdit = (accountId: string) => {
    const owner = claimedLoginProviders.find(
      (claim) => claim.owner.id === accountId,
    )
    if (!owner) return
    const initial = initialEditor.current
    if (
      initial &&
      initial.id === editableAccountId &&
      initial.url === url &&
      isEqual(
        { ...initial.draft, loginChanged: undefined },
        { ...draft, loginChanged: undefined },
      )
    ) {
      void openClaimOwner(owner)
    } else setPendingClaimOwner(owner)
  }

  return {
    requestClaimOwnerEdit,
    confirmation: {
      isOpen: Boolean(pendingClaimOwner),
      onClose: () => setPendingClaimOwner(undefined),
      onConfirm: () => {
        if (pendingClaimOwner) void openClaimOwner(pendingClaimOwner)
      },
    },
  }
}
