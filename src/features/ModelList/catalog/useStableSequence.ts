import { useMemo } from "react"

/** Reuse only the last ordered set of immutable inputs, never a search history. */
export function useStableSequence<T>(items: T[]) {
  const stabilize = useMemo(() => {
    let previous: T[] = []
    return (next: T[]) => {
      if (
        next !== previous &&
        (next.length !== previous.length ||
          next.some((item, index) => item !== previous[index]))
      ) {
        previous = next
      }
      return previous
    }
  }, [])
  return stabilize(items)
}
