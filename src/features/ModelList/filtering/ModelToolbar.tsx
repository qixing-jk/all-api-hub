import { useLayoutEffect, useRef, type ReactNode } from "react"

import { MODEL_LIST_TEST_IDS } from "../testIds"

/** Share the actual wrapped height with jump targets and the optional price timeline. */
export function ModelToolbar({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const toolbar = ref.current
    const page = toolbar?.parentElement
    if (!toolbar || !page || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      page.style.setProperty(
        "--model-toolbar-height",
        toolbar.offsetHeight + "px",
      )
    })
    observer.observe(toolbar)
    return () => {
      observer.disconnect()
      page.style.removeProperty("--model-toolbar-height")
    }
  }, [])
  return (
    <div
      ref={ref}
      data-model-toolbar=""
      data-testid={MODEL_LIST_TEST_IDS.controlPanel}
      className="sticky top-(--options-header-height) z-20 my-1.5 rounded-lg bg-muted p-2 [@media(max-height:480px)]:relative [@media(max-height:480px)]:top-auto"
    >
      {children}
    </div>
  )
}
