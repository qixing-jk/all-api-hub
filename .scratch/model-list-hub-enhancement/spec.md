# ModelList 聚合增强：首版执行规格

Status: ready-for-human

## 范围与收益

将 Fork 的常用模型入口、紧凑报价对照和余额上下文整合进现有 ModelList。复用现有跨账号目录、模型身份、报价、验证与密钥工作流。收益是减少选模型时的页面切换和纵向滚动；目前没有生产使用数据支持量化节省比例。

2026-10-10 用户以“那做吧”批准首版。执行顺序为 **01 余额上下文 → 03 收藏 → 02 表格**。04 CC Switch 批量导出及新增 TTFT / 输出速率测量延期。

## 已实现的契约

- 比价卡片及表格展示所属账号的余额快照，按照当前 USD / CNY 偏好选择 CurrencyAmount 字段。公共 PROVIDER_CATALOG 和 API profile 不借用代表账号余额。缺失、非有限数和零值分别处理；零值仅提示，不推断可用性。金额采用现有微额格式化规则。
- 验证继续使用 VerificationHistorySummary：target 是来源账号或 profile + 原始请求模型 ID；耗时由 getVerificationSummaryLatencyMs 汇总有效 probe。它不是 TTFT，也不区分分组和某一次密钥选择。不得使用 probes[0] 代表测速。
- 收藏保存原始请求模型 ID，在每次元数据变化时重新解析 comparable identity。别名随模型跨站一起收藏；日期版本保持独立。筛选位于报价计算前，账号、厂商和预览数量共用同一成员集合。
- modelListPreferences 使用扩展 local storage，收藏和视图更新在同一个注册写锁中读取并变更。读取失败不写入；其他扩展页面的变更触发重新读取。此局部偏好不承诺 WebDAV 或跨设备同步。
- 表格使用 TableVirtuoso，以单条报价为虚拟行，以 getModelItemKey 为稳定键。卡片、表格共用 ModelItem 的报价、操作权限、分组和详情。表格仅在所有账号范围启用，独立于排序。单账号、profile 保持卡片。
- 切换布局不重置工况、过滤或排序。固定表头、窄屏容器横向滚动；详情展开仍占一个可测量的虚拟行，切换展开状态后保留键盘焦点。
- 新增文案同步全部 8 个应用语言。现有复制、取密钥和验证动作沿用原有分析事件，首版未新增含模型标识的遥测。

## 实际代码归属

- 页面接线：src/features/ModelList/ModelList.tsx、catalog/useModelListData.ts
- 状态与过滤：filtering/useModelListPreferences.ts、useFilteredModels.ts、ModelListViewControls.tsx
- 展示：presentation/ModelDisplay.tsx、ModelTableView.tsx、ModelItem/
- 存储：src/services/modelList/preferences.ts、src/services/core/storageKeys.ts

## 验证记录

- 行展示、过滤和存储行为采用先失败再通过的测试循环。
- ModelList 模块回归中已验证原有报价、Azure/媒体工况、账户目录、验证与详情契约。
- 浏览器场景覆盖 300 条报价虚拟滚动、固定表头、390px 窄屏、收藏与视图恢复、单账号卡片、工况切换、报价不完整状态与键盘详情操作。
- 最终命令结果与提交号见下方执行记录。

## Comments

- 2026-10-10：补充产品价值评估与效果预览，见 [preview/README.md](preview/README.md) 和 [可交互草图](preview/prototype.html)。包含原 Fork `12b2a72b` 的三张源码实跑截图，以及建议集成进 ModelList 的表格/卡片草图；均为演示数据，测速记录是预置值。初步建议首版聚焦收藏、紧凑比价和余额上下文；尚未批准任何草图作为正式实现。
- 原 Fork 三张演示截图随 [预览](preview/README.md) 保存，可从固定源码版本复现。

## 首版交付记录（2026-10-10）

- 本地提交：e00d2d904，分支 temp6；未推送。
- TypeScript 编译通过。ModelList 模块相关回归覆盖 53 个文件；引入币种上下文后补齐页面测试依赖，相关失败已修复；最终提交钩子的 7 个行为测试文件全部通过。
- Chromium：4 个业务场景通过（另含构建 setup），覆盖虚拟列表/收藏恢复、布局工况保持、原有窄屏比价、原有混合价格条件。
- 提交钩子全部通过：格式与 ESLint、相关行为测试、i18n 提取/完整性/注册表，以及颜色和字号规范。
- 8 个语言均新增 17 个键。提取仅调整新增键排序，既有翻译无删除或改写。
- 04 导出及 TTFT / 输出速率仍延期；当前时间指标是既有 API 验证总耗时。
