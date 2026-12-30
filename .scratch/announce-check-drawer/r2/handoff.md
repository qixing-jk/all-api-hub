# S1 修复交接

- 冻结源提交：e377ed68b6e0f2027a9ba7dca4fbc0dff46038d6
- 生产构建：pnpm build 通过。构建日志：[r3/build-final.log](../r3/build-final.log)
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
- 生产构建绑定的受控截图：[全部站点失败缓存标记](../r3/visual/current-all-sites-failed-cache.png)、[下拉同名站点](../r3/visual/current-dropdown-zzzcoding.png)、[选中失败单站横幅](../r3/visual/current-single-failed-banner.png)、[失败抽屉](../r3/visual/current-single-failed.png)、[暂不支持 Tab](../r3/visual/current-single-unsupported.png)、[正常 Tab](../r3/visual/current-drawer-healthy.png)、[窄屏深色](../r3/visual/after-narrow-dark.png)、[登录返回](../r3/visual/login.png)。截图捕获脚本和日志：[r3/capture.mjs](../r3/capture.mjs)、[r3/capture.log](../r3/capture.log)。login.png 已检查无洋红色伪影。
- 时序旧证据仍有效并单列：[probe-time/events.jsonl](probe-time/events.jsonl) 覆盖 alarm-first 与 manual-first；[probe-batch/events.jsonl](probe-batch/events.jsonl) 覆盖批量部分恢复、全部恢复和回读。它们来自旧工作版，不能当作本次生产构建绑定证据，需独审按冻结提交复核。

## 实站边界

沿日用 Edge Profile 2 只读打开 https://api.zzzcoding.org，真实入口返回 net::ERR_CONNECTION_CLOSED。隔离夹具保存的测试账号 token 为空，未产生上游请求，也没有可用真实测试账号，因此实站外发和登录返回复验仍是未验证缺口，受控合成账号截图不作实站成功声明。

## 浏览器清理

本轮隔离捕获工作区为 G:/Development_Data/WorkSpaces/orca/all-api-hub/announce-check-drawer，配置目录为 .scratch/announce-check-drawer/r3/visual/tmp-capture-profile，启动时间记录在 [capture.log](../r3/capture.log)，PID 338740，端口无独占监听，关闭后 processStillExists=false。日用 Edge Profile 2 未关闭、未重启，保持原所有者状态。PID 329600 未触碰。

未推送、未开 PR。代码和测试已提交到本地分支。
