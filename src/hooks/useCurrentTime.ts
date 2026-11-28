import { useSyncExternalStore } from "react"

const CURRENT_TIME_REFRESH_INTERVAL_MS = 60_000

// One clock per page, regardless of how many table rows display timestamps.
const listeners = new Set<() => void>()
let currentTime = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
const getSnapshot = () => currentTime
const refresh = () => {
  currentTime = Date.now()
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    timer = setInterval(refresh, CURRENT_TIME_REFRESH_INTERVAL_MS)
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    refresh()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      clearInterval(timer)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }
}

/** Updates visible time labels each minute and immediately when the page resumes. */
export function useCurrentTime() {
  useSyncExternalStore(subscribe, getSnapshot)
  // The snapshot triggers periodic renders; new data may arrive between ticks.
  return Date.now()
}
