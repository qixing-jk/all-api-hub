import fs from "node:fs/promises"
import path from "node:path"
import { createInstance } from "i18next"
import { describe, expect, it } from "vitest"

import accountDialog from "~/locales/ru/accountDialog.json"
import aiApiVerification from "~/locales/ru/aiApiVerification.json"
import exportTools from "~/locales/ru/exportTools.json"
import managedSiteChannels from "~/locales/ru/managedSiteChannels.json"
import ui from "~/locales/ru/ui.json"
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
  it("keeps technical instructions and examples usable in Russian", () => {
    const { customParameter, proxy, responsesPath } =
      managedSiteChannels.editor.doneHub
    expect(JSON.parse(customParameter.placeholder)).toEqual({
      overwrite: true,
      temperature: 0.7,
    })
    for (const option of [
      "overwrite: true",
      "per_model: true",
      "pre_add: true",
    ]) {
      expect(customParameter.help).toContain(option)
    }
    expect(proxy.placeholder).toBe("socks5://127.0.0.1:1080")
    expect(responsesPath.placeholder).toBe("/v1/responses")
    expect(responsesPath.help).toContain("disable")
    expect(accountDialog.nanoGptCredentials.managementHelp).toContain(
      "usage:read",
    )
    expect(
      aiApiVerification.verifyDialog.intro.probes["text-generation"],
    ).toContain("«OK»")
    expect(exportTools.provider.placeholders.model).toContain("claude-3-opus")
    expect(ui.modelListInput.description).toContain("moonshotai/kimi-k2:free")
  })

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
        const expectedTokens: string[] = source ? tokens(source) : []
        if (
          file === "optionsOverview.json" &&
          key === "usage.allSitesNoUsage_one"
        ) {
          expectedTokens.push("{{count}}")
          expectedTokens.sort()
        }
        if (
          !translation.trim() ||
          source === undefined ||
          JSON.stringify(tokens(translation)) !== JSON.stringify(expectedTokens)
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
