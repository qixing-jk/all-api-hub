import { expect, it } from "vitest"

import de from "~/locales/de/aiApiVerification.json"
import en from "~/locales/en/aiApiVerification.json"
import es419 from "~/locales/es-419/aiApiVerification.json"
import ja from "~/locales/ja/aiApiVerification.json"
import ptBR from "~/locales/pt-BR/aiApiVerification.json"
import ru from "~/locales/ru/aiApiVerification.json"
import vi from "~/locales/vi/aiApiVerification.json"
import zhCN from "~/locales/zh-CN/aiApiVerification.json"
import zhTW from "~/locales/zh-TW/aiApiVerification.json"

const localizedResources: Record<
  string,
  { modelsResult: typeof en.modelsResult }
> = {
  de,
  es419,
  ja,
  ptBR,
  ru,
  vi,
  zhTW,
}

function flattenCopy(
  value: Record<string, unknown>,
  prefix = "",
): Array<[string, string]> {
  return Object.entries(value).flatMap(([key, entry]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return typeof entry === "string"
      ? [[path, entry]]
      : flattenCopy(entry as Record<string, unknown>, path)
  })
}

const englishCopy = flattenCopy(en.modelsResult)

it.each(Object.entries({ de, es419, ja, ptBR, ru, vi, zhCN, zhTW }))(
  "%s interpolates each model check value the expected number of times",
  (_locale, resource) => {
    const placeholders = (copy: string) => (copy.match(/{{\w+}}/g) ?? []).sort()
    const translated = Object.fromEntries(
      flattenCopy(resource.verifyDialog.modelCheck),
    )
    for (const [key, copy] of flattenCopy(en.verifyDialog.modelCheck)) {
      expect(placeholders(translated[key] ?? ""), key).toEqual(
        placeholders(copy),
      )
    }
  },
)

it.each(Object.entries(localizedResources))(
  "%s has localized model-result recovery copy",
  (_locale, resource) => {
    const localizedCopy = Object.fromEntries(flattenCopy(resource.modelsResult))
    for (const [key, englishText] of englishCopy) {
      expect(localizedCopy[key]).toBeTruthy()
      expect(localizedCopy[key]).not.toBe(englishText)
    }
  },
)
