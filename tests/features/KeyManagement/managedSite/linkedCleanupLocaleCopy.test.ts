import { expect, it } from "vitest"

import { SUPPORTED_UI_LANGUAGES } from "~/constants/i18n"
import type enKeyManagement from "~/locales/en/keyManagement.json"

const translations = import.meta.glob<typeof enKeyManagement>(
  "../../../../src/locales/*/keyManagement.json",
  { eager: true, import: "default" },
)

const expectedCopy = {
  en: [
    "read permissions on the managed site",
    "the source key will be revoked and its Dahl record kept",
    "manually on the current managed site",
  ],
  de: [
    "Leseberechtigungen auf der verwalteten Website",
    "der Quellschlüssel widerrufen und sein Dahl-Eintrag beibehalten",
    "manuell auf der aktuell verwalteten Website",
  ],
  ru: [
    "права на чтение на управляемом сайте",
    "исходный ключ будет отозван, а его запись в Dahl сохранится",
    "вручную на текущем управляемом сайте",
  ],
  "es-419": [
    "permisos de lectura en el sitio administrado",
    "se revocará la clave de origen y se conservará su registro en Dahl",
    "manualmente en el sitio administrado actual",
  ],
  "pt-BR": [
    "permissões de leitura no site gerenciado",
    "a chave de origem será revogada e o registro no Dahl será mantido",
    "manualmente no site gerenciado atual",
  ],
  ja: [
    "管理サイトの読み取り権限",
    "元のキーは失効し、Dahl のレコードは保持されます",
    "現在の管理サイトで手動",
  ],
  vi: [
    "quyền đọc trên trang web được quản lý",
    "khóa nguồn sẽ bị thu hồi và bản ghi trên Dahl vẫn được giữ lại",
    "tự dọn dẹp các kênh liên kết trên trang web được quản lý hiện tại",
  ],
  "zh-CN": [
    "检查管理站点的读取权限",
    "来源密钥会被撤销，Dahl 官网记录会保留",
    "在当前管理站点手动清理",
  ],
  "zh-TW": [
    "檢查管理站點的讀取權限",
    "來源金鑰會被撤銷，Dahl 官網記錄會保留",
    "在目前的管理站點手動清理",
  ],
} as const

const expectedInactive = {
  en: "All source keys are no longer active.",
  de: "Alle Quellschlüssel sind nicht mehr aktiv.",
  ru: "Все исходные ключи больше не активны.",
  "es-419": "Todas las claves de origen están inactivas.",
  "pt-BR": "Todas as chaves de origem estão inativas.",
  ja: "すべての元キーが無効になりました。",
  vi: "Tất cả khóa nguồn đã mất hiệu lực.",
  "zh-CN": "所有来源密钥均已失效",
  "zh-TW": "所有來源金鑰均已失效",
} as const

const expectedUnavailableManualCleanup = {
  de: "manuell auf der aktuell verwalteten Website",
  "es-419": "manualmente en el sitio administrado actual",
  "pt-BR": "limpeza manual dos canais vinculados",
  ru: "вручную очистите связанные каналы",
  vi: "dọn dẹp thủ công các kênh liên kết",
} as const

const expectedUnavailableSkipCleanup = {
  de: "deaktivieren Sie die Option, um nur den Quellschlüssel zu löschen",
  "es-419": "desmarca la opción para eliminar solo la clave de origen",
  "pt-BR": "desmarque a opção para excluir apenas a chave de origem",
  ru: "снимите флажок, чтобы удалить только исходный ключ",
  vi: "bỏ chọn tùy chọn để chỉ xóa khóa gốc",
} as const

it.each(["de", "es-419", "pt-BR", "ru", "vi"] as const)(
  "keeps the managed-site recovery choices in unavailable cleanup copy for %s",
  (language) => {
    const { prepareFailed } =
      translations[`../../../../src/locales/${language}/keyManagement.json`]!
        .linkedCleanup

    expect(prepareFailed.unavailable).toMatch(retryInstruction[language])
    expect(prepareFailed.unavailable.toLocaleLowerCase()).toContain(
      expectedUnavailableManualCleanup[language].toLocaleLowerCase(),
    )
    expect(prepareFailed.unavailable.toLocaleLowerCase()).toContain(
      expectedUnavailableSkipCleanup[language].toLocaleLowerCase(),
    )
  },
)

const retryInstruction = {
  en: /retry/i,
  de: /erneut/,
  ru: /повторите/,
  "es-419": /int[eé]nta|intentarlo/,
  "pt-BR": /tente novamente/,
  ja: /再試行/,
  vi: /thử lại/,
  "zh-CN": /重试/,
  "zh-TW": /重試/,
} as const

const expectedOptOut = {
  en: "uncheck this option and confirm again",
  de: "deaktivieren Sie die Option und bestätigen Sie erneut",
  ru: "снимите флажок и подтвердите действие ещё раз",
  "es-419": "desmarca la opción y vuelve a confirmar",
  "pt-BR": "desmarque a opção e confirme novamente",
  ja: "チェックを外してもう一度確定",
  vi: "bỏ chọn và xác nhận lại",
  "zh-CN": "取消勾选并再次确认",
  "zh-TW": "取消勾選並再次確認",
} as const

it.each(SUPPORTED_UI_LANGUAGES)(
  "distinguishes managed-site cleanup from the retained Dahl record in %s",
  (language) => {
    const {
      prepareFailed,
      revocationGuidance,
      revocationReason,
      retry,
      retryAfterRevocation,
      retryAfterInvalidation,
      retryMixedRevocation,
      retrySourceUnconfirmed,
      revokedUnconfirmed,
      uncheckedAfterRevocationFailure,
    } =
      translations[`../../../../src/locales/${language}/keyManagement.json`]!
        .linkedCleanup
    const [readPermissions, revokeAndRetain, manualCleanup] =
      expectedCopy[language]

    expect(revocationReason.permissionDenied).toContain(readPermissions)
    expect(prepareFailed.permissionDeniedRevocation).toContain(readPermissions)
    expect(uncheckedAfterRevocationFailure).toContain("{{action}}")
    expect(uncheckedAfterRevocationFailure).toContain(manualCleanup)
    expect(uncheckedAfterRevocationFailure.match(/Dahl/g)).toHaveLength(1)
    expect(revocationGuidance.toLocaleLowerCase()).toContain(
      expectedOptOut[language].toLocaleLowerCase(),
    )
    expect(revocationGuidance).toContain("{{action}}")
    expect(revocationGuidance).toContain(manualCleanup)
    expect(revocationGuidance).toContain("Dahl")
    if (language === "ja") expect(revocationGuidance).not.toContain("削除")
    expect(retryAfterInvalidation).toContain(retry)
    expect(retryAfterRevocation).toContain(retry)
    if (language === "ja" || language === "vi") {
      expect(retryMixedRevocation).toContain(retry)
      expect(retrySourceUnconfirmed).toContain(retry)
      expect(revokedUnconfirmed).toContain(retry)
    }
    expect(retryAfterInvalidation.toLocaleLowerCase()).toContain(
      expectedInactive[language].toLocaleLowerCase(),
    )
    for (const key of [
      "authenticationFailed",
      "interactiveVerification",
      "permissionDenied",
      "configurationRequired",
      "invalidConfiguration",
      "configurationUnavailable",
      "saveFailed",
      "sourceKeyUnavailable",
      "unsupported",
      "unavailable",
    ] as const) {
      expect(revocationReason[key]).toMatch(retryInstruction[language])
      expect(revocationReason[key]).not.toMatch(/delete only the source key/i)
      expect(revocationReason[key]).not.toMatch(
        /uncheck this option to delete/i,
      )
    }
    for (const copy of [
      prepareFailed.permissionDeniedRevocation,
      prepareFailed.saveFailedRevocation,
      prepareFailed.authenticationFailedRevocation,
      prepareFailed.interactiveVerificationRevocation,
    ]) {
      expect(copy).toContain(revokeAndRetain)
      expect(copy).toContain(manualCleanup)
      expect(copy.match(/Dahl/g)).toHaveLength(1)
    }
  },
)
