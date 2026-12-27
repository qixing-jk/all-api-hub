# Infistar 奖励中心签到状态与自动领取

[反馈 #1811](https://github.com/qixing-jk/all-api-hub/issues/1811) 来自 4.7.0 Chromium。用户手选 New API 通用签到，运行记录为 `method_disabled`。2026-12-26 对 4.7.0 源码与主线 `1da6320409` 的合成回放表明，通用开关关闭时两版都会跳过。原帖当日的资格、全局开关与触发方式仍未知。Infistar 专属方法在此之前尚未发布。

## 依据和选择

- 仅在 `https://infistar.cc` 的 New API 账号登记 `infistar:daily-checkin`，沿用该账号的认证和发现流程。未验证其他域名等价。通用签到的月统计与奖励中心返回结构不同，仅覆盖 API 路径无法识别资格。
- 按[奖励中心](https://infistar.cc/console/rewards#rw-checkin)规则，官网有效付费才符合条件，兑换码与活动赠送不计。这不能解释原报告账号的历史资格。
- 2026-12-27 在真实站点核对：前端模块 `https://infistar.cc/assets/js/async/73634.c0f417da85.js`（SHA-256 `294feba18ee0b33930366e22684bdb6370caf64dcee7f0dc3d9c8ff244f20090`）通过 `GET /api/user/rewards` 读取状态，并直接调用 `POST /api/user/rewards/checkin`（JSON `null`，`Authorization: Bearer <dashboard access token>`，不带 `X-Security-Proof`、验证码或页面状态依赖）领取；响应信封 `{success, message, data}`，成功读取 `data.amount`/`streak`/`streak_bonus` 后重载状态，`!success` 显示站点 `message`。前端 CTA 仅在 `eligible && !checked_today && !reward_blocked && !budget_used_up` 时调用领取。
- 隔离环境以真实账号（`eligible=false`）的已保存 Access Token 探测：`POST /api/user/rewards/checkin` 返回 HTTP 200 `{success:false, message:"充值过任意金额后即可每天签到"}`，无 401/403/step-up，状态未变；Cookie-only 与 `sk-` 令牌访问 `/api/user/*` 为 401。真实合资格账号的成功领取与到账尚未验证（未充值）。
- 扩展在“可领”状态自动调用该领取接口并按响应确认；已签、未满足付费、账号受限与奖池耗尽仍保留只读状态分类与禁用原因，不调用领取。
- 官网前端把连签奖励标为“再得”。`data.amount` 和 `data.streak_bonus` 分别保留为两笔 CNY 奖励，仅采用各自明确返回的有限正数，不从连签天数推算金额或合计。手动、每日和重试的[历史回读测试](../../tests/services/autoCheckin/execution/infistarBatch.test.ts)均以 0.1 和 0.15 两笔区分。
- 领取拒绝与 API 异常均只识别明确的已签到消息。[反例](../../tests/services/autoCheckin/providers/infistar.test.ts)覆盖令牌过期、月度奖池耗尽等同样含 already 的消息。真实重复领取文案仍待核验，未知文案可能按失败处理。

## 行为与验收

| 场景 | 预期 |
| --- | --- |
| 检测、选择、保存 | 沿用账号编辑器。手选通用方法的账号须重新检测并显式选择 Infistar，或改用自动选择。保存后保留选择及开关。切换方法时不再显示上一方式的奖励指引。 |
| 状态分类 | `eligible=false` → 需首次有效付费（不可领取）；`checked_today` → 已签；`reward_blocked` → 受限；`budget_used_up` → 当月耗尽；其余（可领）→ 可用（enabled）并归入未签到。可领状态不携带限制文案。 |
| 领取与回读 | 运行（手动、每日、重试）先读回权威状态；可领时仅 POST `/api/user/rewards/checkin` 一次，`success=true` 以响应确认并独立保留 `data.amount` 与 `data.streak_bonus`（CNY）奖励；仅明确的已签到消息归为已签；其他拒绝保留站点文案，按已有失败原因分类；状态不可读或非可领时不发 POST。 |
| 列表和导航 | 可领归入未签到。已签沿用站内及外部签到组合规则。其余三种已知限制归入暂不可领取，仅有对应结果或已选时展示该筛选项。签到图标默认打开 `/console/rewards#rw-checkin`，自定义签到页优先。 |
| 过期与恢复 | 北京零点、窗口恢复焦点或恢复可见时更新列表、筛选计数、打开的编辑器和准备状态。过期提示刷新。重检同一毫秒或更晚失败时仍保留匹配与旧观测供诊断，只有更晚的成功读取才能恢复资格。 |
| 准备状态与历史 | 可领且开关与总开关开启时显示为可用；受限状态给出对应原因。当前资格不可读时不借用历史消息，保留上次结果和时间。 |
| 再次运行 | 手动、每日和已入队重试使用有效资格；受限/过期/未知状态在运行前读回确认，不重复领取。 |

[Chromium 场景](../../e2e/infistarRewards.spec.ts) 使用隔离配置、合成账号与响应。在已安装项目依赖和 Chromium 后运行 `pnpm build:e2e` 后 `pnpm e2e e2e/infistarRewards.spec.ts --project=chromium --retries=0`。浏览器合成响应覆盖领取成功、受限跳过和状态恢复，提供方及批次测试另覆盖领取拒绝和连签奖励；真实登录失效、合资格账号成功领取与到账、自然跨日与定时唤醒仍未验证。

[本地验收与截图](artifacts/verified/review.md)仅在保留验证材料的工作区可用。复核真实领取成功路径需要已获授权且自然符合条件的账号；未充值。
