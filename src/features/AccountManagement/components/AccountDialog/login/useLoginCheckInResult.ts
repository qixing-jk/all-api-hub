import { useEffect, useState } from "react"

import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import type { CheckinAccountResult } from "~/types/autoCheckin"

/** Load optional check-in history only while editing the account. */
export function useLoginCheckInResult(accountId?: string) {
  const [checkInResult, setCheckInResult] = useState<CheckinAccountResult>()
  useEffect(() => {
    if (!accountId) {
      setCheckInResult(undefined)
      return
    }
    let cancelled = false
    void autoCheckinStorage
      .getStatus({ throwOnError: false })
      .then((status) => {
        if (cancelled) return
        const savedResult =
          status?.perAccount?.[accountId] ??
          status?.accountsSnapshot?.find(
            (snapshot) => snapshot.accountId === accountId,
          )?.lastResult
        setCheckInResult(savedResult)
      })
      .catch(() => {
        // Unsupported status formats still reject with throwOnError disabled.
        if (!cancelled) setCheckInResult(undefined)
      })
    return () => {
      cancelled = true
    }
  }, [accountId])

  return checkInResult
}
