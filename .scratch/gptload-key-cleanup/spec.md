# GPT Load 关联渠道清理

初始基线为 `96409275d03350ba6f1bf64f1284b1ae6ca7c094`，后同步到 `e783e0fe56`。事项 394 报告在 Magpie 勾选关联清理后无法删除密钥，本项处理 GPT Load 的同类问题。目标为已配置 GPT Load、已保存来源账户的勾选删除。普通删除与无效钥修复删除共用 deleteWithLinkedChannelCleanup，重试走 runLinkedChannelCleanup。UI、安装、授权流程和任务存储结构不改。

[PR 提案](pr-proposal.md)随分支保留。验收报告和原始证据仅保留在实施工作树的 `artifacts/acceptance.md` 及其同级目录。

## R5 复审补充

GPT Load v2.0.0-rc.72 的 OpenRouter 组未显式改址时，settings.params 为空，modern/groups 的 endpoint 仍返回解析地址。按组 ID 读取当前清单可兼容部署差异，也能避开预检地址在改址后失效的问题。显式 base_url 优先。reveal 返回的 credential_id 与请求行矛盾时不可据此删行。子接口的 404 只有在完整清单确认组已消失时才表示清理完成。回归场景见[关联清理测试](../../tests/services/managedSites/gptLoadLinkedChannelCleanup.test.ts)。

## R4 复审补充

R4 覆盖 GPT Load 逐请求预算、清单可信度和 DELETE 业务错误。整组删除最后读回与实际写入间的并发窗口已明确接受为已知边界，按 Magpie 同样处理。

## 动手前的测试边界和比较

- 原操作在 Chromium 确认，New API 与 GPT Load 使用临时官方后端。对比勾选单钥、两钥（目标在不同位置）、同址异钥、未勾选。独立读回来源清单、渠道原生 ID、剩余钥、设置，核对请求与重载。只通过接口单测会漏掉预检、导入前缀和原确认报错。
- deleteWithLinkedChannelCleanup 经真实 GPT Load 适配器到 HTTP 边界，覆盖不同顺序、未读全、无钥、无关渠道、失败待办与重试，既有调用者测试覆盖无效钥。重载仅重试未完成目标。无真实用户数据。
- 字符串拆分仍不识别 secret-list，也会丢行 ID。用编辑器构建整组补丁依赖可编辑字段，读后插入或排序时有误删风险。选择原生逐行读取并按 ID 删除，只有全部匹配才整删；沿用共享预检、30 秒有界调用、不确定结果回读及待办。成本是额外读取。预检 → 来源删除 → 最新库存 → 写入。若新增 B、替换 A 或改址发生在首次读取前或读取中，都需在写前按最新库存判断，按索引写或按预检结果直接删均不合适。最后读写间的不可原子窗口需在有条件写接口时再评估。比较来源允许的可选前缀和精确值，避免其他类型扩展匹配。
