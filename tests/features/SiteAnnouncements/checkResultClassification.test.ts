import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import { classifyAnnouncementCheckFailure } from "~/features/SiteAnnouncements/checkResultClassification"
import deMessages from "~/locales/de/messages.json"
import enMessages from "~/locales/en/messages.json"
import es419Messages from "~/locales/es-419/messages.json"
import jaMessages from "~/locales/ja/messages.json"
import ptBrMessages from "~/locales/pt-BR/messages.json"
import ruMessages from "~/locales/ru/messages.json"
import viMessages from "~/locales/vi/messages.json"
import zhCnMessages from "~/locales/zh-CN/messages.json"
import zhTwMessages from "~/locales/zh-TW/messages.json"

const classifierSource = readFileSync(
  new URL(
    "../../../src/features/SiteAnnouncements/checkResultClassification.ts",
    import.meta.url,
  ),
  "utf8",
)

describe("classifyAnnouncementCheckFailure", () => {
  it("separates authentication failures from retryable upstream failures", () => {
    expect(classifyAnnouncementCheckFailure("refresh token expired")).toBe(
      "auth",
    )
    expect(classifyAnnouncementCheckFailure("not logged in")).toBe("auth")
    expect(classifyAnnouncementCheckFailure("HTTP 522 gateway timeout")).toBe(
      "retry",
    )
    expect(classifyAnnouncementCheckFailure("failed to refresh token")).toBe(
      "retry",
    )
  })

  it("keeps unknown failures visible without asserting they are recoverable", () => {
    expect(classifyAnnouncementCheckFailure("unexpected response")).toBe(
      "unknown",
    )
    expect(classifyAnnouncementCheckFailure("Account 522 is disabled")).toBe(
      "unknown",
    )
    expect(
      classifyAnnouncementCheckFailure("Invalid configuration for model 401"),
    ).toBe("unknown")
  })

  it("classifies numeric codes only when they are presented as HTTP statuses", () => {
    expect(classifyAnnouncementCheckFailure("HTTP 522 gateway timeout")).toBe(
      "retry",
    )
    expect(classifyAnnouncementCheckFailure("request failed: 521")).toBe(
      "retry",
    )
    expect(classifyAnnouncementCheckFailure("HTTP status 401")).toBe("auth")
    expect(classifyAnnouncementCheckFailure("request failed: 401")).toBe("auth")
  })

  it("classifies long refresh-token messages and keeps their phrase order", () => {
    const repeatedMessage = "refresh token ".repeat(12_000)
    expect(classifyAnnouncementCheckFailure(repeatedMessage)).toBe("unknown")

    expect(
      classifyAnnouncementCheckFailure(
        `refresh token ${"x".repeat(20_000)} expired`,
      ),
    ).toBe("auth")
    expect(
      classifyAnnouncementCheckFailure("expired, then refresh token"),
    ).toBe("unknown")
    expect(
      classifyAnnouncementCheckFailure(
        `${"x".repeat(20_000)} HTTP 521 refresh token`,
      ),
    ).toBe("retry")
  })

  it("classifies long signing-key messages while preserving their phrase order", () => {
    const repeatedMessage = "signing key ".repeat(12_000)
    expect(classifyAnnouncementCheckFailure(repeatedMessage)).toBe("unknown")
    expect(
      classifyAnnouncementCheckFailure(
        `signing key ${"x".repeat(20_000)} unavailable`,
      ),
    ).toBe("auth")
  })

  it("does not use unbounded wildcard regexes for persisted errors", () => {
    expect(classifierSource).not.toMatch(/\/[^/\r\n]*\.\*[^/\r\n]*\//)
    expect(classifierSource).not.toContain("\\s*[:#-]?\\s*")
  })

  it("keeps long whitespace-padded HTTP errors unknown", () => {
    expect(classifyAnnouncementCheckFailure(`HTTP ${" ".repeat(8_000)}x`)).toBe(
      "unknown",
    )
    expect(classifyAnnouncementCheckFailure("HTTP: 401")).toBe("auth")
    expect(classifyAnnouncementCheckFailure("HTTP - 522")).toBe("retry")
  })

  it("keeps persisted refresh-token wording across supported locales", () => {
    for (const message of [
      "refresh token expired",
      "Aktualisierungstoken kann nicht mehr erneuern",
      "token de renovación ya no puede renovar",
      "リフレッシュトークンを更新できません",
      "token de renovação não pode mais renovar",
      "токен обновления больше не может возобновлять",
      "mã làm mới không còn gia hạn được",
      "刷新令牌已无法续期",
      "更新權杖已無法續期",
      "signing key is unavailable",
      "Signaturschlüssel ist nicht verfügbar",
      "clave de firma no está disponible",
      "署名鍵を利用できません",
      "chave de assinatura não está disponível",
      "ключ подписи недоступен",
      "khóa ký không có",
      "không có khóa ký",
      "签名密钥不可用",
      "簽署金鑰無法使用",
    ]) {
      expect(classifyAnnouncementCheckFailure(message), message).toBe("auth")
    }
  })

  it("classifies RelayFor localized request-failure status fallbacks", () => {
    const translations = [
      ["de", deMessages],
      ["en", enMessages],
      ["es-419", es419Messages],
      ["ja", jaMessages],
      ["pt-BR", ptBrMessages],
      ["ru", ruMessages],
      ["vi", viMessages],
      ["zh-CN", zhCnMessages],
      ["zh-TW", zhTwMessages],
    ] as const
    for (const [language, messages] of translations) {
      const requestFailed = messages.errors.api.requestFailed
      expect(
        classifyAnnouncementCheckFailure(
          requestFailed.replace("{{status}}", "401"),
        ),
        `${language} 401`,
      ).toBe("auth")
      expect(
        classifyAnnouncementCheckFailure(
          requestFailed.replace("{{status}}", "522"),
        ),
        `${language} 522`,
      ).toBe("retry")
    }
    expect(classifyAnnouncementCheckFailure("Account 522 is disabled")).toBe(
      "unknown",
    )
    expect(classifyAnnouncementCheckFailure("model 401")).toBe("unknown")
  })

  it("classifies stored Sub2API auth messages across supported locales", () => {
    const translations = [
      ["de", deMessages],
      ["en", enMessages],
      ["es-419", es419Messages],
      ["ja", jaMessages],
      ["pt-BR", ptBrMessages],
      ["ru", ruMessages],
      ["vi", viMessages],
      ["zh-CN", zhCnMessages],
      ["zh-TW", zhTwMessages],
    ] as const
    for (const [language, messages] of translations) {
      expect(
        classifyAnnouncementCheckFailure(messages.sub2api.refreshTokenInvalid),
        language,
      ).toBe("auth")
      expect(
        classifyAnnouncementCheckFailure(messages.sub2api.loginRequired),
        language,
      ).toBe("auth")
      expect(
        classifyAnnouncementCheckFailure(
          messages.sub2api.independentSessionRequired,
        ),
        language,
      ).toBe("auth")
      expect(
        classifyAnnouncementCheckFailure(
          messages.errors.api.browserProofLoginRequired,
        ),
        language,
      ).toBe("auth")
    }
  })
})
