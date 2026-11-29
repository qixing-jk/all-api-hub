import type { AuthOptions } from "./auth.mjs"

export function runAimlapiUiTest(
  options: AuthOptions & { evidenceDir?: string },
): Promise<void>
