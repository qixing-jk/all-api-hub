import type { FinancialConsumptionFact } from "~/services/amounts/usage"

/**
 * Usage log item types.
 * @see https://github.com/QuantumNous/new-api/blob/8ef99f472875ceeaf20aecb2bb0f2b33ff575feb/model/log.go#L43
 */
export enum LogType {
  /** 所有 */
  All = 0,
  /** 充值 */
  Topup = 1,
  /** 消费 */
  Consume = 2,
  /** 管理 */
  Manage = 3,
  /** 系统 */
  System = 4,
  /** 错误 */
  Error = 5,
  /** Refund */
  Refund = 6,
}

/**
 * Usage log item.
 * @see https://github.com/QuantumNous/new-api/blob/aa35d8db69b50d6401550bd34b6f37ef5863acd0/model/log.go#L20
 */
export interface LogItem {
  /** Adapter-proven original charge; legacy quota alone does not establish a unit. */
  consumption?: FinancialConsumptionFact
  firstTokenMs?: number
  /** null counts an eligible stream with no usable measurement. */
  firstResponseMs?: number | null
  /** Cursor identity only. Refable fingerprints use first-token seconds even after v3. */
  legacyUseTime?: number
  id: number
  user_id: number
  created_at: number
  /**
   * 日志类型
   * @see LogType
   */
  type: LogType
  /**
   * 系统消息内容，说明文字
   * @example
   * 签到奖励 ＄10.586246 额度
   * 通过兑换码充值 ＄0.200000 额度，兑换码ID 1
   */
  content: string
  username: string
  token_name: string
  model_name: string
  /**
   * 额度变动
   */
  quota: number
  prompt_tokens: number
  completion_tokens: number
  /** At least one count was missing or unusable. */
  tokensIncomplete?: boolean
  use_time: number
  is_stream: boolean
  channel_id: number
  channel_name: string
  token_id: number
  group: string
  ip: string
  other: string // JSON 字符串，可以进一步解析为对象
}

const finiteCount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

/** Refable and RelayFor v3 cursors include all finite values, even negatives. */
export function legacyLogTokenCounts(input: unknown, output: unknown) {
  const prompt = finiteCount(input)
  const completion = finiteCount(output)
  return {
    prompt_tokens: prompt ?? 0,
    completion_tokens: completion ?? 0,
    ...(prompt === undefined ||
    completion === undefined ||
    prompt < 0 ||
    completion < 0
      ? { tokensIncomplete: true }
      : {}),
  }
}

/** Aggregate only usable counts while preserving evidence of missing data. */
export function logTokenCounts(input: unknown, output: unknown) {
  const counts = legacyLogTokenCounts(input, output)
  return {
    ...counts,
    prompt_tokens: Math.max(0, counts.prompt_tokens),
    completion_tokens: Math.max(0, counts.completion_tokens),
  }
}

export interface LogResponseData {
  items: LogItem[]
  total: number
}

export interface LogStatResponseData {
  quota?: number
  rpm?: number
  tpm?: number
}

export interface TodayLogQueryConfig {
  /** Offset from the family's one-based logical page to the wire page. */
  pageIndexOffset?: number
  /** Bare arrays require an empty page to prove that the collection is complete. */
  paginateArraysUntilEmpty?: boolean
  endpoint?: string
  pageParamName?: string
  pageSizeParamName?: string
  logTypeParamName?: string
  itemsField?: "items" | "data"
  totalField?: "total" | "total_count"
  includeGroupParam?: boolean
  extraParams?: Record<string, string>
}
