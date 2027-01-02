import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button, Input, Modal } from "~/components/ui"

/** Edit the request ID separately from the display name. */
export function CorrectFavoriteId({
  id,
  isDuplicate,
  onSave,
}: {
  id: string
  isDuplicate: (id: string) => boolean
  onSave: (from: string, to: string) => Promise<boolean>
}) {
  const { t } = useTranslation("modelList")
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(id)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const next = value.trim()
  const duplicate = isDuplicate(next)
  const title = t("favorites.correctId")
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setValue(id)
          setFailed(false)
          setOpen(true)
        }}
      >
        {title}
      </Button>
      {open && (
        <Modal
          isOpen
          title={title}
          header={<h3 className="pe-8 text-base font-semibold">{title}</h3>}
          onClose={() => setOpen(false)}
        >
          <form
            className="space-y-3"
            onSubmit={async (event) => {
              event.preventDefault()
              if (!next || next === id || duplicate || saving) return
              setSaving(true)
              const saved = await onSave(id, next)
              setSaving(false)
              setFailed(!saved)
              if (saved) setOpen(false)
            }}
          >
            <Input
              autoFocus
              aria-label={t("favorites.modelId")}
              value={value}
              onChange={(event) => {
                setFailed(false)
                setValue(event.target.value)
              }}
            />
            <p className="text-sm text-muted-foreground">
              {t("favorites.correctHint")}
            </p>
            {(duplicate || failed) && (
              <p role="alert" className="text-sm text-destructive">
                {duplicate
                  ? t("favorites.duplicate")
                  : t("favorites.saveFailed")}
              </p>
            )}
            <Button
              type="submit"
              loading={saving}
              disabled={!next || next === id || duplicate}
              className="max-sm:w-full"
            >
              {t("common:actions.save")}
            </Button>
          </form>
        </Modal>
      )}
    </>
  )
}
