/** Matches the exact origin of a browser page using its absolute URL. */
export function matchesContentSessionOrigin(
  url: string | undefined,
  expectedOrigin: string,
): boolean {
  if (!url) return false
  try {
    return new URL(url).origin === expectedOrigin
  } catch {
    return false
  }
}
