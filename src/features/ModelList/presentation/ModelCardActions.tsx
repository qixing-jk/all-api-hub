import { createContext, useContext, type ComponentProps } from "react"

/** Local-only containers suppress external effects and describe their save destination. */
export const LocalModelActions = createContext<{
  saveLabel: string
  saveDescription: string
} | null>(null)

/** Remove the actual destination, including keyboard and context-menu navigation. */
export function ModelExternalLink(props: ComponentProps<"a">) {
  return !useContext(LocalModelActions) ? (
    <a {...props} />
  ) : (
    <span aria-disabled="true" className={props.className}>
      {props.children}
    </span>
  )
}
