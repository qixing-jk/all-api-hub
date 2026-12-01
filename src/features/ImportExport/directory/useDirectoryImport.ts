import { useCallback, useEffect, useRef, useState } from "react"

import { AI_API_DIRECTORY_SETTINGS_KEY } from "~/services/core/storageKeys"
import type { DirectorySite } from "~/services/integrations/aiApiDirectory/contracts"
import { closedDirectoryGate } from "~/services/integrations/aiApiDirectory/featureFlags"
import { directoryImportChannel } from "~/services/integrations/aiApiDirectory/handoff"
import {
  fetchDirectorySites,
  importDirectoryBookmarks,
  previewDirectorySites,
  type DirectoryImportResult,
} from "~/services/integrations/aiApiDirectory/importDirectory"
import {
  checkDirectoryGate,
  getDirectorySettings,
  updateDirectorySettings,
  type DirectorySettings,
} from "~/services/integrations/aiApiDirectory/settings"
import { onStorageChanged } from "~/utils/browser/storage"

import { openDirectoryAccount } from "./navigation"

/** Owns preview lifetimes and feedback; import services own admission and persistence. */
export function useDirectoryImport() {
  const [settings, setSettings] = useState<DirectorySettings>({
    baseUrl: "",
    localOptIn: false,
  })
  const [gate, setGate] = useState(closedDirectoryGate)
  const [rows, setRows] = useState<
    Awaited<ReturnType<typeof previewDirectorySites>>
  >([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [results, setResults] = useState<DirectoryImportResult[]>([])
  const generation = useRef(0)
  const bridgeLoaded = useRef(false)
  const previewSites = useRef<DirectorySite[] | null>(null)
  const invalidate = useCallback(() => {
    generation.current++
  }, [])

  const refresh = useCallback(async () => {
    const current = ++generation.current
    setLoading(true)
    setRows([])
    setGate(closedDirectoryGate())
    setError(false)
    try {
      const nextSettings = await getDirectorySettings()
      const nextGate = await checkDirectoryGate(true)
      if (generation.current !== current) return
      setSettings(nextSettings)
      setGate(nextGate)
      const query = new URLSearchParams(window.location.search)
      const requestId = query.get("directoryRequest")
      if (requestId && !bridgeLoaded.current) {
        const received = await directoryImportChannel.receive(
          requestId,
          ({ site }) => {
            if (generation.current !== current) return false
            previewSites.current = [site]
            bridgeLoaded.current = true
            return true
          },
        )
        if (!received && !bridgeLoaded.current)
          throw new Error("directoryUnavailable")
      }
      const sites =
        previewSites.current ??
        (nextGate.effectiveEnabled ? await fetchDirectorySites() : [])
      const previews = await previewDirectorySites(sites)
      if (generation.current === current) setRows(previews)
    } catch {
      if (generation.current === current) setError(true)
    } finally {
      if (generation.current === current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const unsubscribe = onStorageChanged((changes, area) => {
      if (area === "local" && changes[AI_API_DIRECTORY_SETTINGS_KEY]) {
        previewSites.current = null
        void refresh()
      }
    })
    return () => {
      invalidate()
      unsubscribe()
    }
  }, [refresh, invalidate])

  useEffect(() => {
    if (!gate.expiresAt) return
    const timeout = setTimeout(
      () => void refresh(),
      Math.max(0, gate.expiresAt - Date.now()),
    )
    return () => clearTimeout(timeout)
  }, [gate.expiresAt, refresh])

  const configure = async (patch: Partial<DirectorySettings>) => {
    setBusy(true)
    try {
      await updateDirectorySettings(patch)
      await refresh()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const preview = async (sites: DirectorySite[]) => {
    previewSites.current = sites
    setResults([])
    await refresh()
  }
  const run = async (
    site: DirectorySite | null,
    action: "bookmark" | "update" | "account",
  ) => {
    if (busy || loading || !gate.effectiveEnabled) return
    setBusy(true)
    setError(false)
    try {
      if (action === "account" && site) await openDirectoryAccount(site)
      else {
        const nextResults = await importDirectoryBookmarks(
          site ? [site] : rows.map((row) => row.site),
          action === "update",
        )
        setResults(nextResults)
        if (nextResults.some((result) => result.status === "blocked"))
          setGate(await checkDirectoryGate(true))
        setRows(await previewDirectorySites(rows.map((row) => row.site)))
      }
    } catch {
      setError(true)
      setGate(await checkDirectoryGate(true))
    } finally {
      setBusy(false)
    }
  }
  return {
    settings,
    gate,
    rows,
    busy,
    loading,
    error,
    results,
    refresh,
    configure,
    preview,
    run,
  }
}
