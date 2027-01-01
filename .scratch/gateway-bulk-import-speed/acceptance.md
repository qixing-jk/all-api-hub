# S1 预览验收补充记录

## 结论

1782 条模拟输入在同一 New API 手动导入入口完成了 Chromium 前后四格对照。大列表 DOM 从约 98,663–100,863 降到 1,055–3,255 个节点，四个改后场景均只挂载 7 行，且滚动能定位到最后一行。完成耗时受本机 CPU 与请求调度影响，不能用这组结果确认稳定提速。

以下记录了首轮验收的缺口和对应的历史证据。2027-01-01 的后续焦点修复、交互时序测试及更新主线后的复验见文末，作为当前结论。

## 对照方法和结果

基线为独立检出 `G:\Development_Data\WorkSpaces\orca\all-api-hub\gateway-bulk-import-speed-baseline`，HEAD `59c5eb4623`。改后使用当前工作树 S1 提交 `817c8d15a7`。均为 1782 条合成输入，New API 手动导入入口，Chromium `156.0.8078.4`，1280×900。独立创建和现有合并模式分别运行 1 来源与 18 来源。时间从点击入口到预览可操作，按事件日志 `preview - click` 计算。数值为一次受控运行，期间机器负载与来源请求调度有波动。

| 来源数 | 模式 | 基线耗时 | 改后耗时 | 基线 DOM | 改后 DOM | 改后挂载行 |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 独立创建 | 28.0 秒 | 26.5 秒 | 98,663 | 1,055 | 7 |
| 1 | 合并 | 24.8 秒 | 24.5 秒 | 100,455 | 2,847 | 7 |
| 18 | 独立创建 | 29.8 秒 | 23.0 秒 | 98,935 | 1,327 | 7 |
| 18 | 合并 | 33.3 秒 | 23.6 秒 | 100,863 | 3,255 | 7 |

基线的行数采集选择器只有 1 来源独立模式采到 1,782 行，其他三格记录为 0，表示采集器未找到匹配元素，不能据此声称基线只渲染零行。基线截图和 DOM 总节点数可用，行数差异没有完整采集证据。改后四格都记录到 7 行。

截图和事件日志按配对场景保存。

| 场景 | 基线截图 | 改后截图 | 改后事件日志 |
| --- | --- | --- | --- |
| 1 来源，独立 | [preview.png](../../../gateway-bulk-import-speed-baseline/.scratch/gateway-bulk-import-speed/artifacts/ui-1798753631914/preview-flow-manual-keys-to-New-API/preview.png) | [preview.png](artifacts/ui-1798756047557/preview-flow-manual-keys-to-New-API/preview.png) | [events.json](artifacts/ui-1798756047557/preview-flow-manual-keys-to-New-API/events.json) |
| 1 来源，合并 | [preview.png](../../../gateway-bulk-import-speed-baseline/.scratch/gateway-bulk-import-speed/artifacts/ui-1798752396775/preview-flow-manual-keys-to-New-API/preview.png) | [preview.png](artifacts/ui-1798756202680/preview-flow-manual-keys-to-New-API/preview.png) | [events.json](artifacts/ui-1798756202680/preview-flow-manual-keys-to-New-API/events.json) |
| 18 来源，独立 | [preview.png](../../../gateway-bulk-import-speed-baseline/.scratch/gateway-bulk-import-speed/artifacts/ui-1798752196748/preview-flow-manual-keys-to-New-API/preview.png) | [preview.png](artifacts/ui-1798756267547/preview-flow-manual-keys-to-New-API/preview.png) | [events.json](artifacts/ui-1798756267547/preview-flow-manual-keys-to-New-API/events.json) |
| 18 来源，合并 | [preview.png](../../../gateway-bulk-import-speed-baseline/.scratch/gateway-bulk-import-speed/artifacts/ui-1798752256933/preview-flow-manual-keys-to-New-API/preview.png) | [preview.png](artifacts/ui-1798756342720/preview-flow-manual-keys-to-New-API/preview.png) | [events.json](artifacts/ui-1798756342720/preview-flow-manual-keys-to-New-API/events.json) |

请求来源检查未发现来源归属偏差。1 来源场景的 1,782 条输入各自向 `source-0.example.invalid` 读取 token 和模型，共 3,564 个来源请求。18 来源场景每个 `source-0` 至 `source-17` 各 99 条输入，每个来源观察到 198 个 token 与模型请求。目标搜索请求到 `gateway.example.invalid`，计数为 1 或 34，受并发和背景请求影响。请求 host 与输入分组来源一致，没有跨来源读请求。仅为本地模拟域名，未写入真实自建网关、账号或密钥。

## 实际行为证据与缺口

真实 Chromium 脚本在改后 1782 行场景操作了全选取消、首行逐行选择、恢复全选，并滚动到末行。1 来源场景末行是 `Source 0 / Synthetic 1781`，18 来源场景末行是 `Source 17 / Synthetic 1781`。滚动末端挂载 8–9 行，初始预览采样为 7 行。选择和滚动定位符合预期。

这是 S1 初始版本的观测。把焦点放在首行复选框后滚动到底，首行被回收，真实 Chromium 将焦点移到 `BODY`。后续版本的焦点修复与四格复验见文末。

首轮没有在真实浏览器逐项执行模型编辑、验证、验证错误、请求错误恢复、重试回执、关闭取消与目标切换后旧请求完成的时序。其当时的行为测试证据如下。

- `ManagedSiteTokenBatchExportDialog.test.tsx` 覆盖全选、行选择、分组计划随取消选择变化、编辑模型、验证动作与错误、预览重试恢复和第二次重试、重试回执和执行结果保留，以及关闭或卸载后延迟验证结果不更新旧 UI。
- 对目标切换，测试覆盖切换 managed site 后刷新预览，以及延迟旧预览结果与当前流程的部分守卫。真实 UI 的不同完成先后顺序没有在本轮实测。
- 这些 Vitest 使用组件和服务 mock，不能替代真实 Chromium 的焦点、滚动、焦点顺序和交互时序证据。焦点丢失正是单测未发现的缺陷。

首轮 `preview-flow.spec.js` 仅操作了选择和滚动。后续增加路由响应屏障与结果注入，真实浏览器矩阵见文末。

## 浏览器隔离和清理

使用 Playwright 创建独立临时 profile，工作区均为基线检出或当前工作树；所有记录实例使用 `--remote-debugging-pipe`，没有 TCP 调试端口。代表性启动记录如下。

- 基线：PID `110096`，profile `G:\DevSpace\Temp\all-api-hub-e2e-0-1-rIMkzi`，约 2027-01-01 05:47。
- 当前工作树：PID `69952`，profile `G:\DevSpace\Temp\all-api-hub-e2e-0-1-WGz9uo`，2027-01-01 06:27:28；PID `33788`，profile `G:\DevSpace\Temp\all-api-hub-e2e-0-1-OhKIGC`，06:30:03；PID `107392`，profile `G:\DevSpace\Temp\all-api-hub-e2e-0-1-bEDIn9`，06:31:15；PID `94444`，profile `G:\DevSpace\Temp\all-api-hub-e2e-0-1-RbcLMy`，06:32:33；PID `77408`，profile `G:\DevSpace\Temp\all-api-hub-e2e-0-1-1C6Xco`，06:33:59；PID `108972`，profile `G:\DevSpace\Temp\all-api-hub-e2e-0-1-jbOqHi`，06:35:31。

测试正常退出后复核上述 PID 均已退出。调试通道为 pipe，未分配 TCP 监听端口。未关闭或触碰机器上其他 Chromium 实例。

基线检出保留在 `G:\Development_Data\WorkSpaces\orca\all-api-hub\gateway-bulk-import-speed-baseline`，其独立 `node_modules` 留在原路径。该检出可能由协调者或其他工作流继续使用，当前没有足够信息确认无人使用，因此未删除。释放条件是确认该检出没有活跃使用者，且协调者明确交接其保留用途后，再执行规定的 `workspace-links.ps1` 检查，只有退出码为 0 且结果为 `clear` 才可移除。

## 验收状态

以上是初始 817c8d15a7 阶段的结论，不表示后续工作状态。当前候选的结论、时序结果和未测边界见下文最后一节。

## 焦点修复候选复验（2027-01-01）

### 用户变化与实现取舍

原行为在大预览中聚焦首行复选框后滚动到底，行回收使 Chromium 把焦点丢到 `BODY`。现在列表记录最近聚焦的行复选框。该行离开 Virtuoso 范围且仍持有焦点时，把焦点交给滚动器；回到范围后等两个动画帧让行完成挂载，再恢复到原复选框。小列表继续走原来的完整列表布局。额外监听只作用于虚拟化列表，恢复只在焦点仍留在滚动器时发生，用户已转移到其他控件时不会抢回焦点。

此处选局部焦点托管，而不是扩大 overscan 或永久保留行。扩大 overscan 无法保证远距离行存活，永久保留会重新引入大 DOM 成本。局部方案沿用既有虚拟化边界，新增状态只有一个行 ID；实测发现 Virtuoso 的范围回调可能先于 DOM 重挂载，所以恢复有界等待两个 animation frame。若浏览器出现两帧后仍未挂载，需重审到下一帧或基于行挂载回调恢复，并避免无限期抢焦点。

### 自动和 Chromium 结果

先增加组件测试，再确认其在未实现时失败。首次真实 Chromium 复验也失败，回到顶部后焦点仍停在滚动器。这说明恢复回调早于目标行重新挂载。增加两个 animation frame 的有界等待后，组件测试和真实 Chromium 均通过。测试命令为 `pnpm exec vitest run tests/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportPreviewList.test.tsx`，3 项通过。测试扩展构建命令 `pnpm build:e2e` 通过，只有仓库已有的大 chunk 提示。

| 输入数 | 来源 | 模式 | Chromium | 底部挂载行 / 最后一行 | 底部焦点 | 返回顶部焦点 | 事件证据 |
| ---: | ---: | --- | --- | --- | --- | --- | --- |
| 1782 | 1 | 独立 | 156.0.8078.4 | 8 / Source 0 / Synthetic 1781 | `virtuoso-scroller` | 原首行复选框 `...:account:1` | [events.json](artifacts/ui-1798763414175/preview-flow-manual-keys-to-New-API/events.json) |
| 1782 | 1 | 合并 | 156.0.8078.4 | 8 / Source 0 / Synthetic 1781 | `virtuoso-scroller` | 原首行复选框 `...:account:1` | [events.json](artifacts/ui-1798763194400/preview-flow-manual-keys-to-New-API/events.json) |
| 1782 | 18 | 独立 | 156.0.8078.4 | 8 / Source 17 / Synthetic 1781 | `virtuoso-scroller` | 原首行复选框 `...:account:1` | [events.json](artifacts/ui-1798763501248/preview-flow-manual-keys-to-New-API/events.json) |
| 1782 | 18 | 合并 | 156.0.8078.4 | 8 / Source 17 / Synthetic 1781 | `virtuoso-scroller` | 原首行复选框 `...:account:1` | [events.json](artifacts/ui-1798763272230/preview-flow-manual-keys-to-New-API/events.json) |

可视证据使用 18 来源独立模式的最终截图。列表底部的滚动器和回到顶部后恢复的复选框分别见 [focus-at-bottom.png](artifacts/ui-1798763501248/preview-flow-manual-keys-to-New-API/focus-at-bottom.png) 与 [focus-returned.png](artifacts/ui-1798763501248/preview-flow-manual-keys-to-New-API/focus-returned.png)。四格均由同一 New API 手动导入入口、相同 1782 输入、同一浏览器版本运行。实际滚动底部 `scrollTop=390260`、`scrollHeight=391144`，回到顶部后 `document.activeElement` 是原复选框；无浏览器错误。该受控本地模拟不代表实站网络或账号行为。

### 首轮交互证据缺口（后续已补齐）

首轮 `preview-flow.spec.js` 的目标搜索 stub 为空，验证按钮不可达，也没有可控请求屏障。后续用同一手动导入入口、新增本地 New API / Done Hub 路由屏障和结果注入来执行验证、错误、重试、关闭与切换顺序，最终证据见文末。所有测试仍只覆盖无数据库的合成本地路由，没有连接或写入真实自建网关、账号或密钥。

### Chromium 隔离与收尾

焦点复验使用当前工作区 `G:\Development_Data\WorkSpaces\orca\all-api-hub\gateway-bulk-import-speed`，Playwright 配置 `.scratch/gateway-bulk-import-speed/config.ts`，临时 profile `G:\DevSpace\Temp\all-api-hub-e2e-0-1-tMYKvo`，启动时间 `2027-01-01T08:31:42.134842+08:00`，主浏览器 PID `81152`，调试传输为 `--remote-debugging-pipe`，未分配 TCP 调试端口。测试退出后检查 PID 不存在，当前也没有命令行带 `all-api-hub-e2e-` 的 Chrome 进程；对上述 PID 的监听端口查询为空。没有操作其他 Chrome 实例。既有 baseline worktree 仍保留，未检查或删除其依赖。

焦点复验第一轮还观察到修复后的焦点停在滚动器，且该失败实例正常关闭。随后增加有界的两帧挂载等待，四格复验成功。这个中间失败是已由新版本复验关闭的发现，不与仍缺的其他真实交互混同。

## 更新主线后的时序验收（2027-01-01）

### 当前候选与上游适配

原候选 `5c5772991b` 之后，分支落后 `origin/main` 9 个提交。按仓库工作流将未发布本地提交重放到 `7d3c8b04aef19460d4b7496aaa96d933edd90dce`，保留原历史的本地恢复引用 `backup/gateway-bulk-import-speed-before-main-20270101`。最新主线在预览行增加模型来源编辑回调，该文件因此冲突。合并时保留了这项回调及 817c8d15a7 的虚拟化渲染，并在当前列表行上保留焦点托管。无推送或 PR 操作。

实际交互测试对应已构建候选 `072d1f136f54abb41f6954b2673347f401d0a3dc`。焦点代码与交互场景均在该代码版本后验证。随后只更新本验收报告和方案入口，产品代码与 E2E 测试未变。

更新后通过的检查包括：

- `pnpm exec vitest run tests/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportPreviewList.test.tsx tests/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportDialog.test.tsx tests/services/managedSites/batchImport/tokenBatchImportConcurrency.test.ts`，139 项通过。
- `pnpm compile`，通过。首次编译发现模型来源回调测试 fixture 漏传新必需 prop，补齐后通过。
- `pnpm build:e2e`，通过。
- `pnpm exec prettier --check`，覆盖组件、组件测试、E2E fixture/spec、报告和方案，全部通过。
- 提交钩子已对提交文件执行 staged lint / format / 相关测试。

### 本地受控面与浏览器边界

`interaction-flow.spec.js` 通过实际 Chromium DOM 操作导入弹窗、模型编辑器、验证对话框、目标切换器、取消和重试。`previewFixture.js` 每次都 seed 24 条合成来源密钥，并在 `context.route` 中只为 `gateway.example.invalid` 和 `second.example.invalid` 注册有界路由。路由可分别等待并释放目标搜索、新目标 GET、New API 通道 key GET 与安全验证状态请求，也可返回 HTTP 503、拒绝验证码、拒绝一次创建或返回通道 key。所有屏障均在测试的 `finally` 中释放。

这些是可控站点路由的 Chromium 用户操作，不是网络服务端或真实账号操作。测试不触达真实自建网关，不保存真实账户或密钥。验证成功通过本地 `/api/verify` 响应提供短期 fixture proof，后续仍从同一隔离路由读取通道 key。Done Hub 只作第二种目标身份和完成顺序对照，路由只返回模拟读数据；对所有无关路由设为失败。DOM、请求结束状态、最终目标标题 / 预览、选择数和真实拦截到的创建写入数都被断言。

### 时序结果

以下 15 个真实 Chromium 场景已在最终代码版本执行，全数通过。每项的完整事件时间、请求开始 / 响应 / `requestfinished` / `requestfailed`、面板文本、写入清单及场景截图都在对应 `events.json` 和 PNG 中。

| 场景 | 用户实际操作和关键顺序 | 实测最终界面或回执 | 证据 |
| --- | --- | --- | --- |
| 模型编辑与部分失败重试 | 设置首行模型为 `fixture-model`，确认项 1 与项 2。首个提交中项 1 成功、项 2 被路由拒绝。重试只选失败项 2。 | 第一轮回执显示 1 imported / 1 failed，抓到写入 `[0 成功, 1 失败]`。再次提交只写项 1，最终累积 2 imported / 0 failed；项 1 模型包含 `fixture-model`，未重放已成功的项 0。 | [events](artifacts/run-20270101-092145-490/interaction-flow-model-edit-and-retry-receipts/events.json)，[partial](artifacts/run-20270101-092145-490/interaction-flow-model-edit-and-retry-receipts/partial.png)，[cumulative](artifacts/run-20270101-092145-490/interaction-flow-model-edit-and-retry-receipts/cumulative.png) |
| 验证错误后成功 | 点击候选行“Verify and refresh preview”，提交被路由拒绝的码，再提交成功码。 | 错误面板显示 `Fixture verification rejected` 且成功提交后关闭验证框。目标行变为 exact existing match 并禁用选择，其他行仍可验证；总写入数为 0。 | [events](artifacts/run-20270101-092145-490/interaction-flow-verification-rejection-and-recovery/events.json)，[rejected code](artifacts/run-20270101-092145-490/interaction-flow-verification-rejection-and-recovery/rejected-code.png)，[verified](artifacts/run-20270101-092145-490/interaction-flow-verification-rejection-and-recovery/verified.png) |
| 通道 key 请求失败与恢复 | 成功通过验证后第二次 `GET /api/channel/7/key` 返回业务错误。再次触发行验证，第三次读取成功。 | 中间 UI 显示 `Fixture read failed`。重试后该错误消失，行回到可选的相似匹配 warning，没有执行创建。滚出窗口再回来仍能看到另一个行的 exact match 状态。 | [events](artifacts/run-20270101-092145-490/interaction-flow-verification-rejection-and-recovery/events.json)，[read error](artifacts/run-20270101-092145-490/interaction-flow-verification-rejection-and-recovery/read-error.png)，[read recovered](artifacts/run-20270101-092145-490/interaction-flow-verification-rejection-and-recovery/read-recovered.png) |
| 目标搜索错误与刷新恢复 | 初次预览令 New API `/api/channel/search` 返回 503。保留已有预览选择并点击 Refresh preview。 | 错误 warning 显示，滚动卸载 / 重挂载后仍在。刷新请求成功后 24 条变为 ready，错误消失，24/24 选择恢复，写入数为 0。 | [events](artifacts/run-20270101-092145-490/interaction-flow-search-error-and-refresh/events.json)，[unavailable](artifacts/run-20270101-092145-490/interaction-flow-search-error-and-refresh/search-unavailable.png)，[refreshed](artifacts/run-20270101-092145-490/interaction-flow-search-error-and-refresh/refreshed.png) |
| 预览响应先于关闭 | 先等待 New API 搜索完成，再关闭并重新打开相同入口。 | 关闭后 dialog 消失、刷新并重开后 24/24 ready，没有旧错误、旧回执或写入。请求事件确认成功响应发生在关闭前。 | [events](artifacts/run-20270101-092145-490/interaction-flow-close-after-response/events.json) |
| 关闭先于预览响应 | 等待目标搜索屏障，按 Cancel 关闭，再放行旧响应。 | Chromium 对关闭的原请求发出 `requestfailed`，错误是 `net::ERR_ABORTED`。旧结果没有重开或改写关闭的 dialog，随后手动重开会生成 24/24 当前预览。 | [events](artifacts/run-20270101-092145-490/interaction-flow-close-before-response/events.json)，[pending](artifacts/run-20270101-092145-490/interaction-flow-close-before-response/pending.png)，[reopened](artifacts/run-20270101-092145-490/interaction-flow-close-before-response/reopened.png) |
| 关闭先于验证请求结束 / 关闭晚于验证完成 | 在已有候选上启动验证读取，一例先关闭后释放读取，一例先成功读取再关闭，之后用同一导入入口重开。 | 两例均实际观察到关闭后 dialog 消失。延迟回调未复活旧验证或创建写入；重开是 New API 24/24 ready、全选，没有旧 exact-match 回执。 | [before events](artifacts/run-20270101-092145-490/interaction-flow-cancel-before-verification-result/events.json)，[after events](artifacts/run-20270101-092145-490/interaction-flow-cancel-after-verification-result/events.json) |
| 目标切换时旧验证读取先完成 | 通过真实目标切换器从 New API 切换 Done Hub，同时保持旧 `/api/channel/7/key` 和新目标 `/api/channel/` 在屏障内，再按旧、新顺序释放。 | 事件先后为 `old → new → new`。旧响应完成时 UI 仍显示新目标预览 loading；最后为 Done Hub、24/24 ready，未出现旧 New API 匹配、错误或回执，写入 0。 | [events](artifacts/run-20270101-092145-490/interaction-flow-switch-verification-old-first/events.json)，[old finished](artifacts/run-20270101-092145-490/interaction-flow-switch-verification-old-first/old-finished.png) |
| 目标切换时新预览先于旧验证读取 | 同入口同输入同屏障，将完成顺序改为新目标 GET 后旧通道 key GET。 | 事件先后为 `new → new → old`。Done Hub 新目标 24/24 ready 持续保留，旧响应未更改目标身份、行状态或回执，写入 0。 | [events](artifacts/run-20270101-092145-490/interaction-flow-switch-verification-new-first/events.json)，[current target](artifacts/run-20270101-092145-490/interaction-flow-switch-verification-new-first/current-target.png) |
| 目标切换时旧验证失败先完成 | 与上一组相同，但令迟到的旧 New API key 读取返回 `Late error`，先释放旧请求。 | 事件先后为 `old → new → new`。旧失败没有写进新目标错误面板，最终仍是 Done Hub、24/24 ready，无写入。 | [events](artifacts/run-20270101-092145-490/interaction-flow-switch-verification-error-old-first/events.json)，[current target](artifacts/run-20270101-092145-490/interaction-flow-switch-verification-error-old-first/current-target.png) |
| 目标切换时旧验证失败晚于新目标 | 对同一个失败 fixture 先完成新目标的两个 GET，再释放旧 key 读取。 | 事件先后为 `new → new → old`。迟到错误不改变 Done Hub 目标、24/24 勾选或新预览文本，写入 0。 | [events](artifacts/run-20270101-092145-490/interaction-flow-switch-verification-error-new-first/events.json)，[current target](artifacts/run-20270101-092145-490/interaction-flow-switch-verification-error-new-first/current-target.png) |
| 目标切换时旧预览请求先完成 | 初始 New API 预览挂起在 `GET /api/user/2fa/status`。该入口此时禁用目标切换，所以按 UI 先取消旧 dialog、重开同一入口、切换目标，再先释放旧状态请求。 | 事件先后 `status → new → new`。旧流程没有替新目标解除 loading；完成后仍为 Done Hub、24/24 ready，没有旧候选或写入。这个案例明确覆盖“加载期间控件禁用”约束。 | [events](artifacts/run-20270101-092145-490/interaction-flow-switch-preview-old-first/events.json)，[old finished](artifacts/run-20270101-092145-490/interaction-flow-switch-preview-old-first/old-finished.png) |
| 目标切换时旧预览请求晚于新目标 | 相同关闭、重开和切换入口，先释放 Done Hub 两个目标列表 GET，再释放旧 New API 状态请求。 | 事件先后 `new → new → status`。Done Hub 新预览先完成后仍维持 24/24 ready；旧流程晚到未覆盖目标或文本，写入 0。 | [events](artifacts/run-20270101-092145-490/interaction-flow-switch-preview-new-first/events.json)，[current target](artifacts/run-20270101-092145-490/interaction-flow-switch-preview-new-first/current-target.png) |
| 模型编辑先于刷新响应 | 手动刷新期间编辑第一行模型、取消第二行选择，随后释放响应并滚动卸载 / 重挂载。 | 最终 23/24 selected，模型编辑保留在第一行，没有出现在第二行，UI 仍显示 24 ready，写入 0。 | [events](artifacts/run-20270101-092145-490/interaction-flow-edit-before-refresh-completion/events.json)，[after refresh](artifacts/run-20270101-092145-490/interaction-flow-edit-before-refresh-completion/after-refresh.png) |
| 刷新响应先于模型编辑 | 先完成同一刷新请求，再做相同模型编辑、取消选择和滚动回收。 | 最终界面与上一顺序一致，23/24 selected，编辑仅保留在第一行，写入 0。 | [events](artifacts/run-20270101-092145-490/interaction-flow-edit-after-refresh-completion/events.json)，[after refresh](artifacts/run-20270101-092145-490/interaction-flow-edit-after-refresh-completion/after-refresh.png) |

这两张交互时序采用相同 24 条输入、相同起始预览和同一按钮。`.scratch/gateway-bulk-import-speed/artifacts/run-20270101-092145-490/interaction-flow-*/events.json` 中 `request`、`response`、`requestfinished`、`requestfailed` 和页面 checkpoint 记录了完成顺序。结果证明的是本地 New API / Done Hub route fixture 下的隔离与状态行为，不表示真实上游语义或超时行为已验证。

### 更新后 1782 条焦点四格复验

最新扩展构建在 Chromium 156.0.8078.4 中，用相同入口、输入数与焦点操作再次运行 1 / 18 来源及独立 / 合并四格。四格都先聚焦首行 checkbox、滚动到底、确认首行卸载及实际最后一行、再滚回；最终 `document.activeElement` 都是原首行 checkbox `key-management-managed-site-batch-export-row-select-checkbox-account_key_resource:site-0:new-api:account:1`。四格底部行数为 8，最后一行为相应来源的 `Synthetic 1781`，无页面异常。

| 来源数 | 模式 | 首屏 DOM 节点 | 底部滚动位置 / 高度 | 底部行与焦点 | 返回后的焦点 | 运行证据 |
| ---: | --- | ---: | --- | --- | --- | --- |
| 1 | 独立 | 1056 | 390260 / 391144 | 8 行，Source 0 / Synthetic 1781，`virtuoso-scroller` | 原首行 checkbox | [events](artifacts/run-20270101-100326-274/preview-flow-manual-keys-to-New-API/events.json) |
| 1 | 合并 | 2848 | 390260 / 391144 | 8 行，Source 0 / Synthetic 1781，`virtuoso-scroller` | 原首行 checkbox | [events](artifacts/run-20270101-100400-700/preview-flow-manual-keys-to-New-API/events.json) |
| 18 | 独立 | 1328 | 390260 / 391144 | 8 行，Source 17 / Synthetic 1781，`virtuoso-scroller` | 原首行 checkbox | [events](artifacts/run-20270101-100442-877/preview-flow-manual-keys-to-New-API/events.json) |
| 18 | 合并 | 3256 | 390260 / 391144 | 8 行，Source 17 / Synthetic 1781，`virtuoso-scroller` | 原首行 checkbox | [events](artifacts/run-20270101-100519-242/preview-flow-manual-keys-to-New-API/events.json) |

可视证据来自同一最终用例的 18 来源合并模式。[底部](artifacts/run-20270101-100519-242/preview-flow-manual-keys-to-New-API/focus-at-bottom.png) 保留虚拟列表末端内容，[返回](artifacts/run-20270101-100519-242/preview-flow-manual-keys-to-New-API/focus-returned.png) 可查看原 checkbox 恢复后的活动焦点。新主线加上的模型来源控件与虚拟列表共存，四格都无回归。

### 隔离浏览器、清理及结论边界

时序套件使用当前工作区和 Playwright 配置 `.scratch/gateway-bulk-import-speed/config.ts`。主时序运行开始于 `2027-01-01T09:21:45.4908971+08:00`，使用 15 个相互独立的一次性 Chromium profile。每个进程的 PID、profile、创建时间、pipe / port 检查与退出码都保存在 [processes.json](artifacts/run-20270101-092145-490/processes.json)。完成时 `live=[]`、`listeners=[]`、退出码为 0。四格焦点复验的进程信息分别保存在 [1 来源独立](artifacts/run-20270101-100326-274/processes.json)、[1 来源合并](artifacts/run-20270101-100400-700/processes.json)、[18 来源独立](artifacts/run-20270101-100442-877/processes.json) 和 [18 来源合并](artifacts/run-20270101-100519-242/processes.json)。所有实例用 `--remote-debugging-pipe`，没有 TCP 调试监听。收尾复核没有 `all-api-hub-e2e-` Chromium 进程。没有关闭或触碰其他在用浏览器。

先前的 baseline worktree 仍保留在 `G:\Development_Data\WorkSpaces\orca\all-api-hub\gateway-bulk-import-speed-baseline`，依赖仍在其原路径。它可能仍被协调者或其他流程使用，不清理。释放条件仍是先确认无活跃使用者和交接用途，再运行要求的 `workspace-links.ps1`，只有退出码 0 且结果为 clear 才能移除。

**当前验收结论。** 此候选已补齐用户要求的本地受控 UI 操作与双向完成顺序，并在更新的主线后通过焦点四格复验。未测试真实网关、真实登录、实际 WAF / 429 或真实 2FA 服务端变体。性能计时仍是一轮受控本机运行，不能声称稳定实站提速。没有其他已知的用户列举时序缺证，候选交回独立复审。

## S1 焦点托管复审修复（2027-01-01）

### 复审意见与实现

原 S2 NEEDS_FIX 指出虚拟行回收时只有 checkbox 被识别，模型编辑控件和验证按钮会失去键盘焦点。此前自动化先为两个遗漏控件增加组件用例，实测都失败，确认复审触发条件。现在每个虚拟行容器带稳定的 `data-preview-item-id`，焦点捕获保存行 ID 和行内可聚焦控件序号。离开渲染区时，只有焦点仍在被回收行或浏览器因该行卸载而落到 body 才转移到 scroller；重挂载后只有焦点仍由 scroller 托管时才恢复原序号控件。因此用户主动把焦点移到列表外时不会被拉回。

| 操作 | 修复前 | 修复后结果 | 自动化与证据 |
| --- | --- | --- | --- |
| 聚焦模型编辑控件，滚动至卸载，再滚回 | 行卸载时焦点丢失，复审定位 | 1782 条输入在 1 / 18 来源、独立 / 合并四格中均先移至 `virtuoso-scroller`，返回后恢复 `Edit models for Source 0 / Synthetic 0` | [1 独立](artifacts/run-20270101-100326-274/preview-flow-manual-keys-to-New-API/events.json)、[1 合并](artifacts/run-20270101-100400-700/preview-flow-manual-keys-to-New-API/events.json)、[18 独立](artifacts/run-20270101-100442-877/preview-flow-manual-keys-to-New-API/events.json)、[18 合并](artifacts/run-20270101-100519-242/preview-flow-manual-keys-to-New-API/events.json) |
| 聚焦验证按钮，滚动至卸载，再滚回 | 没有覆盖 | 1782 条合成输入中制造一个可验证匹配，实测滚动卸载后 scroller 获得焦点，回滚后相同验证按钮恢复焦点 | [events](artifacts/run-20270101-100222-683/interaction-flow-verificat-d10d5-focus-through-row-recycling/events.json)、[processes](artifacts/run-20270101-100222-683/processes.json) |
| 行内焦点控件的组件边界 | 只断言 checkbox | 新增模型编辑控件和验证按钮的丢焦点 / 恢复断言，并覆盖用户先把焦点移到列表外后不抢焦点 | `pnpm exec vitest run tests/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportPreviewList.test.tsx`，6 项通过 |
| checkbox 焦点四格和既有时序 | 修复范围可能影响原有 checkbox 焦点托管和虚拟行状态 | 同一 Chromium 版本和 1782 条输入，原 checkbox 四格全部保持恢复；原 15 个受控时序案例与新增验证按钮案例共 16 项全通过，最终 UI / 事件顺序断言通过 | [四格与进程记录](artifacts/run-20270101-100326-274/processes.json)、[16 个交互场景运行](artifacts/run-20270101-100656-311/runner.log)、[交互进程清理记录](artifacts/run-20270101-100656-311/processes.json) |

焦点四格均在 Chromium `156.0.8078.4` 使用同一 New API 手动导入入口和 1782 条输入运行。各次浏览器使用 Playwright `.scratch/gateway-bulk-import-speed/config.ts`、当前工作区和隔离的一次性 profile，使用 `--remote-debugging-pipe`，没有 TCP 调试端口。各独立运行的进程启动时间、浏览器 PID、profile、监听检查与退出码保存在上表相应 `processes.json`。焦点四格 PID 分别为 113080、87208、89692、67348，验证按钮场景 PID 为 98984；所有报告均记录 `live=[]`、`listeners=[]` 和退出码 0。16 个交互时序浏览器 PID、profile 与收尾状态在交互运行的 `processes.json` 中逐项保存，也全部退出且无监听。没有触碰其他浏览器实例。

该修复的恢复定位依赖虚拟行 DOM 中稳定的控件顺序，当前每行控件由 checkbox、模型编辑 / 来源选择和验证动作等既有 DOM 顺序渲染；行为在当前 Chromium 受控路由中实测。没有访问真实网关、账户或密钥，也没有测试 Firefox / Safari。浏览器及本地隔离 profile 已正常关闭。原 baseline worktree 仍保留，未执行清理。`artifacts/` 下截图、事件与进程日志为本机忽略文件，不随分支提交；验收记录指向的文件已在当前工作区逐项核验，但复制到没有该本地证据目录的环境后不可打开。公开 PR 尚无可用附件 URL，发布获准后需把代表性前后图作为 PR 附件后再更新正文。

## 2027-01-01 S3 本地交付调整

主人确认先调整、再询问是否 PR。本轮保留研究材料、复用脚本和验收记录的 Git 入口，把发布提案从分支所有提交中移除。提案仍保存在本工作区的未跟踪文件 `pr-proposal.md`，可直接打开审阅。同目录 `visual-evidence.html` 是已有的未跟踪离线图集。提案和图集均未加入新的忽略规则。本文没有把发布提案作为 Git 文档的链接依赖，现有 `artifacts/` 相对链接继续指向本机忽略证据，复制分支本身不会带上这些文件。

本轮没有改变产品代码、正式测试或 UI。任务拥有的 `src/` 和 `tests/` 内容与派单头 `8ff4cc9a44` 完全相同，任务拥有的实现与 S2 R2 `5823e6e08f` 相同。两冻结版本间只有主线已有的无关 BalanceDisplay 时间夹具差异。因此继续沿用上文真实 Chromium 的前后对照、16 项受控时序和四格焦点证据，不重新生成相同截图。本轮没有访问实站，也没有更改导入写入路径。现有实测边界、真实网络等待与独立创建耗时的限制继续适用，不能将本轮通过解读成整个 1782 密钥实站导入已经提速。

本地重跑发现复用服务探针的 fixture 漂移。原生 New API 导入通过 `getPreferencesStrict` 读取配置，旧探针只模拟 `getPreferences`，导致首个 grouped 执行在请求发出前报告 1782 failed。缩小到 1 项后同样失败。仅让同一个 fixture 同时提供两种配置读取后，原 1782 项、1 / 18 来源、独立 / 合并执行探针及预算探针 2 项均通过，未放宽任何断言。该修正只在复用探针中补齐测试环境。

- 相关产品 Vitest 三文件共 142 项通过，包含列表、dialog 与并发调度。
- scratch 配置下服务和预算探针 2 项通过，保留了失败与成功的本地服务事件。
- `pnpm compile` 与 `pnpm build:e2e` 通过，构建仍有大 chunk 提示。
- spec、plan、acceptance 和本地 proposal 四文档的 99 个本地文件链接及相关 Markdown 锚点存在，包含依赖 sibling baseline 的四个旧图链。

本轮结论仅覆盖本地历史整理、复用探针修复和要求的本地验收。整体功能判断沿用上文已验证范围，未宣称实站或其他浏览器通过。没有推送、创建 PR、清理检出或移除依赖。是否 PR 仍由主人下一步决定。

### 复审结论范围

Should-Fix 的模型控件与验证按钮焦点丢失已由组件测试和真实 Chromium 行卸载 / 重挂载用例覆盖。checkbox 焦点四格和 15 个先前通过的时序案例没有回归，现有 15 项加新验证按钮场景共 16 项均通过。没有把受控路由结果扩展为真实站点结论。

## 2027-01-02 PR #2300 评审修复

本轮以远端 `b258556cc36804c76168e450567db89a299f46aa` 为修复前版本，base 为 `878bb80c222551b4cfe5081767bba2643bf62ba4`。保留先前 S1–S3 的完整范围与证据。产品增量只有延迟焦点恢复前的一行身份检查，不改变布局、选择、导入写入、请求调度、存储或权限。此前从 A 行排队的恢复可能在用户已转向 B 行后把焦点带回 A 行，现在记忆行已变化时保留 scroller 托管焦点。

| 场景或评审要求 | 修复前 | 本轮结果与证据 |
| --- | --- | --- |
| 延迟恢复期间用户转到另一行，再使该行离开范围 | 旧回调可能把焦点放回先前行的其他控件 | 新增双帧竞态组件回归，移除 guard 时实测焦点错误落到旧行 `verify-0`，恢复后保留 scroller 焦点。独立 Chromium 控制相同时序后也保持 scroller 焦点，滚回后恢复 B 行验证按钮。[修复与测试](https://github.com/qixing-jk/all-api-hub/commit/ceadea87198056a9fe91658021876edf370e0c50) |
| 1782 条合成密钥，验证按钮离开范围并返回 | 测试只比较所有行共享的 test ID 和空 aria-label，可能误判原行 | 改为 `expect(verify(0)).toBeFocused()`。当前构建的 Chromium 场景通过，观察到首行卸载、scroller 托管及原行按钮恢复，写入为 0。[浏览器场景](interaction-flow.spec.js) |
| 焦点相关覆盖率缺口 | PR 报告列出列表 1 个 missing 和 9 个 partial 行 | 补测未使用控件、移除行、外部焦点、延迟恢复中离开、SVG 焦点和稳定 item key，采用项目组件 renderer。相关四个测试文件共 237 项通过，本地覆盖率分支证据涵盖可达焦点路径 |
| 来源分组中的空 runtime base URL | `||` 账户地址回退只有空白字符串用例 | 对空字符串和空白字符串分别验证同一账户地址回退。本地分支证据确认两侧均命中，其余该文件报告缺口位于 PR 改动之外。[Codecov PR 报告](https://app.codecov.io/gh/qixing-jk/all-api-hub/pull/2300) |
| 测量单位与复跑归属 | CPU 秒被统一标为毫秒，复跑会复用历史版本并覆盖历史摘要 | 保留原始值，分别标注秒、毫秒和节点数。支持独立输入、输出和版本参数，默认写入 `measurements-rerun.json`，未提供版本时记录 null。隔离脚本测试验证默认输出不覆盖历史文件，并纳入现有脚本 CI 命令 |
| 单次测量的产物归属 | 探针使用固定目录追加 JSONL，同目录复跑可能混入先前结果 | [复跑步骤](spec.md#复跑与保留)让两个探针和 Playwright 写入同一个新目录，各浏览器场景分开。历史文件留在原处 |

以下为当前扩展受控路由、1280×900 英文界面的原行验证按钮返回状态，已检查整个面板。修复不改变可视样式，原分支前后对照继续使用上文冻结基线。

![1782 条预览中原行验证按钮恢复后的完整面板](https://github.com/user-attachments/assets/4e90c20e-e663-4795-abc7-f28e56914961)

独立复审确认原行焦点、跨渲染范围 Tab、反向 Shift+Tab 和 Space 选择均保持预期。此轮未访问真实网关或凭据，未复跑 Firefox、Safari、移动或窄屏。原始运行日志和独立复审全文保留在本地。公开记录可通过[当前检查](https://github.com/qixing-jk/all-api-hub/pull/2300/checks)、[覆盖率](https://app.codecov.io/gh/qixing-jk/all-api-hub/pull/2300)和[评审与线程](https://github.com/qixing-jk/all-api-hub/pull/2300#discussion_r5117596851)查看，也可从仓库复跑对应测试。


