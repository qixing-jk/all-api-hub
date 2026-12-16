/** Encode a UTF-8 string as standard Base64 without overflowing large inputs. */
export function encodeUtf8Base64(value: string): string {
  return encodeBytesBase64(new TextEncoder().encode(value))
}

/** Encode binary data in chunks small enough for the JS argument limit. */
export function encodeBytesBase64(bytes: Uint8Array): string {
  let binary = ""
  const chunkSize = 0x8000

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.slice(index, index + chunkSize))
  }

  return btoa(binary)
}
