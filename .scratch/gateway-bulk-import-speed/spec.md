# 1782 个密钥导入自建网关的 S0 评估

## 结论

可以加速。当前 New API 路径有三个独立成本。

- 预览按每把密钥取得明文并读取上游模型。四个工人按数组顺序取任务，账号连续排列时，四个工人会一起等待同一个来源的请求预算，后面站点即使空闲也无法先做。
- 1782 行预览一次挂载，本轮观察到约 13 万 DOM 节点。最后一个预览请求完成后，仍有约 13～14 秒才让预览可操作。
- 默认逐密钥建渠道，每次创建都串行扫描写入前后的完整渠道清单，还会读回详情。空网关导入 1782 个渠道，完整服务实测发出 37,099 个目标请求，其中 33,535 个是清单分页 GET。

建议优先评估按来源公平调度和预览列表虚拟化，再优化批量创建的身份归因与读回。现有“同站密钥合并为一个渠道”能减少实际创建，但不会跳过逐密钥预览，且会改变渠道粒度和路由语义，应保留用户选择。本轮没有修改产品行为。

## 范围

2027-01-01 评估检出 8f22594cb51a4e320c728cc6387bcfe493128205，package.json 为 4.17.0。这不是主人实际安装版本的识别。检出与当时 origin/main 41c5c0d32d 的差异只涉及赞助商资料和展示，目标流程代码相同。

协调者确认截图只能读出已选 1782 个密钥和“正在准备渠道预览”，无法确定网关类型、版本、账号数和站点分布。因此采用 New API，1782 个不同合成密钥，放在 1 或 18 个来源，18 来源各 99 个，目标网关初始为空，来源模型统一为两个。

没有连接或修改主人的真实网关、账号和密钥。浏览器使用专用临时 profile。来源为 Playwright 模拟，目标采用拦截响应或只监听 127.0.0.1 的一次性 HTTP 模拟网关。模拟端没有数据库、反向代理、真实鉴权、真实模型发现、429/WAF 或外部管理员并发操作。

## 各阶段实测

[完整数值摘要](measurements.json)记录请求数、时刻和 CPU 指标。[服务探针](service.test.ts)调用实际预览、匹配、原生创建、归因、分页代码，只替换配置读取和 fetch。测试模式关闭生产限流，返回没有真实网络往返，因此以下秒数只代表本地服务和 JSON 处理成本。

| 输入与阶段 | 本地实测 | 实际操作 |
| --- | --- | --- |
| 1782 个内存中已持有明文的密钥，1 来源准备预览 | 0.919 秒 | 1 次目标搜索，1782 次来源模型读取 |
| 同样输入，18 来源准备预览 | 0.860 秒 | 18 次目标搜索，1782 次模型读取 |
| 1782 个需详情和 reveal 的密钥，1 来源准备预览 | 1.610 秒 | 1782 次详情、1782 次 reveal、1782 次模型、1 次目标搜索 |
| 同样输入，18 来源准备预览 | 1.487 秒 | 同上，目标搜索 18 次 |
| 1782 个独立渠道，1 来源 | 11.459 秒 | 33,535 次清单分页、1782 次创建、1782 次详情回读 |
| 同样独立渠道，18 来源 | 10.683 秒 | 请求数相同 |
| 单来源合并为 1 个渠道 | 0.057 秒 | 2 次清单、1 次创建、1 次详情，1782 个密钥均回报成功 |
| 18 来源合并为 18 个渠道 | 0.056 秒 | 36 次清单、18 次创建、18 次详情，1782 个密钥均回报成功 |

独立创建扫描共返回 3,175,524 行，即 1782²。每页 100 行，清单请求数按每次创建前后分别分页累计，不能只按 1782×2 估计。18 个合并渠道扫描 324 行。

预览已经按来源地址共享本批搜索，成功同源场景没有 1782 次目标搜索。NATIVE_EDITOR 预览也已省去默认分组目录读取。这两处不能重复计算为待优化收益。

### 浏览器观测

走密钥页全选、打开预览、正常确认与结果。以按钮可用、最后请求、两帧绘制及 CDP Performance 指标区分读取与页面成本，计时包括自动化交互和主线程调度。

| 运行 | 点击到预览可操作 | 确认到结果 | 证据与范围 |
| --- | --- | --- | --- |
| 生产构建，12 密钥，1 来源，独立创建 | 11.635 秒 | 26.159 秒 | 保留生产客户端限流。预览有 12 次详情、12 次模型、1 次目标搜索。创建 48 请求，12 个结果均 Imported |
| 测试构建，1782 密钥，1 来源，原拦截 runner | 31.806 秒 | **未完成**。360 秒断言等待超时，事件记录停在 1,297 个 POST，未宣称全量成功 | 最后预览请求完成后还有 13.225 秒才可操作。[拦截运行日志](artifacts/ui-full.log)记录结果按钮等待超时，未收到业务失败结果 |
| 测试构建，1782 密钥，1 来源，127.0.0.1 loopback HTTP runner | 28.154 秒 | **10 分 24.6 秒**。1782 个渠道完成，1782 imported，0 failed，0 uncertain，0 skipped | 33,535 清单 GET、1,782 POST、1,782 详情 GET。[原始时间戳](artifacts/ui-1798746736231/http-flow-local-HTTP-manual-keys-to-New-API/events.json)与[通过日志](artifacts/ui-http-full.log)可核对。日志的 11.3 分钟包含整次运行 |
| 测试构建，1782 密钥，18 来源，合并 18 渠道 | 42.697 秒 | 13.384 秒 | 72 个创建阶段请求，1782 imported，0 failed，0 uncertain。最后预览请求后还有 12.894 秒。见[合并运行日志](artifacts/ui-many-group.log) |

1782 浏览器演练关闭生产限流，不能拿几十秒推断真实站点完成时间。18 来源在预览时段还有背景状态刷新，因此时段目标搜索为 33 次，独立预览服务本身为 18 次。

单来源预览的 CDP TaskDuration 增加 29.164 秒，ScriptDuration 增加 19.978 秒。18 来源分别增加 36.778 和 27.468 秒。Nodes 从约 900～1300 增至 134,000～135,000。CPU 指标不能相加或当作等待时间。首次合并模式的鼠标确认在 60 秒内未完成点击，后续对同一确认按钮用 Enter 完成合并场景。保留失败证据，没有把自动化超时解释为生产功能必然失败。

机器还有其他任务。来源拦截和 loopback HTTP 的结果分别保留，绝对秒数与跨 runner 差值都不作为稳定提速承诺。最后一轮使用专用 Chromium，工作区为 `G:\Development_Data\WorkSpaces\orca\all-api-hub\gateway-bulk-import-speed`，临时配置目录为 `G:\DevSpace\Temp\all-api-hub-e2e-0-1-CNa7st`，约 03:52（本机时间）启动。浏览器 PID 94104 通过调试管道通信，没有 TCP 调试端口。Node 模拟端 PID 93628 仅监听 127.0.0.1，由系统分配临时端口，具体端口号未留存。收尾复核确认两个 PID 均已退出，按配置目录和工作区匹配也没有残留进程，两个 PID 均无监听套接字，临时配置目录已清理。

## 生产预算下的推算

本节全部为推算或虚拟时钟模型，没有让真实网关连续运行数小时。

仓库 New API 客户端预算为每来源每分钟 108 次、突发 8、同源并发 2，按实际 API origin 共享。详情读取建立该类型预算后，同源模型调用继续使用它。真实限流、其他请求、失败、WAF、模型路径 fallback 会增加耗时。

[预算探针](budget.test.ts)使用实际生产限流器和实际四工人 mapper，虚拟时钟下固定每请求 50 或 250 ms。模拟详情、可选 reveal、共享目标搜索、每密钥模型。连续顺序保持每来源 99 个输入，对照只交错来源，工人数、预算与每密钥操作不变。

| 分布与条件                 | 当前来源连续顺序 | 来源交错的对照 |
| -------------------------- | ---------------- | -------------- |
| 1 来源，详情返回明文       | 32 分 56 秒      | 单来源无此收益 |
| 1 来源，还需 reveal        | 49 分 26 秒      | 单来源无此收益 |
| 18 来源，明文，50 ms       | 31 分 02 秒      | 1 分 50 秒     |
| 18 来源，明文，250 ms      | 31 分 05 秒      | 3 分 46 秒     |
| 18 来源，需 reveal，50 ms  | 47 分 04 秒      | 2 分 45 秒     |
| 18 来源，需 reveal，250 ms | 47 分 07 秒      | 5 分 37 秒     |

四个工人都等当前来源时，下一个来源无法进入。交错结果仅证明调度方向的可行性，产品公平调度尚未实现，取消、失败和账号交互仍需后续覆盖。

默认创建 37,099 个目标请求，在冷预算、108 次/分、没有其他流量和失败的理想条件下，仅预算约需 **5 小时 43 分**。 Loopback HTTP 的 10 分 24.6 秒只代表本机模拟服务器且关闭生产限流，不能替代真实目标时间。即使删掉全部 1782 次详情，仍有 35,317 请求，预算仅减少约 16 分 30 秒。重复完整扫描才是数量级问题。

合并 18 渠道的 72 请求，理想冷预算约 35.6 秒，再加网络、UI 和处理。合并 1 渠道为 4 请求，单就冷预算无需等补令牌。这些都在完整预览之后，不能直接解除截图中的预览等待。

## 提速做法、用户改善与代价

| 做法 | 用户能得到什么 | 代价与保留条件 | 证据 |
| --- | --- | --- | --- |
| 按 origin 公平调度预览 | 多来源预算同时推进，来源多时有几分钟级完成的空间 | 同源多账号仍共用预算。保留原展示顺序、取消、失败排空和局部重试 | 真实限流器的虚拟时钟对照 |
| 分阶段进度与渐进预览 | 知道是在读详情、模型还是查重，可先看已完成行并取消准备 | 总请求不因此减少。旧任务不能覆盖新目标，未校验行不能误写 | 当前全部结束才 setPreview，执行也只回最终结果 |
| 虚拟化列表与缓存不变的本地派生值 | 少挂载不可见行，减少读取后十几秒等待和切换模式卡顿 | 保留选择、模型编辑、焦点、错误、滚动定位和重试结果。尚无优化原型的配对秒数 | 全量 map、约 13 万 Nodes、读取后等待 |
| 批量专用创建与归因路径 | 保持一把密钥一个渠道，同时避免每次重扫库存 | New API 创建不返回新 ID，不能简单删除锁后伪报精确身份。应明确哪些消费者确需 ID，研究延迟补读或有可靠关联的批量最终校对。外部并发、部分或不确定结果要如实回报，禁止自动重放 | 37,099 请求和 1782² 返回行数。改法未实现 |
| 按实际消费字段缩小创建读回 | 少读不需要的详情 | 多密钥数量、模式、高级设置仍要确认。逐个核对原生编辑器与批量结果消费者 | 每渠道一次详情及 verifyAdvancedSave |
| 本次会话复用已有明文与模型 | 已有明文少读详情，重复预览少做相同请求 | 按账号、端点、凭据版本与取消作用域隔离。不同密钥的模型权限可能不同，不能用同站第一把模型替代全部。持久缓存增加失效及敏感信息生命周期成本 | 在手明文与恢复路径的请求差别 |
| 使用现有同站合并模式 | 1782 密钥变成 1 或 18 渠道，创建请求显著减少 | 改变渠道粒度。模型用并集，实际轮转由网关处理，权限不同可能影响路由。保留用户明确选择，不能默认替换独立模式，也不会加速此前预览 | 完整服务及 18 来源界面成功 |
| 调高并发或已知网关的预算 | 没有预算瓶颈时可能隐藏网络等待 | 单改工人数不会解除同源预算或归因串行。放宽预算须依据目标配置并覆盖 429。本轮未改生产默认 | 实际 mapper、预算、归因实现 |

默认流程优化应保持查重、目标指纹校验、模型来源语义和不确定写入的恢复边界。

## 与事项 422 / PR 2270 的关系

[PR 2270](https://github.com/qixing-jk/all-api-hub/pull/2270)已合并，删去账号补全密钥在创建后未被消费者使用的详情读取，确认创建后即可继续下一组。本轮读取 PR 描述作类比，没有沿用其耗时和验收。

相似原则是减少每次写入后的无用读取。这里还有为了新渠道身份归因而扫描前后库存，详情当前承担高级设置与多密钥确认，不能直接照搬，也不能认为补全密钥的发布修复覆盖了批量渠道导入。

## 类型差异与未实测内容

- New API、Done Hub、Veloera 都调用共享创建归因工具，各自协议和预算不同，本轮只实测 New API。
- Sub2API 草稿不逐密钥取上游模型，创建返回账号资源。不能套用本轮模型请求数、扫描增长或 108 次/分。
- GPT Load 草稿也不取每密钥模型，匹配复用本批库存索引。CLIProxyAPI 是否读模型取决于 provider 类型。二者未完整实测。
- 未覆盖真实网关和数据库、已有大量渠道、隐藏渠道密钥、安全验证、真实 429/WAF、超时、取消重开、部分不确定写入。没有发布优化，也没有把成功探针当作这些分支的验收。
- 目标已有 M 个渠道时，独立创建前后累计返回行数约为 2×1782×M + 1782²，分页成本比本轮空网关更高。
- Firefox、Safari、移动浏览器和窄屏未跑，本轮未改扩展 API 或权限。

## 复跑与保留

生产与测试构建均成功。使用工作树自己的依赖，没有建立检出目录链接。共享容量调度曾长期排队，部分测量按开发文档支持的 AAH_RESOURCE_SCHEDULING=off 单工人运行，未改共享调度实现，也未停止别人的任务。绝对时间已标明机器争用限制。

在仓库根目录使用 PowerShell 执行整段命令。构建、探针或浏览器测试失败时停止，保留该轮诊断产物，不生成摘要。不得把模拟地址换成真实网关。

    & {
        $ErrorActionPreference = 'Stop'
        function Invoke-GatewayMeasurementCommand {
            $nativeProgram = $args[0]
            $nativeArguments = @($args | Select-Object -Skip 1)
            & $nativeProgram @nativeArguments
            if ($LASTEXITCODE -ne 0) { throw "$nativeProgram exited with code $LASTEXITCODE" }
        }

        Invoke-GatewayMeasurementCommand pnpm build
        Invoke-GatewayMeasurementCommand pnpm build:e2e
        $feature = '.scratch/gateway-bulk-import-speed'
        $run = Join-Path (Resolve-Path $feature).Path "artifacts/measurement-$([guid]::NewGuid().ToString('N'))"
        $revision = Invoke-GatewayMeasurementCommand git rev-parse HEAD
        $packageVersion = Invoke-GatewayMeasurementCommand node -p "require('./package.json').version"
        $measurementVars = 'S0_ARTIFACTS_DIR','S0_N','S0_PROVIDER','S0_REVEAL','S0_PROD','S0_GROUP','S0_SITES','S0_EXERCISE','S0_PREVIEW_ONLY','S0_CAPTURE_LOADING'
        $previousValues = @{}
        foreach ($name in $measurementVars) {
            $previousValues[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        }
        try {
            foreach ($name in $measurementVars) {
                [Environment]::SetEnvironmentVariable($name, $null, 'Process')
            }
            $env:S0_ARTIFACTS_DIR = $run
            $env:S0_N = '1782'
            Invoke-GatewayMeasurementCommand pnpm exec vitest run -c "$feature/vitest.config.ts"
            $env:S0_PROVIDER = '1'
            $env:S0_REVEAL = '1'
            Invoke-GatewayMeasurementCommand pnpm exec vitest run -c "$feature/vitest.config.ts" service.test.ts
            Remove-Item Env:S0_PROVIDER,Env:S0_REVEAL
            $env:S0_N = '12'
            $env:S0_PROD = '1'
            Invoke-GatewayMeasurementCommand pnpm exec playwright test -c "$feature/config.ts" --grep 'manual keys' --grep-invert 'local HTTP' --output (Join-Path $run 'browser-small')
            Remove-Item Env:S0_PROD
            $env:S0_N = '1782'
            Invoke-GatewayMeasurementCommand pnpm exec playwright test -c "$feature/config.ts" --grep 'local HTTP' --output (Join-Path $run 'browser-http')
            $env:S0_GROUP = '1'
            $env:S0_SITES = '18'
            Invoke-GatewayMeasurementCommand pnpm exec playwright test -c "$feature/config.ts" --grep 'manual keys' --grep-invert 'local HTTP' --output (Join-Path $run 'browser-many-sources')
            Invoke-GatewayMeasurementCommand node "$feature/summarize.mjs" --artifacts $run --output (Join-Path $run 'measurements.json') --revision $revision --package-version $packageVersion
        } finally {
            foreach ($name in $measurementVars) {
                [Environment]::SetEnvironmentVariable($name, $previousValues[$name], 'Process')
            }
        }
    }

每次从新的 `$run` 目录开始，两个服务探针自动创建该目录并写入本轮 JSONL，浏览器各场景写入不同的子目录。前一轮产物留在原路径。请使用实际构建的版本，若工作区有未提交的构建输入修改，省略 `--revision` 并在测量结果旁记录改动。仓库里的 `measurements.json` 保留 S0 历史结果。摘要脚本默认写入 `measurements-rerun.json`，未传版本时将来源标为 null。CPU 的 TaskDuration、ScriptDuration、LayoutDuration 保留 CDP 的秒单位，其他计时使用毫秒，Nodes 是节点数。

S0_N 为数量，S0_SITES 为来源数，S0_GROUP=1 使用现有合并模式，S0_PROD=1 使用生产构建。服务探针固定 1 与 18 来源，预算探针固定 1782。Chromium 156.0.8078.4，1280×900，英文。fixture 关闭本轮专用浏览器并清理临时 profile，HTTP runner 关闭专用服务。本轮未新建或删除检出，当前工作树、独立依赖和构建保留。报告、数值摘要及复跑脚本保存在 Git 中，原始日志和截图留在本工作树的忽略目录 `artifacts/`。

## 源码依据

- [四工人](../../src/services/managedSites/batchImport/tokenBatchImportConcurrency.ts)、[预览](../../src/services/managedSites/batchImport/tokenBatchImportPreview.ts)、[执行](../../src/services/managedSites/batchImport/tokenBatchImportExecution.ts)。
- [先匹配后补模型](../../src/services/managedSites/matching/prepareChannelMatch.ts)、[批内搜索共享](../../src/services/managedSites/matching/channelMatchResolver.ts)、[逐密钥模型](../../src/services/managedSites/utils/fetchManagedSiteImportModels.ts)、[默认分组已省读](../../src/services/managedSites/providers/defaultChannelGroups.ts)。
- [来源明文恢复](../../src/services/apiAdapters/newApi/keys/accountKeyInventory.ts)、[归因队列与前后库存](../../src/services/apiAdapters/managedResources/shared/createAttribution.ts)、[原生创建与读回](../../src/services/apiAdapters/managedResources/newApi/nativeMutation.ts)、[清单分页](../../src/services/apiService/newApiFamily/channelManagement.ts)。
- [合并计划](../../src/services/managedSites/batchImport/tokenBatchImportPlan.ts)、[全量挂载预览行](../../src/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportPreviewList.tsx)、[整批完成才更新预览](../../src/features/KeyManagement/batchExport/useManagedSiteTokenBatchSession.ts)、[按来源保留选择顺序](../../src/features/KeyManagement/inventory/useBatchSelection.ts)。
- [预算声明](../../src/services/accountSiteDefinitions/requestLimits.ts)、[生产限流器及测试开关](../../src/services/apiTransport/siteRequestLimiter.ts)。
