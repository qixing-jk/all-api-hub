import { useEffect, useState } from "react"

import {
  getBrowserNotificationAvailability,
  type BrowserNotificationAvailability,
} from "~/services/notifications/browserNotificationAvailability"
import {
  onPermissionsAdded,
  onPermissionsRemoved,
} from "~/utils/browser/permissions"

/** Keep the configured channel distinct from current permission to use it. */
export function useBrowserNotificationAvailability(enabled = true) {
  const [status, setStatus] = useState<
    BrowserNotificationAvailability | "loading"
  >("loading")
  useEffect(() => {
    if (!enabled) return
    let active = true
    const refresh = () => {
      void getBrowserNotificationAvailability().then((value) => {
        if (active) setStatus(value)
      })
    }
    refresh()
    const added = onPermissionsAdded(refresh)
    const removed = onPermissionsRemoved(refresh)
    window.addEventListener("focus", refresh)
    return () => {
      active = false
      added()
      removed()
      window.removeEventListener("focus", refresh)
    }
  }, [enabled])
  return [status, setStatus] as const
}
