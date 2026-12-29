import type { ModelCardSample } from "./modelCardScenarios"

/** Human checks for the real cards. The fixture variant names the purpose. */
function check(action: string, expect: string, avoid: string, keywords = "") {
  return { action, expect, avoid, keywords }
}

const ratios = check(
  "Lock priority, then restore auto.",
  "Priority doubles both rates.",
  "Changing the published base.",
)
const direct = check(
  "Compare input and output.",
  "Published money per million tokens.",
  "Applying a token ratio twice.",
)
const calls = check(
  "Compare default and priority.",
  "Priority doubles the call price.",
  "Mixing calls and token rates.",
)
const cache = check(
  "Inspect cache and completion rates.",
  "Cache reads are separate.",
  "Treating cache as regular input.",
)
const tiers = check(
  "Expand the context tiers and switch groups.",
  "The active tier follows the input count.",
  "Scaling the tier threshold.",
)
const ids = check(
  "Inspect the model ID.",
  "Discovery without a price.",
  "Invented zero or a blank disclosure.",
  "ID only 仅标识 缺价",
)
const missing = "missing price 缺价"
const bound = "read-only 只读 绑定"

export const modelCardChecks = {
  "new-api": check(
    "Compare default and priority.",
    "Equal multipliers keep all rates identical.",
    "Showing a false discount.",
  ),
  "six-groups": check(
    "Select +2 Expand, lock express, open model details, then select Restore auto.",
    "Four shortcuts first. Auto picks vip at 0.5×.",
    "A stale price or lock after restoring.",
    "vip 多分组 溢出",
  ),
  route: check(
    "Switch to OAI-5x and expand.",
    "Call and token offers stay separate.",
    "Comparing different units as savings.",
    "多线路",
  ),
  rightcode: check(
    "Expand and switch Standard to Premium.",
    "Estimated responses becomes exact messages.",
    "Keeping the old estimate or endpoint.",
    "多线路 估算",
  ),
  foxcode: check(
    "Select Unknown multiplier.",
    "No price found. Endpoint details disappear.",
    "A zero rate or the previous endpoint.",
    missing + " 多线路",
  ),
  "pm-candidates": check(
    "Select plus and restore auto.",
    "Availability stays unconfirmed.",
    "Treating trial prices as permission.",
    "candidate 候选",
  ),
  "pm-empty": check(
    "Inspect access after expansion.",
    "No usable groups.",
    "A selectable published group.",
  ),
  "pm-unknown": check(
    "Check the access warning.",
    "Availability stays unconfirmed.",
    "Claiming access was denied.",
    missing,
  ),
  "pm-unpriced": check(
    "Inspect the confirmed group.",
    "No price found.",
    "Treating missing prices as denied access.",
    missing,
  ),
  sub2api: check(
    "Expand the key-bound rate.",
    "Only the bound group applies.",
    "Local group switching.",
    bound,
  ),
  "sub-image": check(
    "Compare the image size and estimate.",
    "Independent image multiplier or labelled estimate.",
    "Applying the token multiplier.",
    bound,
  ),
  "sub-missing": check(
    "Inspect the missing binding.",
    "No monetary amount.",
    "Silently selecting a default group.",
    missing,
  ),
  "sub-ids": ids,
  krill: check(
    "Inspect the included route.",
    "The channel is already priced in.",
    "A second channel multiplier.",
    bound,
  ),
  relay: check(
    "Try changing the official routing group.",
    "Only the unlocked model saves in memory.",
    "A write to the real account.",
    bound,
  ),
  "relay-error": check(
    "Try saving premium.",
    "Mock rejection keeps standard.",
    "Showing the rejected rate.",
    bound,
  ),
  reference: check(
    "Select “View 2 offers” to compare standard and VIP prices.",
    "The read-only list opens independently of model details.",
    "Ranking reference prices as offers.",
    bound + " 参考价",
  ),
  "reference-text": check(
    "Inspect VIP terms.",
    "Text and unavailable rates stay distinct.",
    "Converting text to zero.",
    bound,
  ),
  unresolved: check(
    "Expand the billing rule.",
    "The rule cannot be calculated.",
    "A zero amount or base-rate table.",
    missing + " 未解析",
  ),
  empty: check(
    "Compare with the ID-only sample.",
    "An empty catalog is valid.",
    "Reporting a parser failure.",
    "空目录",
  ),
  ids,
  freemodel: ids,
  routerpark: ids,
  ratios,
  direct,
  cache,
  requests: calls,
  vo: ratios,
  super: calls,
  neo: cache,
  wong: direct,
  fallback: ratios,
  timed: check(
    "Expand time windows and switch priority.",
    "The group scales the reference quote.",
    "Changing published hours.",
  ),
  meters: check(
    "Compare the available route details.",
    "Schedules, units and missing rates follow the model.",
    "A fabricated rate for an unpriced model.",
    missing,
  ),
  cubence: check(
    "Compare flat and conditional rules.",
    "Only the flat rule has a calculated price.",
    "Interpreting an unresolved rule as denied access.",
  ),
  apione: check(
    "Compare chat and video prices.",
    "Chat costs $0.30 in and $1.20 out per million tokens.",
    "Showing a fixed price for duration billing.",
  ),
  daya: check(
    "Compare tokens with the image placeholder.",
    "The discount applies to tokens.",
    "Inventing a fixed image price.",
  ),
  refable: check(
    "Expand the token breakdown.",
    "Per-request pricing stays separate.",
    "Adding the call price to token rates.",
  ),
  pmplan: check(
    "Read the plan and channel notices.",
    "Channel minima are estimates.",
    "Inferring access from the minimum.",
  ),
  qulink: check(
    "Switch routes and compare the cache prices.",
    "Five rates in points per million tokens, including one-hour writes.",
    "Converting points to USD.",
  ),
  grsai: check(
    "Compare image and video costs.",
    "Fixed credits convert to an estimate.",
    "Quoting a fixed variable cost.",
  ),
  vapi: check(
    "Inspect selectable groups.",
    "Native names stay visible.",
    "Offering a hidden group.",
  ),
  apiyi: tiers,
  shell: tiers,
  laozhang: check(
    "Check the cached input boundary.",
    "Unknown cache basis is explained.",
    "Silently guessing a tier.",
  ),
  rix: check(
    "Compare text, image and audio.",
    "Separate modality rates.",
    "Merging unlike token meters.",
  ),
  onehub: check(
    "Switch to priority.",
    "Both call rates double.",
    "Changing the base amounts.",
  ),
  donehub: check(
    "Inspect long-context pricing.",
    "Cache lifetimes remain distinct.",
    "Clipping the last rate.",
  ),
  aihubmix: check(
    "Expand the UTC promotion.",
    "The active window affects the quote.",
    "Hiding the full catalog fallback.",
  ),
  aiml: check(
    "Look for the unpriced tool.",
    "The known cost stays labelled.",
    "Presenting it as the total.",
    missing,
  ),
  vercel: check(
    "Inspect required video settings.",
    "Missing settings prevent a total.",
    "Assuming a video preset.",
  ),
  teamo: check(
    "Compare official and charged rates.",
    "Official prices stay separate.",
    "Billing the reference amount.",
  ),
  weiwan: check(
    "Compare the native charge with the published CNY price.",
    "One ticket per call costs ¥0.015 on the standard tier.",
    "Labelling the published CNY rate as converted.",
  ),
  dahl: check(
    "Read the native unit.",
    "One-to-one token usage.",
    "A currency conversion.",
  ),
  emrank: check(
    "Compare input and output consumption.",
    "Output explicitly consumes zero.",
    "Hiding a real zero.",
  ),
  xiaoen: check(
    "Compare the label and unlisted model.",
    "Native text is preserved.",
    "Inventing a monetary rate.",
  ),
  detail: check(
    "Expand model specifications.",
    "Context and parameters accompany rates.",
    "Making a live catalog request.",
  ),
  specs: check(
    "Compare both parameter sets.",
    "Only published details appear.",
    "An empty parameter list rendered as a fact.",
  ),
  personal: check(
    "Inspect request and search fees.",
    "Personalized scope is retained.",
    "Mixing search and request fees.",
  ),
  "public-retry": check(
    "Read the fallback reason.",
    "Public pricing follows a failed personal lookup.",
    "Claiming private availability.",
  ),
  gptgod: check(
    "Open published group rates.",
    "Group and model multipliers apply once to native credits.",
    "Treating public group membership as account access.",
  ),
  nano: check(
    "Inspect multimodal conditions.",
    "Audio rates and video rules stay distinct.",
    "Using audio prices for video.",
  ),
  kimi: cache,
  global: cache,
  requesty: check(
    "Check the token denominator.",
    "Per-token rates scale once.",
    "Double conversion to millions.",
  ),
  trustedrouter: check(
    "Open both prompt tiers.",
    "The tier that holds the prompt prices the whole request.",
    "Presenting the lowest route price as an exact charge.",
  ),
  novita: check(
    "Compare standalone input and output.",
    "Known rates stay visible.",
    "Filling missing rates with zero.",
    missing,
  ),
} satisfies Record<ModelCardSample, ReturnType<typeof check>>
