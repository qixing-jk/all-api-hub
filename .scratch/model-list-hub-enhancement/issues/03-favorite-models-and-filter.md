# Ticket 03: Favorite Models and Quick Filter

Status: ready-for-human
Triage-Label: ready-for-human

## Context
With hundreds of models loaded across accounts, finding frequently used models (e.g. `gpt-4o`, `claude-3-5-sonnet`) requires repetitive searching. A lightweight favorite/starring feature addresses issue #702 and mirrors `ModelHub`'s star capability.

## Requirements
1. Create a lightweight favorites store or integrate into model list settings:
   - Persist a set of favorite model keys (`favoriteModelKeys: string[]`).
   - Provide toggle helper: `toggleFavoriteModel(modelKey: string)`.
2. Add a star button (★/☆) to `ModelItemHeader` and `ModelTableView` row.
3. In `src/features/ModelList/components/ControlPanel.tsx`, add a quick filter chip or toggle: `★ Only Favorites` (`onlyFavorites: boolean`).
4. Update `useFilteredModels.ts` to apply the favorite filter when enabled.
5. Unit tests covering:
   - Starring and unstarring models.
   - Filter behavior when `onlyFavorites` is active.
   - Persistence of favorite keys across component mounts.

## Affected Files
- `src/features/ModelList/hooks/useModelFavorites.ts`
- `src/features/ModelList/hooks/useFilteredModels.ts`
- `src/features/ModelList/components/ControlPanel.tsx`
- `src/features/ModelList/components/ModelItem/ModelItemHeader.tsx`
- `tests/features/ModelList/useModelFavorites.test.ts`

## 执行记录（2026-10-10）

已实现模型级收藏与过滤。保存请求 ID 后动态解析可比身份，以适应元数据到达；别名跨账号联动，日期版本独立。所有计数与过滤共用成员集合，local storage 在共享锁内读取并变更。

实现采用当前 presentation/、filtering/ 路径，以上原始路径仅供历史参考。以 ../spec.md 的首版契约为准。

已完成并验证：本地提交 e00d2d904。验证范围见 ../spec.md 的首版交付记录。
