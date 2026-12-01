# Ticket 01: Expose Account Balance and Verification Latency in Price Comparison

Status: ready-for-human
Triage-Label: ready-for-human

## Context
In `src/features/ModelList/components/ModelDisplay.tsx`, when `showPriceComparisonGroups` is active, models are grouped by `comparableModelIdentity.displayName`. For each model offer, `renderModelItem(item, true)` renders a `ModelItem`.
Currently, the offer shows the calculated price quote, best group, and lowest price badge, but:
1. It does not display the source account's available balance (`account.balance` / `quota`), leaving users unaware if the cheapest provider has exhausted funds.
2. It receives `verificationSummary` but only renders an icon badge without formatting and exposing the measured `latencyMs`.

## Requirements
1. In `src/features/ModelList/components/ModelItem/`, expose:
   - Account available balance: formatted via existing currency/number helpers. If balance <= 0, style with an exhaustion/warning tone.
   - Latency indicator: If `verificationSummary?.probes?.[0]?.latencyMs` is present, display `⚡ ${latencyMs}ms` (or in seconds `0.6s`). If unverified, display subtle unverified indicator.
2. Ensure this metadata appears both in standard card comparison offers and prepares data props for the upcoming table view.
3. Write targeted unit tests verifying balance and latency rendering under verified, unverified, and zero-balance accounts.

## Affected Files
- `src/features/ModelList/components/ModelItem/index.tsx`
- `src/features/ModelList/components/ModelItem/ModelPresentationFacts.tsx` (or new helper badge)
- `tests/features/ModelList/ModelItem.test.tsx`

## 执行记录（2026-10-10）

余额已实现；原工单关于“仅有图标”和 probes[0] 的描述不准确，现有验证组件已经提供状态、总耗时和时间戳，保持复用。金额是 USD/CNY 对象；公共目录不展示代表账号余额。

实现采用当前 presentation/、filtering/ 路径，以上原始路径仅供历史参考。以 ../spec.md 的首版契约为准。

已完成并验证：本地提交 e00d2d904。验证范围见 ../spec.md 的首版交付记录。
