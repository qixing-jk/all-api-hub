import type { Row } from "@tanstack/react-table"
import {
  useCallback,
  useImperativeHandle,
  useState,
  type Ref,
  type RefObject,
} from "react"

import { HISTORY_TABLE_FILTERS, type HistoryTableFilter } from "../contracts"
import type { BalanceHistoryAccountSummaryRow } from "./accountSummary"

const PAGE_SIZE = 20

export type HistoryTableHandle = { jump: (filter: HistoryTableFilter) => void }

/** Apply coverage jumps and text search to all sorted rows before paging. */
export function useHistoryTableNavigation({
  orderedRows,
  tableRef,
  navigationRef,
  archived,
  pending,
  conflicts,
}: {
  orderedRows: Row<BalanceHistoryAccountSummaryRow>[]
  tableRef: RefObject<HTMLDivElement | null>
  navigationRef?: Ref<HistoryTableHandle>
  archived: boolean
  pending?: string[]
  conflicts?: Set<string>
}) {
  const [query, setQuery] = useState("")
  const [selection, setSelection] = useState<{
    filter: HistoryTableFilter
    archived: boolean
  }>()
  const filter = selection?.filter
  const [page, setPage] = useState(0)
  if (
    selection &&
    (selection.archived !== archived ||
      !(filter === HISTORY_TABLE_FILTERS.Pending
        ? pending?.length
        : conflicts?.size))
  ) {
    setSelection(undefined)
    setPage(0)
  }
  const goToPage = useCallback(
    (index: number) => {
      setPage(index)
      tableRef.current?.focus({ preventScroll: true })
      tableRef.current?.scrollIntoView?.({ block: "start" })
    },
    [tableRef],
  )
  useImperativeHandle(
    navigationRef,
    () => ({
      jump(next) {
        setQuery("")
        setSelection({ filter: next, archived })
        goToPage(0)
      },
    }),
    [archived, goToPage],
  )
  const term = query.trim().toLocaleLowerCase()
  const matches = orderedRows.filter(
    ({ original: { id, label } }) =>
      (!filter ||
        (filter === HISTORY_TABLE_FILTERS.Conflict
          ? conflicts?.has(id)
          : pending?.includes(id))) &&
      label.toLocaleLowerCase().includes(term),
  )
  const pages = Math.ceil(matches.length / PAGE_SIZE)
  const current = Math.min(page, Math.max(0, pages - 1))
  const visibleRows = matches.slice(
    current * PAGE_SIZE,
    (current + 1) * PAGE_SIZE,
  )

  return {
    filter,
    query,
    current,
    pages,
    visibleRows,
    goToPage,
    matchCount: matches.length,
    isFiltered: Boolean(term || filter),
    clearFilter() {
      setSelection(undefined)
      setPage(0)
    },
    search(value: string) {
      setQuery(value)
      setPage(0)
    },
  }
}
