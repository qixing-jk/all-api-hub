# 全站时间展示审查

审查日期：2026-11-28。范围：当前 `src/` 中用户可见的时间、生成展示文本的服务、共享组件及其消费者。按字段语义逐项判定，不以是否调用旧格式化函数作为唯一依据。2026-11-29 刷新至 `c02925879e` 后，模型日期格式化修正随主线迁入 `useModelDisplayFactText`，保留原有日期回归测试。

主验收入口：[验收报告](artifacts/acceptance.md)。原始命中、失败与成功测试日志、构建标识和截图保留在 [full-audit](artifacts/full-audit/)。代码审查覆盖不等于逐页浏览器验收，具体视觉缺口在验收报告中列出。

## 规则

| 类别 | 判定 | 展示 |
| --- | --- | --- |
| 普通事件 | 用户需要知道发生多久、较早时是哪一天 | 不足 7 个完整日用相对时间；达到 7 日用 `MM/DD HH:mm`；跨年加年份；未来时间直接用具体时间 |
| 新鲜度 | 用户判断数据、验证或同步是否仍可信 | 始终相对时间，页面每分钟和恢复焦点时更新 |
| 截止、计划、重置 | 用户需要知道准确边界 | 具体日期和时间，保留秒、供应商时区等已有精度 |
| 日历语义 | 本来就是某天、月份、统计区间或周期 | 日期、日期区间、星期/时刻；不转成“多久前” |
| 诊断、交易与导出 | 需要精确核对证据，或输出离开页面后仍应有意义 | 保留完整时间 |
| 时长与倒计时 | 表示持续多久或还剩多久 | 保留秒、毫秒、分钟等单位；不当作时间点 |

普通事件和新鲜度通过 `DateTime` 提供悬停、键盘聚焦、点击查看完整时间；已有富文本提示内部使用 inline disclosure，同时列出年龄和精确时间，避免嵌套交互控件。已知毫秒值显式构造 `Date`，避免旧秒/毫秒启发式影响早期时间。未知、无效、零值保留缺省文案，不产生可交互的假日期。

## 逐项决定

下表按字段而非仅按页面判定。同一文件中的时间可能采用不同规则。

| 入口 / 源码 owner | 字段及决定 | 本轮结果 |
| --- | --- | --- |
| [DateTime](../../src/components/DateTime.tsx)、`useCurrentTime`、`timeDisplay` | 默认、相对、精确三种模式；单页共享时钟；精确值可访问 | 复核边界、语言、无效值与刷新；新增已有提示内的非交互展示；复审修复 tick 间新数据误显示未来，渲染时读取当前时间 |
| Popup `UpdateTimeAndWarning` | 最近更新：新鲜度 | 迁移共享组件，移除单独刷新定时器；保留站点筛选操作 |
| `SiteInfoDetails` | 账户创建：普通事件；原生 title：精确详情 | 已覆盖，复核 |
| `DedupeAccountCard` | 创建/编辑：普通事件；同步：新鲜度 | 已覆盖，复核 |
| `SuspectedDuplicatesList` | 最近同步：新鲜度 | 已覆盖，复核 |
| `SiteInfoHealthIndicator` | 健康状态提示的最近同步：新鲜度 + 提示内完整时间 | 本轮补齐，无嵌套 tooltip |
| `SiteInfoCheckInIndicators` | 过期状态的观察时间、失败尝试时间、上次已知结果：精确 | 有意保留：这些时间只出现在状态说明/操作标签内，用于辨认跨日签到证据和失败先后，并非列表中的独立日期列 |
| `FinancialObservationTime` → `FinancialTotalsPopover`、`BalancePositionDetails`、`AccountConsumptionDetails` | 当前/保留金额的观察年龄：新鲜度 | 已覆盖；沿共享组件复核所有消费者 |
| `FinancialBalanceDisplay` | 金额完整值提示中的观察时间：新鲜度 + 精确详情 | 本轮补齐，inline disclosure 不影响点击刷新 |
| `BalanceDisplay` | 陈旧站点日读数的观察年龄：新鲜度；`reportedDay`：日历日 | 本轮修正观察年龄；站点报告日期独立保留 |
| `BalanceDisplay` | 参考金额 title 中的观察时间：精确详情 | 有意保留原生详情 |
| `AccountAllowanceDetails` | “更新于”：新鲜度 | 本轮补齐 |
| `AccountAllowanceDetails`、`BalancePositionDetails` | 开发模式技术详情的各 operand/source 观察时间：精确 | 有意保留：区分多个来源、操作数证据的采集时间 |
| `AccountAllowanceDetails`、`BalancePositionDetails` | 有效期、开始、重置：截止/计划；供应商未知时区文本：原样 | 有意保留；不猜时区或把供应商原文改为本地时间 |
| `AccountBalanceSummary` | “统计截至” `window.end`：区间边界 | 保留供应商时区下的时刻，不误标为最后同步 |
| `ObservationWindow` | 区间起止、截至点、重置：日历/边界 | 保留区间和时区 |
| `ProviderDayUsageSummary` | `reportedDay`/窗口：日历；缺少日历信息时的 `observedAt`：新鲜度 | 已覆盖，复核 |
| `NewApiTokenRecovery` | 可选择令牌的创建时间：精确 | 有意保留：用于辨认同名候选令牌，位于 radio label，不添加拦截选中操作的时间控件 |
| `Sub2ApiRefreshTokenFields` | 登录令牌有效期：截止 | 保留完整时间 |
| `ApiCredentialProfileListItem` | 创建/编辑：普通事件；用户输入的到期日期：日历日 | 已覆盖；到期日期本身是 date picker 的日粒度约定，不补造时分秒 |
| `ApiCredentialProfileTelemetryDetails` | 最近同步、陈旧余额观察：新鲜度 | 已覆盖；复审显式保留同步时间的毫秒单位，测试分别核对同步和保留观察的所属行 |
| `ApiCredentialProfileQuotaMeters` | 窗口/操作数观察：新鲜度；重置：倒计时 + 精确提示 | 复审补齐重置时间的键盘聚焦和点击提示；未来/已过重置边界均有组件及 Chrome 回归 |
| `ApiCredentialProfileAllowanceBadge`、`apiCredentialAllowance`、`apiCredentialTelemetryFormatting` | 重置倒计时、预计可用天数、预算周期：时长/周期 | 保留，已有 allowance clock 负责刷新 |
| `VerificationHistorySummary` | 最近验证：新鲜度 | 本轮迁移共享时钟和可访问的精确提示；消费者包括账户/密钥/凭证/模型及 CLI 验证入口 |
| `VerificationDialogHeader` | 验证弹窗的已保存验证时间：新鲜度 | 本轮补齐，复用内容脚本现有 tooltip portal scope |
| `PelicanStatus` | 已保存绘图验证：新鲜度 | 本轮补齐 |
| `VerificationGenerationOutput`、`VerificationGenerationMetricsView`、`VerificationStatusBadge`、`VerificationHistoryBadge`、`QuestionAnswerPanel`、`BatchVerifyModelsDialog` | 执行耗时、首输出耗时、延迟：时长 | 保留毫秒/秒及运行中的实时计时 |
| `AutoCheckin/StatusCard` | 最近执行：新鲜度；下次每日/重试执行：计划 | 已覆盖，复核 |
| `ResultsTableRow`、`AccountSnapshotTableRow` | 单次签到结果：普通事件 | 已覆盖；排序仍按数值时间 |
| `CheckinAwards` | 奖励来源/明细中的观察时间：精确证据；有效期：截止 | 有意保留，与交易/奖励核对明细一致 |
| `CheckInFeedback/FeedbackForm` | 反馈中的执行时间：精确 | 有意保留：定位要报告的失败，反馈导出的 ISO 时间不变 |
| `ManagedSiteModelSync/OverviewCard` | 最近执行：新鲜度；下次计划：精确 | 已覆盖，复核 |
| `ManagedSiteModelSync/StatisticsCard` | 批次开始/结束：普通事件；durationMs：时长 | 已覆盖，复核 |
| `ManagedSiteModelSync/ResultsTable` | 单条完成时间：普通事件 | 已覆盖，复核 |
| `ManagedResourceAdvancedProjectionField` | 上游模型上次检测：新鲜度，协议单位秒 | 本轮补齐；缺失值仍为“从未检测” |
| `KeyResourceFactList`、`accountKeyResourcePresentation` | 原生密钥创建：普通事件；最后使用：新鲜度 | 本轮以 typed timestamp 传给 UI；不在投影中冻结相对字符串 |
| `accountKeyResourcePresentation` | 原生密钥到期：精确截止 | 本轮修正原来的仅日期显示，保留到秒；never/unknown 保留专用文案 |
| `openRouterKeyResourceCard` | 原生 ISO 创建/编辑：普通事件；到期：精确 | 本轮补齐；未知/不可解析原文保持供应商事实，不按未知字段名猜语义 |
| `nativeKeyResourceFieldPolicy`、`openRouterKeyResourceFieldPolicy` | 只读到期和编辑提示中的到期：精确 | 有意保留 |
| `NativeResourceField`、`useAccountKeyResourceEditorDraft` | datetime-local：编辑具体时刻 | 保留；未更改值时仍保留原始秒 |
| `UsageHistorySyncStateTable` | 最近同步：新鲜度 | 已覆盖；排序按数值 |
| `WebDAVAutoSyncSettings` | 最近同步：新鲜度 | 已覆盖，复核 |
| `ImportSection` → `backupCodec` | 待导入备份的生成时间：精确 | 有意保留：确认恢复的是哪次备份 |
| `OverviewAutoCheckinPanel`、`automationOverview`、automation 文本 owner | 最近运行/检查/同步：新鲜度；计划：精确 | 已覆盖；摘要也随共享时钟更新 |
| `OverviewUsageSnapshot` | 观察：新鲜度；报告日期与窗口：日历 | 已覆盖，复核 |
| `SiteAnnouncementCard` | 发布时间/首次发现：普通事件 | 已覆盖；无效发布时间回落与排序共用 selector |
| `SiteAnnouncementsStatusAlert` | 上次检查：新鲜度 | 已覆盖，复核 |
| `FinancialHistoryRecords` | 交易发生、历史采样、原始观察、有效期：精确 | 有意保留：账目与历史快照需要精确对照，采样时间和原始观察时间不混合 |
| `FinancialHistoryAmounts` | 历史金额完整时间 title：精确详情 | 有意保留 |
| `BalanceHistoryOverview`、`BalanceHistoryTrend`、`BalanceHistoryBreakdown`、`BalanceHistoryFilterSheet`、`BalanceHistoryDateField` | 统计日期、区间、图轴、筛选日：日历 | 保留日期语义 |
| `useBalanceHistoryReporting`、`useUsageAnalyticsExport`、`ImportExport/utils` | 报表导出区间、备份文件名、生成时间：固定日期/完整时间 | 有意保留，导出后不能随阅读时间漂移 |
| `UsageAnalyticsFiltersCard`、`useUsageAnalyticsCharts`、`dayKeys` | 过滤日期、趋势时间轴：日历 | 保留；UTC day key 不转本地时间点 |
| `ModelPresentationFacts`、`useModelDisplayFactText` | 发布日、知识截止日：日历；价格时段：时刻 | 保留；本轮修复完整 ISO 发布日期导致 `Invalid time value`，非法日期显示缺省值 |
| `ModelPricingSchedule` | 星期、供应商定价时段：周期/日历 | 保留时区和原生时刻 |
| `PricingScenarioControls`、`pricingScenario` | “在此时刻计价”的输入/摘要：精确 | 保留，影响价格条件判断 |
| `pricingDiagnostics` | 诊断 generatedAt：ISO | 保留机器可重现的时间 |
| `LogHistoryDialog` | 日志 timestamp：精确 | 有意保留用于故障关联，不变成分钟级年龄 |
| `ProtectionBypassHistoryDialog/Row` | 绕过事件开始/结束：精确诊断；duration：时长 | 有意保留；行标题位于展开按钮内，避免额外时间控件拦截展开 |
| `ProtectionBypassDevTrigger` | 等待执行倒计时：秒 | 保留实时倒计时 |
| `BrowserApiLab` | 执行耗时：毫秒 | 保留诊断时长 |
| `DevPanel/tempContextSection` | 临时上下文年龄、回收运行年龄：相对时长 | 保留诊断自己的采样基准，避免冒充实时状态 |
| `DevPanel/starPromotionSection`、`StarPromotionDevPreview` | 延期到期点、模拟 now：精确/ISO | 保留诊断证据 |
| `AutoCheckinSettings` | 每日和重试时间输入、时间窗口：时刻/时长 | 保留可编辑的明确值 |
| `DatePicker`、`calendar`、日期输入值/自然语言/locale helpers | 用户选择某日：日历 | 保留当地日历日期和日期预设，不按 age 显示表单值 |
| `shareSnapshots/utils`、`shareSnapshotOverlay`、`consumptionSummary` | 图片生成时间、快照观测和区间：固定具体时间/日期 | 有意保留：图片分享后不再刷新，单独“5 分钟前”会失真 |
| `budgetPresentation`、`balancePresentation` | 预算周期、重置、有效期、窗口：精确/区间 | 保留供应商时区，避免时间显示修改改变财务事实 |

## 非展示命中与调用边界

对 formatting、语义字段、`<time>`/日期输入、时长/倒计时、日历手工拼接五组搜索做交叉检查。初始 UI/feature/entrypoint 候选共有 164 个文件，包含以下非时间展示命中；这个数字不是页面数。

- `toLocaleString()` 的金额、token 数量、百分比，`Intl.ListFormat`、`NumberFormat`：数字/列表格式化，排除。
- CSS `duration-*`、动画 duration、toast duration、引导高亮毫秒：动效或通知生命周期，排除。
- `ApiCheckCandidateButtons`、`UpdateLogDialog`、Cloudflare “just a moment”：名称或注释命中，排除。
- 创建凭证时写入的 `createdAt/updatedAt`、React key 的 `finishedAt`、view-model 透传、排序 accessor：数据处理，无独立显示；跟到实际显示 owner 判定。
- `ApiCredentialTelemetryFields` 的 JSON path 名、表单 expiresAt 状态、`CommunityWechatPreview` 和站点查询缓存 expiresAt：配置/过期判断，没有时间标签。
- `NewApiTokenSetupLoading` 的慢加载阈值、书签统计旧 tick：加载行为或冗余刷新，不是时间展示。
- `src/services/apiAdapters/**`、`apiService/**` 的 ISO 转换、时间戳单位换算：请求/响应协议；原生字段经 presentation owner 展示。OpenRouter 原始日期文本已单独追到最终消费者。
- `src/services/checkin/**`、`history/**`、`accounts/**`、`modelPricing/**` 的 day key、时区、窗口与调度运算：业务计算，保留；没有把协议/持久化数据替换成展示字符串。
- `src/services/productAnalytics/**` 的日桶、`logger` 的 ISO、KiloCode 导出和 WebDAV 备份文件时间：遥测/日志/可迁移输出，保留。
- 模型显示的 provider 日期来源（包括 Vercel 完整 ISO）已追到 `ModelPresentationFacts`；富文本公告和更新日志的正文时间属于源内容，不改写正文。

保留的直接格式化调用均对应上表的精确、日历、诊断、导出或 tooltip 详情用途。旧 `formatRelativeTime` 已无 UI 调用者；共享 formatter 的旧导出保留兼容，不为展示审查额外删除公共接口。

## 验证边界

代码审查已覆盖上述候选和展示链路；本轮实现有失败测试在先的行为回归。新增浏览器断言覆盖密钥的三种时间语义、验证列表/弹窗的完整时间访问、额度观察与到期/重置的区别。共享 clock、无效输入、跨年、7 日边界和语言由组件/纯函数测试覆盖。

浏览器截图是受控数据下的 Chrome 扩展 UI。不是全部页面都有单独的浏览器截图，也未声称 Firefox/Safari、所有语言或真实站点逐页验证。相关限制与所有已执行命令、结果在主验收报告记录。
