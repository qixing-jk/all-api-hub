import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { DEFAULT_LANG, SUPPORTED_UI_LANGUAGES } from "~/constants/i18n"

/** Read leaf translations, retaining their namespace-qualified resource keys. */
function readTranslations(language: string) {
  const directory = path.join(process.cwd(), "src/locales", language)
  const entries = new Map<string, string>()
  const visit = (value: Record<string, unknown>, prefix: string) => {
    for (const [key, child] of Object.entries(value)) {
      const qualifiedKey = `${prefix}${key}`
      if (typeof child === "string") entries.set(qualifiedKey, child)
      else if (child && typeof child === "object" && !Array.isArray(child)) {
        visit(child as Record<string, unknown>, `${qualifiedKey}.`)
      }
    }
  }
  for (const filename of readdirSync(directory)) {
    if (!filename.endsWith(".json")) continue
    visit(
      JSON.parse(readFileSync(path.join(directory, filename), "utf8")),
      `${filename.slice(0, -5)}:`,
    )
  }
  return entries
}

/** Report action aliases only when every locale agrees with the common copy. */
function findCommonActionAliases(
  primary: Map<string, string>,
  resources: Map<string, string>[],
) {
  const duplicates: string[] = []

  for (const [canonicalKey] of primary) {
    if (!canonicalKey.startsWith("common:actions.")) continue
    const action = canonicalKey.slice("common:actions.".length)
    const capitalized = action.charAt(0).toUpperCase() + action.slice(1)

    for (const [candidate] of primary) {
      if (candidate.startsWith("common:")) continue
      const leaf = candidate.split(/[:.]/).at(-1)
      // Limit the rule to action names. An Off state, resource rotation or
      // domain-specific operation is not interchangeable with a UI action.
      if (leaf !== action && !leaf?.endsWith(capitalized)) continue
      if (
        resources.every(
          (translations) =>
            translations.has(candidate) &&
            translations.get(candidate) === translations.get(canonicalKey),
        )
      ) {
        duplicates.push(`${candidate} -> ${canonicalKey}`)
      }
    }
  }

  return duplicates
}

describe("translation ownership", () => {
  it.each([
    "feature:save",
    "feature:actions.save",
    "feature:dialog.confirmSave",
  ])("detects a shared-action alias at %s", (key) => {
    const resources = ["保存", "Save"].map(
      (value) =>
        new Map([
          ["common:actions.save", value],
          [key, value],
        ]),
    )

    expect(findCommonActionAliases(resources[0]!, resources)).toEqual([
      `${key} -> common:actions.save`,
    ])
  })

  it("retains domain actions and labels whose translations differ", () => {
    const primary = new Map([
      ["common:actions.close", "关闭"],
      ["feature:state.off", "关闭"],
      ["feature:actions.close", "关闭"],
      ["common:actions.reset", "重置"],
      ["feature:credentials.rotate", "重置"],
    ])
    const secondary = new Map([
      ["common:actions.close", "Close"],
      ["feature:state.off", "Off"],
      ["feature:actions.close", "Close account"],
      ["common:actions.reset", "Reset"],
      ["feature:credentials.rotate", "Reset"],
    ])

    expect(findCommonActionAliases(primary, [primary, secondary])).toEqual([])
  })

  it("reuses common actions when their meaning and every locale agree", () => {
    const resources = SUPPORTED_UI_LANGUAGES.map(readTranslations)
    const primary = readTranslations(DEFAULT_LANG)

    expect(findCommonActionAliases(primary, resources)).toEqual([])
  })
})
