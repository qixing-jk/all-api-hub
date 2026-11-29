# Fork 独有内容 —— 按「潜在意义」排序（2026-10-07）

不是按改动量排序。判据混合三项：**上游缺口是否真实**（已用新增文件 + 当前源码核实）、
**是否命中未关闭 issue 的需求**、**这个想法能否泛化到其它站点/模块**。

---

## 第一梯队：想法本身有价值，且上游确实还没做

### 1. 「每个管理站点打开它自带的后台」——**经实测：上游已经做完了，我之前判断错了**

**2026-10-07 实测修正**：原以为上游缺通用后台入口。实际启动扩展验证后，
「渠道管理」页标题栏**已有**一个 `aria-label="打开网关渠道管理"` 的图标按钮
（`useManagedSiteChannelPageExperience.tsx:145`，用 `buildManagedSiteChannelConsoleUrl`）。
以 CliProxyAPI 为例，点击后实际打开的 URL 是
`https://<deploymentRoot>/management.html` —— 正是站点自带后台。

关键是 CliProxyAPI 的 `consoleRoutes.channels` 本身就声明为 `/management.html`
（`definitions.ts:985`），所以「渠道页」与「后台」在它是同一个 URL。

baseUrl 带 `/v0/management` 时也不会坏：`configRegistration.ts` 的
`normalize: normalizeCliProxyApiDeploymentUrl` 会剥掉 `/v0/management` 与
`/management.html`，保留反向代理前缀，得到部署根。已用单测验证：

```
https://x.example.invalid/v0/management          -> https://x.example.invalid/management.html
https://x.example.invalid/proxy/v0/management    -> https://x.example.invalid/proxy/management.html
```

（过程中一度观察到打开成了根路径 `/management.html`，那是我种数据用了纯 origin，
被归一化成 origin 后按定义拼路径的结果，**不是 bug**。）

**MidnightCrowing 那套**（`MENU_ITEM_IDS.CLI_PROXY` 独立菜单页 + 内嵌 `CliProxySettings`）
**对上游没有增量价值** —— 功能重叠，只是换了个位置。**此条撤回。**


### 2. `channel-filter-model`（PR #607）被拒的「理由」比它的实现在更有价值

**发现**：你拒它的核心理由是「应复用既有渠道 key 查询引导用户取 key，而非 fallback
二次查询存映射」。但分支里 `probeFilterExecutor.ts` 真正在做的是
**用已配置的 key 对单个模型跑一次探活，据此决定该模型是否保留**——
这是模型级 + 探测级的过滤。

**对照需求**：issue #1230（open）明确要「持久排除整个渠道」：已知不支持 `fetch_models`
的渠道每次仍被请求、每次失败。上游 `channelModelFilterEvaluator.ts` 的 include/exclude
全是**模型级**规则，且**必须先成功拿到上游模型列表才生效**——治不了「根本没列表」的渠道。
issue #1014（26 条评论，热度最高）是同一根源：逐渠道请求易卡死，你要用户先调超时。

**灵感点**：这两个 issue 指向一个上游真没有的概念——**渠道级的「不参与同步」标记**，
与模型级过滤正交。它不需要 #607 那套 fallback 取 key 的争议设计，只要一个持久排除集。

### 3. 站点级「同源自定义签到地址」覆盖（Gowther `codex/fix-hlool-turnstile-checkin`）

**发现**：新增 `resolveAccountSiteNativeCheckInUrl()`：当 `account.checkIn.customCheckIn.url`
与 `baseUrl` 同源时，让 new-api 的原生签到路径改用它，否则回退既有路由。

**灵感点**：上游 `customCheckIn` 目前只被当作「外部签到站点」（popup/账号操作里
当外链用，`ActionButtons.tsx:66`），**从没进入原生签到的 URL 解析**。
而 issue #1099（hlool 无法自动签到，open）正是这类：站点自带非标准签到路径。
把一个已有的用户填字段接进原生流程，比新增站点类型轻得多。

**注意**：它同时修了 `siteRouteResolver` + `providers/newApi.ts`，
说明这是「路由解析」层的缺口，不是某个站的问题。

---

## 第二梯队：上游没有，但价值取决于产品判断

### 4. 模型筛选/比价页（kim2020112 `feature/model-hub`）

49 文件 / 8 语言，做的是「所有已启用中转站的模型+分组+价格汇成一张表」：
按目标模型查供应分组、比价、余额、组级测速质量（首字/输出速度）、收藏、别名、批量标签、
导出 CC Switch。

**上游确实没有**：`src/entrypoints/options/pages/` 下只有 `ModelList/`（列模型），
没有跨站点比价/供应视图。

**需求**：issue #702（open，6 评论）只说「想显示常用模型、复制模型名」——
比 model-hub 小得多。model-hub 的组级测速质量维度反而与 `ManagedSiteModelSync`
的既有测速数据能接上。

**判断**：想法成立但产品面大，作者从没提过 PR。适合作长期方向，不适合回流。

### 5. 汇总 KPI 组件（MidnightCrowing）

新增 `BalanceHistoryOverviewKpis`、`UsageAnalyticsSummaryKpis`、
`UsageAnalyticsTotalsTable`、`BookmarkSummaryMetrics`。
上游对应目录下只有 `UsageAnalyticsFiltersCard.tsx` / `BalanceHistoryAccountSummaryTable.tsx`
——**没有任何汇总 KPI 组件**。这是小而清晰的信息架构缺口。

### 6. 扩展图标徽标（tkpdx01 `feature/extension-icon-badge`，PR #249）

`badgeService.ts` + `BadgeSettings.tsx`：图标上显示余额或消耗（含货币换算），
接入启动与刷新。上游只有 dev 用的 `devActionBranding.ts`。
属被否的产品方向，但「不打开 popup 就能看到余额」这个诉求本身成立。

### 7. 图片无损压缩（luozhaofeng111 `imgbot`）

38 张图，`cli-proxy-api-logo.png` 1.22MB→810KB、`wechat_group.png` 412KB→390KB、
`icon.png` 173KB→149KB。压缩后字节数与上游当前值一致 → 上游没做。
纯收益但影响面窄，注意扩展包体积。

---

## 第三梯队：缺口真实但就是个小补丁

- **constansino `fix/openai-compat-userid-header`**（#613 被关无理由）：
  `OpenAIAuthParams` 无 `userId` → `openaiCompatible` 构造 auth 只传 accessToken
  → managed-site 导入链路不带 userId（尽管 `buildManagedSiteChannelDraftSource` 手里就有 account）。
  修 issue #612：兼容站点 `/v1/models` 要 `new-api-user` 头，否则 401。
  **缺口可核实、改动 11 行**，但要先找真会 401 的站点复现。
- **Dingxingdi-coder `fix/key-management-batch-import-result-filter`**：
  批量导出预览列表加 success/failed/skipped 筛选，上游该组件无任何 filter。

---

## 已被明确否决的方向（写在这里是为了别重复踩）

- **#1229 abkkkbb `feat/sub2api-checkin`**：拒绝理由最完整——上游 Sub2API 无此能力；
  `/api/v1/redeem/checkin` 有 `Wei-Shaw/sub2api#510` 参考（该 PR 未合并）；
  **`/api/v1/check-in` 无任何可验证来源**；合并不同 fork 契约的路由/字段启发式难以维护。
  且上游 `sub2apiPro` 已实现 redeem 那条。
  给出的替代设计（账号级 check-in method：自动发现→按账号持久化→歧义手选→
  每个 fork 协议做成具名严格解析 adapter）**才是值得参考的部分**。
- **#607 zhou-jian-qq**：见第 2 条——实现被否，但它暴露的渠道级排除需求仍 open。
- **#403 godnight10061 白名单**：用户想加的是「CDK 站点作为账号站点」而非「外部签到站点」。
- **#1567/#1569 ump45nose**：无真实报文 / 路径不可达。**#1565** 的 CSS 校验判据
  （`.flex{`/`.hidden{` 字面量匹配）易误报；**#1563** windhub 缺「既有 New API 路径不工作」的证据。

---

## 一句话排序

要让上游受益最大，看 **第 2 条（渠道级排除，命中 26 评论的 #1014 + open 的 #1230）**；
要小而稳，看 **第 3 条（customCheckIn 接进原生签到，命中 #1099）** 和
**第一梯队第 1 条（consoleRoutes 泛化成通用后台入口）**。
constansino 那条是可核实的补丁，但要先复现。
