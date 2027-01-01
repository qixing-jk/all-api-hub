export const ASTRA = "gpt-6-astra"
export const SOL = "gpt-6.1-sol"
export const GROUP = `${ASTRA} / ${SOL}`

/** Dubias stores both members under Astra. Compare at that resolution even on fallback. */
export function comparisonGroup(id: string) {
  return id === ASTRA || id === SOL ? GROUP : id
}

// Verified request namespaces in Dubias' holdout. Unknown routes must not
// trigger paid challenges just because their final path segment is familiar.
const vendorFamilies = new Map([
  ["amazon", "ergo-"],
  ["bytedance-seed", "seed-"],
  ["deepseek", "deepseek-"],
  ["meta", "muse-"],
  ["minimax", "minimax-"],
  ["moonshotai", "kimi-"],
  ["qwen", "qwen"],
  ["stepfun", "step-"],
  ["tencent", "hy4"],
  ["x-ai", "grok-"],
  ["xiaomi", "mimo-"],
  ["z-ai", "glm-"],
])

/** Normalize only catalog spelling differences. Wire IDs are compared separately. */
export function canonical(id: string) {
  const lower = id.toLowerCase()
  const [vendor = "", model, extra] = lower.split("/")
  const family = vendorFamilies.get(vendor)
  if (family && model?.startsWith(family) && extra === undefined) return model
  return lower
    .replace(/^(?:models|openai|anthropic|google)\//, "")
    .replace(/^(claude-[a-z]+-\d+)-(\d)(?:-20251001)?$/, "$1.$2")
}

/** Compare library rankings at the same resolution used by the scorers. */
export function sameFingerprintModel(left: string, right: string) {
  return comparisonGroup(canonical(left)) === comparisonGroup(canonical(right))
}
