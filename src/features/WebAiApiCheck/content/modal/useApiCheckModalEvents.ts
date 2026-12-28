import { useEffect, useRef, type RefObject } from "react"

import {
  dispatchApiCheckModalHostReady,
  subscribeToApiCheckOpen,
} from "~/features/WebAiApiCheck/content/events"

import {
  readApiCheckSelection,
  type ApiCheckSelection,
  type ApiCheckSession,
} from "./apiCheckSession"

/** Attach page events for the lifetime of the host, including while its dialog is closed. */
export function useApiCheckModalEvents(
  openSelection: (next: ApiCheckSelection) => void,
  resetSession: (next: ApiCheckSelection | null) => void,
  session: RefObject<ApiCheckSession | null>,
) {
  const hasSignaledHostReadyRef = useRef(false)
  useEffect(() => {
    const resetCachedPage = (event: PageTransitionEvent) => {
      if (event.isTrusted && event.persisted && session.current)
        resetSession(null)
    }
    window.addEventListener("pageshow", resetCachedPage)
    return () => window.removeEventListener("pageshow", resetCachedPage)
  }, [resetSession, session])

  useEffect(() => {
    const unsubscribe = subscribeToApiCheckOpen((detail) => {
      openSelection(readApiCheckSelection(detail))
    })
    if (!hasSignaledHostReadyRef.current) {
      hasSignaledHostReadyRef.current = true
      dispatchApiCheckModalHostReady()
    }
    return unsubscribe
  }, [openSelection])
}
