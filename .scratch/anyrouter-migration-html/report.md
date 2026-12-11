# AnyRouter 迁移时如何判断令牌身份

## 为什么使用临时站点页

2026-12-05 在 `34b72aadcb` 调查旧 AnyRouter 账号迁移到 New API 时的失败。匿名请求首页、`/api/status`、`/api/user/self` 及若干候选路径均收到 HTTP 200、`text/html`、4321 字节的脚本页面。全新浏览器同源请求省略 Cookie 时也收到 HTML。这些结果无法证明后端路由已改变，改用状态接口也无法验证用户身份。

2026-12-07 在 `7a128f8aac` 调查期间，站点自报版本为 `v1.0.0-rc.52`。在已登录的站点页面上，对同一 `GET /api/user/self` 做了只读对照。

| 请求 | 当时的响应 |
| --- | --- |
| 浏览器 Cookie，无 Bearer | HTTP 401 JSON |
| 页面使用的 Bearer，省略 Cookie | HTTP 200 HTML，包含 `acw_sc` 脚本 |
| 页面使用的 Bearer，带浏览器 Cookie | HTTP 200 JSON，返回的用户 ID 与令牌主体一致 |

这组观测支持在页面上下文中校验令牌。它没有单独测出每个 Cookie 的作用，也没有验证扩展排除登录会话后的线上迁移。站点部署及防护规则可能随时变更。

## 保留的边界

- 使用 [New API 令牌验证](../../src/services/apiService/newApiFamily/accessTokens/validation.ts) 请求身份。仅授权的 AnyRouter 迁移使用临时页，重新验证时禁用缓存。保留待验证的 Bearer 和用户 ID，排除名为 `session` 的登录 Cookie，避免其他账号的浏览器会话影响结果。其他非 session Cookie 仍可能随请求发送。
- 当时的 HTML 不包含已知的 Aliyun meta 标记或 Cloudflare 挑战头。仅凭站点域名、脚本前缀或 HTTP 200 不能判断身份。响应分类交给共享传输层，迁移流程只消费验证结果。
- [迁移校验](../../src/services/accounts/editing/accountSiteMigration.ts) 在身份无法确认时要求用户明确同意，然后再次验证。明确拒绝或身份不符时仍然阻止保存。确认仅适用于同一编辑会话、相同的身份字段和未变化的存储凭据。

## 证据边界

[浏览器夹具](../../e2e/optionsAccountDetectionExistingTab.spec.ts) 在请求期间检查 Chromium 为临时页安装的 Cookie 覆盖规则及其清理。Playwright 路由拦截早于浏览器应用这些规则，不能用拦截头证明服务器最终收到的 Cookie。若部署再次变更，需在获授权的隔离浏览器中对照有效令牌与错误身份，检查响应类型和身份是否匹配。仅保留脱敏结论，避免记录凭据、账号标识和原始响应。
