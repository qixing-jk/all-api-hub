# 减少并发定价缓存整表读写

Status: ready-for-agent

S0 已测得热读次数随账号数线性增加。按 [spec](../spec.md) 检查合并读写、失效顺序、存储异常和 TTL，与请求调度独立验收。

## Comments

2026-12-26 已按规格完成实现与本地验收。并发、失效、取消和异常在[缓存测试](../../../tests/services/modelPricingCache.test.ts)覆盖，实际读写计数见[实测取舍](../spec.md#实测取舍)。
