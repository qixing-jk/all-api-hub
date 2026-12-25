import { isEqual } from "lodash-es"
import { useEffect, useRef, useState } from "react"

import type { DialogAccountActions } from "~/features/AccountManagement/dialogs/useDialogStateContext"
import type { DisplaySiteData } from "~/types"

import { ACCOUNT_FORM_SECTIONS } from "../form/accountFormSections"
import type { AccountDialogDraft } from "../models"

/** Guard navigation to an occupied method without changing how the draft is saved. */
export function useLoginClaimNavigation({
  editableAccountId,
  showAccountForm,
  url,
  draft,
  displayData,
  openEditAccount,
}: {
  editableAccountId?: string
  showAccountForm: boolean
  url: string
  draft: AccountDialogDraft
  displayData: readonly DisplaySiteData[]
  openEditAccount: DialogAccountActions["openEditAccount"]
}) {
  const [pendingClaimOwner, setPendingClaimOwner] = useState<DisplaySiteData>()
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

  const openClaimOwner = (owner: DisplaySiteData) => {
    setPendingClaimOwner(undefined)
    openEditAccount(owner, { focusSection: ACCOUNT_FORM_SECTIONS.LOGIN })
  }
  const requestClaimOwnerEdit = (accountId: string) => {
    const owner = displayData?.find((candidate) => candidate.id === accountId)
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
      openClaimOwner(owner)
    } else setPendingClaimOwner(owner)
  }

  return {
    requestClaimOwnerEdit,
    confirmation: {
      isOpen: Boolean(pendingClaimOwner),
      onClose: () => setPendingClaimOwner(undefined),
      onConfirm: () => {
        if (pendingClaimOwner) openClaimOwner(pendingClaimOwner)
      },
    },
  }
}
