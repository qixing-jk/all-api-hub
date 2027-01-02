# S0/S1 管理站点批量逐个创建提速评估

本文保留实现前评估结论。2027-01-02 的 S1 本地实现、同入口前后数据、失败与时序对照和未测边界见 [S1 实现与验收记录](s1-implementation.md)。

日期 2027-01-02。评估基于当前主线 7ce4653794，包版本 4.17.0。主人原话是“看哪个性价比高就哪个吧，同时这个优化应该要考虑到所有的管理站点类型”。本轮只在本地模拟网关和合成输入上运行，没有向真实网关、账号或密钥写入数据，也没有修改产品代码、推送或开 PR。

## 范围与证据

当前 MANAGED_SITE_TYPE_ORDER 注册了 11 个管理站点类型，探针逐一走 executeManagedSiteTokenBatchExport 同一批量导入入口。每个类型使用 1782 条相同形状的独立密钥输入，空的 gateway.example.invalid 内存网关，记录真实 fetch 方法、路径、请求体、最终结果和返回行数。3 条小批量探针使用 3 条输入来保留完整事件日志，1782 条探针用于请求规模。

可复跑的受控探针在 [create-paths.test.ts](create-paths.test.ts)，配置在 [vitest.config.ts](vitest.config.ts)。原始 JSON 在当前工作树忽略目录 artifacts/，其中 all-types-3 是 3 条全类型请求轨迹，baseline-1782 是 1782 条默认轨迹，outcome-1782 是只发创建请求的受控候选轨迹，order-* 是时序探针。上游源码快照在 artifacts/upstream/，分别取自代码中已经记录的版本或当前主分支。依赖使用本工作树已有安装，没有创建目录连接。

执行的检查如下。

    $env:AAH_RESOURCE_SCHEDULING='off'
    pnpm exec vitest run -c .scratch/batch-import-create-speed/vitest.config.ts
    pnpm exec vitest run tests/services/apiAdapters/managedResources tests/services/managedSites/tokenBatchExport.test.ts

前者 12/12 通过，1782 条全类型运行耗时约 64 秒。后者 32 个文件、1244 个测试全部通过。一个专门断言“当前基线每项只发一个请求”的实验按预期失败，它用于证明现有路径尚未是 outcome-only，不能当作产品测试失败。

## 按管理站点类型的创建路径

请求数是本地模拟的客户端请求数，不是生产耗时承诺。returned rows 是服务端模拟返回的清单行累计量。

| 类型 | 当前逐个创建实际路径 | 1782 条请求观测 | 身份与读回合同 | 可选提速与取舍 |
| --- | --- | ---: | --- | --- |
| New API | 完整清单分页 before → POST /api/channel/ → 完整清单分页 after → GET /api/channel/:id 详情。 | 37,099 | 当前客户端把创建响应按 void 处理，归因按 before/after 唯一新 id，普通成功还会读详情。当前上游源码的 AddChannel 在事务成功后返回 ids、results 和单项 id，但旧部署合同未验证。 | 首选先验证并解析响应身份。普通单密钥且无 advanced、credentialPatch、multiKeyMode 时可走 outcome-only，省掉 33,535 次清单 GET 和详情 GET。需要精确 data 或高级字段时保留身份读回。搜索接口按 id/name/key/base_url 与 models 模糊匹配，不能作为唯一归因默认。 |
| Done Hub | before 完整分页 → 平面 POST /api/channel/ → after 完整分页。 | 35,317 | 创建响应只有成功 envelope，当前共享归因按唯一新增 id。上游 AddChannel 先 BatchInsertChannels 后返回 success，响应没有新 id。 | 普通独立创建可研究 provider 明确的 outcome-only，前提是确认 success 的提交语义和失败/超时分类。无法取得身份的原生编辑与高级读回继续旧路径。搜索只是 base_url 过滤，不能唯一归因。 |
| Veloera | before 完整分页 → 平面 POST /api/channel → after 完整分页。 | 35,351 | 创建响应为成功 envelope，当前按唯一新增 id 归因。仓库代码记录的 Veloera 原始引用当前无法读取，分页从 p=0 开始且没有权威 total。 | outcome-only 需先补固定版本合同和成功提交证据。不能使用搜索替代，当前搜索是本地过滤完整清单。分页完整性未知时，B 方案的前后指纹归因风险更高。 |
| Sub2API | 每项 POST /api/v1/admin/accounts，服务端返回新 account 记录，包含 id。inactive 草稿还会追加一次 PUT 状态更新。 | 1,782（active） | 专用 admin account contract，返回 Sub2ApiAdminApiKeyAccount，mutation sequence 直接保留 id。没有逐项目标清单归因，也不取上游模型。多密钥 grouped 不支持。 | 普通 active 独立创建已经接近 outcome-only。只需确认响应记录足够满足消费者。inactive 必须保留第二步状态更新和不确定写入边界。搜索或缩小读回无主要收益。 |
| GPT Load | 每项 POST /api/groups，带 idempotency key。服务端可能返回简略 group_id，客户端从 group_id 构造最小 canonical group，不再清单扫描。 | 1,782 | group 是原生资源，凭 group_id 归因。创建请求一次写入名称、driver、models 和 newline credentials。多密钥 grouped 由一次创建完成。 | 已是低请求路径。只能在确认 group_id 的持久化语义后做小修。不要改成全量清单归因。模型或 credential 详情读取属于编辑或预览消费者，不应为普通导入重复读取。 |
| CLIProxyAPI | 没有 POST。每项先 GET 对应 kind 的完整配置以确认当前列表，再 PUT 整个 collection，之后由本地 mutation 逻辑读回并验证配置。 | 5,346（3 条为 9） | 资源 id 是 kind 加 name/base-url 或 key/base-url/prefix 的哈希。PUT 是集合替换，必须确认没有覆盖并发或保留未选 key。openai-compatibility 支持多 key，其他 kind 不支持。 | 不能套用 outcome-only。至少保留读取、集合替换和 readback。若上游提供单项原子 POST/PATCH，才可另行评估。搜索不是主要瓶颈，集合写入的并发保护和身份哈希是合同。 |
| AxonHub | 首次打开做一次 admin signin，然后每项 GraphQL mutation CreateChannel。普通 enabled 导入随后再发 updateChannelStatus，因此每项通常两次 mutation。 | 3,565（3 条为 7，含一次 signin） | GraphQL create receipt 明确返回 Channel 的 id、type、baseURL、name、status。当前 mutation sequence 直接保留 id。 | 已接近 outcome-only，可保留 GraphQL receipt。enabled 的 status mutation 不能删除。signin 缓存与一次认证重试必须保留。 |
| Claude Code Hub | 每项 POST /api/v1/providers，响应为 provider display。另有一次初始 list 的 workspace 建立。 | 1,782（3 条探针显示 3 POST，list 只在某些创建或复核路径出现） | v1 route 成功响应由严格 schema 解析为完整 provider，包含 id。失败携带 dispatched、responseReceived 证据。 | 已是直接身份路径。不可把 5xx 或超时当 rejected，也不能删除失败后 readback 需要的状态证据。搜索 q 不能替代返回身份。 |
| Octopus | 每项先通过缓存或登录取得 bearer/cookie 会话，再 POST /api/v1/channel/create。响应解析为完整 channel detail。 | 1,786（3 条为 6，含登录） | create 必须返回 id、keys、base_urls 等 detail。若成功 envelope 缺 detail，native operation 明确返回 uncertain，禁止重放。 | 已是直接身份路径。保留认证建立、cookie 确认、multi-key 与 disabled-key reconciliation。不能通过删除确认读来掩盖未知会话或响应状态。 |
| OmniRoute | 每项 POST /api/providers。若使用 prefix，先 POST provider node，再 POST connection。普通连接响应是 canonical connection。 | 1,782（无 prefix） | connection 返回 id。prefix 是多步写入，只有明确拒绝时才补偿 node，网络失败不删除可能已被使用的 node。 | 普通无 prefix 已是 outcome-only 形态。prefix 不可合并成单请求，也不能扩大补偿删除范围。 |
| Magpie | 打开 Web-key cookie session 一次。每项 /api/provider/save，服务端返回整个 provider inventory。创建后可能追加 key-pool/status mutation。 | 1,783（含一次认证） | provider id 由服务端返回，创建 helper 用 aah-uuid 作为新 id，并以 inventory 读回确认。Web-key 与 inference key 身份分离。 | 不能简单省掉返回校验。可以研究服务端单项 save receipt，但必须保留 id、key-pool、status 和 Web session 合同。 |

## 候选方案比较

### A. 普通独立创建的 outcome-only

这是性价比最高的逐个创建候选，但必须是 provider capability，而不是共享工具的默认分支。批量执行只消费 created、failed、uncertain，不读取 mutation.data 的普通单密钥路径可以省掉身份归因和不必要详情。明确拒绝仍是 failed，网络、超时、取消、解码失败和响应丢失仍是 uncertain，禁止自动重放。

受控候选探针对 New API、Done Hub、Veloera 的 1782 条输入均只发 1782 个 POST，说明客户端能在本地保持同一输入和结果形态下达到线性请求量。这不是 provider 合同验收。New API 当前上游源码提供 id/results，最接近可正式落地。Done Hub 只提供 success，需固定版本确认成功 envelope 的事务提交语义。Veloera 合同和分页完整性还未固定，暂不推荐直接实现。

原生编辑、迁移、高级字段、credentialPatch、多 key 和需要 resource ref 的消费者继续走带身份的路径。需要引入显式 capability，例如 createCompletion outcome-only 或 identity，并让 batch 普通单密钥根据 draft 消费字段选择。若 provider 不能声明成功已接受写入，就保留现状。

### B. 一次前后清单加唯一指纹归因

可把扫描从每项 before/after 降到每批两轮，理论上把 New API 的 33,535 次清单 GET 降到约 2×分页数。它仍不能证明某个 POST 对应哪个新条目。外部管理员并发、相同名称或端点或模型或 key 指纹、延迟可见和分页遗漏都会产生零个或多个候选。只能在恰好唯一并满足 provider 指纹合同的情况下返回身份，其他情况必须 partial 或 uncertain，禁止重放。它是保留身份需求的后续研究，不是当前默认推荐。

### C. 搜索替代完整分页

New API search 的条件是模糊 keyword 与 models 组合，Done Hub 仅 base_url，Veloera 在客户端过滤，CLIProxyAPI 是集合读取。现有资料没有证明这些接口对 key、隐藏项、分页、零或一或多结果有严格唯一性。搜索不能作为通用归因替代。只可在 provider 单独提供精确唯一查询且有零或一或多、敏感 key、并发和延迟证据时评估。

### D. 缩小创建后读回

New API 默认单 key draft 不需要 advanced、credentialPatch、multiKeyMode 时，verifyAdvancedSave 本身已跳过详情 GET，但共享归因仍会触发详情外的清单扫描。普通导入可把“成功响应只报告 outcome”与“需要 data 的原生编辑”分开。Sub2API、GPT Load、AxonHub、Claude Code Hub、Octopus、OmniRoute 已从创建响应获得身份，读回不是其普通创建的主要瓶颈。CLIProxyAPI 的 readback 是集合替换的安全确认，Magpie 的 inventory response 参与 id、key-pool、status 维护，均不能按字段表面删除。

## 已验证的关键顺序与边界

受控输入为一条 New API、Done Hub 或 Veloera 密钥，目标最初为空。事件顺序是 before list → POST → own persisted id=1 → external administrator resource id=900001 visible before own → POST success → after list → readback。当前共享归因在 after 清单看到唯一新增 id 900001 后，把它错误归因给本次创建。最终清单同时包含外部 900001 和本次 1，执行结果却报告 created，New API 的后续详情读回也读取了 900001。Done Hub 和 Veloera 产生同样的错配，差别是它们没有 New API 的逐项 detail GET。

另一个顺序是 before list → POST → own persisted id=1 → success response → after list fails or own becomes visible only later。当前结果是 uncertain，且请求只发一次 POST。lost-response 也只发一次 POST，最终状态保留为 uncertain。rejected 返回 failed。cancel-before-write 不发 POST。取消、延迟可见和外部并发都必须继续遵守“不确定写入不重放”。这些时序结果来自本地受控模拟，不能替代真实部署实测。

## 推荐

1. 先做 provider 合同核对和 capability 设计，不改同站合并默认。优先 New API 普通独立单 key 的 outcome-only，因为上游当前创建响应已有 id/results，执行消费者不需要 data，收益最大且证据最完整。
2. 同一抽象再逐一评估 Sub2API、GPT Load、AxonHub、Claude Code Hub、Octopus、OmniRoute。这些类型已有直接身份或显式 mutation receipt，改动收益较小，优先保持现状并避免重复读回。
3. Done Hub 可在固定版本确认 success 提交合同后加入 outcome-only。Veloera 先补可访问的固定上游合同和分页边界，再决定。两者不要借用 New API 的 id 假设。
4. CLIProxyAPI、Magpie、OmniRoute prefix、多 key 或高级编辑保留身份与 readback。普通 batch outcome-only 与原生编辑 identity path 必须分开，不能牺牲原生编辑的身份、字段保存、集合并发保护或补偿边界。
5. 只有 A 仍不足时，才重审 B/C。任何指纹归因实现必须加入外部并发、重复指纹、分页遗漏、延迟可见和前后顺序对照。当前已发现的 900001/1 错配应另建事项，不能被新优化隐藏。

## 未验证边界

本轮没有真实自建网关、真实数据库、已有大量渠道、429/WAF、外部管理员并发、网络超时、真实延迟写入、不同旧版本、Firefox/Safari/移动端、窄屏 UI、prefix OmniRoute、Sub2API inactive、Magpie key-pool/status 失败、CLIProxyAPI 多 kind 集合冲突等实测。1782 条候选只是在内存模拟中证明请求数可以线性化，不能作为生产耗时承诺。真实部署在采用 outcome-only 前仍需完成 provider 固定版本的成功、拒绝、响应丢失、取消和最终读回对照。
