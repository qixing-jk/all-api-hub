import { describe, expect, it } from "vitest"

import { classifyAnnouncementCheckFailure } from "~/features/SiteAnnouncements/checkResultClassification"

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
  })
})
