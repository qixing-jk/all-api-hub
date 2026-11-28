export function runTeamorouterKeys(
  options: Record<string, unknown>,
): Promise<{ ok: boolean }>
export function cleanupTeamorouterKeys(options: {
  context: unknown
  evidenceDir: string
  ownedKeyNames: string[]
}): Promise<void>
