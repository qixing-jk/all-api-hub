# S1 G1 站点公告检查结果抽屉验收（历史记录）

本文件记录 G1 首轮验收及 R5 前的候选状态，现由 [`最终本地验收`](../final-acceptance.md) 汇总冻结头 `e1b1e791b4` 的完整结果。此处的“候选版本”及独立代码复审建议是当时状态，不代表当前最终结论。

状态为候选版本，可供独立复审。实现按已选 G1 统一分组流完成。固定对照基线为 `457613fa04676a55e309d7575cdf344af66f4cfc`，Chromium 前后图来自该基线构建和相同受控站点 fixture。最终检查针对未提交工作区，最终公告 E2E 通过后仅将其他失败图标切为 `CircleAlert` 并回退无关 ESLint 共享规则变动，随后补跑组件测试、compile、ESLint 和 diff 检查。

## 使用结果与视觉证据

| 场景 | 基线行为 | G1 后行为 | 结果与证据 |
| --- | --- | --- | --- |
| 多站结果默认视图 | 原抽屉按旧状态布局 | 正常优先，正常 79 项收成摘要行，失败 13 项展开并按需重新登录、可重试、其他分组，其后是不支持和未检查；语义图标随组及状态栏一致 | 通过。真实 Chromium 1440×900 同 fixture 对照如下。 |
| 筛选无匹配 | 没有 G1 常驻多维筛选 | 搜索、状态、失败原因、类型、缓存、超 7 天、来源不可用及排序控件留在空结果之外 | 通过。真实 Chromium 1440×900 对照如下。 |
| 单站上下文 | 单站信息有蓝色左高亮条 | 中性圆角上下文区，标题为“当前筛选站点”，不再显示蓝条 | 通过。真实 Chromium 1440×900 对照如下。 |
| 窄屏与深色 | 旧布局 | 420px 下检查结果和筛选仍可见且无横向溢出。深色状态与语义色可读 | 窄屏有真实 Chromium 前后对照。深色有真实 Chromium 最终图，没有独立的深色基线对照，故仅确认新版本状态，不主张前后比较。 |
| 部分重试恢复 | 旧状态计数及回读 | 控制场景中 3 项恢复后正常 79→82、失败 13→10，重新打开抽屉读回一致 | 通过。真实 Chromium 最终图含筛选结果、重试反馈和重新打开状态。 |

### 实际 Chromium 对照图

正常优先分组和图标

![基线与 G1 分组对照](comparisons/run-96gcRe/comparison.png)

筛选结果为空时控件仍在空态外

![筛选空态对照](comparisons/run-CVQryk/comparison.png)

单站上下文移除蓝色左条

![单站上下文对照](comparisons/run-RzrFt3/comparison.png)

420px 窄屏

![窄屏对照](comparisons/run-hYBUs1/comparison.png)

部分恢复前后

![部分恢复对照](comparisons/run-xutEdQ/comparison.png)

深色最终画面：[`final/dark.png`](final/dark.png)。无匹配最终画面：[`final/empty.png`](final/empty.png)。单站最终画面：[`final/single.png`](final/single.png)。部分恢复和重开最终画面：[`final/partial.png`](final/partial.png)、[`final/reopened.png`](final/reopened.png)。

## 行为与时序

实现保留原逐站/批量重试、回读、来源校验、缓存标记及 #2266 单条已读语义。G1 增加常驻多维筛选和统一分组展示。正常组默认收起为摘要，避免大量正常站点挤占失败排查空间。配色按产品色板收敛为必要语义色。`unknown` 图标最终采用告警图标。

用同一扩展入口、同一受控数据和恢复站点分别验证定时 alarm 先到与用户手动重试先到。两序列均观察到单站 `checkNow`、公告请求/响应、状态与记录查询、重开抽屉回读；重试成功后计数持久一致，最终均为成功状态。时序证据在 [`final-timing/events.jsonl`](final-timing/events.jsonl)，包括最终关闭记录。此为受控站点时序验证，真实站点未遇到可用重试场景，不能替代实站时序观察。

## 检查

| 检查 | 结果 |
| --- | --- |
| `e2e/siteAnnouncementsUserFlows.spec.ts` Chromium 公告工作流 | 12 passed，1.8m。日志 [`e2e-final.log`](e2e-final.log) |
| 全量 Vitest | 26 files、323 tests passed。日志 [`vitest-final.log`](vitest-final.log) |
| 最后图标版本公告抽屉组件测试 | 1 file、4 tests passed |
| `pnpm build` | passed。日志 [`build-acceptance.log`](build-acceptance.log) |
| `pnpm compile` | 最终图标改动后补跑并通过 |
| S1 源码及测试文件 ESLint | 最终图标改动后补跑并通过 |
| `pnpm run i18n:extract:ci` | passed，无文件更新。日志 [`i18n-final.log`](i18n-final.log) |
| `git diff --check` | passed |

真实公告工作流及受控 fixture 已验证。登录到真实站点及实站公告拉取未测，原因是当前没有可用的授权实站会话；这不影响受控 Chromium 对抽屉展示和恢复流程的结果，但实站网络/账户行为仍需后续验证。

构建和 323 项全量测试是在最后一个 `CircleAlert` 告警图标选择之前通过的。最后这一图标变更后，重新通过了公告抽屉组件测试、TypeScript compile、相关 ESLint 和 diff 检查；未因图标变更重跑完整构建或全量测试。

## 浏览器隔离与收尾

真实 Chromium 实例从此工作区启动，配置目录位于工作区 `.browser-data`，扩展来自此工作区 `.output/chrome-mv3`。最终 G1 视觉实例 PID `75720`、端口 `55325`，最终时序实例 PID `98728`、端口 `56310`。两个 ledger 均记录 `alive:false` 且 `listening:false`，已用正常浏览器关闭路径收尾。未触碰 PID `329600`。本报告和图像保留在 `.scratch/announce-check-drawer/s1/`，仅作本地审查证据，不进入提交。

## 推荐

建议在本报告注明的实站边界下进入独立代码复审。当前工作树改动尚未提交，提交后需由复审者针对冻结提交核验报告和证据；本报告不代表独立复审已通过。未推送、未建 PR。
