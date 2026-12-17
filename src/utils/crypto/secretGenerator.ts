export const SECRET_FORMAT = { Random: "random", Grouped: "grouped" } as const
export type SecretFormat = (typeof SECRET_FORMAT)[keyof typeof SECRET_FORMAT]

export const SECRET_STRENGTH = {
  Weak: "weak",
  Medium: "medium",
  Strong: "strong",
} as const

const STRENGTH_THRESHOLD = {
  minLength: 12,
  mediumBits: 50,
  strongBits: 90,
} as const
const groupedAlphabet = "23456789abcdefghjkmnpqrstuvwxyz"
const randomAlphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"

/** Discard the incomplete final bucket so every character is equally likely. */
export function generateSecret(format: SecretFormat) {
  const grouped = format === SECRET_FORMAT.Grouped
  const alphabet = grouped ? groupedAlphabet : randomAlphabet
  const limit = 256 - (256 % alphabet.length)
  const size = grouped ? 20 : 32
  let result = ""
  while (result.length < size) {
    for (const byte of crypto.getRandomValues(
      new Uint8Array(size - result.length),
    )) {
      if (byte < limit) result += alphabet[byte % alphabet.length]
    }
  }
  return grouped ? result.match(/.{4}/g)!.join("-") : result
}

/** Local guidance only. Existing backup passwords must remain usable. */
export function secretStrength(value: string) {
  if (
    value.length < STRENGTH_THRESHOLD.minLength ||
    /^\d+$/.test(value) ||
    /^(.{1,8})\1+$/.test(value) ||
    "abcdefghijklmnopqrstuvwxyzzyxwvutsrqponmlkjihgfedcba".includes(
      value.toLowerCase(),
    )
  )
    return SECRET_STRENGTH.Weak
  const pool =
    (/[a-z]/.test(value) ? 26 : 0) +
    (/[A-Z]/.test(value) ? 26 : 0) +
    (/\d/.test(value) ? 10 : 0) +
    (/[^a-zA-Z0-9]/.test(value) ? 32 : 0)
  const bits = value.length * Math.log2(pool)
  if (bits < STRENGTH_THRESHOLD.mediumBits) return SECRET_STRENGTH.Weak
  return bits < STRENGTH_THRESHOLD.strongBits
    ? SECRET_STRENGTH.Medium
    : SECRET_STRENGTH.Strong
}
