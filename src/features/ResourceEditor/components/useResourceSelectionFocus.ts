import { useLayoutEffect, useRef } from "react"

/** Restore keyboard focus when selection moves a choice between available and ordered rows. */
export function useResourceSelectionFocus(
  selectedValues: readonly string[],
  onChange: (values: string[]) => void,
) {
  const pendingFocus = useRef<string | null>(null)
  const optionInputs = useRef(new Map<string, HTMLInputElement>())
  const searchInput = useRef<HTMLInputElement>(null)
  const selectionRegion = useRef<HTMLDivElement>(null)
  const changeMembership = (value: string, next: string[]) => {
    pendingFocus.current = value
    onChange(next)
  }
  const registerOptionInput =
    (value: string) => (input: HTMLInputElement | null) => {
      if (input) optionInputs.current.set(value, input)
      else optionInputs.current.delete(value)
    }
  // Membership moves an input between available and ordered rows. A removed
  // option may also become disabled or filtered out; search is then the next
  // usable control. Consume the request now so later searches cannot steal focus.
  useLayoutEffect(() => {
    const value = pendingFocus.current
    if (value === null) return
    pendingFocus.current = null
    const input = optionInputs.current.get(value)
    if (input && !input.disabled) input.focus()
    else if (searchInput.current) searchInput.current.focus()
    else {
      const next = [...optionInputs.current.values()].find(
        (candidate) => !candidate.disabled,
      )
      ;(next ?? selectionRegion.current)?.focus()
    }
  }, [selectedValues])
  return { changeMembership, registerOptionInput, searchInput, selectionRegion }
}
