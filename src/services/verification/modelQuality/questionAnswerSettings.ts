import type { i18n } from "i18next"

import enVerification from "~/locales/en/aiApiVerification.json"

import type { QuestionAnswerSettings } from "./questionAnswer"

const englishExample = enVerification.verifyDialog.tools.questionAnswer.default

/** Resolve the built-in example from the active locale with English fallback. */
export function getDefaultQuestionAnswerSettings(
  instance: i18n,
): QuestionAnswerSettings {
  const localized = instance.getResource(
    instance.language,
    "aiApiVerification",
    "verifyDialog.tools.questionAnswer.default",
  )
  const selectionHint =
    typeof localized?.selectionHint === "string" &&
    localized.selectionHint.trim()
      ? localized.selectionHint
      : englishExample.selectionHint
  const question =
    typeof localized?.question === "string" && localized.question.trim()
      ? localized.question
      : englishExample.question
  const referenceAnswer =
    typeof localized?.referenceAnswer === "string" &&
    localized.referenceAnswer.trim()
      ? localized.referenceAnswer
      : englishExample.referenceAnswer

  return {
    question: `${selectionHint}\n\n${question}`,
    referenceAnswer,
  }
}

/** Missing settings use the preset; deliberately blank drafts remain editable. */
export function normalizeQuestionAnswerSettings(
  value: Partial<QuestionAnswerSettings> | undefined,
  defaults: QuestionAnswerSettings,
): QuestionAnswerSettings {
  return {
    question:
      typeof value?.question === "string" ? value.question : defaults.question,
    referenceAnswer:
      typeof value?.referenceAnswer === "string"
        ? value.referenceAnswer
        : defaults.referenceAnswer,
  }
}
