# Super Kanban 质量审查

2026-12-13 · 0.12.5

## 从用户操作复查

| 流程 | 检查重点 | 主要回归用例 |
| --- | --- | --- |
| 从会话建卡 | 用户分支跳过继承段，回退保留历史，子代理只贡献证据。遇到未知助手内容仍可处理后续有效事件。迁移到 SQLite 的日志不再回读旧副本 | [分支、目标与异常轮次](../tests/session-branches.test.mjs) |
| 重新判断完成状态 | 开始新轮次后旧结束事件不再代表本轮。目标清除、待办改变、输出中断或模型漏填状态时重新核对完成依据。写卡继续检查手工字段锁与验收条件 | [判断策略](../tests/analysis-policy.test.mjs)、[清单与归档](../tests/source-checklist-and-archive.test.mjs) |
| 切换或取消模型 | 目录失效后丢弃迟到结果。异常流不能替换草稿，断连取消生成并释放占用。摘要、绑定标题与纠错文本遮盖常见凭据 | [模型目录](../tests/ai-models.test.mjs)、[原生模型失败](../tests/native-model-failures.test.mjs)、[断连](../tests/polish-disconnect.test.mjs) |
| 关联其他 Agent | 在分页前检查目录、标识、可见性与时间。排除 Codex 挂靠和审查线程。Claude Code 在已确认的原目录内优先采用用户改名。自动建卡另需明确授权 | [索引兼容](../tests/source-index-compatibility.test.mjs)、[目录归属](../tests/external-source-recognition.test.mjs)、[工具来源](../tests/local-sources.test.mjs) |
| 跟进到期事项 | 从项目或搜索结果进入到期列表，核对分组、数量和回到完整日程。改期提交原修订号，键盘焦点跟随更新后的任务或筛选框 | [中英文到期日流程](../tests/browser/deadlines.mjs)、[列表分页](../tests/task-collection-pages.test.mjs) |
| 宿主变化和数据恢复 | 桌面文件服务更换时不继续执行旧请求。跨窗口恢复后核对任务身份。保留手动决定和本机连接授权边界 | [可选宿主服务](../tests/optional-host-services.test.mjs)、[恢复后的任务身份](../tests/browser/r47-task-identity.mjs)、[浏览器工作流](../tests/browser/run.mjs) |

## 如何复验

在包含当前版本市场索引的检出目录中运行。浏览器测试使用独立的临时目录与合成数据。

```bash
npm run check
npm ci --prefix tests/browser
npm run install:chromium --prefix tests/browser
npm test --prefix tests/browser
npm pack --dry-run --ignore-scripts --json | node scripts/check-package.mjs
node scripts/release.mjs --verify-pin
node scripts/bench-single-card.mjs
```

单卡写入基准在 Node 22.22.3 上对 1,000 张合成卡连续切换一项子任务。预热 10 次后测量 40 次，状态文件 3,473,163 字节。命令总耗时中位数 13.53 ms，P95 为 19.24 ms。其中整板序列化中位耗时 8.55 ms。该样本用于定位后续优化方向，未测浏览器渲染、并发磁盘负载或模型延迟。

## 适用范围

- 本机使用 Chrome 通道和合成宿主。Windows 标题栏布局、桌面文件接口和模型事件通过模拟验证。实际桌面环境、服务商输出及个人历史库仍可能存在差异。
- DSH 自动扫描读取 v4 文件。启用可选 SQLite 存储时会提示扫描不完整。对外部工具仅提取已授权的索引元数据，详见[兼容条件](LOCAL-TOOLS.md)。
- 网络研判默认关闭。凭据遮盖只能识别已知模式，快聊和主动润色有各自的数据范围，见[安全说明](../SECURITY.md)。

## 历史记录

旧版逐轮报告保留在 v0.12.4 的 Git 快照中，便于按当时的源码核对测试数字与决策。

- [早期质量复查](https://github.com/topmindspace/dsh-super-kanban/blob/v0.12.4/docs/QUALITY-REVIEW.md)
- [R44 审计取舍](https://github.com/topmindspace/dsh-super-kanban/blob/v0.12.4/docs/AUDIT-REVIEW.md)
- [R45 至 R48 回归与发布复查](https://github.com/topmindspace/dsh-super-kanban/blob/v0.12.4/docs/FULL-REVIEW.md)
