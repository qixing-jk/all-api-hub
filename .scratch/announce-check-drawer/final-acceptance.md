# 站点公告检查 · S3 本地整项验收

## 结论

**本地受控工作流验收通过，集成后的代码仍需独立复审。** 主人最初提出，页面的公告检查提示不够清楚，处理操作性低，需要重新设计。仍按已选择的方案 B（检查状态栏与侧边结果抽屉）交付。冻结代码 `e377ed68b6` 的 R3 代码和受控 UI 增量均通过各自复审。此次将 `origin/main` `37a0c86056` 合入，合并提交是 `c3c0c5c5b22585c6d0f320b07c6044d443e058ab`。之后的本地收尾提交只更新三份提案/验收 Markdown。冲突整合保留单项及批量失败源重试，并保留 #2266 的单公告已读局部更新。

整项结果覆盖本地真实入口、受控合成数据、持久化回读及视觉检查。站点 `api.zzzcoding.org` 的实站访问仍未测通，独立隔离夹具令牌为空且没有可用实站账号，因此不能据此声称真实公告拉取、实站登录后返回重试或实站请求时序已验证。依照本轮明确的实站口径，这是未测边界，不单独阻塞本地工作流验收。

## 原始目标与冻结版本

原始反馈是公告异常虽有统计，却需要逐站查找，且不易处理，用户预期需要重新设计。设计源与 R1 复审确认方案 B 保留“按原因说明及可恢复项重试”，不因简述差异改选。早期冻结实现 `6f682aad4e` 被 R1 复审列出单项/批量重试反馈、来源指向、缓存上下文、筛选与视觉覆盖等不足，不能算原需求整项完成。R3 修复后，代码复审确认三项 R2 修复完成，受控视觉复审通过。原目标现由可区分的失败及不支持状态、失败原因、来源域名、结果筛选和重试、重新登录/原站入口以及历史缓存标记支撑。

在最终合并后继续保留“站点名相同也以来源区分”的方案 B 选择。#2266 增加单条公告已读体验，点击成功后原位隐藏未读状态，不重载列表。它与失败缓存提示共存，不改变失败状态和重试范围。

## S3 基线与冲突处理

- 工作区：`G:/Development_Data/WorkSpaces/orca/all-api-hub/announce-check-drawer`
- 分支：`qixing-jk/announce-check-drawer`
- 合并前 HEAD：`390c91cfd43e2671e69000d66363a98509a154e8`
- 合并基点：`5b5b87f34b5fa4f90703acd5a42eff74442d952e`
- 合并源：`origin/main` `37a0c86056c3ae633559737aac38edf2a3801f6d`
- 合并提交和新 HEAD：`c3c0c5c5b22585c6d0f320b07c6044d443e058ab`

冲突仅在 `src/features/SiteAnnouncements/useSiteAnnouncementsWorkspace.ts`。保留方案 B 的按目标来源检查状态、失败反馈和请求范围，并合入 #2266 的 `useSingleFlightActions`、成功后单条记录就地标已读、与并发旧列表回读重叠时重放确认结果。测试发现同站来源的调用顺序现在按来源键稳定排序，更新测试断言次序，同时保留“所有来源均调用”、部分失败和回读检查。自动合并的 `SiteAnnouncements.tsx`、`SiteAnnouncementCard.tsx`、`SiteAnnouncementsList.tsx` 和页面测试均保留两侧行为。其他 #2267、#2270、#2271 内容来自主线，未改写。

集成后的 hook 组合和同站已读范围仍需针对 `c3c0c5c5b2` 做一次独立代码复审。#2266 的局部已读语义本身已有对应主线变更与本地自动化测试，但这不替代对合并后组合的复审。此前 R3 视觉复审仅覆盖 `e377ed68b6` 及其证据提交，不能当作新合并头的独立整分支复审。

## 行为验收

| 场景 | 用户结果 | 本轮结果和证据 |
| --- | --- | --- |
| 全部站点检查状态及失败缓存 | 可区分正常、失败及不支持来源。失败缓存带历史标记 | 新 HEAD 上 Chromium 捕获已重新生成，见 [`visual/current-all-sites.png`](artifacts/s3/visual/current-all-sites.png) 与 [`visual/current-all-sites-failed-cache.png`](artifacts/s3/visual/current-all-sites-failed-cache.png) |
| 同名来源选择、失败抽屉和单站上下文 | 域名可区分同名来源。按状态查找，能打开原因和来源动作 | [`visual/current-dropdown-zzzcoding.png`](artifacts/s3/visual/current-dropdown-zzzcoding.png)、[`visual/current-single-failed-banner.png`](artifacts/s3/visual/current-single-failed-banner.png)、[`visual/current-single-failed.png`](artifacts/s3/visual/current-single-failed.png) |
| 不支持来源、健康结果及窄屏深色 | 不支持 Tab 有原站出口，单站说明准确，窄屏无横向溢出 | [`visual/current-single-unsupported.png`](artifacts/s3/visual/current-single-unsupported.png)、[`visual/current-single-unsupported-banner.png`](artifacts/s3/visual/current-single-unsupported-banner.png)、[`visual/current-drawer-healthy.png`](artifacts/s3/visual/current-drawer-healthy.png)、[`visual/after-narrow-dark.png`](artifacts/s3/visual/after-narrow-dark.png) |
| 批量和单项失败恢复 | 受控批量首次 12/13 成功，重试余下失败项后 13/13 成功。重置夹具后单项只请求目标来源 | [`batch.log`](artifacts/s3/batch.log)、[`batch/events.jsonl`](artifacts/s3/batch/events.jsonl)，均记录新 HEAD 和扩展构建摘要。关闭后 PID `294420` 退出且端口 `56206` 未监听 |
| alarm/manual 两种重叠次序 | Alarm 先行时竞争检查反馈忙，释放后用户可重试。手动先行时 alarm 不发第二次请求 | [`time.log`](artifacts/s3/time.log)、[`timing/events.jsonl`](artifacts/s3/timing/events.jsonl)。隔离实例 PID `307948` 退出且端口 `55897` 未监听 |
| #2266 单条标已读 | 点击只发送目标记录的 `siteAnnouncements:markRead`，当前卡片 DOM 保留，单条未读数减少，重开后已读仍在且失败缓存标记仍显示 | [`capture.log`](artifacts/s3/capture.log) 和 [`visual/after-read.png`](artifacts/s3/visual/after-read.png)。观察到调用记录 `account:sub2api:acc-err-4:https://api.fengwind.com:rec-0`。读取状态由扩展持久化 storage 重开回读确认 |
| 真实上游公告与真实登录返回 | 需要实站连通及可用账号 | **未测**。日用 Edge 只读访问记录为 `net::ERR_CONNECTION_CLOSED`，隔离夹具 token 为空。无可用实站账号。没有声称实站请求成功 |

捕获脚本基于现有 R3 视觉场景，在新 HEAD 的生产扩展及独立 Chromium profile 下重跑，另增加 #2266 单条已读运行时消息、局部 DOM 和 storage 回读断言。该 profile 使用 `.browser-data/s3-visual-1798655609809`，Chromium 版本 `156.0.8078.4`，不启 CDP 端口。实例 PID `284212` 已正常退出，profile 目录保留在 `.browser-data/`，进程核查没有仍在使用它的实例。截图和日志保留在本地 `.scratch/announce-check-drawer/artifacts/s3/`。此为受控合成数据的本地扩展 UI 测试，不是实站验收。

## 自动验证与产物身份

- `pnpm exec vitest run tests/features/SiteAnnouncements tests/services/siteAnnouncements tests/entrypoints/options/SiteAnnouncementsPage.test.tsx`：22 文件、291 项通过。结果见 [`vitest.log`](artifacts/s3/vitest.log)。
- `pnpm compile`：通过，见 [`compile.log`](artifacts/s3/compile.log)。
- `pnpm i18n:extract:ci`：通过，无文件更新，见 [`i18n.log`](artifacts/s3/i18n.log)。
- `pnpm build`：通过，见 [`build.log`](artifacts/s3/build.log)。
- `pnpm exec playwright test e2e/siteAnnouncementsUserFlows.spec.ts --project=chromium --workers=1 --output=.scratch/announce-check-drawer/artifacts/s3/e2e-results`：12/12 通过，见 [`e2e.log`](artifacts/s3/e2e.log)。输出含既有 BrowserApi context warning，未影响断言。
- 应用及测试验证提交为合并 HEAD `c3c0c5c5b22585c6d0f320b07c6044d443e058ab`。之后的 `64142429e2` 只更改三份本地 Markdown，不改应用、测试或构建输入。受控批量、时序和重开捕获使用的扩展目录摘要 `147d29f5cba3c9c2a469f4551746364abf38462a0d48dfcf8eb55aebfa280613`，`background.js` SHA-256 `AA50B4A206B98378499A439B00C2CAF7C1F0EEEBC8ECAE44C28C5D63F2F701DA`。命令结果、运行头和构建记录见 [`revision.log`](artifacts/s3/revision.log)、[`batch.log`](artifacts/s3/batch.log)、[`time.log`](artifacts/s3/time.log) 与 [`capture1.log`](artifacts/s3/capture1.log)。捕获脚本为 [`capture.mjs`](artifacts/s3/capture.mjs)。

## 旧证据与本地资料

之前 R3 的测试清单、双向时序设计、批量重试解释、R1 原话与设计源核验继续用于说明为什么保留方案 B。S3 已在最新合并头重跑功能测试、E2E、构建、扩展 UI 受控行为及截图，因此旧 `r3/` 产物不是新 HEAD 验证证据。之前视觉复审未独立查看这次合并结果，不再将其标为新 HEAD 复审通过。

分支涉及的 UI 新文字均在应用 locale JSON 中，并已由 `i18n:extract:ci` 校验。与主线集成没有修改 `docs/docs/` 中文页面，本分支没有需要补的 docs/docs 英文或日文页面。完整新 HEAD 取证、原方案设计、R1–R3 复审原件与脚本均保留在工作树 `.scratch/announce-check-drawer/`，未删除。无推送、未开 PR、未执行远程合并。
