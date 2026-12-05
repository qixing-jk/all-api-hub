import {
  CalendarDays,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  Layers3,
  ListFilter,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "~/components/ActionMenu"
import {
  Button,
  ConfirmDialog,
  IconButton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "~/components/ui"
import {
  createLogHistoryExport,
  downloadLogHistoryFile,
  serializeLogHistoryCsv,
} from "~/features/Logging/logHistoryExport"
import toast from "~/lib/notify"
import {
  listLogHistory,
  subscribeToLogHistory,
} from "~/services/logging/logHistory"
import { clearLogHistoryFromBackground } from "~/services/logging/logHistoryClient"
import { LOG_CONTEXTS, LOG_LEVELS, type LogHistoryEntry } from "~/types/logging"
import { getExtensionVersion } from "~/utils/browser/runtime"

const PAGE_SIZE = 100
const TIME_WINDOWS = {
  all: Infinity,
  minutes: 5 * 60 * 1000,
  hour: 60 * 60 * 1000,
} as const

/** View recent persisted logs and follow live storage updates without a console. */
export default function LogHistoryDialog() {
  const { t, i18n } = useTranslation(["settings", "common"])
  const [entries, setEntries] = useState<LogHistoryEntry[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [hasReadError, setHasReadError] = useState(false)
  const [isLive, setIsLive] = useState(true)
  const liveRef = useRef(true)
  const readState = useRef({ sequence: 0 })
  const [search, setSearch] = useState("")
  const [level, setLevel] = useState("all")
  const [context, setContext] = useState("all")
  const [period, setPeriod] = useState<keyof typeof TIME_WINDOWS>("all")
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)
  const [isClearOpen, setIsClearOpen] = useState(false)
  const [isClearing, setIsClearing] = useState(false)
  const [exportErrorFormat, setExportErrorFormat] = useState<
    "json" | "csv" | null
  >(null)
  const levelLabels = {
    debug: t("settings:logging.levels.debug"),
    info: t("settings:logging.levels.info"),
    warn: t("settings:logging.levels.warn"),
    error: t("settings:logging.levels.error"),
  }
  const periodLabels = {
    all: t("settings:logging.history.allTime"),
    minutes: t("settings:logging.history.lastMinutes"),
    hour: t("settings:logging.history.lastHour"),
  }
  const exportFormatLabels = {
    json: t("settings:logging.history.exportJson"),
    csv: t("settings:logging.history.exportCsv"),
  }

  const reload = useCallback(async () => {
    const sequence = ++readState.current.sequence
    try {
      const next = await listLogHistory()
      if (sequence !== readState.current.sequence) return
      setEntries(next)
      setHasReadError(false)
    } catch {
      if (sequence === readState.current.sequence) setHasReadError(true)
    } finally {
      if (sequence === readState.current.sequence) setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    const state = readState.current
    const unsubscribe = subscribeToLogHistory(() => {
      if (liveRef.current) void reload()
    })
    void reload()
    const timer = window.setInterval(() => {
      if (liveRef.current) void reload()
    }, 30_000)
    return () => {
      state.sequence++
      unsubscribe()
      window.clearInterval(timer)
    }
  }, [reload])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    const cutoff = Date.now() - TIME_WINDOWS[period]
    return entries.filter(
      (entry) =>
        entry.timestamp >= cutoff &&
        (level === "all" || entry.level === level) &&
        (context === "all" || entry.context === context) &&
        (!query ||
          `${entry.scope} ${entry.message} ${entry.details ?? ""}`
            .toLowerCase()
            .includes(query)),
    )
  }, [entries, search, level, context, period])
  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        dateStyle: "short",
        timeStyle: "medium",
      }),
    [i18n.language],
  )

  const toggleLive = () => {
    liveRef.current = !liveRef.current
    readState.current.sequence++
    setIsLive(liveRef.current)
    setIsLoading(false)
    if (liveRef.current) void reload()
  }
  const copyLogs = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(filtered, null, 2))
      toast.success(t("settings:logging.history.copied"))
    } catch {
      toast.error(t("settings:logging.history.copyError"))
    }
  }
  const exportLogs = (format: "json" | "csv") => {
    if (isLoading || hasReadError || filtered.length === 0) return

    const exportedAt = new Date()
    try {
      const payload = createLogHistoryExport({
        entries: filtered,
        retainedCount: entries.length,
        filters: { search, level, context, period },
        exportedAt: exportedAt.toISOString(),
        extensionVersion: getExtensionVersion(),
      })
      const text =
        format === "json"
          ? JSON.stringify(payload, null, 2)
          : serializeLogHistoryCsv(filtered)
      downloadLogHistoryFile(text, format, exportedAt)
      setExportErrorFormat(null)
      toast.success(
        t("settings:logging.history.exported", {
          format: exportFormatLabels[format],
          count: filtered.length,
        }),
        { position: "top-center" },
      )
    } catch {
      setExportErrorFormat(format)
    }
  }
  const clearHistory = async () => {
    setIsClearing(true)
    try {
      await clearLogHistoryFromBackground()
      setIsClearOpen(false)
      await reload()
    } catch {
      toast.error(t("settings:logging.history.clearError"))
    } finally {
      setIsClearing(false)
    }
  }

  return (
    <>
      <div className="shrink-0 space-y-density-2 border-b px-4 py-density-3">
        <div className="flex items-center gap-2">
          <Input
            className="w-full"
            containerClassName="min-w-0 flex-1"
            leftIcon={<Search className="size-4" aria-hidden="true" />}
            aria-label={t("settings:logging.history.search")}
            placeholder={t("settings:logging.history.search")}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setVisibleLimit(PAGE_SIZE)
            }}
          />
          <div className="flex shrink-0 items-center divide-x rounded-md border shadow-xs">
            <IconButton
              variant="ghost"
              size="none"
              className="size-(--density-control) rounded-none rounded-l-md"
              aria-label={t("common:actions.refresh")}
              onClick={() => void reload()}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
            </IconButton>
            <IconButton
              variant="ghost"
              size="none"
              className="size-(--density-control) rounded-none"
              aria-label={t("common:actions.clear")}
              disabled={!entries.length || hasReadError}
              onClick={() => setIsClearOpen(true)}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </IconButton>
            <IconButton
              variant={isLive ? "ghost" : "warningGhost"}
              size="none"
              className="size-(--density-control) rounded-none rounded-r-md aria-pressed:bg-warning-soft"
              aria-label={
                isLive
                  ? t("settings:logging.history.pause")
                  : t("settings:logging.history.resume")
              }
              aria-pressed={!isLive}
              onClick={toggleLive}
            >
              {isLive ? (
                <Pause className="size-4" aria-hidden="true" />
              ) : (
                <Play className="size-4" aria-hidden="true" />
              )}
            </IconButton>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Select
            value={period}
            onValueChange={(value) => {
              setPeriod(value as keyof typeof TIME_WINDOWS)
              setVisibleLimit(PAGE_SIZE)
            }}
          >
            <SelectTrigger
              className="col-span-2 w-full min-w-0 sm:col-span-1"
              aria-label={t("settings:logging.history.period")}
            >
              <CalendarDays className="size-4" aria-hidden="true" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(periodLabels).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={level}
            onValueChange={(value) => {
              setLevel(value)
              setVisibleLimit(PAGE_SIZE)
            }}
          >
            <SelectTrigger
              className="w-full min-w-0"
              aria-label={t("settings:logging.history.level")}
            >
              <ListFilter className="size-4" aria-hidden="true" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {t("settings:logging.history.allLevels")}
              </SelectItem>
              {LOG_LEVELS.map((value) => (
                <SelectItem key={value} value={value}>
                  {levelLabels[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={context}
            onValueChange={(value) => {
              setContext(value)
              setVisibleLimit(PAGE_SIZE)
            }}
          >
            <SelectTrigger
              className="w-full min-w-0"
              aria-label={t("settings:logging.history.context")}
            >
              <Layers3 className="size-4" aria-hidden="true" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {t("settings:logging.history.allContexts")}
              </SelectItem>
              {LOG_CONTEXTS.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {hasReadError && (
        <p
          role="alert"
          className="px-4 py-density-2 text-sm text-destructive-text"
        >
          {t("settings:logging.history.loadError")}
        </p>
      )}
      {exportErrorFormat && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-density-2 text-sm"
        >
          <p className="text-destructive-text">
            {t("settings:logging.history.exportError")}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={isLoading || hasReadError || filtered.length === 0}
            onClick={() => exportLogs(exportErrorFormat)}
          >
            {t("settings:logging.history.retryExport")}
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-density-3">
        {isLoading ? (
          <Spinner />
        ) : filtered.length > 0 ? (
          <ol className="space-y-density-3">
            {filtered.slice(0, visibleLimit).map((entry) => (
              <li key={entry.id} className="rounded-lg border bg-card p-3">
                <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                  <time dateTime={new Date(entry.timestamp).toISOString()}>
                    {dateFormat.format(entry.timestamp)}
                  </time>
                  <span>{levelLabels[entry.level]}</span>
                  <span>{entry.context}</span>
                  <span className="break-all">{entry.scope}</span>
                </div>
                <p className="mt-density-1 text-sm break-words whitespace-pre-wrap text-foreground">
                  {entry.message}
                </p>
                {entry.details && (
                  <details className="mt-density-2">
                    <summary className="cursor-pointer text-xs text-muted-foreground">
                      {t("settings:logging.history.details")}
                    </summary>
                    <pre className="mt-density-2 rounded bg-muted p-2 font-mono text-xs break-all whitespace-pre-wrap">
                      {entry.details}
                    </pre>
                  </details>
                )}
              </li>
            ))}
          </ol>
        ) : hasReadError ? null : (
          <p className="py-density-6 text-center text-sm text-muted-foreground">
            {t("settings:logging.history.empty")}
          </p>
        )}
        {filtered.length > visibleLimit && (
          <Button
            className="mt-density-3 w-full"
            variant="outline"
            size="sm"
            onClick={() => setVisibleLimit((limit) => limit + PAGE_SIZE)}
          >
            {t("settings:logging.history.more")}
          </Button>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-density-2 border-t px-4 py-density-2">
        <p className="text-xs text-muted-foreground">
          {t("settings:logging.history.showing", {
            visible: Math.min(visibleLimit, filtered.length),
            total: entries.length,
          })}
        </p>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 max-sm:flex-col-reverse max-sm:items-end">
          <Button
            size="sm"
            variant="outline"
            disabled={!filtered.length || hasReadError}
            onClick={() => void copyLogs()}
            leftIcon={<Copy className="size-4" />}
          >
            {t("settings:logging.history.copy")}
          </Button>
          <ActionMenu
            label={t("settings:logging.history.export")}
            icon={Download}
            side="top"
            groups={[
              {
                id: "formats",
                label: t("settings:logging.history.exportCurrentFilter"),
                actions: [
                  {
                    id: "json",
                    label: exportFormatLabels.json,
                    count: t("settings:logging.history.exportCount", {
                      count: filtered.length,
                    }),
                    icon: FileJson,
                    disabled: isLoading || hasReadError || !filtered.length,
                    onSelect: () => exportLogs("json"),
                  },
                  {
                    id: "csv",
                    label: exportFormatLabels.csv,
                    count: t("settings:logging.history.exportCount", {
                      count: filtered.length,
                    }),
                    icon: FileSpreadsheet,
                    disabled: isLoading || hasReadError || !filtered.length,
                    onSelect: () => exportLogs("csv"),
                  },
                ],
              },
            ]}
            description={t("settings:logging.history.exportDescription")}
            showChevron
          />
        </div>
      </div>
      <ConfirmDialog
        intent="destructive"
        isOpen={isClearOpen}
        onClose={() => setIsClearOpen(false)}
        title={t("settings:logging.history.clearTitle")}
        description={t("settings:logging.history.clearDescription")}
        confirmLabel={t("common:actions.clear")}
        cancelLabel={t("common:actions.cancel")}
        isWorking={isClearing}
        onConfirm={() => void clearHistory()}
      />
    </>
  )
}
