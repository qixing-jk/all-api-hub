import { useEffect, useRef } from "react"

import { formatLocalDayKey } from "~/utils/core/dayKey"

/** Advance a calendar once per observed day, even after browser suspension. */
export function watchDayChange(
  getDay: (now: Date) => string,
  getMidnight: (now: Date, day: string) => number,
  onChange: () => void,
) {
  let day = getDay(new Date())
  let timer: ReturnType<typeof setTimeout>
  const checkDay = () => {
    clearTimeout(timer)
    const now = new Date()
    const nextDay = getDay(now)
    if (nextDay !== day) {
      day = nextDay
      onChange()
    }
    timer = setTimeout(
      checkDay,
      Math.max(1, getMidnight(now, day) - Date.now()),
    )
  }
  checkDay()
  window.addEventListener("focus", checkDay)
  document.addEventListener("visibilitychange", checkDay)
  return () => {
    clearTimeout(timer)
    window.removeEventListener("focus", checkDay)
    document.removeEventListener("visibilitychange", checkDay)
  }
}

/** Recomputes date-sensitive views at local midnight. */
export function useLocalDayChange(onChange: () => void) {
  const callback = useRef(onChange)
  callback.current = onChange
  useEffect(
    () =>
      watchDayChange(
        formatLocalDayKey,
        (now) =>
          new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate() + 1,
          ).getTime(),
        () => callback.current(),
      ),
    [],
  )
}
