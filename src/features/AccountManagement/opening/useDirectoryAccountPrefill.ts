import { useEffect } from "react"
import { useTranslation } from "react-i18next"

import { useAccountDialogActions } from "~/features/AccountManagement/dialogs/useDialogStateContext"
import toast from "~/lib/notify"
import { directoryAccountChannel } from "~/services/integrations/aiApiDirectory/handoff"
import { checkDirectoryGate } from "~/services/integrations/aiApiDirectory/settings"

/** Receive a directory draft without treating it as sponsor or backup data. */
export function useDirectoryAccountPrefill() {
  const { openAddAccount } = useAccountDialogActions()
  const { t } = useTranslation("importExport")
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get(
      "directoryAccount",
    )
    if (!id) return
    let cancelled = false
    void (async () => {
      try {
        if (!(await checkDirectoryGate(true)).effectiveEnabled)
          throw new Error("directoryDisabled")
        const received = await directoryAccountChannel.receive(
          id,
          (prefill) => {
            if (cancelled) return false
            openAddAccount(prefill)
            return true
          },
        )
        if (!cancelled && !received) throw new Error("directoryUnavailable")
        if (!cancelled) {
          const url = new URL(window.location.href)
          url.searchParams.delete("directoryAccount")
          window.history.replaceState(null, "", url)
        }
      } catch {
        if (!cancelled) toast.error(t("directory.failed"))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [openAddAccount, t])
}
