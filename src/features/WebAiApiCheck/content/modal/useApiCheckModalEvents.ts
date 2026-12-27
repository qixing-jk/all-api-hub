import { useEffect, useRef, type RefObject } from "react"

import {
  API_CHECK_OPEN_MODAL_EVENT,
  dispatchApiCheckModalHostReady,
  type ApiCheckOpenModalDetail,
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
      if (event.persisted && session.current) resetSession(null)
    }
    window.addEventListener("pageshow", resetCachedPage)
    return () => window.removeEventListener("pageshow", resetCachedPage)
  }, [resetSession, session])

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = (event as CustomEvent<ApiCheckOpenModalDetail>).detail
      if (detail) openSelection(readApiCheckSelection(detail))
    }

    window.addEventListener(API_CHECK_OPEN_MODAL_EVENT, handleOpen)
    if (!hasSignaledHostReadyRef.current) {
      hasSignaledHostReadyRef.current = true
      dispatchApiCheckModalHostReady()
    }
    return () => {
      window.removeEventListener(API_CHECK_OPEN_MODAL_EVENT, handleOpen)
    }
  }, [openSelection])
}
