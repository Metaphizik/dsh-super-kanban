# Super Kanban 质量审查

2026-12-20 · 0.12.8

## 本次验收

- Node 22.22.3 和 24.24.0 分别运行 `npm run check`，各通过 1,119 项测试，无跳过。独立 DSH CLI 的运行时要求见[版本对照](INSTALL.md)。
- 在 macOS 的 Node 24.24.0 上，用 DSH CLI 0.3.0-rc.3 和 rc.4 分别启动隔离 Web 实例，加载解压后的 npm 包。每个版本扫描两条合成会话并建卡，验证侧栏、任务详情与手动建卡。登记到工作区的压缩日志显示上一轮已完成，仅有明文日志而无宿主运行记录时显示状态未知。
- Chrome 使用临时目录和合成宿主，57 组浏览器工作流全部通过。覆盖中英文审批、倒计时首帧延迟、键盘双向翻页、会话状态切换、窄屏改期和减少动态效果。
- `npm pack` 实际生成 55 个文件。核对发布清单并解压后，逐文件与源码比对一致。

## 从用户操作复查

| 流程 | 检查重点 | 主要回归用例 |
| --- | --- | --- |
| 从会话建卡 | 用户分支跳过继承段，回退保留历史，子代理只贡献证据。遇到未知助手内容仍可处理后续有效事件。迁移到 SQLite 的日志不再回读旧副本 | [分支、目标与异常轮次](../tests/session-branches.test.mjs) |
| 从 SQLite 建卡 | 读取第 3 版的共享分支，按会话检查 WAL 更新。冷归档、路由异常和日志冲突不回退到旧文件。其他可读会话仍可关联与提醒 | [SQLite 扫描和绑定](../tests/session-sqlite.test.mjs)、[研判期间来源变化](../tests/scan-source-version.test.mjs) |
| 读取会话状态 | 缺少实时依据时不推断空闲。手动未读不代表完成，新增要求不沿用上一轮结果。卡片、列表与抽屉使用同一套判定 | [会话图标](../tests/browser/session-state-badge.mjs)、[窄屏日程](../tests/browser/deadlines.mjs) |
| 处理限时审批 | 超时后不再提交，不替首次使用说明、历史答案或其他会话取消超时。审批超时后即使对话正常结束，也保留工具错误 | [宿主契约](../tests/client.test.mjs)、[会话事件](../tests/sessions.test.mjs)、[键盘翻页](../tests/browser/round-twenty-seven-navigation.mjs) |
| 在看板内审批 | 按当前问题的方案和可用操作作答。复用调用编号时重新读取命令和主机，区分本次授权与记住选择 | [客户端](../tests/client.test.mjs)、[实时执行上下文](../tests/service.test.mjs)、[中英文浏览器审批](../tests/browser/round-twenty-seven-navigation.mjs) |
| 重新判断完成状态 | 开始新轮次后旧结束事件不再代表本轮。目标清除、待办改变、输出中断或模型漏填状态时重新核对完成依据。写卡继续检查手工字段锁与验收条件 | [判断策略](../tests/analysis-policy.test.mjs)、[清单与归档](../tests/source-checklist-and-archive.test.mjs) |
| 核对未完成的工作 | 当前验收未过、只完成一个阶段或新请求仍缺依据时，保留清单，防止显示虚假的 100%。模型建议和闲置天数不能单独证明完成 | [判断依据](../tests/progress-trust.test.mjs)、[新要求与补验](../tests/session-pending-user.test.mjs) |
| 分清新旧清单 | 旧清单保留历史标记。新清单到达后恢复按实际条目计量。同名项只显示一行时保留未完成项，长清单按原始总数计算 | [同名与长清单](../tests/source-checklist-and-archive.test.mjs)、[历史标记](../tests/browser/round-fourteen-session-progress.mjs) |
| 跨窗口切换模型 | 重新研判、润色与快聊在发送前核对模型。接收方与当前界面不符时暂停，本次不扣调用额度 | [额度与模型](../tests/ai-budget.test.mjs)、[快聊重试](../tests/quick-chat-replay.test.mjs)、[润色](../tests/browser/round-thirteen-polish.mjs) |
| 讨论方案 | 仅讨论不新建任务，不改已有任务的进度或清单。明确要求交付报告、评审意见或实施仍可形成任务 | [意图与反例](../tests/progress-trust.test.mjs)、[已绑定会话](../tests/session-pending-user.test.mjs) |
| 纠正并固定状态 | 直接固定或手动改列，经过扫描、重启和重新研判后仍保留选择。解锁不立即重判，不影响其他字段保护。并发修改时提示核对 | [状态保护](../tests/status-lock.test.mjs)、[中英文操作与窄屏](../tests/browser/r41-assessment-control.mjs) |
| 使用窄屏和键盘 | 置顶和锁标记让出标题空间。首次浏览已有连接时，即使后台尚在刷新，仍能退出。涉及连接的写操作继续受保护 | [窄屏布局](../tests/browser/responsive-task-choices.mjs)、[延迟读回](../tests/browser/r38-orientation.mjs) |
| 切换或取消模型 | 目录失效后丢弃迟到结果。异常流不能替换草稿，断连取消生成并释放占用。摘要、绑定标题与纠错文本遮盖常见凭据 | [模型目录](../tests/ai-models.test.mjs)、[原生模型失败](../tests/native-model-failures.test.mjs)、[断连](../tests/polish-disconnect.test.mjs) |
| 关联其他 Agent | 在分页前检查目录、标识、可见性与时间。排除 Codex 挂靠和审查线程。Claude Code 在已确认的原目录内优先采用用户改名。自动建卡另需明确授权 | [索引兼容](../tests/source-index-compatibility.test.mjs)、[目录归属](../tests/external-source-recognition.test.mjs)、[工具来源](../tests/local-sources.test.mjs) |
| 跟进到期事项 | 从项目或搜索结果进入到期列表，核对分组、数量和回到完整日程。改期提交原修订号，键盘焦点跟随更新后的任务或筛选框 | [中英文到期日流程](../tests/browser/deadlines.mjs)、[列表分页](../tests/task-collection-pages.test.mjs) |
| 宿主变化和数据恢复 | 桌面文件服务更换时不继续执行旧请求。跨窗口恢复后核对任务身份。保留手动决定和本机连接授权边界 | [可选宿主服务](../tests/optional-host-services.test.mjs)、[恢复后的任务身份](../tests/browser/r47-task-identity.mjs)、[浏览器工作流](../tests/browser/run.mjs) |
| 错误日志 | 准入失败不记录宿主异常原文。遇到损坏的看板文件时保留备份并记录相对位置，日志排除正文与个人目录 | [准入测试](../tests/host-entry.test.mjs)、[恢复测试](../tests/service.test.mjs) |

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

在 Node 22.22.3 上对含 1,000 张合成卡的看板连续切换一项子任务。预热 10 次后测量 40 次，状态文件 3,473,163 字节。单次命令总耗时中位数 7.61 ms，P95 为 8.49 ms。其中整板序列化中位耗时 4.65 ms。该样本用于定位后续优化方向，未测浏览器渲染、并发写入或模型延迟。

## 适用范围

- 比对 [rc.2 至 rc.4 的官方源码](https://github.com/deepseek-ai/deepseek-harness/compare/dsh-v0.3.0-rc.2...dsh-v0.3.0-rc.4)。用三个版本的 17 份上游会话样例，补入测试用编号、时间和序号后，分别重放明文和逐帧 Zstandard 日志。另用官方 SQLite v3 建表脚本验证混合压缩、共享分支及冷归档隔离。
- 宿主加载与会话扫描使用真实 CLI。审批测试用合成交互对象和事件，不向实际应用授予权限。原生模型故障、桌面文件接口和 Windows 标题栏布局通过离线用例覆盖。未使用在线模型、个人会话库或 Windows 桌面实机。
- 合成会话覆盖明确表达和常见反例。隐含要求、含糊的完成说明和多项检查混在一起的回复仍可能被误读。未测量真实用户的误判率。[人工修正步骤](WORKFLOWS.md#判断不准时怎么修正)
- DSH 自动扫描支持明文和压缩版 v4 日志，以及可选 SQLite 第 3 版数据库。冷归档需先在 DSH 打开，其他数据库版本和来源冲突会提示扫描不完整。SQLite 会话原生归档仍需在 DSH 操作。对外部工具仅提取已授权的索引元数据，详见[兼容条件](LOCAL-TOOLS.md)。
- 网络研判默认关闭。凭据遮盖只能识别已知模式，快聊和主动润色有各自的数据范围，见[安全说明](../SECURITY.md)。

## 历史记录

旧版逐轮报告保留在 v0.12.4 的 Git 快照中，便于按当时的源码核对测试数字与决策。

- [早期质量复查](https://github.com/topmindspace/dsh-super-kanban/blob/v0.12.4/docs/QUALITY-REVIEW.md)
- [R44 审计取舍](https://github.com/topmindspace/dsh-super-kanban/blob/v0.12.4/docs/AUDIT-REVIEW.md)
- [R45 至 R48 回归与发布复查](https://github.com/topmindspace/dsh-super-kanban/blob/v0.12.4/docs/FULL-REVIEW.md)
