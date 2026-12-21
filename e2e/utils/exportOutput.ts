import fs from "node:fs/promises"
import { expect, type Locator, type Page } from "@playwright/test"

import type {
  KILO_CODE_EXPORT_FILENAMES,
  KiloCodeExportFilename,
  KiloCodeSettingsFile,
  KiloCodeV7SettingsFile,
} from "~/services/integrations/kiloCode/kiloCodeExport"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const CLIPBOARD_WRITES_KEY = "__aah_e2e_profile_clipboard_writes__"

export async function installClipboardRecorder(page: Page) {
  await page.addInitScript((storageKey) => {
    window.sessionStorage.setItem(storageKey, JSON.stringify([]))

    const readWrites = (): string[] => {
      try {
        const raw = window.sessionStorage.getItem(storageKey)
        return raw ? (JSON.parse(raw) as string[]) : []
      } catch {
        return []
      }
    }

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          window.sessionStorage.setItem(
            storageKey,
            JSON.stringify([...readWrites(), text]),
          )
        },
      },
    })
  }, CLIPBOARD_WRITES_KEY)
}

export async function readClipboardWrites(page: Page): Promise<string[]> {
  return await page.evaluate((storageKey) => {
    try {
      const raw = window.sessionStorage.getItem(storageKey)
      return raw ? (JSON.parse(raw) as string[]) : []
    } catch {
      return []
    }
  }, CLIPBOARD_WRITES_KEY)
}

type KiloSettingsByFilename = {
  [KILO_CODE_EXPORT_FILENAMES.KiloV7]: KiloCodeV7SettingsFile
  [KILO_CODE_EXPORT_FILENAMES.Legacy]: KiloCodeSettingsFile
}

export async function downloadExportJson<T extends KiloCodeExportFilename>(
  button: Locator,
  filename: T,
): Promise<KiloSettingsByFilename[T]> {
  const pending = button.page().waitForEvent("download")
  await button.click()
  const file = await pending
  expect(file.suggestedFilename()).toBe(filename)
  const path = await file.path()
  if (!path) throw new Error(`No readable download for ${filename}`)
  return JSON.parse(await fs.readFile(path, "utf8"))
}

/** Compare the provider fragment with the settings file for this exact selection. */
export async function checkKiloProviderCopy(
  dialog: Locator,
  settings: KiloCodeV7SettingsFile,
) {
  const page = dialog.page()
  await dialog.getByRole("button", { name: "Copy provider config" }).click()
  await expect.poll(() => readClipboardWrites(page)).toHaveLength(1)
  expect(JSON.parse(atIndex(await readClipboardWrites(page), 0))).toEqual({
    provider: settings.provider,
    model: settings.model,
  })
}

/** Legacy creates fresh IDs per export. Callers verify each named key and model. */
export async function checkLegacyConfigCopy(
  dialog: Locator,
  { apiConfigs }: KiloCodeSettingsFile["providerProfiles"],
) {
  const page = dialog.page()
  await dialog.getByRole("button", { name: "Copy legacy apiConfigs" }).click()
  await expect.poll(() => readClipboardWrites(page)).toHaveLength(2)
  const copy: typeof apiConfigs = JSON.parse(
    atIndex(await readClipboardWrites(page), 1),
  )
  expect(Object.keys(copy)).toEqual(Object.keys(apiConfigs))
  return copy
}
