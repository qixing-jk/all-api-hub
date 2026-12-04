import { isRecord } from "~/utils/core/object"

/** Console API key row returned by `POST /api/user/api/list`. */
export type GptGodApiKey = {
  id: number
  title: string
  /** Older responses may include plaintext; current inventories expose a hint only. */
  secret?: string
  secret_hint?: string
  /** Server-derived state accounts for explicit status and expiry. */
  state?: string
  /** Remaining credit budget; `null` means unlimited. */
  tokens: number | null
  /** Pipe-separated model ids; empty means no limit. */
  models: string
  /** `1` for an explicitly selected admin-permission key. */
  is_admin: number
  group_code: string
  create_time: string
  /** Comma-separated caller IPs; empty means no limit. */
  ip_whitelist: string
}

export type GptGodApiKeyWrite = {
  title: string
  /** `null` clears the budget (unlimited); `0` is an exhausted budget. */
  tokens: number | null
  is_admin: number
  group_code: string
  models: string
  ip_whitelist: string
}

export type GptGodGroup = {
  code: string
  name: string
  isDefault: boolean
  modelCount: number
  /** Model ids this group can serve; `["*"]` means every model. */
  models: readonly string[]
}

const finiteNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const text = (value: unknown): string =>
  typeof value === "string" ? value : ""

/** A malformed row is a protocol error, not an empty key. */
function parseGptGodApiKey(value: unknown): GptGodApiKey | null {
  if (!isRecord(value)) return null
  const id = finiteNumber(value.id)
  if (id === null || !Number.isSafeInteger(id) || id <= 0) return null
  if (
    value.tokens !== null &&
    (finiteNumber(value.tokens) === null || (value.tokens as number) < 0)
  )
    return null
  // Missing or malformed restrictions must not appear as empty limits in the
  // editor or become implicit permission to clear them during an edit.
  if (
    [value.title, value.models, value.group_code, value.ip_whitelist].some(
      (value) => typeof value !== "string",
    )
  )
    return null
  if (value.is_admin !== 0 && value.is_admin !== 1) return null
  return {
    id,
    title: text(value.title),
    secret_hint: text(value.secret_hint),
    state: text(value.state),
    tokens: value.tokens === null ? null : finiteNumber(value.tokens),
    models: text(value.models),
    is_admin: finiteNumber(value.is_admin) === 1 ? 1 : 0,
    group_code: text(value.group_code),
    create_time: text(value.create_time),
    ip_whitelist: text(value.ip_whitelist),
  }
}

/** Page rows keep their order; a bad row invalidates the page instead of hiding it. */
export function parseGptGodApiKeyPage(value: unknown): {
  rows: GptGodApiKey[]
  total: number
} | null {
  if (!isRecord(value) || !Array.isArray(value.rows)) return null
  const rows: GptGodApiKey[] = []
  for (const row of value.rows) {
    const parsed = parseGptGodApiKey(row)
    if (!parsed) return null
    rows.push(parsed)
  }
  const total = finiteNumber(value.total)
  return { rows, total: total === null ? rows.length : total }
}

/** Key groups with their default flag and model scope; a bad entry invalidates the list. */
export function parseGptGodGroups(value: unknown): GptGodGroup[] | null {
  if (!Array.isArray(value)) return null
  const groups: GptGodGroup[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return null
    const code = text(entry.code).trim()
    if (!code) return null
    groups.push({
      code,
      name: text(entry.name).trim() || code,
      isDefault: entry.is_default === 1,
      modelCount: finiteNumber(entry.model_count) ?? 0,
      models: Array.isArray(entry.models)
        ? entry.models.filter(
            (model): model is string =>
              typeof model === "string" && Boolean(model.trim()),
          )
        : [],
    })
  }
  return groups
}

/** `GET /api/user/models` entries carry `model` plus descriptive fields. */
export function parseGptGodModelIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  const ids: string[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return null
    const id = text(entry.model).trim()
    if (!id) continue
    ids.push(id)
  }
  return ids
}

/**
 * The console stores comma-joined fields but splits typed input on comma,
 * semicolon, whitespace and newlines (`lib-umijs` IP field: `[,;\s]+`), and
 * normalises them into the comma form on save. A legacy list may also be
 * pipe-joined: the console's model field uses `|`.
 */
const LIST_SEPARATOR = /[,;|\s]+/

/** Comma-separated console fields are trimmed and de-duplicated here once. */
export function splitGptGodList(value: string): string[] {
  const seen = new Set<string>()
  for (const part of value.split(LIST_SEPARATOR)) {
    const trimmed = part.trim()
    if (trimmed) seen.add(trimmed)
  }
  return [...seen]
}

/** Normalizes a list back into the console's comma-separated field format. */
export function joinGptGodList(values: readonly string[]): string {
  return splitGptGodList(values.join(",")).join(",")
}

/**
 * Model allow-lists use the console's own `|` separator: its tag input joins on
 * `|` and its renderer splits on `|`. A comma-joined value round-trips as one
 * literal model id, so model lists must not use {@link joinGptGodList}.
 */
export function joinGptGodModels(values: readonly string[]): string {
  return splitGptGodList(values.join("|")).join("|")
}
