# 随想每日签到的协议依据

2026-12-24 对照 [#1662](https://github.com/qixing-jk/all-api-hub/issues/1662) 和 [#2080](https://github.com/qixing-jk/all-api-hub/issues/2080)，检查随想部署的前端版本 `index-D9-ycZbo.js`、`DashboardView-DQjDScY_.js` 和 `TurnstileWidget-D1yPz_q_.js`。以下区分部署观察和模拟验证。

- `sui-xiang.com`、`www.sui-xiang.net` 和 `www.sui-xiang.vip` 的 HTTPS 首页引用同版主包，均配置腾讯验证。只在第一处检查面板。相同的前端版本不能证明账号互通，每个来源独立验证登录身份。
- 匿名请求 `GET /api/v1/user/check-in/status` 返回 401。前端读取 `today_signed`、`eligible` 和 `today_reward`，缺省资格为真，已签时仍显示横幅，按上海时间换日。不要用 Loxo 的探测结果判断随想是否支持签到，随想把不带 `/status` 的路径用于领取。
- 在官网前端拦截业务请求并模拟会话，确认面板的签到按钮会弹出验证卡。前端代码显示验证通过后网页自行提交，字段虽名为 `turnstile_token`，实际组件取决于部署配置。扩展再次提交可能重复领取。关闭验证卡也不能证明已经签到。
- 主包 `index-D9-ycZbo.js` 在获取状态时将 `today_reward` 写入 `todayReward`，领取成功时用 `reward_usd` 更新同一个值，同时用 `balance_after` 更新余额。`DashboardView-DQjDScY_.js` 在已签到分支以 `+$` 显示该值，未签到分支也使用它预告奖励。因此扩展仅采用同日已签到回读中的非负有限金额，按官网显示的美元奖励记录。模拟站用预告 0.50、回读 0.38 检验取值，尚未用真实到账核对后端返回值。

## 实站复核条件

需获授权的当日可签账号。在同一来源登录，确认扩展选中的身份，启用等待验证并由本人完成一次腾讯验证。对照官网记录、余额变化、状态字段和扩展奖励，确认同日再次执行没有提交。下一自然日再观察定时发起。另两个入口的登录态和接口需要分别验证。补签和全勤奖属于不同操作。
