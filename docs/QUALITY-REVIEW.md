# Super Kanban 质量审查

2026-12-20 · 0.12.8

## 本次验收

- Node 24.14.1 完成 `npm run check`，通过 1,115 项测试，无跳过。这里验证的是插件本身，独立 DSH CLI 的运行时要求见[版本对照](INSTALL.md)。
- 用 macOS 桌面包 0.3.0-rc.4 自带的 Node 24.22.3 启动隔离 Web profile，以源码链接加载 0.12.8 插件：旧 `engines.dsh` 下宿主明确跳过 bundle；纳入 `0.3.0-rc.3` 与 `0.3.0-rc.4` 后插件加载、侧栏入口、读取看板、扫描三条真实会话日志、新建任务和打开详情均成功。本机 Chrome 通道打开该宿主界面，没有页面错误、控制台错误或失败请求。
- 本机 Chrome 通道（`KANBAN_CHROMIUM_CHANNEL=chrome`）通过 56 组浏览器工作流，覆盖中英文审批、窗口布局、任务操作、备份恢复与设置。看板内审批的倒计时与 hold 另由 `tests/client.test.mjs` 的宿主契约测试覆盖。`npm pack --dry-run --ignore-scripts --json | node scripts/check-package.mjs` 通过，打包清单与上一版一致。

## 从用户操作复查

| 流程 | 检查重点 | 主要回归用例 |
| --- | --- | --- |
| 从会话建卡 | 用户分支跳过继承段，回退保留历史，子代理只贡献证据。遇到未知助手内容仍可处理后续有效事件。迁移到 SQLite 的日志不再回读旧副本 | [分支、目标与异常轮次](../tests/session-branches.test.mjs) |
| 从 SQLite 建卡 | 读取第 3 版的共享分支，按会话检查 WAL 更新。冷归档、路由异常和日志冲突不回退到旧文件。其他可读会话仍可关联与提醒 | [SQLite 扫描和绑定](../tests/session-sqlite.test.mjs)、[研判期间来源变化](../tests/scan-source-version.test.mjs) |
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

在 Node 22.22.3 上对含 1,000 张合成卡的看板连续切换一项子任务。预热 10 次后测量 40 次，状态文件 3,473,163 字节。单次命令总耗时中位数 8.09 ms，P95 为 10.80 ms。其中整板序列化中位耗时 4.82 ms。该样本用于定位后续优化方向，未测浏览器渲染、并发写入或模型延迟。

## 适用范围

- 用 [DSH 0.3.0-rc.4](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4) 的 macOS 桌面包和内置 Node 24.22.3 启动隔离 Web profile，以源码链接加载 0.12.8 插件，验证插件加载、侧栏入口、看板读取、会话日志扫描、新建任务和打开详情。本轮重新运行了 Node 侧检查、Chrome 通道的完整浏览器工作流与真实宿主实测；独立浏览器套件使用 Chrome 与合成宿主。
- 本轮兼容改动只涉及宿主范围、版本与文档，以及看板内审批的超时倒计时。扫描、研判、状态保护、数据恢复等逻辑未改动，沿用 0.12.7 的回归覆盖与验收记录。
- 原生模型运行时经离线适配器覆盖格式错误后的纠正请求；审批、Windows 标题栏布局和桌面文件接口使用模拟测试。未使用真实服务商账号、用户个人历史库或 Windows 实机。
- 合成会话覆盖明确表达和常见反例。隐含要求、含糊的完成说明和多项检查混在一起的回复仍可能被误读。未测量真实用户的误判率。[人工修正步骤](WORKFLOWS.md#判断不准时怎么修正)
- DSH 自动扫描支持明文和压缩版 v4 日志，以及可选 SQLite 第 3 版数据库。冷归档需先在 DSH 打开，其他数据库版本和来源冲突会提示扫描不完整。SQLite 会话原生归档仍需在 DSH 操作。对外部工具仅提取已授权的索引元数据，详见[兼容条件](LOCAL-TOOLS.md)。
- 网络研判默认关闭。凭据遮盖只能识别已知模式，快聊和主动润色有各自的数据范围，见[安全说明](../SECURITY.md)。

## 历史记录

旧版逐轮报告保留在 v0.12.4 的 Git 快照中，便于按当时的源码核对测试数字与决策。

- [早期质量复查](https://github.com/topmindspace/dsh-super-kanban/blob/v0.12.4/docs/QUALITY-REVIEW.md)
- [R44 审计取舍](https://github.com/topmindspace/dsh-super-kanban/blob/v0.12.4/docs/AUDIT-REVIEW.md)
- [R45 至 R48 回归与发布复查](https://github.com/topmindspace/dsh-super-kanban/blob/v0.12.4/docs/FULL-REVIEW.md)
