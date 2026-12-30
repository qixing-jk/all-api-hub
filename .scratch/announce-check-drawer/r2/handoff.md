# S1 修复交接

- 冻结候选提交：cafaaa6b23ce00bc68368c84a15305dc383a937b（代码提交 e377ed68b6e0f2027a9ba7dca4fbc0dff46038d6，随后仅提交本交接材料）
- 生产构建：最终 HEAD 上重新运行 pnpm build 通过。构建日志：[r3/build-final-head.log](../r3/build-final-head.log)
- 构建摘要：.output/chrome-mv3/background.js SHA-256 91952292b7cddd1055949c7a9a6fd5e0de06c1411b08a2628dcb20956126a1d6，395 个文件
- 设计：保留方案 B，状态栏加侧边抽屉。

## R2 修复

- 同站多来源组值按来源键排序稳定，回读后旧选择会归并到完整来源组，单独重试和全部已读仍覆盖组内来源。
- 全部站点视图会给失败来源的缓存公告加“检查失败时的缓存”标记，避免把旧内容当作本次成功结果。
- 账户存储读取使用 getAllAccountsOrThrow。读取异常保留缓存状态，不把所有来源标为 unavailable。正常读取仍过滤 disabled 账号。

## 验证

- 公告 Vitest：pnpm exec vitest run tests/features/SiteAnnouncements tests/services/siteAnnouncements，21 文件、243 项通过。
- 编译：pnpm compile 通过。
- i18n：pnpm i18n:extract:ci 通过且无文件更新。
- E2E 原同输入：R2 为 9 通过、3 失败。修后同入口 pnpm exec playwright test e2e/siteAnnouncementsUserFlows.spec.ts --project=chromium --workers=1 --output=.scratch/announce-check-drawer/r3/e2e-results-final 为 12 通过。最终日志：[r3/e2e-final.log](../r3/e2e-final.log)。
- 生产构建绑定的受控截图：[全部站点失败缓存标记](../r3/visual/current-all-sites-failed-cache.png)、[下拉同名站点](../r3/visual/current-dropdown-zzzcoding.png)、[选中失败单站横幅](../r3/visual/current-single-failed-banner.png)、[选中不支持单站横幅](../r3/visual/current-single-unsupported-banner.png)、[失败抽屉](../r3/visual/current-single-failed.png)、[暂不支持 Tab](../r3/visual/current-single-unsupported.png)、[正常 Tab](../r3/visual/current-drawer-healthy.png)、[窄屏深色](../r3/visual/after-narrow-dark.png)、[账号登录配置面板入口](../r3/visual/login.png)。截图捕获脚本和日志：[r3/capture.mjs](../r3/capture.mjs)、[r3/capture-final-head-3.log](../r3/capture-final-head-3.log)。login.png 已检查无洋红色伪影，它展示打开登录配置面板，不证明实际登录或返回后复验。
- R2 时序和批量日志只作为旧工作版历史材料保留。最终 HEAD 的复验结果在下方，旧日志不替代最终构建证据。

## 最终 HEAD 受控复验

- 构建和浏览器证据均记录 revision `cafaaa6b23ce00bc68368c84a15305dc383a937b`。生产扩展全目录 manifest 摘要为 `fc628e89f0b780db3cb8f2a650dc0bd29d9d42a27a4375801e79d30981401a2d`，`background.js` SHA-256 为 `91952292b7cddd1055949c7a9a6fd5e0de06c1411b08a2628dcb20956126a1d6`。
- 公告入口原同输入 Playwright 全套在最终 HEAD 构建后重跑，12 项通过：[r3/e2e-final-head.log](../r3/e2e-final-head.log)。R2 的 3 条失败分别是非开发模式拒绝夹具消息后仍有共享 store、MV3 轮询结果未出现以及清理后仍有 1 条记录。该最终运行分别通过同一测试名，未复现三项失败。运行依然有 BrowserApi context warning，未影响断言。
- 双向时序在最终构建、同一入口、同一 `acc-err-3` 输入上复验：[r3/timing-final-head.log](../r3/timing-final-head.log)。Alarm-first 观测到 `alarm → request → checkNow`，人工触发与 alarm 竞争，需等首个请求释放后用户再触发，最终两次请求均成功；Manual-first 为 `checkNow → request → alarm → response`，只发生一次手动触发与请求。两种都重开后仍读到 12 个失败来源，目标来源 `acc-err-3` 持久化为 success。此为受控合成账号时序，没有遇到实站时序。
- 最终构建同入口批量与单项取证：[r3/batch-final-head.log](../r3/batch-final-head.log)、[r3/probe-batch-final-head/events.jsonl](../r3/probe-batch-final-head/events.jsonl)。批量首次覆盖 13 个失败来源，在对 `api.zzzcoding.org` 注入受控 522 后 12 项成功、1 项保留失败，重试该剩余来源后 13 项均成功；重开回读状态保持。重置相同夹具后，对 `api.zzzcoding.org` 单独逐项重试只发出 `acc-err-3` 请求并成功，重开后状态保持。日志包含来源键、请求顺序、写入与重新读取结果，截图是对应批量部分恢复、全部恢复和逐项恢复状态。
- 最终构建时序结构化日志：[r3-final-head/events.jsonl](r3-final-head/events.jsonl)。生产 build、E2E、时序及批量探针均记录同一 revision 和产物摘要。视觉截图在该 build 之后由相同生产输出捕获。实站没有可用账号，真实登录和返回后的重试复验仍未执行，见实站限制。

## 实站边界

沿日用 Edge Profile 2 只读打开 https://api.zzzcoding.org，真实入口返回 net::ERR_CONNECTION_CLOSED。隔离夹具保存的测试账号 token 为空，未产生上游请求，也没有可用真实测试账号，因此实站外发和登录返回复验仍是未验证缺口，受控合成账号截图不作实站成功声明。

## 浏览器清理

本轮隔离捕获工作区为 G:/Development_Data/WorkSpaces/orca/all-api-hub/announce-check-drawer，配置目录为 .scratch/announce-check-drawer/r3/visual/tmp-capture-profile。最终截图捕获于 2026-12-30T17:31:40.618Z，PID 308852，不使用独占 CDP 端口（日志为 `cdpPort:null`），关闭后 `processStillExists=false`；两次失败重试的实例 PID 337652、364932 也在脚本 `finally` 中正常关闭且已退出。最终 HEAD 时序与批量隔离实例分别为 PID 275260 / 289864，端口 59139 / 59205，配置目录见各自日志，均通过正常关闭确认 PID 已退出且端口不再监听。日用 Edge Profile 2 未关闭、未重启，保持原所有者状态。PID 329600 未触碰。

实站限制仍在：只读日用 Edge Profile 2 访问 `https://api.zzzcoding.org` 得到 `net::ERR_CONNECTION_CLOSED`，测试夹具 token 为空，未发生上游外发；无可用实站账号。因此实站公告外发和真实登录返回后复验未验证，受控结果不能替代。登录返回截图只证明受控账号 UI 状态。

最终构建日志、E2E 日志、结构化事件日志、截图与探针源保留在本 worktree 的未跟踪 `.scratch/announce-check-drawer/r3/`，供独立复审使用；它们没有加入提交，也未清理。任务代码和本交接材料已提交本地分支，未推送、未开 PR。
