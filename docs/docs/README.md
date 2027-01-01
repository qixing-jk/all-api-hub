---
home: true
title: "首页"
heroImage: "/512.png"
heroText: "All API Hub - 你的全能 AI 资产管家"
tagline: "开源浏览器插件，集中管理 AI 中转站账号与 API 凭据，接入 CLIProxyAPI、New API、Sub2API 等自建网关，提供余额查询、模型比价、API 验证与加密 WebDAV 备份。"
actions:
  - text: "🚀 开始使用"
    link: "./get-started.html"
    type: "primary"

  - text: "Chrome 商店"
    link: "https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo"
    type: "secondary"

  - text: "Edge 商店"
    link: "https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa"
    type: "secondary"

  - text: "FireFox 商店"
    link: "https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}"
    type: "secondary"
    
  - text: "Safari 安装"
    link: "./safari-install.html"
    type: "secondary"

features:
  - title: "📊 多站点资产看板"
    details: "一屏掌握多个 AI 中转站的余额、用量、趋势与账号状态，告别分散管理。"
  - title: "🔑 API 凭据库"
    details: "无需绑定站点账号，把别人分享或平时零散收集的 Base URL 与 API Key 集中收好，需要查询、测试或导出时打开就能用。"
  - title: "💰 跨站模型价格比对"
    details: "计算各站点模型的折合单价，直观找出更具性价比的模型与分组。"
  - title: "✅ 多站点自动签到"
    details: "一键或定时处理受支持账号的每日签到，自动领取奖励，免去每天逐站登录。"
  - title: "🧪 API、模型与 CLI 验证"
    details: "一键测试 API 连通性、模型可用性与 CLI 接入状态，快速排查配置问题。"
  - title: "🔔 公告与任务提醒"
    details: "集中展示已添加站点的各类公告，维护、模型、价格等动态及时提醒；自动签到、WebDAV 自动同步和模型同步的后台计划结果也能及时收到。"
  - title: "🚀 网页录入与一键导出"
    details: "从网页快速识别 Base URL 或 API Key，并一键导出至常用 AI 客户端。"
  - title: "🛠️ 主流 AI 网关支持"
    details: "统一管理 OmniRoute、CLIProxyAPI、New API、Magpie、Sub2API、gpt-load、AxonHub、Claude Code Hub、Octopus、Veloera、DoneHub 自建网关；可用已保存的站点账号或 API 凭据快速添加站点配置，并按站点能力提供模型同步与重定向。"
  - title: "🔐 本地优先与自动同步"
    details: "数据默认保存在浏览器本地；开启加密 WebDAV 自动同步后，可在多台设备间安全同步，换电脑也能接着使用。"

footer: "AGPL-3.0 Licensed | Copyright 2025-present All API Hub"
---

## 介绍

在 AI 时代，为了省钱或体验不同模型，我们往往拥有多个中转站账号。但管理起来却很头疼：余额分散、价格混乱、每天手动签到太累...

**All API Hub 为解决这些问题而生。** 它是你的 AI 资产中心，让管理变得简单、直观且自动化。

## 🎯 你的使用场景

### 👤 我是普通 AI 用户 (新手推荐)
- **我该怎么用？**：[下载并安装扩展](./get-started.md) -> [添加第一个账号](./get-started.md#add-site)
- **我想省钱**：[自动签到获取额度](./auto-checkin.md) -> [跨站模型价格比对](./model-list.md)
- **我想更省事**：[资产变动一眼看清](./balance-history.md) -> [同步账号到其它 AI 工具](./get-started.md#quick-export-sites) -> [接收后台任务通知](./task-notifications.md)

### 🛠️ 我是进阶玩家 (Key 收藏家)
- **密钥管理**：[将独立 URL+Key 保存到 API 凭据库](./api-credential-profiles.md)
- **可用性测试**：[网页 API 测试与客户端兼容性检查](./web-ai-api-check.md)
- **跨端同步**：[配置 WebDAV 加密备份](./webdav-sync.md)

### 👑 我是站点管理员 (站长专区)
- **效率工具**：[在插件内直接管理渠道](./self-hosted-site-management.md) -> [批量同步模型](./managed-site-model-sync.md)
- **配置优化**：[设置模型重定向](./model-redirect.md)
- **安全保障**：[处理 2FA / OTP 验证](./new-api-security-verification.md)

## 🧩 支持的系统架构

不论你用的是哪种架构，我们基本都支持：
- **账号站点兼容架构**：New API, Sub2API, One API, one-hub, Veloera, DoneHub 等。
- **特色账号平台与兼容实现**：[OpenRouter](https://openrouter.ai/)、[AnyRouter](https://anyrouter.top/register?aff=tDKX)、[AgentRouter](https://agentrouter.org/register?aff=TUX6)、[AIHubMix](https://aihubmix.com/?aff=W3DN)、Super-API、v-api、Neo-API 等。
- **自建管理后台**：OmniRoute、CLIProxyAPI、New API、Magpie、Sub2API、gpt-load、AxonHub、Claude Code Hub、Octopus、Veloera、DoneHub 等，用于后台管理，并按站点能力提供迁移和模型同步。

> 如果你在 macOS 上使用 Safari，请先查看 [Safari 安装指南](./safari-install.md)。
> 如果你使用 QQ/360/Brave/Vivaldi/Opera 等浏览器，请查看 [其他浏览器安装指南](./other-browser-install.md)。
> 如果你想了解商店版为什么会晚于 GitHub Release、如何手动检查更新，请查看 [安装渠道与更新说明](./extension-update-install.md)。

<a id="community"></a>
## 💬 社区交流

遇到问题？想分享好用的站点？加入我们的社区：

- [GitHub Discussions](https://github.com/qixing-jk/all-api-hub/discussions)
- [Discord 社区](https://discord.gg/RmFXZ577ZQ)
- [Telegram 群](https://t.me/qixing_chat)
- [QQ 群](https://qm.qq.com/q/ebSCy31Phe)
- **微信群**：扫描下方二维码加入中文群。

<img
  src="../../resources/wechat_group.png"
  alt="All API Hub 微信群二维码"
  style="width: min(280px, 100%);"
/>

<a id="sponsors"></a>
## ❤️ 赞助商

感谢所有赞助者对本项目的支持，这些支持助力项目长期的功能更新与维护。也感谢每一位用户、贡献者和社区伙伴的使用、反馈、测试、分享与贡献。

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://apinebula.cc/ref/97b659cbbcbd035f">
      <img src="../../resources/partners/apinebula.png" alt="APINEBULA">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    APINEBULA 是银河录像局旗下的企业级 AI 聚合平台，通过一个接口提供 Claude、GPT、Gemini 等模型，支持高并发、签订正式合同、对公打款和开票。模型价格低至 0.6 折，6.3 Astra 限时 0.47 折。通过<a href="https://apinebula.cc/ref/97b659cbbcbd035f">此链接</a>注册，充值时填写优惠码 <code>AIHUB</code> 可享九折优惠。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://www.packyapi.ai/register?aff=all-api-hub">
      <img src="../../resources/partners/packycode.png" alt="PackyCode">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    PackyCode 是一家稳定、高效的API中转服务商，提供 Claude Code、Codex、Gemini 等多种中转服务。PackyCode
    为本软件的用户提供了特别优惠，使用<a href="https://www.packyapi.ai/register?aff=all-api-hub">此链接</a>注册并在充值时填写"all-api-hub"优惠码，首次充值可以享受9折优惠（<a href="./sponsor-guides/packycode.md">使用教程</a>）！
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">
      <img class="sponsor-logo-small" src="../../resources/partners/sidrune-ai.png" alt="Sidrune AI">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    <a href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">Sidrune AI（星言 AI）</a> 由香港资管公司孵化，服务全球 100+ 家企业，注册用户超 8 万，每月处理超 5 万亿 Token。自营 GPT 和 Claude 逆向号池，企业客户 GPT 低至 0.0865×，CC Max 低至 0.865×。注册即领 $3。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">
      <img src="../../resources/partners/modelflare.png" alt="Modelflare">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    <a href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">Modelflare</a> 由美国 Havenbyte LLC 运营，主打满血稳定不掺水，低成本使用 GPT、Claude、Gemini、Grok 及图片、视频等 80+ 模型，部分 OpenAI 分组还享缓存补偿。单笔充值 US$20 可解锁 GPT 0.015 倍特惠分组，US$50 可解锁 Claude 0.1 倍特惠分组。专属链接注册即送 US$0.25。支持全球（含中国大陆）正规商务合作及企业咨询。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://apione.ai/?source=all-api-hub">
      <img src="../../resources/partners/apione.png" alt="APIONE">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    感谢 <a href="https://apione.ai/?source=all-api-hub">APIONE</a> 对本项目的赞助！还在为模型掺水、提示词注入、上游不稳定而烦恼？APIONE 坚持 0 掺水、0 注入，支持 Claude、GPT、Gemini 等主流模型，兼容 Claude Code、Codex 等 AI 编程工具。欢迎各大中转站个人用户接入，提供专属代理价格，量大更优惠！
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://sui-xiang.com/">
      <img src="../../resources/partners/suixiang.jpg" alt="随想AI中转站">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    随想AI中转站 是一家可靠高效的 API 中继服务提供商，提供 Claude、Codex、Gemini 等的中继服务。注重隐私的中转站无数据倒卖无模型掺水，隐私，透明，极速售后。新账户注册每日签到就送 0.5 元测试额度，充值额度 1:1，无需订阅，按量付费。多线路冗余、跨区域容灾、自动故障切换，长链路 SSE 不中断。99.9% 可用性，关键调用从不掉队。欢迎通过<a href="https://sui-xiang.com/">此链接</a>了解和使用（<a href="./service-guides/suixiang.md">使用教程</a>）。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://noonoo.ai/login?aff=Y3u6">
      <img src="../../resources/partners/noonoo-ai.jpg" alt="noonoo.ai">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    noonoo.ai 是面向开发者与企业的一站式 AI API 服务平台，提供 Claude、GPT、Gemini 等主流模型接入，兼容 OpenAI 与 Anthropic API 协议。平台以低价、稳定、易接入为核心，多款 Claude 模型价格低至官方标价约 0.75 折，部分 GPT 模型输入或输出单价低至官方标价约 0.7 折，帮助用户降低调用成本，为智能编程、AI 应用与自动化工作流提供稳定可靠的模型服务。欢迎访问 <a href="https://noonoo.ai/login?aff=Y3u6">noonoo.ai</a> 了解和使用。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor">
  <div class="readme-sponsor-logo">
    <a href="https://kejicode.com/register?aff=ALLAPIHUB26">
      <img class="sponsor-logo-small" src="../../resources/partners/kejicode.png" alt="KejiCode">
    </a>
  </div>
  <p class="readme-sponsor-copy">
    <a href="https://kejicode.com/register?aff=ALLAPIHUB26">KejiCode</a> — 高质不降智，倍率明码标价，充值 1:1。GPT 特价 0.12x、主力 0.22x、旗舰高速 0.32x，独家 GPT 破甲专线 0.35x、Ultrafst 破甲 0.50x。Claude 特惠 0.12x 起，kiro 企业 0.60x，ccmax 满血 1.50x。国模专属倍率低至 0.15x，Kimi 0.28x 起、K3.2 Flash 官转 0.60x、DeepSeek 0.28x 起、GLM 特惠 0.15x。Gemini Ultra 0.80x，真 4K 生图 ¥0.03/张。支持支付宝、微信支付，可开发票。
  </p>
</div>

<hr class="readme-sponsor-divider">

<div class="readme-sponsor readme-sponsor-featured">
  <p class="readme-sponsor-banner">
    <a href="https://dis.chatdesks.cn/chatdesk/hsyqallapihub.html">
      <img src="../../resources/partners/volcengine.png" alt="火山引擎方舟 Coding-Plan">
    </a>
  </p>
  <p class="readme-sponsor-copy">
    <strong>火山引擎方舟 Coding-Plan</strong> 是字节跳动推出的开发者生产力计划。Lite 套餐仅需 <strong>9.9 元/月</strong>，即可使用豆包、DeepSeek、GLM 等主流模型，适配 Cursor、Claude Code、Windsurf 等 IDE 工具，并提供模型自动切换体验。现在通过<a href="https://dis.chatdesks.cn/chatdesk/hsyqallapihub.html">活动链接</a>加入，还可享受好友邀请返利及首单优惠。
  </p>
</div>

<hr class="readme-sponsor-divider">
