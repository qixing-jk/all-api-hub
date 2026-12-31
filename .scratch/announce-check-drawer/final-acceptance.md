# 站点公告检查结果 G1 最终本地验收

## 结论

冻结头为 `e1b1e791b4640976815b5086a26a5473f0c69b2e`，基线为 `457613fa04676a55e309d7575cdf344af66f4cfc`。按主人选择的 G1 统一分组流完成本地受控验收，R5 缓存来源范围修复的实现者测试与受控 Chromium 补证记录通过。任务上下文报告 R5 视觉复审和 R6 增量、整项代码复审均通过。实站登录和公告拉取未测，本地没有推送或创建 PR。

适合进入发布决策前的独立整项验收。实站未测应在发布决定中明确考虑。R6 原始复审文件未在本工作区的 `.scratch/announce-check-drawer/reviews/` 中找到，因此本文记录的是派单上下文给出的复审结论，无法在此链接或复核该原件。此为资料保留缺口，不改变已给出的复审状态。

## 固定基线与改后对照

基线 `457613fa04` 使用旧布局。G1 在相同受控 fixture 的真实 Chromium 扩展 UI 中改为正常优先的统一分组流，默认收起正常组，展开失败组并按重新登录、可重试和其他情况区分；筛选留在空结果之外，单站上下文移除蓝色左条，色彩回归产品语义色。最终版本保留来源级缓存筛选与排序，避免同域无缓存来源因共享组计数被纳入结果或批量重试。

### 正常优先和失败分组

![基线和 G1 最终分组流对照](s1/comparisons/run-96gcRe/comparison.png)

### 空结果下仍可调整筛选

![基线和 G1 空结果筛选对照](s1/comparisons/run-CVQryk/comparison.png)

### 单站上下文的中性样式

![基线和 G1 单站上下文对照](s1/comparisons/run-RzrFt3/comparison.png)

### 窄屏适配

![基线和 G1 窄屏结果对照](s1/comparisons/run-hYBUs1/comparison.png)

### 部分恢复及结果回读

![基线和 G1 部分恢复对照](s1/comparisons/run-xutEdQ/comparison.png)

### 冻结版本最终图标及宽屏深色状态

下面是 `e1b1e791b4` 重新捕获的最终图标版本。深色图用于确认最终状态，不作为新的前后比较。

![最终 G1 分组流](s1/r5-final/groups.png)

![1440×900 深色最终状态](s1/r5-final/dark.png)

## 验收范围和结果

| 用户结果 | 基线与预期 | 观察结果和证据 |
| --- | --- | --- |
| 多来源结果易于浏览 | 从旧布局转为正常优先，失败结果便于排查 | 真实 Chromium 同 fixture 对照见上图。G1 各组图标来自冻结版本。受控流程观察正常、失败、不支持及未检查状态。 |
| 搜索、筛选和排序 | 筛选保持可见，来源级历史缓存语义准确 | R5 新增同域来源缓存数 1/0/2 回归，缓存排序为 C/A/B，缓存筛选只含 A/C，可见批量重试仅传 A/C。测试位于 `tests/features/SiteAnnouncements/SiteAnnouncementsCheckStatus.test.tsx`。 |
| 单项或批量恢复 | 操作反馈及部分恢复后状态一致 | 沿用 S1 同 fixture 受控 Chromium 证据，部分恢复 79→82 正常、13→10 失败，重开后回读一致。截图见上方对照和 `s1/r5-final/partial.png`、`s1/r5-final/reopened.png`。 |
| 单站上下文与窄屏 | 无蓝色左条，窄屏保持可用 | 对照见上方。R5 最终捕获记录所有截图无横向溢出。 |
| 深色最终状态 | 语义色可辨且符合整体配色 | `s1/r5-final/dark.png` 为最终 1440×900 状态；没有将其表述为新一轮深色前后比较。 |
| 实站登录与公告拉取 | 需要可用授权会话和站点连通 | 未测。不能据受控 fixture 推断真实上游行为。 |

## 验证记录

- R5 报告记录 `pnpm exec vitest run tests/features/SiteAnnouncements tests/services/siteAnnouncements tests/entrypoints/options/SiteAnnouncementsPage.test.tsx` 通过，22 个文件、294 项。
- `pnpm compile`、`pnpm build`、`git diff --check` 均记录通过。
- `node .scratch/announce-check-drawer/s1/run.mjs r5-final visual` 记录通过，Chromium `156.0.8078.4`，使用实际扩展 UI 和受控 fixture。
- 冻结头 `e1b1e791b4` 相对 `0bc24632c6` 的增量只更改抽屉组件及其组件测试。主线基线较 `origin/main` 当前本地引用 `4e18a2b2bf` 落后。这里没有拉取或整合新的主线内容，因为本地任务限定在既有冻结候选，且不授权发布。

旧证据和 R5 原始记录分别见 [`s1/acceptance.md`](s1/acceptance.md)、[`r5-acceptance.md`](r5-acceptance.md) 和 [`reviews/s2-code-review-r5.md`](reviews/s2-code-review-r5.md)。S1 的真实 Chromium 比较与 R5 的来源缓存回归覆盖不同风险，均保留供复核。R5 独立代码复审原件未找到，按派单上下文记录其修复已完成并在 R6 通过，不将该上下文替代成原始审查证据。

本轮未启动浏览器，也未触碰仍在运行的外部 E2E 进程 PID `329600`。既有 R5 隔离浏览器记录工作区为 `G:/Development_Data/WorkSpaces/orca/all-api-hub/announce-check-drawer`，配置目录为 `.browser-data/check-r5-final-1798751580414`，启动时间为 `2026-12-31T21:13:00.414Z`，PID `112468`，端口 `64802`。记录显示实例正常关闭，PID 已退出且端口未监听。

## 收尾审计

Scout-refactor 范围为 `457613fa04..e1b1e791b4` 的 14 个实现、locale 和测试文件，以及受影响的抽屉组件和同域缓存回归。逐类审计结论如下。此轮没有源码改动。

| 维护性维度 | 观察和处置 |
| --- | --- |
| 运行时常量 | 分组顺序、失败类别和状态映射已有 `as const` 运行时对象；未发现剩余可安全集中且能减少误用的字面值。 |
| 重复逻辑与默认值 | 筛选、分组、计数在 `checkResults.ts` 统一；默认筛选来自单一常量，缓存数按来源键集中计算。未发现同范围重复规则。 |
| 所有权、尺寸与边界 | 筛选和结果行已分别由组件承接，分组容器使用 `ResultGroup`；将剩余组级状态渲染再拆出会扩大回调接口并触碰已复审 UI，当前无明确净收益。归类为 follow-up，不在收尾中改动。 |
| 类型与契约 | 状态、组别及失败类别使用精确联合类型，状态映射由 `satisfies Record` 约束；未发现需要放宽或改动公开契约的点。 |
| 死代码与临时胶水 | 扫描的实现范围未发现可证明未使用的私有代码、调试残留或过期注释。 |
| 项目原语与测试质量 | 复用项目按钮、输入和消息原语。R5 新增同域多来源测试锁定排序、筛选、重试目标与历史导航边界，断言用户可见行为。 |

剩余组级 JSX 拆分是唯一记录的结构性 follow-up，因为它需要重新塑形较多状态回调并形成新的 UI 代码审查增量，收尾收益不足以抵消扩大已审范围的成本。可能改变行为的产品或实站问题保持为单独验收边界，不在维护性清理中处理。

文档目录 `docs/docs/` 没有此分支的中文改动，因此没有对应英日页面待补。应用界面文案变更在英文、日文、简体中文、繁体中文、德文、西班牙文、葡萄牙文、俄文和越南文 locale 文件中。

## 本地发布提案

建议状态为 Ready for review，前提是主人接受实站未测边界和本地复审材料保留缺口。未推送、未开 PR、未合并。可复制的标题和正文见 [`pr-draft.md`](pr-draft.md)。
