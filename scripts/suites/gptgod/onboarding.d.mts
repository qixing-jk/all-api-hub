import type { GptGodUiOptions } from "./resources.mjs"

type OnboardingResult = { ok: true } | { skipped: true; reason: string }

export function runGptGodDetection(
  options: GptGodUiOptions,
): Promise<OnboardingResult>
export function runGptGodOnboarding(
  options: GptGodUiOptions,
): Promise<OnboardingResult>
