/** Plasmo serializes records in browser.storage.local. Never expose undecodable text. */
export function decodeStoredRecord(value: unknown): object | null {
  try {
    const decoded: unknown =
      typeof value === "string" ? JSON.parse(value) : value
    return decoded !== null && typeof decoded === "object" ? decoded : null
  } catch {
    return null
  }
}
