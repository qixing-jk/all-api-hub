import fs from "node:fs/promises"
import path from "node:path"
import { createInstance } from "i18next"
import { describe, expect, it } from "vitest"

import { createLocaleAssetContents } from "~/locales/runtime-assets"

const localeRoot = path.join(process.cwd(), "src", "locales")

function flatten(
  value: Record<string, unknown>,
  prefix = "",
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, child]) => {
      const nextKey = prefix ? `${prefix}.${key}` : key
      return typeof child === "string"
        ? [[nextKey, child]]
        : Object.entries(flatten(child as Record<string, unknown>, nextKey))
    }),
  )
}

describe("Russian locale resources", () => {
  it("preserves interpolation, template variables and markup across every namespace and plural form", async () => {
    const failures: string[] = []
    const tokens = (value: string) =>
      (value.match(/\{\{[^}]+\}\}|\{\w+\}|<\/?[^>]+>/g) ?? []).sort()
    for (const file of await fs.readdir(path.join(localeRoot, "en"))) {
      const english = flatten(
        JSON.parse(
          await fs.readFile(path.join(localeRoot, "en", file), "utf8"),
        ),
      )
      const russian = flatten(
        JSON.parse(
          await fs.readFile(path.join(localeRoot, "ru", file), "utf8"),
        ),
      )
      for (const [key, translation] of Object.entries(russian)) {
        const source =
          english[key] ?? english[key.replace(/_(few|many)$/, "_other")]
        if (
          !translation.trim() ||
          source === undefined ||
          JSON.stringify(tokens(translation)) !== JSON.stringify(tokens(source))
        ) {
          failures.push(`${file}:${key}`)
        }
      }
    }
    expect(failures).toEqual([])
  })

  it("renders Russian singular, paucal, plural and fractional account counts without fallback", async () => {
    const resources = JSON.parse(
      await createLocaleAssetContents(localeRoot, "ru"),
    )
    const instance = createInstance()
    await instance.init({
      lng: "ru",
      fallbackLng: false,
      resources: { ru: resources },
    })
    for (const [count, expected] of [
      [0, "0 учётных записей"],
      [1, "1 учётная запись"],
      [2, "2 учётные записи"],
      [5, "5 учётных записей"],
      [11, "11 учётных записей"],
      [21, "21 учётная запись"],
      [22, "22 учётные записи"],
      [25, "25 учётных записей"],
      [1.5, "1.5 учётной записи"],
    ] as const) {
      expect(instance.t("account:filter.summary", { count })).toBe(expected)
    }
    expect(
      instance.t("optionsOverview:attention.accountsAllDisabled.title", {
        count: 21,
      }),
    ).toBe("Все учётные записи отключены")
  })
})
