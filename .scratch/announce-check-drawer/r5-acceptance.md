# G1 缓存来源范围修复验收（R5）

## 结论

R5 修复通过本地公告相关单元测试、TypeScript 编译、生产构建和受控 Chromium 检查。任务上下文报告 R6 增量及整项代码复审通过。最终整项状态、R6 原件保留缺口与本地发布建议见 [`final-acceptance.md`](final-acceptance.md)。未推送、未开 PR。实站登录与公告拉取仍是未测边界。

本地提交为 `e1b1e791b4`（`fix(announcements): scope cached results per source`）。提交钩子 staged validation 全部通过，且提交内容与上述受测源码一致。

## 复审问题与修复

R5 发现同域多来源被 `buildSiteOptions` 合并后，「有历史缓存」筛选和缓存排序都读了合并计数，导致没有自己缓存的来源也匹配，并可能进入可见失败重试。现在组件按记录的 `siteKey` 单独累计缓存条数，同一回归用例覆盖缓存数 A/B/C 为 1/0/2 的情景，断言缓存排序为 C、A、B，筛选只留 C 和 A，可见批量重试只传 C 与 A。记录入口继续沿用原有同域整站分组范围，回归断言 `onViewHistory("source-a")` 不变。

| 场景 | 修复前 | 修复后与证据 |
| --- | --- | --- |
| 同域来源缓存排序 1/0/2 | 三来源共用组计数，排序维持 A/B/C | 按来源计数，顺序 C/A/B。`tests/features/SiteAnnouncements/SiteAnnouncementsCheckStatus.test.tsx` 新增组件回归通过 |
| 同域来源缓存筛选与批量重试 | B 无记录仍匹配并可能列入重试 | B 被排除，可见批量重试仅传 A/C，断言在同一回归用例 |
| 查看本站缓存 | 同域来源复用组级路由 | 继续调用原分组历史路由，回归断言传入 `source-a` |

## Chromium 视觉补证

使用同一 G1 fixture 和当前 CircleAlert 图标版本新捕获。分组全景中失败组及三个子组图标已来自最终版本。深色图覆盖宽屏 1440×900，弥补早先最终深色截图缺宽屏基线的观察；该截图用于确认最终状态，不主张新的深色前后比较。图像来自真实 Chromium 扩展 UI，视觉复审可直接查看。

### 最终图标版本的分组流

![最终图标版本的 G1 分组流](s1/r5-final/groups.png)

### 宽屏深色最终状态

![1440×900 深色最终状态](s1/r5-final/dark.png)

运行事件和完整过程见 [`s1/r5-final/events.jsonl`](s1/r5-final/events.jsonl) 及 [`r5-visual.log`](r5-visual.log)。扩展目录摘要为 `77d3ba6f9829902ce2109b6186fa382f0b9bcdfbf66f9586d00bb2acaeb50c36`。启动时间为 `2026-12-31T21:13:00.414Z`，工作区为 `G:/Development_Data/WorkSpaces/orca/all-api-hub/announce-check-drawer`，配置目录为 `.browser-data/check-r5-final-1798751580414`，Chromium PID 为 `112468`，调试端口为 `64802`。实例通过正常关闭路径退出，日志记录 `alive:false`、`listening:false`，随后再次核实 PID 已退出且端口不可连接。未触碰 PID `329600`。

## 检查结果

- `pnpm exec vitest run tests/features/SiteAnnouncements tests/services/siteAnnouncements tests/entrypoints/options/SiteAnnouncementsPage.test.tsx`：22 个文件、294 项通过。
- `pnpm compile`：通过。
- `pnpm build`：通过。
- `node .scratch/announce-check-drawer/s1/run.mjs r5-final visual`：通过。使用 Chromium `156.0.8078.4`，实际扩展 UI fixture；所有截图无横向溢出。旧脚本覆盖正常/失败分组、筛选、缓存排序、空态、单站、窄屏、深色和部分重试。部分恢复实际观察 79→82 正常、13→10 失败，重开后读回一致。
- `git diff --check`：通过。

## 沿用证据与边界

沿用 [`s1/acceptance.md`](s1/acceptance.md) 中固定基线 `457613fa04676a55e309d7575cdf344af66f4cfc` 的原 Chromium 前后对照、同一受控 fixture 的 alarm 先行/手动先行记录、单站与恢复范围证据。它们所覆盖的行为未受缓存计数改动影响。R5 的新回归专门覆盖同域缓存范围与排序，不将受控证据描述为实站结果。登录和拉取真实站点公告没有可用实站会话，仍未测。

R5 问题原文为 [`reviews/s2-code-review-r5.md`](reviews/s2-code-review-r5.md)。R5 只修复报告所列缓存来源计数范围，不重开 G1 设计选择。R6 原始复审文件未在本工作区的 `reviews/` 目录找到，R6 结论来自本轮派单上下文。
