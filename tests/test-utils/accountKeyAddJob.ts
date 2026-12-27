import type { AddJob } from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import { ACCOUNT_KEY_AUTO_PROVISION_MODES as Modes } from "~/types/accountKeyAutoProvisioning"

/** Synthetic local record for list actions and overlapping repairs. */
export function buildAccountKeyAddJob(
  accountId: string,
  status: AddJob["status"],
  mode: AddJob["mode"] = Modes.Default,
): AddJob {
  return {
    accountId,
    status,
    mode,
    fingerprint: "fixture",
    identityFingerprint: "account",
    completed: [],
    profileIds: [],
    updatedAt: 1,
  }
}
