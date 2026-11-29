# Ticket 02: High-Density Table View for Multi-Account Model Comparison

Status: ready-for-human
Triage-Label: ready-for-human

## Context
When users manage many accounts with hundreds of models, the card-based list requires excessive vertical scrolling. Users need a high-density tabular view similar to `kim2020112`'s `feature/model-hub` to rapidly scan model offerings across providers.

## Requirements
1. Add a view mode state (`viewMode: 'cards' | 'table'`) to `useModelListState.ts` and persist to user preferences (`storage`).
2. In `src/features/ModelList/components/ControlPanel.tsx`, add a toggle button group (`Card View ▦` / `Table View ▥`).
3. Implement `ModelTableView.tsx` (using `react-virtuoso` table components `Table`, `TableRow`, `TableBody` or virtualized row renderer):
   - Columns:
     - Star (favorite)
     - Model Name & Vendor
     - Site / Account Name
     - Group
     - Calculated Price / Rate
     - Available Balance
     - Latency / Speed
     - Actions (Key / Test)
4. Wire `ModelDisplay.tsx` to conditionally render `ModelTableView` when `viewMode === 'table'` and `models.length > 0`.
5. Maintain accessible table markup and responsive behavior.
6. Add unit tests for view mode switching and table row rendering.

## Affected Files
- `src/features/ModelList/hooks/useModelListState.ts`
- `src/features/ModelList/components/ControlPanel.tsx`
- `src/features/ModelList/components/ModelDisplay.tsx`
- `src/features/ModelList/components/ModelTableView/`
- `tests/features/ModelList/ModelTableView.test.tsx`

## 执行记录（2026-10-10）

已实现 TableVirtuoso 单条报价虚拟行，卡片/表格切换、固定表头、窄屏横向滚动和键盘详情操作。所有账号范围才启用表格，排序变化不切换布局；沿用同一报价与操作权限。

实现采用当前 presentation/、filtering/ 路径，以上原始路径仅供历史参考。以 ../spec.md 的首版契约为准。

已完成并验证：本地提交 e00d2d904。验证范围见 ../spec.md 的首版交付记录。
