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
