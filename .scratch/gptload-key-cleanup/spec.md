# GPT Load 关联渠道清理 [验收](acceptance.md) · [PR 提案](pr-proposal.md) · [R4 退修](artifacts/r4-acceptance.md)

基线 96409275d03350ba6f1bf64f1284b1ae6ca7c094，fetch 后与 origin/main 一致。v4.17.0 的 GPT Load 已有 scalarKeyCleanup 单值声明，共用任务保存 keyHash、source、sourceDeleted、targets 等。保持原存储结构。原话和指派范围见事项 394 的 [独审](../../../magpie-delete-key/.scratch/magpie-delete-key/artifacts/repair/review-round1.md)。目标为已配置 GPT Load、已保存来源账户的勾选删除。普通删除与无效钥修复删除共用 deleteWithLinkedChannelCleanup，重试走 runLinkedChannelCleanup。UI、安装和授权流程不改。

## R4 复审补充

退修范围限于 GPT Load 逐请求预算、清单可信度和 DELETE 业务错误。R4 增量通过。整组删除最后读回与实际写入间的并发窗口此前使整项验收暂缓；主人已明确接受为已知边界，按 Magpie 同样处理。整项验收结论与证据范围见 [最终验收](acceptance.md)。

## 动手前的测试边界和比较

- 原操作在 Chromium 确认，New API 与 GPT Load 使用临时官方后端。对比勾选单钥、两钥（目标在不同位置）、同址异钥、未勾选。独立读回来源清单、渠道原生 ID、剩余钥、设置，核对请求与重载。只通过接口单测会漏掉预检、导入前缀和原确认报错。
- deleteWithLinkedChannelCleanup 经真实 GPT Load 适配器到 HTTP 边界，覆盖不同顺序、未读全、无钥、无关渠道、失败待办与重试，既有调用者测试覆盖无效钥。重载仅重试未完成目标。无真实用户数据。
- 字符串拆分仍不识别 secret-list，也会丢行 ID。用编辑器构建整组补丁依赖可编辑字段，读后插入或排序时有误删风险。选择原生逐行读取并按 ID 删除，只有全部匹配才整删；沿用共享预检、30 秒有界调用、不确定结果回读及待办。成本是额外读取。预检 → 来源删除 → 最新库存 → 写入。若新增 B、替换 A 或改址发生在首次读取前或读取中，都需在写前按最新库存判断，按索引写或按预检结果直接删均不合适。最后读写间的不可原子窗口需在有条件写接口时再评估。比较来源允许的可选前缀和精确值，避免其他类型扩展匹配。
