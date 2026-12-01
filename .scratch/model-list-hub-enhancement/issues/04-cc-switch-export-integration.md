# Ticket 04: CC Switch Export Integration for Filtered / Favorite Offerings

Status: needs-triage
Triage-Label: needs-triage

## Context
Downstream developer tools (Cline, Roo Code, Chatbox, NextChat) consume provider configurations. Upstream contains `src/components/CCSwitchExportDialog.tsx`. `kim2020112` added an export trigger directly from the aggregated model view so users can export their optimal cross-site models into CC Switch.

## Requirements
1. In `src/features/ModelList/components/ControlPanel.tsx`, add an action button or menu item to open the CC Switch export dialog.
2. Adapt the selected/visible models into the export payload expected by `CCSwitchExportDialog`:
   - Map each model offering (target model, base URL, auth token/key) into provider format.
   - For accounts without explicit keys, reuse existing runtime key or guide user to key provisioning.
3. Add unit tests for dialog triggering and payload mapping.

## Affected Files
- `src/features/ModelList/components/ControlPanel.tsx`
- `src/components/CCSwitchExportDialog.tsx`
- `tests/features/ModelList/ccSwitchExport.test.tsx`

## 执行记录（2026-10-10）

按首版决定延期。未实现生产导出；预览中的导出交互仅为演示。后续需先明确客户端配置、模型映射、密钥选择与失效处理契约。
