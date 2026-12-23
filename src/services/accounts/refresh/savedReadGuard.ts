import { SupersededSavedReadError } from "~/services/accountCredentialRecovery/savedRead"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  hasSameCheckInRequestCredentials,
  savedReadFingerprint,
} from "~/services/accounts/identity/accountIdentity"
import type { SiteAccount } from "~/types"

/** A protocol check can precede a long wait for a site slot. Recheck at dispatch too. */
export function createSavedReadGuard(account: SiteAccount, generation: number) {
  let superseded = false
  const isCurrent = async () => {
    if (superseded) return false
    const current = await accountQueries.getAccountById(account.id)
    if (
      !current ||
      current.balanceRefreshGeneration !== generation ||
      !!current.disabled !== !!account.disabled ||
      !hasSameCheckInRequestCredentials(current, account)
    )
      superseded = true
    return !superseded
  }
  return {
    isCurrent,
    beforeDispatch: Object.assign(
      async () => {
        if (!(await isCurrent())) throw new SupersededSavedReadError()
      },
      {
        savedRead: {
          fingerprint: (requestId: string) =>
            savedReadFingerprint(account, requestId, generation),
          supersede(): never {
            superseded = true
            throw new SupersededSavedReadError()
          },
        },
      },
    ),
    get superseded() {
      return superseded
    },
  }
}
