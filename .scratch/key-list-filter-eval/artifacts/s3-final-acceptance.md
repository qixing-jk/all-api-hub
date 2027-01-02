# S3 最终验收

## 结论

**增量结论：PASS。** S3 只做了基线同步、最终受影响范围复验和一项行为保持的 `scout-refactor`。状态筛选选项和翻译由 `KeyInventoryFilters` 统一提供，页面入口复用同一 owner，筛选值、标签顺序、可见文本和运行时行为保持不变。

**整项结论：PASS，范围限于主人选定的计数状态芯片、列表头全选和跨筛选 dock 提示组合，以及已执行的受控 Chromium 场景。** 原始问题「感觉有些怪怪的，应该这么呈现吗？」和 2027-01-02 选定的推荐组合已在冻结版本兑现。

## 最终分支与同步

- 分支 `qixing-jk/key-list-filter-eval`
- 最终头 `5ba1d90b0521d94bc36276f4d2cf565dcbe50fd6`
- `origin/main` `47ca8ee166b8ac3be3cdebaea7565d49da0dd16c`
- 原候选头 `786933359b41a276ee65c3fdb5908d448996ccab` 已重放到最新基线，产品提交对应为 `83426c5566`、`e357474659`、`df93968d4d`，S3 维护性提交为 `3844f2280a`，最终交付材料提交为 `a1d42538a1` 与 `5ba1d90b05`。
- 旧头保留在本地恢复引用 `refs/backup/key-list-filter-eval-before-s3`。
- 上游 5 笔提交与本分支产品路径没有重叠。`ManagedSiteTokenBatchExportPreviewList.tsx` 的上游虚拟化改动属于未触碰的独立路径，按无影响处理。
- 工作区产品改动已提交。既有 `.scratch/key-list-filter-eval` 证据材料继续保留在当前 worktree，未清理或推送。

## 用户场景验收

| 场景 | 冻结前 | 最终结果 | 证据 |
| --- | --- | --- | --- |
| 两个密钥的桌面和 390px 默认态 | 搜索、外置状态下拉、三段统计和“已选 0/N”分散排列 | 搜索与计数状态芯片并列，列表头明确执行当前结果全选，窄屏可用 | [两密钥桌面前后对照](./s1-comparisons/two-desktop/run-F6q2O9/comparison.png)，[两密钥窄屏前后对照](./s1-comparisons/two-narrow/run-MNE0f7/comparison.png) |
| 五个密钥含不可批量项 | 可批量分母依赖说明图标 | 列表头写明当前可批量结果，受限项仍禁用且未选中 | [混合密钥前后对照](./s1-comparisons/five-mixed/run-Za8zbK/comparison.png) |
| 先选中再切换筛选 | 顶部和底部已选口径不解释 | dock 说明筛选外已选项仍会参与批量动作 | [跨筛选前后对照](./s1-comparisons/cross-filter/run-8n2Ova/comparison.png)，[最终筛选态](./s2-round3-review-current-head/keyInventoryFilters-select-64df5-on-across-status-and-search-chromium/cross-filter-search.png) |
| 搜索无结果并清除筛选 | 空结果时选择状态容易消失 | dock 保留，清除筛选后原选择恢复，列表头显示部分选中 | [空结果前后对照](./s1-comparisons/cross-filter-empty/run-Eetf8D/comparison.png)，[清除后恢复](./s2-round3-review-current-head/keyInventoryFilters-select-64df5-on-across-status-and-search-chromium/cleared-filters-selection-restored.png) |
| 服务凭据账号 | 沿用旧统计结构 | 保留搜索与结果计数回退，不显示原生状态芯片 | [服务凭据前后对照](./s1-comparisons/service/run-26RIcu/comparison.png)，[最终服务凭据态](./s2-round3-review-current-head/keyInventoryFilters-falls--3e908-nt-for-a-service-credential-chromium/service.png) |
| 原生库存失败或部分工作区失败 | 完整 0 计数会把未知库存说成空库存 | 保留错误、重试和可用筛选，不显示伪造的完整数字 | [原生失败前后对照](./s1-comparisons/run-S9epHm/comparison.png)，[部分失败前后对照](./s1-comparisons/run-QhGVTG/comparison.png) |
| 共享选择 dock | 提示可能溢出或难以阅读 | warning hint 有边界、状态语义和 390px 可读性 | [共享 dock 复审](../reviews/s2-visual-round3.md)，[账号 toolbar 对照](./s2-round3-review-current-head/keyInventoryFilters-locali-be2ec-lter-hint-readable-at-390px-chromium/cross-filter-english-390.png) |

以上截图来自同一受控 Chromium fixture 的基线和最终产品构建。S3 的状态选项 owner 收拢没有改变截图中的可见结果，因此 S2 R3 的视觉复审和本轮 Chromium 复验仍适用。

## 最终验证

- `pnpm exec vitest run tests/features/KeyManagement/inventory/TokenList.test.tsx tests/features/KeyManagement/inventory/KeyInventoryInlineCountSummary.test.tsx tests/entrypoints/options/pages/KeyManagement/KeyManagement.nativeIntegration.test.tsx tests/entrypoints/options/pages/KeyManagement/TokenList.batchExport.test.tsx`
  - 通过，4 个文件 97 项。
- `pnpm exec vitest run tests/features/KeyManagement/inventory/TokenList.test.tsx tests/features/KeyManagement/inventory/KeyInventoryInlineCountSummary.test.tsx tests/entrypoints/options/pages/KeyManagement/KeyManagement.nativeIntegration.test.tsx tests/entrypoints/options/pages/KeyManagement/TokenList.batchExport.test.tsx tests/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportPreviewList.test.tsx`
  - 同步后的完整受影响单测通过，5 个文件 110 项。
- `pnpm exec playwright test e2e/keyInventoryFilters.spec.ts --project=chromium --workers=1`
  - 通过，9 项，最终 `scout-refactor` 后复验。
- `pnpm exec playwright test e2e/keyInventoryFilters.spec.ts e2e/openRouterKeyManagement.spec.ts e2e/accountToolbarLayout.spec.ts --project=chromium --workers=1`
  - 通过，24 项，覆盖密钥列表、OpenRouter 生命周期和共享 dock 布局。
- `pnpm compile`
  - 通过。
- `pnpm exec eslint --no-cache --max-warnings=0` 作用于所有分支改动的 JS/TS 文件
  - 通过。
- `pnpm i18n:extract:ci`
  - 通过，未更新文件。
- `pnpm i18n:status`
  - 通过，9 个 locale 均为 100%。
- `git diff --check`
  - 通过。
- 提交钩子
  - `prettier`、ESLint、i18n、颜色、排版和权限检查通过。

本分支没有 `docs/docs` 中文文件改动，因此没有新增需要同步的 en/ja 文档页。现有产品 locale 改动已在 zh-CN、en、ja 以及其余 6 个应用 locale 中保持同步，i18n 检查未发现缺口。

## Scout refactor 记录

- 模式是 explicit pass，范围是 `origin/main...HEAD` 的全部产品、测试和 E2E 改动及其直接调用方。
- 运行时字面量和协议值已检查，状态筛选值继续来自 `ACCOUNT_KEY_STATUS_FILTERS`，没有改变存储键、请求字段、路由、测试 ID 或翻译键。
- 重复与回退规则已检查。唯一适合立即处理的重复是状态选项和标签在入口与筛选组件各维护一份，已提取 `getKeyInventoryStatusOptions` 并由两处复用。
- 所有权、组件大小、类型精度、死代码和共享 UI primitive 已检查，没有发现另一个具备明确收益且风险成比例的安全改动。
- 最终扫描没有留下需要在本范围内继续执行的候选。跨功能迁移、真实站点验证、读屏器和 Firefox/Safari 兼容性属于独立验证范围。

## 独立推送建议

建议在主人完成独审后推送。理由是当前头已同步最新 `main`，受影响单测、24 项 Chromium E2E、编译、lint、i18n 和提交钩子均通过，S2 R3 代码与视觉复审均为 PASS，且本轮没有发现新的行为问题。

限制是没有真实站点账号、Firefox/Safari、屏幕阅读器、完整键盘流程、441–520px 与小于 390px 的独立实测。部分失败态使用受控响应，不能证明真实站点服务状况；发布前仍应由主人决定是否接受这些边界并进行独审。

## 仍需独审的变化

- S3 新增的状态选项 owner 收拢是行为保持的代码结构变化，已由 97 项单测、9 项密钥列表 Chromium E2E 和编译验证。
- 上游 `main` 的批量导入预览虚拟化未与本分支重叠，按无影响处理，若独审范围覆盖整个最新 `main`，需另看该上游提交。
- 真实站点和非 Chromium 兼容性仍是未覆盖边界，不作为本地受控验收已通过的延伸结论。