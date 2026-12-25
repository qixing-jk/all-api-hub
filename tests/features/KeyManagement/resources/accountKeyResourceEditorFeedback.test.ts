import type { TFunction } from "i18next"
import { expect, it } from "vitest"

import { feedbackDescription } from "~/features/KeyManagement/resources/accountKeyResourceEditorFeedback"
import { ACCOUNT_KEY_RESOURCE_FAILURE_CODES } from "~/services/apiAdapters/contracts/accountKeyResource"

const translate = ((key: string) => key) as TFunction

it("explains a rate-limited uncertain mutation without suggesting an unsafe retry", () => {
  expect(
    feedbackDescription(
      {
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
        rateLimited: true,
      },
      translate,
    ),
  ).toBe("keyManagement:native.editor.feedback.rateLimitedUncertain")
})

it("uses the regular rate-limit guidance for a definite failure", () => {
  expect(
    feedbackDescription(
      {
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        rateLimited: true,
      },
      translate,
    ),
  ).toBe("keyManagement:native.editor.feedback.rateLimited")
})
