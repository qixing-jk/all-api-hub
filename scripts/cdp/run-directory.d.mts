export function createCdpRunDirectory(
  feature: string | undefined,
  scenario: string,
  overrides?: { parent?: string; directory?: string },
): Promise<string>
