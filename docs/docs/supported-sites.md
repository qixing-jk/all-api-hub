# 支持的站点列表

> All API Hub 主要支持两类对象：一类是你日常登录和使用的中转站 / 管理面板，另一类是你自己搭建、希望在插件里继续管理的后台系统。

## 日常可添加和管理的站点

下面这些是用户最常见、也最适合通过 All API Hub 统一管理的站点类型，涵盖开源分发架构、商业中转服务与独立平台。

### 账号站点兼容架构

支持基于主流开源大模型 API 管理分发系统及其衍生或二开版本搭建的站点：

| 站点 / 系统   | 站点介绍                                                                                                                                                                                                                                                                                                                                                                                                  | 官方链接                                                                                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New API       | 统一的 AI 模型聚合与分发中心。                                                                                                                                                                                                                                                                                                                                                                            | [官网](https://www.newapi.ai/) / [GitHub](https://github.com/QuantumNous/new-api)                                                                                |
| Sub2API       | Sub2API-CRS2 一站式开源中转服务，让 Claude、OpenAI、Gemini、Antigravity 订阅统一接入，支持拼车共享，更高效分摊成本，原生工具无缝使用。AI-ROUTER 也基于 Sub2API。 | [GitHub](https://github.com/Wei-Shaw/sub2api)                                                                                                                    |
| One API       | LLM API 管理与分发系统，支持 OpenAI、Azure、Anthropic Claude、Google Gemini、DeepSeek 等主流模型，统一 API 适配，可用于 Key 管理与二次分发。                                                                                                                                                                                                                                                              | [GitHub](https://github.com/songquanpeng/one-api)                                                                                                                |
| one-hub       | OpenAI 接口管理与分发系统，改自 songquanpeng/one-api，支持更多模型，加入统计页面，并完善非 OpenAI 模型的函数调用。                                                                                                                                                                                                                                                                                        | [官网](https://one-hub.xiao5.info/) / [GitHub](https://github.com/MartialBE/one-hub)                                                                             |
| Veloera       | 本项目已停止维护。                                                                                                                                                                                                                                                                                                                                                                                        | [GitHub](https://github.com/Veloera/Veloera)                                                                                                                     |
| VoAPI / VoAPI v2 | 新版 VoAPI 公益站是基于原 VoAPI 二次开发的新一代 AI 模型管理与分发系统，兼顾旧版本部署兼容性。 | [GitHub](https://github.com/VoAPI/VoAPI) |
| DoneHub       | 本项目是基于 one-hub 二次开发而来的。                                                                                                                                                                                                                                                                                                                                                                     | [GitHub](https://github.com/deanxv/done-hub)                                                                                                                     |
| Shell API | 基于 One API 开发的 AI 模型 API 管理与分发系统。 | [公开仓库](https://github.com/akl7777777/shell-api) |
| Super-API     | Super-Api 全新 AI 模型接口管理与分发系统，基于 NewAPI 开发。 | [GitHub](https://github.com/SuperAI-Api/Super-API) |
| PM-Plan | 从零实现的开源 Token Plan 分发平台，按套餐档位与渠道授权分配模型访问权限。 | [仓库](https://github.com/gh7mk2l2/pm-plan) · [主站](https://plan.pmcat.top/) |
| API易 | 采用 Shell API 兼容协议的商业 AI 模型中转服务。 | — |
| ModelFlare    | 基于 New API 衍生的高性能 AI 模型中转平台。 | — |
| v-api         | 基于 one-api 二开的功能强大的中转平台。                                                                                                                                                                                                                                                                                                                                                                   | 暂无                                                                                                                                                             |
| Qulink | 采用 New API 兼容账号体系的积分制模型中转平台。 | — |
| Weiwan | 按模型调用次数收取点数的 AI 中转平台，Mujian 和 Manliao 也采用这一架构。 | — |
| Luna AI | 基于 Sub2API 的 AI 模型中转平台，提供模型广场和积分系统。 | — |

### 独立平台与商业中转服务

支持具有独立账号体系、专有控制台或定制化 API 的 AI 模型平台与中转服务：

| 站点 / 系统   | 站点介绍                                                                                                                                                                                                                                                                                                                                                                                                  | 官方链接                                                                                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenRouter    | 独立 AI 模型聚合平台，通过统一 API 接入多家模型供应商。 | [官网](https://openrouter.ai/) / [文档](https://openrouter.ai/docs) / [使用教程](./service-guides/openrouter.md)                                                 |
| Kimi 开放平台 | Kimi（Moonshot）官方开放平台；国际站与中国站使用各自独立的账号体系。 | [国际站](https://platform.kimi.ai/) / [中国站](https://platform.kimi.com/) |
| AnyRouter     | Claude Code 中转站 · 零门槛 · 免费 $50                                                                                                                                                                                                                                                                                                                                                                    | [文档](https://docs.anyrouter.top/) / [官网](https://anyrouter.top/register?aff=tDKX)                                                                            |
| AgentRouter   | AI API 路由与中转服务平台。                                                                                                                                                                                                                                                                                                                                                                               | [官网](https://agentrouter.org/register?aff=TUX6)                                                                                                                |
| AIHubMix      | 独立 AI API 聚合平台，提供模型 API 和独立的账户控制台。 | [官网](https://aihubmix.com/?aff=W3DN) / [API 文档](https://docs.aihubmix.com/cn/api/Cli) / [使用教程](./sponsor-guides/aihubmix.md) |
| 老张 API      | 商业 AI 模型 API 中转服务，提供默认、国内/备用、欧美直连和 CF-CDN 四个入口，使用同一套账号。 | — |
| Dahl          | 按 Token 额度使用的 AI 推理服务，提供模型 API 与账户控制台。 | — |
| FoxCode       | 面向开发者的 AI 编程模型中转与订阅服务平台。 | — |
| 肖恩 AI | 基于 CharityAPI 的独立 AI 公益服务平台，提供模型接口与账号控制台。 | — |
| Cubence       | 商业 AI 模型 API 服务平台，提供模型调用、分组与额度管理。 | — |
| RightCode     | 商业 AI Agent 中转服务，right.codes 与 rightapi.ai 为同一服务的入口。 | — |
| Grsai         | 商业 AI 模型聚合中转服务，grsai.com 与 grsai.ai 为同一服务的入口。 | — |
| FreeModel     | 提供模型 API、储值额度与订阅套餐的独立 AI 服务平台。 | — |
| SharedChat    | 专注于 Codex 与 Vibe Code 拼车共享与配额管理的 AI 服务平台。 | — |
| WONG公益站    | 暂无稳定公开站点介绍。                                                                                                                                                                                                                                                                                                                                                                                    | 暂无稳定公开官方链接                                                                                                                                             |
| Krill AI | 独立商业 AI 模型中转平台，提供模型接口与账号控制台。 | — |
| EMRank | 嵌入与重排序模型的独立网关服务，提供模型 API、账号控制台与签到。 | [官网](https://emrank.tech/) / [文档](https://docs.emrank.tech) |
| RelayFor      | 独立 AI 公益服务平台，提供模型接口与账号控制台。 | [官网](https://relayfor.xyz/) |
| Daya API | 统一 AI API 接入平台，聚合多家模型供应商，提供模型接口、独立密钥与额度管理。 | — |
| PM-API | 公益 AI 模型中转站（PM-API），提供模型接口、令牌密钥管理、兑换码与每日签到；pmcat.top 与 pap.pmcat.top 为同一程序的两个部署。 | [主站](https://pmcat.top/) |
| Requesty | 托管式 LLM 网关，提供统一模型路由、预付余额与密钥管理。 | [官网](https://app.requesty.ai/) / [文档](https://docs.requesty.ai/) |
| Vercel AI Gateway | Vercel 官方 AI 模型网关，通过统一 API Key 接入多家模型供应商，提供额度、请求日志与预算管理。 | [官网](https://vercel.com/ai-gateway) / [文档](https://vercel.com/docs/ai-gateway) |
| Novita AI | 面向开发者与 Agent 的 AI 模型 API 云平台，提供 OpenAI/Anthropic 兼容接口与密钥管理。 | [官网](https://novita.ai/) / [文档](https://docs.novita.ai/) |
| AI/ML API | 独立 AI 模型聚合网关，提供统一模型接口、账号控制台与密钥管理。 | [官网](https://aimlapi.com/) / [文档](https://docs.aimlapi.com/) |
| NanoGPT | 独立的 AI 模型聚合平台，聚合多家供应商的模型，提供统一 API 与账户控制台。 | — |
| BananaRouter | 以 Gemini 图像模型为重点的统一 API 网关，提供余额、用量、令牌与分组计价管理。 | [官网](https://bananarouter.com/) |
| TeamoRouter | 面向编程客户端与 Agent 的独立 AI 模型路由网关，提供预付余额、用量统计与密钥管理。 | [官网](https://teamorouter.com/) / [文档](https://teamorouter.com/docs/api-integration) |
| Refable AI | 托管式 AI 模型中转平台，提供多协议兼容接口、账号余额与原生密钥管理。 | — |
| MidCode | 独立 AI API 聚合网关，提供多协议模型接口、积分计费、分组路由与密钥管理。 | [主站](https://midcode.cc/) |
| Router Park | 提供 AI 模型接口和开发者论坛的独立中转平台。 | [官网](https://routerpark.com/) |
| GPT-GOD | 提供多模型对话和 OpenAI、Anthropic 兼容 API 的独立平台。 | [官网](https://gptgod.online/) |
| NofxOne | 提供按积分计费的 AI 模型 API 和开发者接入工具。 | [官网](https://nofxone.com/) |
| WorkBuddy | 腾讯推出的 AI 办公助手，可协助处理文档、分析数据和执行日常任务。 | [官网](https://www.workbuddy.cn/) |
| APIONE | 统一接入对话、图像和视频模型。在同一浏览器登录个人工作区后即可识别和刷新。扩展通过临时标签页读取个人美元余额，不合并套餐额度和团队余额。支持管理个人 API 密钥、浏览模型广场参考价、复制邀请链接和查看公告。请在创建时保存完整密钥。 | [官网](https://apione.ai/) |
| TrustedRouter | 通过一个 OpenAI 兼容 API 接入多家模型供应商的模型网关，提供预付余额与密钥管理。 | [官网](https://trustedrouter.com/) / [文档](https://trustedrouter.com/docs) |

## ❤️ 推荐赞助站点

如果你正在寻找稳定、高效且兼容性良好的 AI 中转服务，可以尝试我们的合作伙伴：

<div class="sponsor-list">
  <section class="sponsor-item">
    <a class="sponsor-logo" href="https://apinebula.cc/ref/97b659cbbcbd035f">
      <img src="../../resources/partners/apinebula.png" alt="APINEBULA">
    </a>
    <p>
      <strong>APINEBULA</strong> 是银河录像局旗下的企业级 AI 聚合平台，通过一个接口提供 Claude、GPT、Gemini 等模型，支持高并发、签订正式合同、对公打款和开票。模型价格低至 0.6 折，6.3 Astra 限时 0.47 折。通过<a href="https://apinebula.cc/ref/97b659cbbcbd035f">此链接</a>注册，充值时填写优惠码 <code>AIHUB</code> 可享九折优惠。
    </p>
  </section>

  <hr>

  <section class="sponsor-item">
    <a class="sponsor-logo" href="https://www.packyapi.ai/register?aff=all-api-hub">
      <img src="../../resources/partners/packycode.png" alt="PackyCode">
    </a>
    <p>
      <strong>PackyCode</strong> 提供 Claude Code、Codex、Gemini 等多种中转服务。使用<a href="https://www.packyapi.ai/register?aff=all-api-hub">此链接</a>注册并在充值时填写 "all-api-hub" 优惠码，首次充值可享 <strong>9 折优惠</strong>（<a href="./sponsor-guides/packycode.md">使用教程</a>）。
    </p>
  </section>

  <hr>

  <section class="sponsor-item">
    <a class="sponsor-logo" href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">
      <img class="sponsor-logo-small" src="../../resources/partners/sidrune-ai.png" alt="Sidrune AI">
    </a>
    <p>
      <strong><a href="https://cn.sidrune.ai/register?source=allapihub&campaign=allapihub_2612_sponsor">Sidrune AI（星言 AI）</a></strong> 由香港资管公司孵化，服务全球 100+ 家企业，注册用户超 8 万，每月处理超 5 万亿 Token。自营 GPT 和 Claude 逆向号池，企业客户 GPT 低至 0.0865×，CC Max 低至 0.865×。注册即领 $3。
    </p>
  </section>

  <hr>

  <section class="sponsor-item">
    <a class="sponsor-logo" href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">
      <img src="../../resources/partners/modelflare.png" alt="Modelflare">
    </a>
    <p>
      <strong><a href="https://modelflare.dev/sign-up?utm_source=github&utm_campaign=apihub">Modelflare</a></strong> 由美国 Havenbyte LLC 运营，主打满血稳定不掺水，低成本使用 GPT、Claude、Gemini、Grok 及图片、视频等 80+ 模型，部分 OpenAI 分组还享缓存补偿。单笔充值 US$20 可解锁 GPT 0.015 倍特惠分组，US$50 可解锁 Claude 0.1 倍特惠分组。专属链接注册即送 US$0.25。支持全球（含中国大陆）正规商务合作及企业咨询。
    </p>
  </section>

  <hr>

  <section class="sponsor-item">
    <a class="sponsor-logo" href="https://apione.ai/?source=all-api-hub">
      <img src="../../resources/partners/apione.png" alt="APIONE">
    </a>
    <p>
      感谢 <strong><a href="https://apione.ai/?source=all-api-hub">APIONE</a></strong> 对本项目的赞助！还在为模型掺水、提示词注入、上游不稳定而烦恼？APIONE 坚持 0 掺水、0 注入，支持 Claude、GPT、Gemini 等主流模型，兼容 Claude Code、Codex 等 AI 编程工具。欢迎各大中转站个人用户接入，提供专属代理价格，量大更优惠！
    </p>
  </section>

  <hr>

  <section class="sponsor-item">
    <a class="sponsor-logo" href="https://sui-xiang.com/">
      <img src="../../resources/partners/suixiang.jpg" alt="随想AI中转站">
    </a>
    <p>
      <strong>随想AI中转站</strong> 可靠高效的 API 中继服务提供商，提供 Claude、Codex、Gemini 等中继服务，支持 1:1 按量充值、每日签到测试额度、多线路冗余、跨区域容灾和自动故障切换。欢迎通过<a href="https://sui-xiang.com/">此链接</a>了解和使用（<a href="./service-guides/suixiang.md">使用教程</a>）。
    </p>
  </section>

  <hr>

  <section class="sponsor-item">
    <a class="sponsor-logo" href="https://noonoo.ai/login?aff=Y3u6">
      <img src="../../resources/partners/noonoo-ai.jpg" alt="noonoo.ai">
    </a>
    <p>
      noonoo.ai 是面向开发者与企业的一站式 AI API 服务平台，提供 Claude、GPT、Gemini 等主流模型接入，兼容 OpenAI 与 Anthropic API 协议。平台以低价、稳定、易接入为核心，多款 Claude 模型价格低至官方标价约 0.75 折，部分 GPT 模型输入或输出单价低至官方标价约 0.7 折，帮助用户降低调用成本，为智能编程、AI 应用与自动化工作流提供稳定可靠的模型服务。欢迎访问 <a href="https://noonoo.ai/login?aff=Y3u6">noonoo.ai</a> 了解和使用。
    </p>
  </section>

  <hr>

  <section class="sponsor-item">
    <a class="sponsor-logo" href="https://kejicode.com/register?aff=ALLAPIHUB26">
      <img class="sponsor-logo-small" src="../../resources/partners/kejicode.png" alt="KejiCode">
    </a>
    <p>
      <a href="https://kejicode.com/register?aff=ALLAPIHUB26">KejiCode</a> — 高质不降智，倍率明码标价，充值 1:1。GPT 特价 0.12x、主力 0.22x、旗舰高速 0.32x，独家 GPT 破甲专线 0.35x、Ultrafst 破甲 0.50x。Claude 特惠 0.12x 起，kiro 企业 0.60x，ccmax 满血 1.50x。国模专属倍率低至 0.15x，Kimi 0.28x 起、K3.2 Flash 官转 0.60x、DeepSeek 0.28x 起、GLM 特惠 0.15x。Gemini Ultra 0.80x，真 4K 生图 ¥0.03/张。支持支付宝、微信支付，可开发票。
    </p>
  </section>

  <hr>

  <section class="sponsor-item sponsor-item-featured">
    <a href="https://dis.chatdesks.cn/chatdesk/hsyqallapihub.html">
      <img src="../../resources/partners/volcengine.png" alt="火山引擎方舟 Coding-Plan">
    </a>
    <p>
      <strong>火山引擎方舟 Coding-Plan</strong> 字节跳动旗下开发者生产力计划，Lite 套餐 <strong>9.9 元/月</strong>起，支持豆包、DeepSeek、GLM 等主流模型，适配 Cursor、Claude Code、Windsurf 等 IDE 工具。通过<a href="https://dis.chatdesks.cn/chatdesk/hsyqallapihub.html">活动链接</a>加入，可享受好友邀请返利及首单优惠。
    </p>
  </section>

  <hr>


</div>

## 已兼容但公开资料较少的变体

以下兼容类型目前也在插件支持范围内，但公开官方资料相对有限，通常见于私有部署、闭源分支或特定站点品牌化版本：

- `Neo-API`
- `RIX_API`

这类系统如果没有稳定公开主页，这里就不额外给出链接；是否可用通常取决于目标站点是不是常见兼容版本。

## 你可以接入并继续管理的自建后台

如果你自己也在搭建后台系统，All API Hub 还支持把当前站点导入到你选中的后台里，便于继续做后续管理。

| 后台系统                                          | 站点介绍                                                                                                                           | 官方链接                                                                                     |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [OmniRoute](./omniroute-integration.md)           | 自建 AI 网关，内置大量 provider，支持作用域访问令牌与连接级上游地址覆盖。                                                          | [GitHub](https://github.com/cheaper-inference/OmniRoute)                                          |
| [CLIProxyAPI](./cliproxyapi-integration.md)       | 将 Gemini CLI、Antigravity、ChatGPT Codex、Claude Code、Qwen Code、iFlow 封装为兼容 OpenAI / Gemini / Claude / Codex 的 API 服务。 | [文档](https://help.router-for.me/) / [GitHub](https://github.com/router-for-me/CLIProxyAPI) |
| New API                                           | 统一的 AI 模型聚合与分发中心。                                                                                                     | [官网](https://www.newapi.ai/) / [GitHub](https://github.com/QuantumNous/new-api)            |
| Magpie | 面向 AI 编程工具的模型网关，可从菜单栏为 Codex、Claude Code 等工具切换模型服务。 | [GitHub](https://github.com/yetone/magpie)                                                   |
| Sub2API                                           | Sub2API-CRS2 一站式开源中转服务，让 Claude、OpenAI、Gemini、Antigravity 订阅统一接入，支持拼车共享与原生工具使用。                 | [GitHub](https://github.com/Wei-Shaw/sub2api)                                                |
| [gpt-load](./gpt-load-integration.md)             | 自建 AI 网关（Go 编写），分组即渠道驱动＋密钥池，架构轻量、内置驱动丰富。                                                          | [GitHub](https://github.com/tbphp/gpt-load)                                                  |
| AxonHub                                           | 开源 AI Gateway，可通过任意 SDK 调用 100+ LLM，内置故障切换、负载均衡、成本控制与全链路追踪。                                      | [官网](https://axonhub.onrender.com/) / [GitHub](https://github.com/looplj/axonhub)          |
| Claude Code Hub                                   | 面向团队的多供应商 AI API 代理与运营平台，统一接入 Claude、OpenAI Compatible、Codex 与 Gemini，并支持弹性调度、监控与价格管理。    | [GitHub](https://github.com/ding113/claude-code-hub)                                         |
| Octopus                                           | 面向个人的 LLM API 聚合服务。                                                                                                      | [GitHub](https://github.com/bestruirui/octopus)                                              |
| Veloera                                           | 本项目已停止维护。                                                                                                                 | [GitHub](https://github.com/Veloera/Veloera)                                                 |
| DoneHub                                           | 本项目是基于 one-hub 二次开发而来的。                                                                                              | [GitHub](https://github.com/deanxv/done-hub)                                                 |

### 同站点多密钥批量导入

批量导入时可选择“每个密钥新建一个渠道”或“同站点密钥合并到一个新渠道”，并按目标管理站点连接记住选择。合并预览显示来源密钥、最终资源数量和模型并集；模型权限不同只会提示，由用户决定是否合并，调度由目标网关负责。实际推理地址（包含路径）或原生渠道类型不同的密钥仍分开创建。

| 管理站点 | 合并导入范围 |
| --- | --- |
| Magpie | 支持合并新建，也支持向同地址、同协议的已有渠道追加缺失密钥 |
| New API、Octopus、gpt-load | 支持原生多密钥资源创建 |
| AxonHub | 使用普通 API key 的渠道类型 |
| CLIProxyAPI | `openai-compatibility` 资源 |
| Sub2API、OmniRoute、Claude Code Hub、Veloera、DoneHub | 当前仍独立创建 |

Magpie 还支持“优先添加到已有渠道”：同地址且协议相同的渠道只有一个时自动选中，有多个时由用户选择，也可改为新建。已有渠道保留名称、配置和模型设置，只通过原生密钥接口添加缺失密钥；没有匹配渠道时合并新建。提交前重新读取目标，地址或协议已变化时停止追加。部分成功或结果不确定时，请先检查目标站点再重新导入。

## 相关文档

- [支持的导出工具列表](./supported-export-tools.md)
- [赞助商使用教程](./sponsor-guides.md)
- [快速导出站点配置](./quick-export.md)
- [自建站点管理](./self-hosted-site-management.md)
- [自建站点模型同步](./managed-site-model-sync.md)
