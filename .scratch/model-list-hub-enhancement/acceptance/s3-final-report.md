# 收藏工作台 S3 最终验收与发布建议

[离线打开收藏工作台前后对照（HTML）](../artifacts/s3-owner/favorite-workbench.html)

## 结论

候选 `feat/favorite-model-workbench` 已更新到当前 `origin/main` 基线。重放仅纳入与收藏工作台无文件重叠的上游提交，收藏实现行为与 S2 冻结候选保持一致。本次发布流程将以该最终头提交创建 Ready PR，之后核对远端 CI 与精确头评审。

S2 的代码及视觉复审针对 `4ef9944935064554018ba829ea19e95c4126aa00`。本次更新只重放收藏候选并同步独立的上游提交，没有改变收藏实现。Ready PR 将请求对最终头提交进行复核，最终合并仍由 Orchestrator 决定。

## 原目标与当前行为

主人在 `e23766` 要求收藏界面减少围绕加载状态的引导，按用户意图呈现报价、模型不存在和筛选无匹配等情况。`e23852` 选择方案 B「意图发射台」。冻结实现保留稳定的收藏工作台和报价确认入口，并按情境提供浏览目录、修改 ID、搜索目录、直接收藏、恢复失败来源等动作。它没有把收藏列表改成加载状态面板，也没有改变快照结构、报价归属、测试目标或自动重试次数。

| 目标情境 | 用户原先会遇到 | 当前结果 | 最终树证据 |
| --- | --- | --- | --- |
| 首次访问、目录尚未加载 | 收藏空白与加载状态提示争夺注意 | 用户可直接查看已保存收藏，并按需浏览目录或获取报价 | [收藏工作台 Chromium 回归](../artifacts/s1-intent/r2/committed/focused.log)，本轮 95 个 E2E 用例通过 |
| 已查询但没有账号提供该模型 | 与从未查询状态相似，或错误归因到当前目录 | 区分历史无报价与当前来源目录失败，保留上次查询和可用恢复动作 | [历史报价与目录失败复验](../artifacts/s1-intent/r2/committed/focused.log) |
| 筛选无匹配、收藏操作写入失败 | 搜索意图或重试入口丢失 | 回显筛选并保留直接收藏和可重试编辑草稿 | 本轮 Chromium 用例 `favorites an unmatched search and browses all models only on request`、`failed favorite write retains draft and retry` 通过 |
| 延迟保存与后续用户操作交错 | 晚到保存可能覆盖较新的筛选或选择 | 保存结果只在用户意图未变时更新展示，双序回归通过 | S1 证据 [focused.log](../artifacts/s1-intent/r2/committed/focused.log) 与 [intent matrix](../artifacts/s1-intent/r2/matrix.log) |
| 中文、英文、日文文档 | UI 与说明名称可能不一致 | 三语 `model-list.md` 对齐「我的收藏 / Favorite models / お気に入りモデル」和添加入口 | [简中](../../../docs/docs/model-list.md#L214)、[英文](../../../docs/docs/en/model-list.md#L214)、[日文](../../../docs/docs/ja/model-list.md#L214) |

界面前后对照沿用冻结候选中实际 Chromium 生产包图库，因 S3 未改收藏 UI 且相关输入未变而继续适用。桌面和窄屏代表图如下。

### 收藏空态和无匹配的冻结 Chromium 对照

![简中桌面收藏空态前后对照](../artifacts/s1-intent/final/compare-zh-CN-absent-1280.png)

![简中窄屏筛选无匹配前后对照](../artifacts/s1-intent/final/compare-zh-CN-filter-390.png)

完整图集与交互证据见 [S1 冻结验收报告](s1-intent-candidate.md)。当前候选的 95 项 Chromium 回归证明交互断言，并不替代上述人工视觉检查。

## S3 范围与 Scout 复核

Scout 模式为明确的行为保持式清理复核，范围限定在已冻结的收藏工作台实现、直接调用方、测试、类型与三语文档。未扩大到整个 ModelList 架构或无关上游功能。

| 维护维度 | 检查结果 | 分类与处理 |
| --- | --- | --- |
| 运行时常量与字面量 | 已检查收藏来源、状态、错误和动作值的调用与测试断言 | 未找到有明确维护收益且可独立验证的遗漏，未改 |
| 重复与 fallback 规则 | 重点检查来源可用性、重试、快照和报价状态边界 | 既有共享逻辑与恢复路径已由直接测试覆盖；没有新增安全合并项 |
| 所有权与组件边界 | 收藏工作台、目录来源、标题动作、报价上下文与恢复 hook 已拆分 | 保持现有边界，未为拆分而拆分 |
| 类型与契约 | 检查收藏报价、来源状态及账户恢复类型和使用点 | 未发现必须通过放宽合同处理的用例，也未发现可无行为变化收紧的候选 |
| 死代码与临时 glue | 直接实现调用和测试引用均在当前树中；`pnpm knip` 通过 | 未发现可删除的未使用生产导出；既有未跟踪 scratch 和 `undefined/` 保留 |
| 复用与测试质量 | 本轮补跑针对公共扩展入口的 Chromium 流程，并保留存储读回与请求断言 | 已有断言直接表达领域行为，无新增替换候选 |

最终扫描没有发现收益明确、范围内且风险和验证成本相称的待执行清理。工作区其他未跟踪文件不属于本次改动，本轮没有移动或删除。

## 基线同步、历史整理与验证

- 上游检查：`origin/main` 已从已验证的 `57afab0927` 前进到 `41bcf8c771`，新增 Sub2API key 命名与 Magpie 测试维护提交。其改动文件均未与收藏候选重叠。未发布候选已重放到最新基线，未改变收藏实现。
- 分支名 `feat/favorite-model-workbench` 与最终用途及仓库命名一致。发布前远端尚无同名分支或对应 PR。候选保留为一个逻辑提交，PR 通过后将核实推送 SHA、PR 元数据、检查、评审线程和合并状态。
- `pnpm exec vitest run tests/features/ModelList/ModelList.test.tsx tests/features/ModelList/FavoriteModelWorkbench.test.tsx tests/services/modelListWorkbench.test.ts tests/features/ModelList/workbenchPrice.test.ts tests/features/ModelList/catalog/useModelData.test.tsx tests/features/ModelList/catalog/useModelListData.test.tsx`，6 文件、322 项通过。
- `pnpm compile`，通过。
- `pnpm knip`，通过。
- `pnpm exec playwright test e2e/modelListFavoriteWorkbench.spec.ts e2e/modelListFavoriteCatalog.spec.ts e2e/modelListFavoriteRecovery.spec.ts --project=chromium --workers=1 --reporter=list`，95/95 通过，包含真实扩展测试构建。命令使用 Playwright 管理的短命实例，没有自建调试端口。运行结束检查得到 0 个命令行属于本工作区或 Playwright 的 Chromium 进程，9222–9322 范围 0 个监听端口。
- `git diff --check 0d76dae805..HEAD` 通过。S1 报告在添加 S3 入口后共 137 个本地 Markdown 链接，复核 0 个失效链接；本报告 14 个本地链接和 PR 提案 2 个本地链接也全部有效。
- 未运行完整 Vitest、Firefox、Safari、真实站点或远端 CI。该改动不变更站点协议或真实账号交互。本轮通过受控账号、请求、存储和 Chromium 证据验证原操作，真实站点路径未测。

上游合并带来的新代码属于已在 `main` 的 Magpie 批量导入与选择功能等，不是本功能行为变化。最终 merge 与压缩提交本身还没有独立复审，已作为发布前待办明确保留。

## 可打开材料

- 本报告：[s3-final-report.md](s3-final-report.md)
- 复制即用的提案：[pr-proposal.md](pr-proposal.md)
- 原 S1 冻结验收与完整图集入口：[s1-intent-candidate.md](s1-intent-candidate.md)
- 设计源与主人选择：[意图驱动方案](../redesign-empty-states/README.md)
- S2 代码与视觉复审记录：留存于原 S2 交付材料。旧的 `review-s3-delta-r*.md` 仅对应旧提交范围，不作为最终候选的结论依据。
