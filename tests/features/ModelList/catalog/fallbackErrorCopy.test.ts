import { expect, it } from "vitest"

import de from "~/locales/de/modelList.json"
import en from "~/locales/en/modelList.json"
import es419 from "~/locales/es-419/modelList.json"
import ja from "~/locales/ja/modelList.json"
import ptBR from "~/locales/pt-BR/modelList.json"
import ru from "~/locales/ru/modelList.json"
import vi from "~/locales/vi/modelList.json"
import zhCN from "~/locales/zh-CN/modelList.json"
import zhTW from "~/locales/zh-TW/modelList.json"

const locales = [
  ["en", en],
  ["zh-CN", zhCN],
  ["zh-TW", zhTW],
  ["de", de],
  ["es-419", es419],
  ["ja", ja],
  ["pt-BR", ptBR],
  ["ru", ru],
  ["vi", vi],
] as const

it.each(locales)(
  "keeps %s fallback error details distinct from their alert titles",
  (_language, locale) => {
    const fallback = locale.status.fallback

    // Alert titles already name the failed operation; the detail slot carries
    // only the diagnostic or a short retry hint.
    expect(fallback.loadModelsFailedFallbackDetail).not.toContain(
      fallback.catalogLoadFailedTitle,
    )
  },
)
