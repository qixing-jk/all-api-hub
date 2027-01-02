<h4 align="center">
简体中文 | <a href="./README.md">English</a> | <a href="./README_JA.md">日本語</a>
</h4>

<div align="center">

# All API Hub – 你的全能 AI 资产管家

**一站式管理 New API 兼容中转站账号：余额/用量、模型价格、自动签到、API 凭据、网页内测试，以及渠道与模型同步/重定向**

<a href="https://trendshift.io/repositories/15744">
  <img src="https://trendshift.io/api/badge/repositories/15744" alt="qixing-jk/all-api-hub | Trendshift" width="250" height="55">
</a>

<p align="center">
<a href="https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo">
  <img alt="Chrome Web Store" src="https://img.shields.io/chrome-web-store/v/lapnciffpekdengooeolaienkeoilfeo?label=Chrome&logo=googlechrome&style=flat">
</a>
<a href="https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa">
  <img alt="Microsoft Edge" src="https://img.shields.io/badge/dynamic/json?label=Edge&prefix=v&query=%24.version&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fpcokpjaffghgipcgjhapgdpeddlhblaa&logo=microsoftedge&style=flat">
</a>
<a href="https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}">
  <img alt="Firefox Add-on" src="https://img.shields.io/amo/v/{bc73541a-133d-4b50-b261-36ea20df0d24}?label=Firefox&logo=firefoxbrowser&style=flat">
</a>
</p>

**[⚡ 快速上手](https://all-api-hub.qixing1217.top/get-started.html) | [🌐 支持站点](https://all-api-hub.qixing1217.top/supported-sites.html) | [🔌 集成工具](https://all-api-hub.qixing1217.top/supported-export-tools.html) | [📜 更新日志](https://all-api-hub.qixing1217.top/changelog.html)**

<p align="center">
  <a href="https://linux.do/t/topic/2395800">
    <img alt="Linux.do 主题帖" src="https://img.shields.io/badge/Linux.do-主题帖-faa511?logo=linux&logoColor=white" />
  </a>
  <a href="./resources/wechat_group.png">
    <img alt="微信中文群" src="https://img.shields.io/badge/微信-中文群-green?logo=wechat&logoColor=white" />
  </a>
  <a href="https://qm.qq.com/q/ebSCy31Phe">
    <img alt="QQ 中文群" src="https://img.shields.io/badge/QQ-中文群-12B7F5?logo=qq&logoColor=white" />
  </a>
  <a href="https://discord.gg/RmFXZ577ZQ">
    <img alt="Discord 多语言社区" src="https://img.shields.io/badge/Discord-多语言社区-5865F2?logo=discord&logoColor=white">
  </a>
  <a href="https://t.me/qixing_chat">
    <img alt="Telegram 多语言群" src="https://img.shields.io/badge/Telegram-多语言群-blue?logo=telegram&logoColor=white">
  </a>
</p>

</div>

<a id="introduction"></a>

## ❓ 为什么需要 All API Hub？

**简单来说**：AI 中转站就像“AI 充值卡超市”，能低价甚至免费使用 ChatGPT、Claude、GPT Image 等模型。

但如果你有多个账号，管理起来会很头疼：

- 📂 **资产分散**：余额和用量要逐站登录查看。
- 💲 **价格复杂**：不同站点倍率不同，难判断哪家更划算。
- ✅ **福利易漏**：每日签到送额度，但手动处理容易忘。
- 🔌 **配置繁琐**：API 信息要反复复制到 cc-switch、Cherry Studio 等工具里。

**All API Hub 就是你的 AI 资产管家**：填入站点地址，剩下的交给插件处理。

<a id="features"></a>

## ✨ 它能为你做什么？

### 📊 AI 资产全局掌控

- **中转站账号统一看板**：集中管理多个 AI 中转站账号，查看余额、用量与账号状态，免去逐站登录和来回切换。
- **API 凭据库**：无需绑定站点账号，保存 Base URL 和 API Key 就能查余额、看模型、测连接或导出配置，还能查看 Coding Plan 的剩余额度和重置时间。
- **用量与趋势统计**：跟踪余额变化，按账号、模型和密钥分析费用与 Token 消耗，找出开销大或慢请求多的模型。

### 💰 省钱比价与自动签到

- **跨站模型价格比对**：自动换算各站点同一模型的价格，按使用场景估算费用，快速找出更划算的调用渠道。
- **多站点自动签到**：一键或定时完成多个站点的每日签到，自动领取奖励，集中查看签到结果和待处理的账号。

### 🚀 便捷录入与客户端集成

- **统一密钥管理**：集中搜索、创建和编辑各站点的 API Key。还可批量检查各账号下哪些分组缺少可用密钥，并在支持的站点自动补齐。
- **网页快速录入**：从网页中识别 Base URL 与 API Key，直接测试并存入 API 凭据库，减少反复复制和切换页面。
- **客户端一键导出**：将 API 配置一键导出到 CC Switch、Cherry Studio、Claude Code Router 等[支持的工具](https://all-api-hub.qixing1217.top/supported-export-tools.html)，省去反复填写地址和密钥的麻烦。

### 🧪 接口验证与故障排查

- **API 可用性检测**：一键检查接口连通性与密钥有效性，批量筛选可正常调用的模型。
- **模型能力评测**：实测工具调用、联网搜索、结构化输出、图像与视频生成等能力，支持上下文容量、长文本检索及模型真实性检测。
- **CLI 兼容性测试**：模拟 Claude Code、Codex CLI 和 Gemini CLI 的请求，在配置客户端前检查 API 兼容性。

### 🔔 重要消息与任务提醒

- **公告集中查看**：自动汇总已添加站点的公告，及时接收维护安排、模型调整和价格变动等提醒，无需逐站翻找。
- **任务结果通知**：自动签到、WebDAV 同步和模型同步等任务完成后接收通知，及时发现并处理异常。

### 🛠️ 自建 AI 网关集成与管理

- **主流 AI 网关统一管理**：直接在插件里管理 OmniRoute、CLIProxyAPI、New API、Magpie 等网关的渠道或提供商，无需逐个打开后台。
- **快速创建与迁移渠道**：将已有密钥或 API 凭据批量导入网关，用一个 API 地址调用多个站点的模型。可在支持迁移的网关之间转移已有渠道。
- **[模型同步与重定向](https://all-api-hub.qixing1217.top/managed-site-model-sync.html)**：在支持此功能的网关上，可手动或定时同步上游模型列表。设置模型映射后，切换渠道也能沿用同一个模型名。

### 🔐 数据安全与云端同步

- **默认本地管理**：API Key、账号与设置默认保存在浏览器本地。
- **云端备份与自动同步**：支持通过 WebDAV 或 GitHub Secret Gist 加密备份账号和设置，在多台设备间定时自动同步，换机时可直接从备份恢复。

<a id="installation"></a>

## 🚀 快速安装

> [!IMPORTANT]
> **绝大多数用户建议优先选择商店安装**。商店版安装简单、支持自动更新。

| 渠道         | 安装链接                                                                                        | 当前版本                                                                                                                                                                                                                                                                                                                                  | 用户数                                                                                                                                                                                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome 商店  | [Chrome 商店](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo)        | [![Chrome version](https://img.shields.io/chrome-web-store/v/lapnciffpekdengooeolaienkeoilfeo?label=Chrome&logo=googlechrome&style=flat)](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo)                                                                                                                      | [前往商店查看](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo)                                                                                                                                                                                                                           |
| Edge 商店    | [Edge 商店](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge version](https://img.shields.io/badge/dynamic/json?label=Edge&prefix=v&query=%24.version&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fpcokpjaffghgipcgjhapgdpeddlhblaa&logo=microsoftedge&style=flat)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) | [![Edge Add-ons Users](https://img.shields.io/badge/dynamic/json?label=Edge%20Users&query=$.activeInstallCount&url=https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/pcokpjaffghgipcgjhapgdpeddlhblaa)](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) |
| Firefox 商店 | [Firefox 商店](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) | [![Firefox version](https://img.shields.io/amo/v/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox&logo=firefoxbrowser&style=flat)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24})                                                                                                               | [![Mozilla Add-on Users](https://img.shields.io/amo/users/%7Bbc73541a-133d-4b50-b261-36ea20df0d24%7D?label=Firefox%20Users)](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24})                                                                                                 |

<details>
<summary>📦 需要手动安装或测试版？（点击展开）</summary>

| 渠道           | 下载链接                                                                      | 适用场景                                           |
| -------------- | ----------------------------------------------------------------------------- | -------------------------------------------------- |
| GitHub Stable  | [下载 Stable](https://github.com/qixing-jk/all-api-hub/releases/latest)       | 无法安装商店版，或需要临时手动安装已发布修复       |
| Nightly 预发布 | [下载 Nightly](https://github.com/qixing-jk/all-api-hub/releases/tag/nightly) | 想抢先体验新功能并协助测试，可能不如商店稳定版稳定 |

GitHub Stable 和 Nightly 属于手动安装通道。必须从 GitHub 安装时，Chromium 用户推荐安装 `all-api-hub-chrome.crx`（Nightly 为 `all-api-hub-nightly-chrome.crx`），它会和商店版一样自动更新。更多说明见 [安装与更新说明](https://all-api-hub.qixing1217.top/extension-update-install.html) 与 [Chromium 自更新安装](https://all-api-hub.qixing1217.top/chromium-crx-self-update.html)。

**其他环境支持：**

- **手机端**：支持 Edge 手机版、Firefox Android、Kiwi 等浏览器，详见 [移动端使用指南](https://all-api-hub.qixing1217.top/faq.html#mobile-browser-support)。
- **QQ / 360 等**：详见 [手动加载指南](https://all-api-hub.qixing1217.top/other-browser-install.html)。
- **Safari (Mac)**：需要 Xcode 编译，详见 [Safari 安装指南](https://all-api-hub.qixing1217.top/safari-install.html)。

</details>

<a id="sponsors"></a>

## ❤️ 赞助商

感谢所有赞助者对本项目的支持，这些支持助力项目长期的功能更新与维护。也感谢每一位用户、贡献者和社区伙伴的使用、反馈、测试、分享与贡献。

> [想出现在这里？](mailto:street-anime-olive@duck.com)

<div>
  <a href="https://apinebula.cc/ref/97b659cbbcbd035f">
    <img src="resources/partners/apinebula.png" alt="APINEBULA" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    APINEBULA 是银河录像局旗下的企业级 AI 聚合平台，通过一个接口提供 Claude、GPT、Gemini 等模型，支持高并发、签订正式合同、对公打款和开票。模型价格低至 0.6 折，6.3 Astra 限时 0.47 折。通过<a href="https://apinebula.cc/ref/97b659cbbcbd035f">此链接</a>注册，充值时填写优惠码 <code>AIHUB</code> 可享九折优惠。
  </p>
</div>

<hr>

<div>
  <a href="https://www.packyapi.ai/register?aff=all-api-hub">
    <img src="resources/partners/packycode.png" alt="PackyCode" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    PackyCode 是一家稳定、高效的API中转服务商，提供 Claude Code、Codex、Gemini 等多种中转服务。PackyCode
    为本软件的用户提供了特别优惠，使用<a href="https://www.packyapi.ai/register?aff=all-api-hub">此链接</a>注册并在充值时填写"all-api-hub"优惠码，首次充值可以享受9折优惠（<a href="https://all-api-hub.qixing1217.top/sponsor-guides/packycode.html">使用教程</a>）！
  </p>
</div>

<hr>

<div>
  <a href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">
    <img src="resources/partners/sidrune-ai.png" alt="Sidrune AI" width="64" height="64" align="left" hspace="10" vspace="4">
  </a>
  <p>
    <a href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">Sidrune AI（星言 AI）</a> 由香港资管公司孵化，服务全球 100+ 家企业，注册用户超 8 万，每月处理超 5 万亿 Token。自营 GPT 和 Claude 逆向号池，企业客户 GPT 低至 0.0865×，CC Max 低至 0.865×。注册即领 $3。
  </p>
</div>

<hr>

<div>
  <a href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">
    <img src="resources/partners/modelflare.png" alt="Modelflare" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    <a href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">Modelflare</a> 由美国 Havenbyte LLC 运营，主打满血稳定不掺水，低成本使用 GPT、Claude、Gemini、Grok 及图片、视频等 80+ 模型，部分 OpenAI 分组还享缓存补偿。单笔充值 US$20 可解锁 GPT 0.015 倍特惠分组，US$50 可解锁 Claude 0.1 倍特惠分组。专属链接注册即送 US$0.25。支持全球（含中国大陆）正规商务合作及企业咨询。
  </p>
</div>

<hr>

<div>
  <a href="https://apione.ai/?source=all-api-hub">
    <img src="resources/partners/apione.png" alt="APIONE" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    感谢 <a href="https://apione.ai/?source=all-api-hub">APIONE</a> 对本项目的赞助！还在为模型掺水、提示词注入、上游不稳定而烦恼？APIONE 坚持 0 掺水、0 注入，支持 Claude、GPT、Gemini 等主流模型，兼容 Claude Code、Codex 等 AI 编程工具。欢迎各大中转站个人用户接入，提供专属代理价格，量大更优惠！
  </p>
</div>

<hr>

<div>
  <a href="https://sui-xiang.com/">
    <img src="resources/partners/suixiang.jpg" alt="随想AI中转站" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    随想AI中转站 是一家可靠高效的 API 中继服务提供商，提供 Claude、Codex、Gemini 等的中继服务。注重隐私的中转站无数据倒卖无模型掺水，隐私，透明，极速售后。新账户注册每日签到就送 0.5 元测试额度，充值额度 1:1，无需订阅，按量付费。多线路冗余、跨区域容灾、自动故障切换，长链路 SSE 不中断。99.9% 可用性，关键调用从不掉队。欢迎通过<a href="https://sui-xiang.com/">此链接</a>了解和使用（<a href="https://all-api-hub.qixing1217.top/service-guides/suixiang.html">使用教程</a>）。
  </p>
</div>

<hr>

<div>
  <a href="https://noonoo.ai/login?aff=Y3u6">
    <img src="resources/partners/noonoo-ai.jpg" alt="noonoo.ai" width="128" align="left" hspace="10" vspace="4">
  </a>
  <p>
    noonoo.ai 是面向开发者与企业的一站式 AI API 服务平台，提供 Claude、GPT、Gemini 等主流模型接入，兼容 OpenAI 与 Anthropic API 协议。平台以低价、稳定、易接入为核心，多款 Claude 模型价格低至官方标价约 0.75 折，部分 GPT 模型输入或输出单价低至官方标价约 0.7 折，帮助用户降低调用成本，为智能编程、AI 应用与自动化工作流提供稳定可靠的模型服务。欢迎访问 <a href="https://noonoo.ai/login?aff=Y3u6">noonoo.ai</a> 了解和使用。
  </p>
</div>

<hr>

<div>
  <a href="https://kejicode.com/register?aff=ALLAPIHUB26">
    <img src="resources/partners/kejicode.png" alt="KejiCode" width="64" align="left" hspace="10" vspace="4">
  </a>
  <p>
    <a href="https://kejicode.com/register?aff=ALLAPIHUB26">KejiCode</a> — 高质不降智，倍率明码标价，充值 1:1。GPT 特价 0.12x、主力 0.22x、旗舰高速 0.32x，独家 GPT 破甲专线 0.35x、Ultrafst 破甲 0.50x。Claude 特惠 0.12x 起，kiro 企业 0.60x，ccmax 满血 1.50x。国模专属倍率低至 0.15x，Kimi 0.28x 起、K3.2 Flash 官转 0.60x、DeepSeek 0.28x 起、GLM 特惠 0.15x。Gemini Ultra 0.80x，真 4K 生图 ¥0.03/张。支持支付宝、微信支付，可开发票。
  </p>
</div>

<hr>

<div>
  <p>
    <a href="https://dis.chatdesks.cn/chatdesk/hsyqallapihub.html">
      <img src="resources/partners/volcengine.png" alt="火山引擎方舟 Coding-Plan" width="100%">
    </a>
  </p>
  <p>
    <b>火山引擎方舟 Coding-Plan</b> 是字节跳动推出的开发者生产力计划。Lite 套餐仅需 <b>9.9 元/月</b>，即可畅享豆包、DeepSeek、GLM 等顶级大模型。
    完美适配 Cursor、Claude Code、Windsurf 等 IDE 工具，提供极速响应、高并发稳定性及独家 Auto 模型自动切换体验。
    现在通过<a href="https://dis.chatdesks.cn/chatdesk/hsyqallapihub.html">活动链接</a>加入，还可享受好友邀请返利及首单优惠。
  </p>
</div>

<hr>

<div>
  <a href="https://mozhenzhen.com/go/all-api-hub">
    <img src="resources/partners/mozhenzhen.png" alt="模真真" width="64" align="left" hspace="10" vspace="4">
  </a>
  <p>
    模真真：买 AI 别花冤枉钱！API/套餐比价、模型验真、免费额度与免密钥 MCP，全部免费查：<a href="https://mozhenzhen.com/go/all-api-hub">mozhenzhen.com</a><br clear="all">
  </p>
</div>

<hr>

> [!NOTE]
> 如果你之前使用过 [One API Hub](https://github.com/fxaxg/one-api-hub)，All API Hub 已完成大幅重构，并保留数据兼容能力，支持一键导入原有数据。

<a id="quick-start"></a>

## 🧑‍🚀 30 秒上手指南

1. **安装插件**：从上方商店链接点击安装。
2. **登录站点**：在浏览器里登录你常用的 AI 中转站。
3. **点击识别**：点击插件图标 -> `新增账号` -> 输入网址 -> 点击 `自动识别`。
4. **开始享受**：查看余额、配置自动签到，或者将账号导出到你的 AI 客户端。

👉 **[点击查看：更详细的图文新手教程](https://all-api-hub.qixing1217.top/get-started.html)**

<a id="introduction-tech"></a>

### 🧩 强大的兼容性

不论你用的是哪种架构，我们基本都支持：

- **账号站点兼容架构**：[New API](https://github.com/QuantumNous/new-api)、[Sub2API](https://github.com/Wei-Shaw/sub2api)（含 AI-ROUTER）、[One API](https://github.com/songquanpeng/one-api)、[one-hub](https://github.com/MartialBE/one-hub)、[Veloera](https://github.com/Veloera/Veloera)、[VoAPI / VoAPI v2](https://github.com/VoAPI/VoAPI)、[DoneHub](https://github.com/deanxv/done-hub)、[Shell API](https://github.com/akl7777777/shell-api)、[Super-API](https://github.com/SuperAI-Api/Super-API)、[PM-Plan](https://github.com/gh7mk2l2/pm-plan)、API易、ModelFlare、v-api、Qulink、Weiwan（Mujian、Manliao）、Luna AI 以及 Neo-API、RIX_API 等变体。
- **独立账号平台与中转站**：[OpenRouter](https://openrouter.ai)、Kimi 开放平台（[中国站](https://platform.kimi.com/)、[国际站](https://platform.kimi.ai/)）、[AnyRouter](https://anyrouter.top/register?aff=tDKX)、[AgentRouter](https://agentrouter.org/register?aff=TUX6)、[AIHubMix](https://aihubmix.com/?aff=W3DN)、老张 API、Dahl、FoxCode、肖恩 AI、Cubence、RightCode、Grsai、FreeModel、SharedChat、WONG公益站、Krill AI、EMRank、RelayFor、Daya API、PM-API、[Requesty](https://app.requesty.ai)、[Vercel AI Gateway](https://vercel.com/ai-gateway)、Novita AI、AI/ML API、NanoGPT、BananaRouter、TeamoRouter、Refable AI、MidCode、Router Park、[GPT-GOD](https://gptgod.online)、[NofxOne](https://nofxone.com)、[WorkBuddy](https://www.workbuddy.cn)、[APIONE](https://apione.ai)、[TrustedRouter](https://trustedrouter.com) 等
- **自建管理后台与 AI 网关**：[OmniRoute](https://github.com/cheaper-inference/OmniRoute)、[CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI)、[New API](https://github.com/QuantumNous/new-api)、[Magpie](https://github.com/yetone/magpie)、[Sub2API](https://github.com/Wei-Shaw/sub2api)、[gpt-load](https://github.com/tbphp/gpt-load)、[AxonHub](https://github.com/looplj/axonhub)、[Claude Code Hub](https://github.com/ding113/claude-code-hub)、[Octopus](https://github.com/bestruirui/octopus)、[Veloera](https://github.com/Veloera/Veloera)、[DoneHub](https://github.com/deanxv/done-hub) 等，用于渠道或提供商管理，并按站点能力提供迁移和模型同步
  - 批量导入可将同站点密钥合并到 Magpie、New API、Octopus、gpt-load、AxonHub 普通 API key 渠道及 CLIProxyAPI OpenAI 兼容资源中，密钥调度由目标网关负责。 Magpie 还可将缺失密钥添加到同地址、同协议的已有渠道，并保留原有配置和模型设置。
- **客户端与开发工具一键导出**：CC Switch、Cherry Studio、Claude Code Router、Kilo Code、Roo Code、Kelivo、AI Toolbox、Cursor++ 等，详见 [支持的导出工具](https://all-api-hub.qixing1217.top/supported-export-tools.html)
- **查看完整列表**：👉 [支持的站点](https://all-api-hub.qixing1217.top/supported-sites.html) 与 [支持的导出工具](https://all-api-hub.qixing1217.top/supported-export-tools.html)

<a id="ui-preview"></a>

## 🖼️ 界面预览

<div align="center">
  <img src="docs/docs/static/image/options-overview.png" alt="options-overview" style="width:100%; height:auto;"/>
  <p><em>主控制台：账号与凭据、用量趋势、待办事项和自动任务状态一览</em></p>
</div>

### 账号与 API 密钥

<table>
  <tr>
    <td align="center" colspan="2" width="100%">
      <img src="docs/docs/static/image/account-manage.png" alt="account-manage" style="width:100%; height:auto;"/>
      <div><b>多中转站账户资产</b><br/>集中管理各平台余额、货币汇率与标签筛选</div>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/api-key-list.png" alt="api-key-list" style="width:100%; height:auto;"/>
      <div><b>统一密钥管理与导出</b><br/>跨站点额度查询、一键复制与客户端配置导出</div>
    </td>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/api-credential-profile-list.png" alt="api-credential-profile-list" style="width:100%; height:auto;"/>
      <div><b>API 凭据配置集</b><br/>免登录纯 Key 托管、CLI 兼容性验证与快速调用</div>
    </td>
  </tr>
</table>

### 模型选择与调用验证

<table>
  <tr>
    <td align="center" colspan="2" width="100%">
      <img src="docs/docs/static/image/model-list.png" alt="model-list" style="width:100%; height:auto;"/>
      <div><b>跨平台模型与价格对比</b><br/>按使用场景折算同一模型的跨站报价，显示最低价格</div>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/web-ai-api-check-trigger.png" alt="web-ai-api-check-trigger" style="width:100%; height:auto;"/>
      <div><b>网页内快捷 API 测试</b><br/>复制网页中的 API 地址与密钥，识别后点击打开测试面板</div>
    </td>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/web-ai-api-check-results.png" alt="web-ai-api-check-results" style="width:100%; height:auto;"/>
      <div><b>直接在网页中测试 API</b><br/>模型列表、文本生成、工具调用、结构化输出与绘画等测试</div>
    </td>
  </tr>
</table>

### 签到、余额与用量

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/auto-check-in.png" alt="auto-check-in" style="width:100%; height:auto;"/>
      <div><b>自动化每日签到</b><br/>多账号定时轮询、智能重试与领取收益明细</div>
    </td>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/balance-history.png" alt="balance-history" style="width:100%; height:auto;"/>
      <div><b>余额走势与收支趋势</b><br/>各账号的余额走势、区间支出与余额分布</div>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/account-model-usage-overview.png" alt="account-model-usage-overview" style="width:100%; height:auto;"/>
      <div><b>多维用量与消费占比</b><br/>Tokens 消耗透视、账号调用分布与费用统计</div>
    </td>
    <td align="center" width="50%">
      <img src="docs/docs/static/image/account-model-latency-overview.png" alt="account-model-latency-overview" style="width:100%; height:auto;"/>
      <div><b>响应延迟与慢请求</b><br/>查看延迟分布、慢请求占比与模型排行</div>
    </td>
  </tr>
</table>

### 自建网关与模型同步

<div align="center">
      <img src="docs/docs/static/image/new-api-channel-manage.png" alt="new-api-channel-manage" style="width:100%; height:auto;"/>
      <div><b>自建网关渠道管理</b><br/>展示支持的网关平台，管理渠道状态、测试与跨站迁移</div>
    </div>

<div align="center">
      <img src="docs/docs/static/image/new-api-channel-sync.png" alt="new-api-channel-sync" style="width:100%; height:auto;"/>
      <div><b>上游模型自动同步</b><br/>按渠道模型自动抓取、差异对比与一键同步更新</div>
    </div>

<a id="development-guide"></a>

## 🛠️ 开发指南

请参阅 [CONTRIBUTING](CONTRIBUTING.md) 以获取更多信息。

<a id="license"></a>

## 📜 许可证与商业授权

All API Hub 基于 GNU Affero General Public License v3.0（AGPL-3.0）开源。

如果你需要 AGPL-3.0 之外的授权条款，例如闭源分发、私有修改、白标再分发，或其他闭源商业集成场景，可以联系项目维护者获取商业授权。

商业授权联系：<street-anime-olive@duck.com>

商业授权仅覆盖 All API Hub 维护者有权授权的代码和资源。第三方依赖以及历史上源自 [One API Hub](https://github.com/fxaxg/one-api-hub) 的 MIT 许可部分，仍需保留对应版权与许可声明，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

<a id="tech-stack"></a>

## 🏗️ 技术栈

- **框架**: [WXT](https://wxt.dev) 负责多浏览器扩展工具链与构建流程
- **UI 层**: [React](https://react.dev) 构建扩展选项页与弹窗界面
- **语言**: [TypeScript](https://www.typescriptlang.org) 提供端到端的类型安全
- **样式**: [Tailwind CSS](https://tailwindcss.com) 以原子化工具类驱动主题样式
- **组件**: [Radix UI](https://www.radix-ui.com/) 提供可访问组件与设计系统基石

<a id="community-ecosystem"></a>

## 🔗 生态项目

围绕 All API Hub 的社区扩展与集成项目：

| 项目                                                        | 说明                       | 功能                                                                |
| ----------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------- |
| [Metapi](https://github.com/cita-777/metapi)                | 自托管元聚合网关           | 将多个中转站账号汇聚到一个 API 入口；项目最初灵感来自 All API Hub。 |
| [Fl API Hub](https://github.com/RebornQ/fl_api_hub)         | 跨平台原生管理客户端       | 管理账号、余额和密钥，支持快速签到；项目灵感来自 All API Hub。      |
| [APIManager](https://github.com/zhalice2011/api-manager)    | 本地 AI API 聚合代理管理器 | 从 All API Hub 同步账号，并提供统一代理、路由与用量看板。           |

> 如果你开发了基于 All API Hub、与其集成或受其启发的项目，欢迎提交 PR 将其添加到此列表。

<a id="acknowledgements"></a>

## 🙏 致谢

- 感谢 [@AngleNaris](https://github.com/AngleNaris) 设计了项目 Logo 🎨
- 感谢 [Linux.do 社区](https://linux.do) 提供的反馈、测试和传播支持，尤其是 [All-API-Hub 主题帖](https://linux.do/t/topic/2395800) 中持续的讨论与建议
- [WXT](https://wxt.dev) - 现代化的浏览器扩展开发框架

<div align="center">
  <strong>⭐ 如果这个项目对你有帮助，请考虑给它一个星标！</strong>
</div>
