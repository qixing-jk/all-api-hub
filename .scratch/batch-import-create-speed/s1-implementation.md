# S1 New API 独立单密钥批量导入

本地实现已把原批量入口的 New API 1782 条独立创建从 37,099 个请求降到 1,782 个请求，创建计数和模拟网关最终清单均为 1782。其余 10 类管理站点同规模请求数和结果与保留基线一致。S2 R2 独立审查在冻结头 `eb5f77da3445cd54c85c806ca77b6deeff6d0598` 通过；S3 没有改源码或测试。实现仅在本地模拟网关验证，没有真实网关写入、推送或 PR。`artifacts/` 下的 JSON、日志和上游源码是当前工作树的忽略本地证据，不作为分支内链接。
## S2 复审返修与同入口取消边界

S2 复审发现一个 Blocker：`createImportOutcome.submit` 在 `await createNewApiCreateEditor` 后没有再次检查 `beforeDispatchSignal`，编辑器异步边界取消可能继续进入 POST。已在 `src/services/apiAdapters/managedResources/newApi/index.ts` 的编辑器 await 后调用现有 `throwIfImportCancelled`，继续复用 `ImportCancelledBeforeDispatch` 到批量执行层的 `skipped` 映射，不改变已派发 mutation 的响应、超时、响应丢失或 AbortError 分类。

新增同一 `executeManagedSiteTokenBatchExport` 入口测试 `skips cancellation after the create editor resolves and before POST`。测试用相同单条 New API draft，在编辑器 seed 投影完成后的 microtask 触发 runtime key 取消，并断言事件顺序包含 `editor seed projected` → `cancel after editor promise resolves`，最终 `skippedCount: 1`、`attemptedCount: 0`、无 POST、无持久化行。保留并重新运行既有 immediate、cancel-before-dispatch、cancel-after-write、timeout、响应丢失、无效 JSON、拒绝和延迟可见等场景。

S2 返修后的聚焦命令 `pnpm exec vitest run tests/services/managedSites/batchImport/tokenBatchImportOutcome.test.ts tests/services/apiAdapters/managedResources/channelImport.test.ts tests/services/apiAdapters/managedResources/newApi/index.test.ts` 通过 3 文件 / 140 测试。相关受影响回归命令通过 63 文件 / 1664 测试，未向真实网关写入。

## 目标、授权与当前候选

- 主人 2027-01-02 的原话由本轮派单和 [实现前评估](report.md) 保留，为“看哪个性价比高就哪个吧，同时这个优化应该要考虑到所有的管理站点类型”。本轮明确方向是 provider capability、New API 普通独立单密钥先行，其他类型按其合同保留现状。
- 执行者会话为 `orca_session_id:9ba05888-acb3-4f06-bab9-2db1bc581ace`，任务为 `task_c501c81ac2d6`，派单为 `ctx_9602f81b81a4`。
- 当前工作区为 `G:\Development_Data\WorkSpaces\orca\all-api-hub\batch-import-create-speed`，原始分支为 `qixing-jk/batch-import-create-speed`，S3 整理后的本地分支为 `perf/new-api-batch-import-outcome`。开始版本为 `16f6c9ba1e725bbe13570347c881fbd276e2df84`。本轮 fetch 后 `origin/main` 仍为 `7ce4653794bc464ac249734948368fa3656ed9ce`，当前分支没有落后。包版本为 4.17.0，本轮 capability 是未发布增量。
- 权限只覆盖本地实现、本地模拟和本地提交。不向真实网关、账号或密钥写入，不推送，不创建 PR，不改变同站合并默认或现有存储数据。
- 原操作是否仍可能失败而验收通过的核对结果是请求预算必须走 `executeManagedSiteTokenBatchExport`，同时核对 created、最终行数和真实 fetch 轨迹。测试直接调用底层 create 无法满足本轮验收。已在首个可运行版本和最终源码版本分别复测原入口。

## 选择与 provider 合同

沿用已选的 outcome-only 方向。可行的直接响应身份解析也能省去清单读取，但仍需要向所有消费者提供 canonical 资源数据，并处理旧部署没有 id 的差异。一次前后清单归因需要并发与唯一性证明，搜索替代也没有严格唯一合同。当前批量结果根本不消费资源身份，因此 provider 可选能力的可靠性边界更明确，复杂度和维护成本更低，原生身份路径可以保持原样。若上游 success 的提交语义发生变化，或批量结果新增身份消费者，应重新评估该 provider 的声明。

此次补取了固定上游源码，原文与 SHA 均保留于本地忽略目录 `artifacts/s1-provider-contract/`。

- 当前 New API 固定版本为 `a5fc85fc8e988be57fe62c651badc038fbb7a56c`。`controller/channel.go` 的 `AddChannel` 在 `BatchInsertChannels` 成功后返回 success 和 ids/results/id。`model/channel.go` 的 `BatchInsertChannels` 检查事务提交错误后返回。
- 历史 New API v0.9.0 固定版本为 `e8afc25c7176921b839cdd60d3c20d4a9169877a`。`AddChannel` 同样先检查 `BatchInsertChannels`，成功响应没有 data。模型函数返回 `tx.Commit().Error`。因此普通导入接受该 success envelope 不依赖新增 id 字段，也没有额外版本探测、能力探测请求或失败后重放。
- 这是固定源码检查和合同模拟，并未运行上述真实服务端或验证所有旧部署及第三方 fork。当前和 v0.9.0 的控制器、模型原文与获取时间见本地忽略文件 `artifacts/s1-provider-contract/provenance.json`。

## 实现边界

`ManagedResourceWorkspace.createImportOutcome` 是 provider 的可选能力，包含 `supports(seed)` 和 `submit(seed)`。native factory 负责保留 canCreate 门禁、失败映射和非幂等 mutation envelope 校验。import session 的 `submitOutcome` 仅在 provider 支持输入时调用该能力，其余输入回退到原 `submit`。

New API 仅声明没有显式 credentials 列表、没有换行且不是 JSON credential array 的单密钥输入。它复用原生基础编辑器的 seed projection、默认值、validation、command 和已有 `channels.create` mutation transport。没有新增重试或身份猜测。批量执行只在独立模式、一个执行项对应一个源项且未选择已有目标时使用这项能力。

普通 batch 的 `ManagedSiteChannelDraft` 不含 advanced、credentialPatch 或 multiKeyMode。需要这些字段的 native editor、直接 `session.submit`、migration、显式多 key、grouped 和 reuse 都继续原路径。capability 不改变单密钥的发送字段、状态、分组默认、认证或源凭据快照检查。

| 操作与条件 | 之前 | 当前结果与验证 |
| --- | --- | --- |
| New API 普通独立单密钥 | 每项完整 before/after 清单及详情读回 | 只 POST，原批量入口 1782 项均 created，最终清单 1782 项 |
| success 后自身条目延迟可见，或清单读失败 | 即使收到 success，也可能 uncertain | created，以已确认提交为依据，取消依赖清单可见时序，不猜测身份 |
| 明确 success=false | failed | failed，0 条持久化记录，1 次 POST |
| 超时、响应丢失、JSON 解码失败、发送后 AbortError | uncertain | uncertain，不发第二次 POST，已持久化场景最终保留 1 条 |
| 无法确认服务端是否写入的超时 | uncertain | uncertain，即使最终模拟清单为空也不自动重放 |
| runtime key 在 dispatch 前取消 | skipped，无 POST | skipped，无 POST，无持久化记录 |
| runtime key 在持久化后、成功响应前取消 | 继续确认原写入 | created，1 次 POST，最终 1 条，既有 dispatch detach 行为保留 |
| 原生创建、advanced、多 key、grouped/reuse、迁移 | 返回身份并按需读回字段 | 保留原路径，自动化同时覆盖资源 ref、advanced remark 持久化和多 key 读回 |
| 隐式换行 credential | 原生 validation 拒绝 | 同样拒绝，outcome 能力回退原路径，无请求 |
| 空输入、重复项、凭据过期、目标切换、redaction | 原批量入口的既有规则 | 未改，运行批量入口与 migration 的相关回归 |

有意变化是已确认 success 的普通批量导入不再因列表不可见或清单读取故障而被降为 uncertain。存储、默认合并模式、用户交互、可编辑字段和其他 provider 没有变化。没有新增设置或用户恢复步骤。未确认的写入仍显示 uncertain，使用现有手动核对目标资源的恢复方式。

## 1782 条前后实测

相同 `executeManagedSiteTokenBatchExport` 入口、相同 1782 条合成密钥、相同空 `.invalid` 内存网关和 fetch fixture。New API 的 before 于本轮改动前在 `16f6c9ba1e` 重新运行。其他类型复用同版本评估基线，并在最终源码版本重新运行全部 11 类。实际请求和结果汇总由脚本逐项核对后保存于本地忽略文件 `artifacts/s1-comparison.json`。

| 管理站点 | before 请求数 | after 请求数 | after created / 最终条目 |
| --- | ---: | ---: | ---: |
| New API | 37,099 | 1,782 | 1782 / 1782 |
| Done Hub | 35,317 | 35,317 | 1782 / 1782 |
| Veloera | 35,351 | 35,351 | 1782 / 1782 |
| Sub2API | 1,782 | 1,782 | 1782 / 1782 |
| GPT Load | 1,782 | 1,782 | 1782 / 1782 |
| CLIProxyAPI | 5,346 | 5,346 | 1782 / 1782 |
| AxonHub | 3,565 | 3,565 | 1782 / 1782 |
| Claude Code Hub | 1,782 | 1,782 | 1782 / 1782 |
| Octopus | 1,786 | 1,786 | 1782 / 1782 |
| OmniRoute | 1,782 | 1,782 | 1782 / 1782 |
| Magpie | 1,783 | 1,783 | 1782 / 1782 |

New API 去掉 33,535 次清单 GET 和 1,782 次详情 GET，共少 35,317 个请求。原始证据分别保留于本地忽略文件 `artifacts/s1-before-1782/new-api.json`、`artifacts/s1-first-after-1782/new-api.json` 和 `artifacts/s1-final-1782/new-api.json`。after 记录包含实际 outcome-only mutation 轨迹，不使用评估阶段的底层 create 替换。其他 10 类使用实际 provider 路径，无通用绕过。

这些数据只证明客户端请求数量和模拟最终结果，不承诺生产耗时。CPU、模块加载、并行本地检查和模拟延迟会影响 durationMs，报告不将它作为真实网关性能结论。

## 时序对照

关键事件为 dispatch、服务端持久化、自身/外部条目可见、取消、成功响应或响应丢失、批量结果、最终清单。选择 outcome-only 后，成功不再依赖列表与响应的先后，但取消仍区分 dispatch 前后，响应丢失仍保留 uncertain。沿用已有 `withImportDispatch` 的 dispatch detach 和非幂等 mutation sequence，没有删除失效时的有界 transport，也没有增加写重放。

同入口、同 1 条输入的 baseline 与最终源码顺序及最终身份汇总见本地忽略文件 `artifacts/s1-order-comparison.json`。每条包含真实 fixture 事件序列和最终清单。

| 场景 | 已执行的关键先后 | before → after | after POST / 最终条目 |
| --- | --- | --- | --- |
| immediate | 持久化及可见 → success → batch result | created → created | 1 / 1 |
| delayed-visible | 持久化 → success → batch result → 自身可见 | uncertain → created | 1 / 1 |
| external-first | 持久化 → 外部先可见 → success → batch result → 自身可见 | created → created | 1 / 2，after 不声明资源身份 |
| before-read-fails | 清单原本不可读，直接持久化 → success | uncertain → created | 1 / 1 |
| after-read-fails | 持久化 → success，最终清单 API 不可读 | uncertain → created | 1 / 1 |
| lost-response | 持久化 → 响应丢失 → uncertain → 最终清单 | uncertain → uncertain | 1 / 1 |
| rejected | 拒绝 → failed，无持久化 | failed → failed | 1 / 0 |
| cancel-before-write | 取消 → executor precheck | skipped → skipped | 0 / 0 |
| cancel-after-write | 持久化 → runtime key 取消 → success → batch result | created → created | 1 / 1 |

另有 maintained test 覆盖派发后持久化前 TimeoutError、持久化后 TimeoutError、AbortError 和无效 JSON，并检查最终持久化数量。相关单条请求、事件和最终行保留于本地忽略目录 `artifacts/s1-final-outcomes/`。这些属于受控顺序，不代表真实服务端实测或已知真实网络顺序。既有 native before/after 的 900001/1 归因错配已由协调者另建事项，本轮没有修改它，identity 回退路径仍保留这个已知边界。

## 自动化与交付核对

- TDD 首轮使用真实 batch 入口，新测试在基线上 7 failed / 7 passed，失败包含请求预算、延迟可见和身份路径请求数，见本地忽略日志 `s1-red.log`。实现后曾修正测试夹具复用同一 key 导致正常去重的输入，并将新 multiline 测试的假设改为已观察到的原生拒绝行为，保留相关日志。
- 当前 maintained outcome 测试覆盖 payload 完全相同的 enabled/disabled 单 key、成功与失败时序、取消和 advanced 原生读回。native factory 测试另覆盖 provider opt-in、unsupported seed 回退边界和 canCreate 门禁。测试文件位于 `tests/services/managedSites/batchImport/tokenBatchImportOutcome.test.ts` 与 `tests/services/apiAdapters/managedResources/factory.test.ts`。
- 聚焦回归命令为 `pnpm exec vitest run tests/services/apiAdapters/managedResources tests/services/managedSites/tokenBatchExport.test.ts tests/services/managedSites/batchImport tests/services/managedSites/migration tests/services/apiAdapters/managedSites tests/services/apiService/newApiFamily/channelManagement.test.ts`，63 文件 / 1664 测试通过，见本地忽略日志 `s2-validation.log`。
- 最终规模运行 12/12 通过，见本地忽略日志 `s1-final-1782.log`。9 个原入口顺序运行各自通过，日志保留于 `artifacts/s1-final-order-*.log`。
- `pnpm compile` 与所改源码和 maintained 测试的 ESLint 通过，见本地忽略日志 `s1-compile-final.log` 和 `s1-eslint.log`。`git diff --check` 通过。
- `pnpm knip` 通过，仅提示现有 `.scratch/**/artifacts/**` ignore 配置可删，不属于运行错误，见本地忽略日志 `s1-knip.log`。本地提交 SHA、Git hooks 回执和冻结文件哈希统一记录于本地忽略文件 `artifacts/s1-freeze.json`，供独立只读审查核对实际版本。S2 R2 在冻结头通过。S3 仅改了验收记录链接并整理未发布历史，没有改源码或测试。发布权限未授予，不推送，不创建 PR。

重跑规模对照使用本工作树独立依赖安装，无目录连接，也未创建临时 checkout。

```powershell
$env:AAH_RESOURCE_SCHEDULING='off'
$env:CREATE_N='1782'
$env:CREATE_CANDIDATE='implemented'
$env:CREATE_SCENARIO='immediate'
$env:CREATE_ARTIFACTS='.scratch/batch-import-create-speed/artifacts/reproduce-1782'
pnpm exec vitest run -c .scratch/batch-import-create-speed/vitest.config.ts
```

重跑失败与时序覆盖可在前述 maintained test 命令上设置 `MANAGED_IMPORT_OUTCOME_ARTIFACTS` 指向新的任务内目录。原探针增加了正式 capability 结果观察，默认路径不会注入底层 outcome prototype。原 `CREATE_CANDIDATE=outcome` 仍仅用于早期评估，不能作为产品实现验收。

## 未测边界与下一阶段

实站未测。本轮授权禁止对真实网关写数据，所有请求在 `.invalid` 本地内存 fixture 终止。没有真实 New API 部署或数据库提交、所有旧版本和第三方 fork、真实 429/WAF、网络故障、异步复制延迟、真实外部管理员并发的证据。固定版本源码、真实服务部署和用户实站属于不同证据层。

没有修改 UI 布局、文案、控件或渲染组件。使用现有 created/failed/uncertain 展示，新增证据由服务入口与最终状态断言覆盖，本轮未生成 Chromium 截图。没有更改 extension API 或 permissions，未引入新的浏览器兼容路径，Firefox、Safari、移动端未单独运行。

Done Hub 与 Veloera 的 outcome-only 仍需各自 provider 合同补证，此次没有借用 New API 的假设。CLIProxyAPI、Magpie 及各 provider 多步状态写入仍由原实现与已执行回归覆盖。S2 R2 已对冻结 SHA 独立审查通过，本轮没有新增需要另行独审的源码变化；PR 尚未创建，平台评审和发布决定仍待主人授权。本记录不把真实部署实测或整项多 provider 优化宣称为已完成。

本轮复盘没有新增需要跨任务持久化的指导。稳定防回归已放入现有 native factory 与 batch-import 测试机制，无额外框架或新技能。
