# 快速上手

只需几分钟，即可开启你的 AI 资产智能管理之旅。All API Hub 能帮你自动同步额度、每日签到、并一键集成到常用的 AI 工具中。

## 1. 安装插件

为了获得最佳体验（包括自动更新），我们**强烈推荐从各浏览器官方商店安装**。需要 GitHub 版本时，Chromium 用户请优先安装 `.crx` 自更新版，它同样会自动更新。

| 渠道 | 下载链接 | 当前版本 | 用户数 |
|------|----------|----------|--------|
| Chrome 商店 | [Chrome 商店](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) | [![Chrome version](https://img.shields.io/chrome-web-store/v/lapnciffpekdengooeolaienkeoilfeo?label=Chrome&logo=googlechrome&style=flat)](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) | [![Chrome Web Store Users](https://img.shields.io/chrome-web-store/users/lapnciffpekdengooeolaienkeoilfeo?label=Chrome%20Users)](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) |
| Edge 商店 | [Edge 商店](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge version](https://img.shields.io/badge/dynamic/json?label=Edge&prefix=v&query=%24.version&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fpcokpjaffghgipcgjhapgdpeddlhblaa&logo=microsoftedge&style=flat)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge Add-ons Users](https://img.shields.io/badge/dynamic/json?label=Edge%20Users&query=$.activeInstallCount&url=https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/pcokpjaffghgipcgjhapgdpeddlhblaa)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) |
| Firefox 商店 | [Firefox 商店](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) | [![Firefox version](https://img.shields.io/amo/v/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox&logo=firefoxbrowser&style=flat)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) | [![Mozilla Add-on Users](https://img.shields.io/amo/users/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox%20Users)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) |

<details>
<summary>📦 需要手动安装、Safari 或手机端？（点击展开）</summary>

- **GitHub Stable**：无法安装商店版或 Chrome Web Store 兼容版本，或需要临时安装已发布修复时，可前往 [GitHub Releases](https://github.com/qixing-jk/all-api-hub/releases) 下载正式版。Chromium 用户请安装 `.crx` 自更新版，它会和商店版一样自动更新；解压加载的 `.zip` 不会自动更新。详见 [安装渠道与更新说明](./extension-update-install.md)。
- **Nightly 预发布**：适合想抢先体验并协助测试的用户，可能不如商店稳定版稳定。Nightly 也属于手动安装通道，Chromium 用户可用 [自更新 `.crx`](./chromium-crx-self-update.md) 获得自动更新。
- **Safari (Mac)**：需要通过 Xcode 安装，详见 [Safari 安装指南](./safari-install.md)。
- **QQ / 360 / Brave / Vivaldi / Opera 等**：不同 Chromium 浏览器的商店入口不同，Brave、Vivaldi、Opera 可优先尝试 Chrome Web Store；无法使用商店时再手动加载，详见 [其他浏览器安装指南](./other-browser-install.md)。
- **移动端**：支持 Edge 手机版、Firefox Android、Kiwi 等，详见 [移动端 FAQ](./faq.md#mobile-browser-support)。

</details>

<a id="add-site"></a>
## 2. 添加你的第一个账号

这是使用插件最核心的一步。**强烈建议使用“自动识别”功能**，它像扫码登录一样简单。

### 2.1 自动识别（推荐）

::: tip 第一步
先在浏览器里打开并登录你的 AI 中转站网站。
:::

1. 点击浏览器右上角的插件图标，打开主页面。
2. 点击 **`新增账号`**。
3. 在弹出的对话框中输入该站点的网址。
4. 点击 **`自动识别`**。
5. 确认信息无误后，点击 **`确认添加`**。

::: tip 还没有账号？
如果你正在寻找稳定、高效且兼容性良好的 AI 中转服务，可以尝试我们的合作伙伴：

- [APINEBULA](https://apinebula.cc/ref/97b659cbbcbd035f)：通过一个 API 使用 Claude、GPT、Gemini 等模型，价格低至 0.6 折，6.3 Astra 限时 0.47 折。通过此链接注册并在充值时填写优惠码 `AIHUB` 可享九折优惠。
- [PackyCode](https://www.packyapi.ai/register?aff=all-api-hub)：注册并充值时填写 `all-api-hub` 优惠码可享 9 折。[使用教程](./sponsor-guides/packycode.md)
- [Modelflare](https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub)：稳定低成本使用 GPT、Claude、Gemini、Grok 及图片、视频等 80+ 模型。专属链接注册即送 US$0.25。
- [APIONE](https://apione.ai/?source=all-api-hub)：0 掺水、0 注入，支持 Claude、GPT、Gemini，兼容 Claude Code、Codex 等工具。提供专属代理价格，量大更优惠！
- [随想AI中转站](https://sui-xiang.com/)：提供 Claude、Codex、Gemini 等 API 中继服务，按量付费，支持每日签到测试额度、多线路冗余和自动故障切换。[使用教程](./service-guides/suixiang.md)
- [88API Token聚合平台](https://88api.net/sign-up?aff=XcTj)：由香港企业运营的一站式多模型 API 平台，通过统一接口接入文本、图片、语音和视频模型，支持在 CC Switch 中添加并切换 Provider、国际主流付款方式及开票。通过专属链接注册可获取赠送额度。
- [noonoo.ai](https://noonoo.ai/login?aff=Y3u6)：面向开发者与企业的一站式 AI API 服务平台，接入 Claude、GPT、Gemini 等模型，兼容 OpenAI 与 Anthropic API 协议。多款 Claude 模型价格低至官方标价约 0.75 折，部分 GPT 模型输入或输出单价低至官方标价约 0.7 折。
- [KejiCode](https://kejicode.com/register?aff=ALLAPIHUB26)：GPT 0.12x 起、Claude 0.12x 起，独家 GPT 破甲专线 0.35x、国模专属倍率（Kimi / DeepSeek / GLM 0.15x 起）、真 4K 生图 ¥0.03/张。支持支付宝、微信支付，可开发票。
- [火山引擎方舟 Coding-Plan](https://dis.chatdesks.cn/chatdesk/hsyqallapihub.html)：Lite 套餐 9.9 元/月起，并有邀请返利及首单优惠。
:::

> **过盾提示**：如果站点有 Cloudflare 验证（五秒盾），插件会自动弹出窗口协助过盾，验证通过后会自动继续识别。

<a id="manual-addition"></a>
### 2.2 手动添加（备选）

如果自动识别不成功，可以点击 **“手动添加”**，自行选择站点类型并填写账号信息。所需字段、访问令牌获取位置和注意事项请查看 [手动添加账号指南](./add-account.md#manual-addition)。

---

## 3. 支持的站点类型

不论你用的是哪种架构，我们基本都支持：
- **账号站点兼容架构**：New API, Sub2API, One API, one-hub, Veloera, DoneHub 等。
- **特色账号平台与兼容实现**：[OpenRouter](https://openrouter.ai/)、[AnyRouter](https://anyrouter.top/register?aff=tDKX)、[AgentRouter](https://agentrouter.org/register?aff=TUX6)、[AIHubMix](https://aihubmix.com/?aff=W3DN)、Super-API、v-api、Neo-API 等。
- **自建管理后台**：OmniRoute, CLIProxyAPI, New API, Magpie, Sub2API, gpt-load, AxonHub, Claude Code Hub, Octopus, Veloera, DoneHub 等。能否迁移渠道或同步模型，取决于所用网关。

::: tip 兼容性提示
如果是基于账号站点兼容架构搭建的中转站，通常可以作为账号添加；AxonHub、Octopus、Claude Code Hub 等则主要作为自建管理后台使用。完整的兼容列表请查看 [支持的站点与系统类型](./supported-sites.md)。
:::

<a id="quick-export-sites"></a>
## 4. 快速导出与集成

添加账号后，你可以一键将这些配置“推”给其它 AI 工具，再也不用手动复制粘贴。

1. 进入 **`密钥管理`** 页面。
2. 找到你想导出的 Key：导入自建托管站点时，直接点击操作区中当前托管站点的图标；导出到其他工具时，点击 **`导出`**，再从“聊天客户端”“编程 Agents”或“网关与路由工具”分组中选择目标。
3. 按弹窗提示完成应用唤起、复制、下载或导入。

> 完整列表请查看 [支持的导出工具与集成目标](./supported-export-tools.md)。

---

## 5. 核心功能深入指南

### 📊 资产看板与统计
- **[设置页总览（主仪表盘）](./options-overview.md)**：一屏查看账号状态、凭据库、今日用量与待办事项。
- **[资产总览与实时刷新](./auto-refresh.md)**：集中查看多站余额、用量与健康状态。
- **[余额历史记录](./balance-history.md)**：直观呈现资产变动趋势。
- **[用量统计分析](./usage-analytics.md)**：多维度分析消耗、模型分布与延迟。

### 🔑 密钥管理与快捷集成
- **[令牌管理](./key-management.md)**：集中管理站点令牌，支持一键补全。
- **[API 凭据库](./api-credential-profiles.md)**：无需账号保存 `Base URL + API Key`，用于复制、验证和查看模型。
- **[网页 API 嗅探](./web-ai-api-check.md)**：在网页内快速识别并测试 API 配置，可保存到 API 凭据库。

### ⚡ 自动化与信息追踪
- **[自动签到流](./auto-checkin.md)**：为已识别且受支持的账号安排每日签到，也可立即执行并查看最近结果。
- **[网站公告](./site-announcements.md)**：后台抓取已添加站点的公告，集中查看维护、模型变更、价格调整等消息。
- **[兑换助手](./redemption-assist.md)**：自动识别网页兑换码并一键领取。
- **[书签收纳管理](./bookmark-management.md)**：集中收藏控制台、文档、充值入口。

### 🛡️ 稳定性与安全防护
- **[Cloudflare 过盾助手](./cloudflare-helper.md)**：在需要网页验证时协助继续流程。
- **[WebDAV 同步与加密](./webdav-sync.md)**：支持跨设备加密备份，数据永不丢失。

### 🔔 通知渠道
- **[任务通知](./task-notifications.md)**：在 **`设置 → 通用 → 通知`** 中开启，可通过浏览器系统通知、Telegram Bot、飞书机器人、钉钉机器人、企业微信机器人、ntfy 或通用 Webhook 接收后台任务结果提醒。

### 🛠️ 自建站点运营工具
- **[自建站点管理](./self-hosted-site-management.md)**：在插件内直接对渠道进行增删改查。
- **[模型同步与重定向](./managed-site-model-sync.md)**：批量同步上游模型，配置映射逻辑。

---

## 6. 其他说明

- [常见问题 FAQ](./faq.md)
- [更新日志](./changelog.md)
- [权限说明](./permissions.md)
- [数据导入导出](./data-management.md)
