import { useEffect, useRef } from "react"

import { watchDayChange } from "~/hooks/useLocalDayChange"
import {
  getCheckInResetTimeZone,
  isCheckInMethodId,
  isManualOnlyCheckInMethod,
  isRewardStateCheckInMethod,
} from "~/services/checkin/autoCheckin/providers/registry"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import { createUnixDayKeyFormatter } from "~/utils/core/dayKey"

/** Use only the verified reset calendar of a selected reward-status method. */
export function getManualCheckInTimeZone(methodId: string | undefined) {
  return isCheckInMethodId(methodId) &&
    (isManualOnlyCheckInMethod(methodId) ||
      isRewardStateCheckInMethod(methodId))
    ? getCheckInResetTimeZone(methodId)
    : undefined
}

/** Multiple selected accounts in the same time zone share a single timer. */
export function useManualCheckInDayChange(
  methodIds: (string | undefined)[],
  onChange: (zone: string) => void,
) {
  const callback = useRef(onChange)
  callback.current = onChange
  const zones = [
    ...new Set(methodIds.map(getManualCheckInTimeZone).filter(Boolean)),
  ]
    .sort()
    .join(",")
  useEffect(() => {
    if (!zones) return
    const cleanups = zones.split(",").map((zone) => {
      const formatDay = createUnixDayKeyFormatter(zone)
      return watchDayChange(
        (now) => formatDay(now.getTime() / 1000),
        (now, day) => getCheckInDayDispatchDeadline(day, zone, now.getTime()),
        () => callback.current(zone),
      )
    })
    return () => cleanups.forEach((cleanup) => cleanup())
  }, [zones])
}
