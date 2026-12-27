# NBAPI 每日签到与领取确认

[反馈 #2188](https://github.com/qixing-jk/all-api-hub/issues/2188) · 2026-12-27 · 初始基线 1da6320409

<!-- [本地验收记录与截图](artifacts/s1/acceptance.md) 随本地证据保留。 -->

## 发现与选择

原报使用 4.15.0 Chromium，已保存的 Sub2API 访问令牌账号近期刷新正常，允许自动执行，全局开关未知。自动选择的 23 个候选均未匹配，没有执行历史。部分反馈扫描中 `/checkin/api/status` 返回 200，缺少响应结构，不能据此匹配小白Code。

[签到页](https://nbapi.moyuhut.top/checkin)、[路由和客户端](https://nbapi.moyuhut.top/assets/index-Cgd3kWCy.js) 与 [用户模块](https://nbapi.moyuhut.top/assets/user-V140Lqq8.js) 指向同一 HTTPS 来源。仅为该来源登记 `nbapi:daily-checkin`。旧账号可重新检测并保存，保留手动选择、自动执行意愿和自定义路径。默认网页入口为 `/checkin`。不新增账号类型、权限或迁移。

发现只使用已有授权。状态请求为 `GET /api/v1/user/daily-checkin`，带浏览器时区和用户界面请求标识。要求成功信封或无 code 的对象，且 `checked_in` 为布尔值。与 AI-ROUTER、无限可能共享路径，各自解析响应。缺授权、异常响应和明确未签含义不同，只有执行前确认已启用且未签才进入领取流程。

## 一次领取与同日核对

[原生页面](https://nbapi.moyuhut.top/assets/DailyCheckinView-zgbbDudQ.js) 使用无请求体的 `POST /api/v1/user/daily-checkin/claim`。扩展沿用 Sub2API 授权恢复及重新准入策略。发现和刷新只读。执行时今日已签直接跳过，提交后回读状态。站点按上海零点换日。

- 回执中 `claimed=true` 且未指示已领取，回读已签后记为新领取。仅从回执的非负十进制 `reward` 记录 USD 钱包奖励。缺失或无效时金额未知。余额、随机区间和状态接口的奖励值都不能推算本次收益。
- 若回执指示重复，确认后记为已有记录，不计新增奖励。首次回读失败时，本次执行在内存保留已解析回执。只有符合账号、时效和站点日的对账确认已签后，才恢复相应结果。核对不会再次提交领取，次日已签不能据此补记前一日奖励。
- 自动领取取代早期仅提示官网操作的设计。当前 NBAPI 不生成官网自签提示。共享结果界面仍处理带此原因的记录，方式变更后阻止旧入口打开新站点或将新方式的状态写回旧结果。

## 实站观察和验证边界

2026-12-27 隔离 Chromium 中，官网按钮成功领取一次，回执 `claimed=true`、`reward=13`，页面余额从 10 美元变为 23 美元。状态回读已签，返回当天日期和次日上海零点。自动领取版本在该日实站验证了识别、保存、重开、重新识别恢复、刷新和已签跳过，扩展没有再提交。

[扩展场景](../../e2e/nbapiCheckin.spec.ts) 使用合成账号和拦截响应验证领取与再次运行。[执行测试](../../tests/services/autoCheckin/providers/nbapi.test.ts) 对比新领取、重复、回读异常与跨日。真实扩展首次领取、重复回执、故障恢复、定时和跨日尚未实测。

[站点协议](https://nbapi.moyuhut.top/) 禁止利用自动化手段恶意获取公益额度，[中文规则](https://nbapi.moyuhut.top/assets/index-72bp_2o6.js) 限每人每日一次。一次官网成功不能证明所有账号均有资格，也不能证明站方明确许可扩展自动领取。后续实站核验应遵守站规，在获授权的自然未签日观察首次执行和同日跳过。
