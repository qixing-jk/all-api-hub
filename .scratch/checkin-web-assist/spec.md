# 设计：签到网页协助偏好的统一支持与引导

## 2026-12-21 自动验证与人工接手

本节取代下方关于 Turnstile 和开页的约定。New API、DaiGua、Luna AI 在临时页面策略允许时先尝试自动验证。「需要手动验证时继续签到」只决定是否等待用户操作，默认关闭，账号设置优先。关闭时如已知需要人工验证就不开页，尝试中遇到人工验证则停止等待，保留手动入口。开启时沿用网站验证辅助的提醒方式。不得因停止等待重复领取，仍需核对已提交的结果。

## 2026-12-20 决策更新

下文保留初版设计。全局网页协助默认关闭，账号设置优先。PM-Plan 和 NexaVlinks 与 PM-API、New API 的 Turnstile 验证、Loxo 一样遵循该偏好。关闭时保留手动签到入口，仅继承全局关闭的账号提示修改全局默认。Qulink 使用独立积分接口，不适用该偏好。

站点是否要求人工验证由签到状态描述。新建 PM-Plan 和需要验证码的 PM-API 账号采用通用自动签到默认值，保留用户明确选择。既有账号不迁移。账号关闭自动签到后，刷新时仍可查询已匹配方式的状态。开启网页协助不改变账号是否参与自动签到。

v4.15.0 已对 PM-Plan 检查网页协助偏好，NexaVlinks 以前直接开页。此决策取代中间版本 6f7a747556 的原生网页例外。沿用 [PM-Plan](../pmplan/spec.md) 与 [NexaVlinks](../nexavlinks-checkin/spec.md) 既有网页动作和状态核对。见 [Chromium 验收场景](../../e2e/checkinWebAssist.spec.ts)。

## Owner 决策

Owner 选定方案 A（声明式能力门禁 + 就地恢复入口），并补充说明：“核心是吧底层方式都遵循一下，但要注意是否有点方式本身就是直接走网页之类的”。实现需统一遵循既有网页协助偏好，同时根据签到方式本身的原生网页操作路径准确建模，避免把直接网页方式误判为纯 API 或要求重复开启同一网页流程。人机验证仍由用户手动完成，本功能不绕过验证。

## 1. 背景与现状梳理

在当前代码库中：
1. **配置层**：全局偏好（`preferences.autoCheckin.continueWhenVerificationRequired`）与账号级偏好（`account.checkIn.continueWhenVerificationRequired`）已具备三态继承关系（`inherit` / `enabled` / `disabled`）。
2. **显示条件现状**：在 `AccountCheckInSection.tsx` 中，该配置项仅通过 `hasCandidates && selectedRequiresManualVerification && checkIn.automaticExecutionEnabled` 判断呈现。
   - 依赖项 `selectedRequiresManualVerification` 仅仅由探测到的状态 `requiresManualVerification === true` 决定。如果站点尚未探测、或当前所选签到方法根本不具备网页自动化交互能力（例如纯 API 调用的 Sub2Api / Anyrouter 方式），配置项要么错误显示，要么在需要时不可见。
3. **执行层行为不一致**：部分 Provider（如 `pmapi`、`pmplan`、`loxo`）接入了 `resolveVerificationContinuation` 并能在遇到阻拦时调用 `clickNativeCheckInPageAction`；而其他 Provider（如 `linxi`、`routerpark`、`daigua`、`sub2api`）在遇到 `requiresManualVerification` 时直接返回了 `MANUAL_VERIFICATION_REQUIRED` 失败，未统一遵循该偏好。
4. **失败恢复引导**：在签到结果表格 `ResultsTableRow` 及相关界面中，遇到人机验证失败时缺少**就地打开网页继续尝试**的直接入口，仅有通用的“打开网站”或跳转保护绕过记录。

---

## 2. 核心架构设计与三种方案对比

我们设计了 3 个不同方向的方案，并为每个方案制作了高保真交互预览（HTML 原型保存在本目录下）。

### 交互预览 HTML 文件索引
可在浏览器中直接打开以下文件查看完整视觉交互与多场景切换：
- **方案 A 预览**：[prototype-option-a.html](./prototype-option-a.html)
- **方案 B 预览**：[prototype-option-b.html](./prototype-option-b.html)
- **方案 C 预览**：[prototype-option-c.html](./prototype-option-c.html)

---

### 方案 A（推荐）：声明式能力门禁与就地恢复入口 (Declarative Capabilities & In-Place Recovery)

#### 1. 核心理念
- **静态声明能力**：在 `AutoCheckinMethodDefinition` 中新增能力声明属性 `capabilities?: { webAssist?: boolean }`（或 `supportsNativePageAction?: boolean`）。
- **统一判定门禁**：UI 和调度器直接基于当前所选签到方法的元数据做判断，无需加载重量级的 Provider 执行模块。
  - 若方法支持网页协助能力：无论当前是否已探测出验证码，均在开启自动签到时显示「被人机验证拦住后，打开网页尝试签到」选项；
  - 若方法不支持网页协助能力：自动隐藏选项，或展示折叠提示「当前方式为纯 API 交互，不支持网页协助」，避免用户困惑。
- **一致遵从执行**：在统一执行管线（或 Provider 基础层 `withSub2ApiCheckInExecution` / `clickNativeCheckInPageAction`）中收敛逻辑。当签到返回 `MANUAL_VERIFICATION_REQUIRED` 时，检查 `await resolveVerificationContinuation(account.checkIn)`：
  - 若开启：统一切换至 `clickNativeCheckInPageAction` 在临时交互窗口打开签到页尝试点击；
  - 若关闭：结束本次签到并记为失败，不打扰用户。
- **就地引导入口**：在执行失败结果行（`ResultsTableRow`）中：
  - 当原因是 `MANUAL_VERIFICATION_REQUIRED` 且方法支持网页操作时，操作栏第一主按钮提升为 **「打开网页尝试签到」**（直接呼起带凭据的签到页）；
  - 并在提示区附带一键引导：「💡 经常遇到？点此开启网页协助签到偏好」。

#### 2. 取舍权衡 (Trade-offs)
- **优势**：
  - 符合仓库当前的“精简声明式元数据”架构原则（`getCheckInMethodPresentationMetadata` 纯静态派生）。
  - 最大化复用现有的三态偏好存储与 i18n 键值，无破损升级成本。
  - 用户心智极其直观：遇到验证码就弹网页，不支持就不弹。
- **不足**：
  - 需要在注册表 `AUTO_CHECKIN_METHOD_DEFINITIONS` 中为全部约 30 个方法盘点补齐能力字段。

---

### 方案 B：分级协助模式与智能诊断指引 (Tiered Modes & Contextual Advisor)

#### 1. 核心理念
- **三级协助模式**：将布尔值偏好演进为分级策略：
  1. `silent`（静默中止，不打扰）；
  2. `tab`（在当前前台浏览器窗口直接新建标签页，适合深度交互与复杂滑块）；
  3. `temp-window`（通过轻量临时窗口交互，并在完成后通过后台探测更新状态）。
- **智能诊断卡片**：在签到结果详情中提供展开式的智能分析卡，展示站点验证类型（Cloudflare / Turnstile / PoW 等）、当前账号偏好状态，并提供“为此账号一键启用网页协助并立即前往”的复合动作。
- **多界面协同说明**：在「基础设置 → 网站验证辅助」中增加专有卡片，解释“签到网页协助”与“手动验证桌面通知”的联动效果，引导开启桌面通知以配合签到页面。

#### 2. 取舍权衡 (Trade-offs)
- **优势**：
  - 灵活性极高，满足对前台焦点要求敏感的高级用户。
  - 跨模块联动说明最完善，彻底消除“打开了网页依然签不上”的认知盲区。
- **不足**：
  - 需要升级存储模型（从 `boolean` 到枚举类型），需处理老版本配置数据迁移与回退兼容。
  - 界面设置层级加深，增加了普通用户的操作认知负担。

---

### 方案 C：渐进式披露与按需自适应推荐 (Progressive Disclosure & Adaptive Hinting)

#### 1. 核心理念
- **首屏渐进折叠**：账号编辑页面保持最简，将验证偏好收敛在「高级设置 / 异常策略」可折叠面板中。平时不占据视觉空间，只有当账号历史上出现过人机验证失败时，才自动高亮展开。
- **动态能力感知**：不强制静态标记所有 Provider，而是结合账号的历史执行结果与站点已配置的 `nativePagePath` 动态推导是否具备网页操作能力。
- **轻量 Toast / 浮动入口**：当后台自动签到被验证码拦住时，在扩展内弹出轻量提示条，直接提供“打开网页完成签到”和“记住此站点的偏好”两个快捷按钮。
- **全局批量建议**：基础设置页顶部根据近 7 日记录，若发现 2 个以上账号受阻于验证码，自动浮现「一键开启所有适用站点的网页协助」。

#### 2. 取舍权衡 (Trade-offs)
- **优势**：
  - 首屏视觉极度干净，符合日常轻量使用习惯。
  - 痛点驱动（Failure-driven），只有在用户真正需要时才引导，干扰最小。
- **不足**：
  - 依赖历史状态推导，新添加且尚未执行过的账号可能无法第一时间直观看到明确的能力标识。
  - 发现性稍弱，主动配置的用户需要多一步点击。

---

## 3. 详细设计要点：统一偏好与多站点能力模型

为落实所选方案，系统在各层的统一规范如下：

### 3.1 签到方法能力模型定义 (Registry & Presentation)
```typescript
// src/services/checkin/autoCheckin/providers/registry.ts
export interface CheckInMethodCapabilities {
  /**
   * 该方法是否支持通过网页端操作协助完成签到（包括点击原生签到按钮或唤起验证交互）。
   * 决定账号编辑界面是否向用户展示「被人机验证拦住后，打开网页尝试签到」选项。
   */
  readonly supportsWebAssist?: boolean
}

export interface AutoCheckinMethodDefinitionBase {
  // ... 现有字段
  readonly capabilities?: CheckInMethodCapabilities
}
```

### 3.2 账号编辑界面判定规则 (AccountCheckInSection)
```typescript
// 伪代码规则
const methodCapabilities = getCheckInMethodCapabilities(selectedMethodId)
const supportsWebAssist = methodCapabilities?.supportsWebAssist === true

// 渲染条件：有可用候选方式 + 当前方式具备网页协助能力 + 开启了自动签到
const showVerificationContinuation =
  hasCandidates &&
  supportsWebAssist &&
  checkIn.automaticExecutionEnabled
```

### 3.3 遇到人机验证时的执行一致性 (Execution Pipeline)
所有适用方法在遇到人机验证阻拦时的行为收敛为统一流程：
```
执行签到
   │
   ▼
检测到人机验证阻拦 (Turnstile / PoW / 403 / requiresManualVerification)
   │
   ├─► 当前方法具备 supportsWebAssist？
   │      │
   │      ├─► 是：检查 resolveVerificationContinuation(account.checkIn)
   │      │         │
   │      │         ├─► 开启 (true)：打开临时签到页面并尝试点击，通知用户手动解决验证码
   │      │         │
   │      │         └─► 关闭 (false)：中止本次签到，上报 MANUAL_VERIFICATION_REQUIRED 状态
   │      │
   │      └─► 否：中止本次签到，上报 MANUAL_VERIFICATION_REQUIRED 状态
   │
   ▼
呈现结果至表格 (ResultsTableRow)
   │
   ├─► 具备网页能力且因验证码失败：主操作按钮设为「打开网页尝试签到」
   └─► 偏好为关闭时：附加推荐引导「建议开启网页协助偏好」
```

---

## 4. 交付文件清单

在 `.scratch/checkin-web-assist/` 目录下交付全部设计物料：
1. `spec.md`：本设计规范方案全景对比与技术取舍说明；
2. `prototype-option-a.html`：方案 A 原型页面（推荐标准实现，支持 3 场景实时交互预览）；
3. `prototype-option-b.html`：方案 B 原型页面（分级协助模式与智能诊断卡片）；
4. `prototype-option-c.html`：方案 C 原型页面（渐进折叠与自适应推荐）。

当前行为见 [自动签到说明](../../docs/docs/auto-checkin.md)。[PR #2140](https://github.com/qixing-jk/all-api-hub/pull/2140) 提供界面对照和验证结果。
