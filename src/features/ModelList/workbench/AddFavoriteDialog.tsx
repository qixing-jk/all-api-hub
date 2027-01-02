import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  Checkbox,
  Input,
  Modal,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from "~/components/ui"

import type { CalculatedModelItem } from "../presentation/modelListItems"
import type { useModelListWorkbench } from "../useModelListWorkbench"

import "./addFavoriteDialog.css"

import { favoriteFromModel, matchesFavorite } from "./favoriteEntry"

const ADD_MODES = { Input: "input", Pick: "pick" } as const
const MAX_SUGGESTIONS = 5

/** Add a local favorite even if no catalog is available. */
export function AddFavoriteDialog({
  workbench,
  onClose,
  onSelect,
  models,
}: {
  models: CalculatedModelItem[]
  workbench: ReturnType<typeof useModelListWorkbench>
  onClose: () => void
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation("modelList")
  const [input, setInput] = useState("")
  const [name, setName] = useState("")
  const [vendor, setVendor] = useState("")
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [mode, setMode] = useState<string>(ADD_MODES.Input)
  const [selected, setSelected] = useState<string[]>([])
  const [query, setQuery] = useState("")
  const sessionActive = useRef(false)
  const sessionToken = useRef(0)
  const { identity, favoriteIds } = workbench
  useEffect(() => {
    sessionActive.current = true
    return () => {
      sessionActive.current = false
    }
  }, [])
  const handleClose = () => {
    sessionToken.current += 1
    onClose()
  }
  const catalog = useMemo(() => {
    const map = new Map<string, ReturnType<typeof favoriteFromModel>>()
    for (const item of models) {
      const key = identity(item.model.model_name)
      if (!map.has(key)) map.set(key, favoriteFromModel(item))
    }
    return map
  }, [models, identity])
  const picking = mode === ADD_MODES.Pick
  const ids = picking
    ? selected
    : input
        .split(/[,，\n]/u)
        .map((id) => id.trim())
        .filter(Boolean)
  const batch = picking || ids.length > 1
  const id = ids[0] ?? ""
  const suggestion = catalog.get(identity(id))
  const seen = new Set(favoriteIds)
  const preview = ids.map((id) => {
    const key = identity(id)
    const duplicate = seen.has(key)
    seen.add(key)
    const match = catalog.get(key)
    const entry = {
      ...match,
      id,
      name: (!batch && name.trim()) || match?.name || id,
      vendor: (!batch && vendor.trim()) || match?.vendor,
    }
    return { entry, duplicate }
  })
  const entries = preview
    .filter((item) => !item.duplicate)
    .map((item) => item.entry)
  const first = entries[0]
  const options = [...catalog.values()].filter((item) =>
    matchesFavorite(item, picking ? query : id),
  )
  /** Keep edits available for retry when local storage is unavailable. */
  async function submit() {
    if (!first || saving) return
    const token = sessionToken.current
    setSaving(true)
    const ok = await workbench.addFavorites(entries)
    if (!sessionActive.current || sessionToken.current !== token) return
    setSaving(false)
    setFailed(!ok)
    if (ok) {
      onSelect(first.id)
      handleClose()
    }
  }
  return (
    <Modal
      isOpen
      onClose={handleClose}
      title={t("favorites.manual")}
      header={
        <h3 className="pe-8 text-base font-semibold">
          {t("favorites.manual")}
        </h3>
      }
      panelClassName="add-favorite-dialog"
      footer={
        <Button
          disabled={!first}
          loading={saving}
          className="max-sm:w-full"
          onClick={submit}
        >
          {t("favorites.addToWorkbench")}
          {batch && ` (${entries.length})`}
        </Button>
      }
    >
      <Tabs value={mode} onValueChange={setMode}>
        <TabsList variant="default" className="mb-4 grid w-full grid-cols-2">
          <TabsTrigger value={ADD_MODES.Input}>
            {t("favorites.manualTab")}
          </TabsTrigger>
          <TabsTrigger value={ADD_MODES.Pick}>
            {t("favorites.picker")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value={ADD_MODES.Input} className="grid gap-3 text-sm">
          <p className="text-xs text-muted-foreground">
            {t("favorites.pasteHint")}
          </p>
          <label>
            {t("favorites.modelId")}
            <Textarea
              rows={batch ? 4 : 1}
              className="mt-1 min-h-10 font-mono"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
          </label>
          {batch ? (
            <div>
              <div className="flex flex-wrap gap-1">
                {preview.map(({ entry, duplicate }, i) => (
                  <span
                    key={i}
                    className="rounded bg-surface-subtle px-2 py-1 text-xs wrap-anywhere data-[duplicate=true]:text-muted-foreground data-[duplicate=true]:line-through"
                    data-duplicate={duplicate}
                  >
                    {entry.id}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-xs" role="status">
                {t("favorites.preview", {
                  added: entries.length,
                  skipped: ids.length - entries.length,
                })}
              </p>
            </div>
          ) : (
            <>
              {id && !first && <p role="status">{t("favorites.duplicate")}</p>}
              {id &&
                options.slice(0, MAX_SUGGESTIONS).map(
                  (item) =>
                    item.id !== id && (
                      <button
                        type="button"
                        key={item.id}
                        className="flex flex-wrap justify-between gap-1 px-2 py-1 text-left wrap-anywhere hover:bg-surface-subtle"
                        onClick={() => setInput(item.id)}
                      >
                        {item.id}
                        <span className="text-xs text-muted-foreground">
                          {favoriteIds.has(identity(item.id))
                            ? t("favorites.duplicate")
                            : item.vendor}
                        </span>
                      </button>
                    ),
                )}
              <label className="grid gap-1">
                {t("favorites.displayName")}
                <Input
                  value={name}
                  placeholder={suggestion?.name ?? id}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="grid gap-1">
                {t("favorites.vendor")}
                <Input
                  placeholder={suggestion?.vendor}
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                />
              </label>
            </>
          )}
        </TabsContent>
        <TabsContent value={ADD_MODES.Pick}>
          <Input
            type="search"
            aria-label={t("searchModels")}
            placeholder={t("searchModels")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="mt-2 max-h-72 divide-y overflow-y-auto">
            {options.map((item) => {
              const saved = favoriteIds.has(identity(item.id))
              return (
                <label
                  key={item.id}
                  className="flex items-center gap-3 px-1 py-2 text-sm wrap-anywhere hover:bg-surface-subtle"
                >
                  <Checkbox
                    disabled={saved}
                    checked={saved || selected.includes(item.id)}
                    onCheckedChange={(checked) =>
                      setSelected((prev) =>
                        checked
                          ? [...prev, item.id]
                          : prev.filter((id) => id !== item.id),
                      )
                    }
                  />
                  <span className="min-w-0 flex-1">
                    {item.name}
                    {item.name !== item.id && (
                      <span className="block text-xs text-muted-foreground">
                        {item.id}
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {saved ? t("favorites.duplicate") : item.vendor}
                  </span>
                </label>
              )
            })}
            {!options.length && (
              <p className="py-4 text-sm text-muted-foreground">
                {catalog.size
                  ? t("noMatchingModels")
                  : t("favorites.noCatalog")}
              </p>
            )}
          </div>
        </TabsContent>
      </Tabs>
      {failed && <p role="alert">{t("favorites.saveFailed")}</p>}
    </Modal>
  )
}
