export interface AccessCredentialVerifier {
  salt: string
  verifier: string
  iterations: number
}

const verifierIterations = 210_000

/** Derives a salted verifier without retaining the access password. */
export async function createAccessCredentialVerifier(
  password: string,
): Promise<AccessCredentialVerifier> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const verifier = await deriveVerifier(password, salt, verifierIterations)
  return {
    salt: toHex(salt),
    verifier: toHex(verifier),
    iterations: verifierIterations,
  }
}

/** Compares a supplied password with the stored salted verifier. */
export async function verifyAccessCredential(
  password: string,
  stored: unknown,
): Promise<boolean> {
  if (!isAccessCredentialVerifier(stored)) return false
  const derived = await deriveVerifier(
    password,
    fromHex(stored.salt),
    stored.iterations,
  )
  const actual = toHex(derived)
  let difference = actual.length ^ stored.verifier.length
  for (let index = 0; index < actual.length; index++)
    difference |=
      actual.charCodeAt(index) ^ (stored.verifier.charCodeAt(index) ?? 0)
  return difference === 0
}

/** Accepts only bounded, well-formed verifier records from local extension storage. */
export function isAccessCredentialVerifier(
  value: unknown,
): value is AccessCredentialVerifier {
  if (!value || typeof value !== "object") return false
  const candidate = value as Partial<AccessCredentialVerifier>
  return (
    typeof candidate.salt === "string" &&
    /^[0-9a-f]{32}$/i.test(candidate.salt) &&
    typeof candidate.verifier === "string" &&
    /^[0-9a-f]{64}$/i.test(candidate.verifier) &&
    Number.isSafeInteger(candidate.iterations) &&
    candidate.iterations! >= 100_000 &&
    candidate.iterations! <= 1_000_000
  )
}

/** Derives the fixed-length PBKDF2 verifier for an access password. */
async function deriveVerifier(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: new Uint8Array(salt).buffer as ArrayBuffer,
      iterations,
    },
    key,
    256,
  )
  return new Uint8Array(bits)
}

/** Encodes verifier bytes as lowercase hexadecimal text. */
export function toHex(value: Uint8Array): string {
  return Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  )
}

/** Decodes a validated hexadecimal verifier into bytes. */
function fromHex(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length / 2)
  for (let index = 0; index < bytes.length; index++)
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16)
  return bytes
}
