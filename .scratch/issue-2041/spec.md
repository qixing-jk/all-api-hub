# Issue 2041 · 天才程序员账号识别与签到恢复

2026-12-12 的调查基于主线提交 `57f12ed737`。反馈来自已发布的 4.13.0，既有签到方法由 #1446 引入。[Issue 2041](https://github.com/qixing-jk/all-api-hub/issues/2041) · [原始签到调查](../genius-programmer-checkin/research.md)

## 部署证据

| 公开访问路径 | 当前观测 |
| --- | --- |
| `/login` | 隔离 Chrome 跳转到 `/login/` 后渲染「服务区域限制提示」。初始状态下，原生密码字段和确认按钮均禁用。 |
| `/api/v1/settings/public` | HTTP 200 JSON，版本 `0.2.28`，`checkin_enabled: true`，`login_agreement_enabled: false`。当前显示的地区声明独立于普通登录协议设置。 |
| `/api/v1/auth/me` 和 `/api/v1/user/checkin/status` | 匿名请求均返回 HTTP 401 JSON，响应代码为 `UNAUTHORIZED`。 |
| `/checkin/api/status` | HTTP 200 HTML，加载同一前端入口。该响应无法作为签到状态。 |

浏览器包从 `auth_token` 读取 Bearer，通过同源 `/api/v1/auth/me` 验证身份，并要求登录用户的 `id` 为字符串。其 API 客户端及签到卡片继续使用 `GET /api/v1/user/checkin/status`、`POST /api/v1/user/checkin`、`today_checked_in` 和 `new_reward`。公开设置还把 `https://api.codexcli.club/v1` 和 `https://hk.codexcli.club/v1` 列为推理地址，账号凭据仍使用已有的 Console 来源。[API 客户端](https://codexcli.club/assets/index-CTJ-Kmwp.js) · [登录页](https://codexcli.club/assets/LoginView-C7sGj8V-.js) · [签到卡片](https://codexcli.club/assets/DashboardView-C6bc55Lo.js)

官方 Sub2API 的用户 DTO 使用 `int64` ID，官方登录页也支持可配置的登录协议。本站另外展示地区声明，采用独立控件和确认流程。UUID 是身份格式兼容，适用于通过同一身份验证的 Sub2API 部署。天才程序员的地区声明只在该站点的原生登录页处理。

## 修复与验证

| 路径 | 修复或当前状态 | 验证 |
| --- | --- | --- |
| 从网页识别账号 | Sub2API 识别与登录验证接受 UUID，同时保留既有整数解析。网页缓存与 `auth/me` 仍须属于同一身份。 | [内容脚本测试](../../tests/services/accountSiteOnboarding/contentSession/sub2api.test.ts) 覆盖匹配及不匹配 UUID。 |
| 已配置密码或 OAuth 登录 | 保留后台密码登录与原有协议自动勾选。天才程序员登录页出现地区声明时自动勾选并确认，再继续登录。 | [密码 UI 测试](../../tests/services/apiService/passwordUi.test.ts) · [OAuth 测试](../../tests/services/apiService/sub2api/oauth.test.ts) · [保存的 UUID 登录测试](../../tests/services/apiAdapters/sub2api/auth/accountLogin.test.ts) |
| 签到状态认证恢复 | 重用已有刷新、身份核验与保存流程。刷新凭据仅能回写到匹配的 UUID 账号。旧数字 ID 到 UUID 的关联需要服务端证据。 | [签到协议测试](../../tests/services/apiService/sub2api/checkin/geniusProgrammerCheckIn.test.ts) 覆盖 401 后成功恢复、不同 UUID 与旧数字 ID 的拒绝，以及单次提交。 |
| 已保存账号刷新 | 普通刷新同样核对服务端身份。ID 不匹配时保留原账号、凭据和登录配置，提示重新导入。 | [刷新测试](../../tests/services/apiService/sub2api/index.test.ts) 覆盖匹配 UUID、不同 UUID 和旧数字 ID。 |

## 适用范围与证据边界

地区声明只在天才程序员控制台的 `/login` 或 `/login/` 页面处理。扩展点击原生复选框和确认按钮，由站点保存结果。后台密码登录和从仪表盘发起的 OAuth 不依赖本地声明版本。其他域名即使展示相似弹窗也不会触发这组点击。见[原生声明处理](../../src/services/apiService/sub2api/auth/loginConsent.ts)和 [OAuth 浏览器测试](../../e2e/sub2ApiOAuthProtocol.spec.ts)。

2026-12-12 的现场验收复用了已有登录会话。隔离 Chromium 从网页识别出与 `auth/me` 一致的 UUID，保存为 `sub2api` 和 `access_token`，自动选中 `genius-programmer:daily-checkin`。扩展发出一次 `POST /api/v1/user/checkin`，状态从未签到变为已签到。该次验收没有执行密码或 OAuth 登录，也没有轮换刷新凭据。这些恢复流程由模拟用例覆盖。

尚未观测到服务端提供旧数字 ID 与 UUID 的对应关系。遇到这类身份变化时，需要从当前已登录网页重新识别账号。
