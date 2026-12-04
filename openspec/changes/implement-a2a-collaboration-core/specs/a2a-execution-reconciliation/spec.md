## Purpose

为已确认研发任务提供原任务与原工具操作的恢复核对，使用户能够区分通信故障、结果未知、已提交成果与验证结论；中断后保留执行身份，在没有可信停止或结果事实时阻止重复副作用。

## ADDED Requirements

### Requirement: Original operation reconciliation

The platform SHALL 按原任务、端点和工具操作身份核对未知结果；核对行为不得创建新的模型调用、Attempt、执行 grant 或副作用操作。

#### Scenario: Lost acceptance response
- **WHEN** 内部任务已经受理但发送方未收到回执
- **THEN** 核对返回原 Task 关联，不生成第二份任务或执行工作

#### Scenario: Unknown tool result
- **WHEN** 工具发送后响应丢失且结果尚不明确
- **THEN** 仅查询原 operation，保持待核实，工具 execute 次数不增加

#### Scenario: Remote task identity unavailable
- **WHEN** 独立远端回执丢失，无法依据经过验证的映射查得原任务
- **THEN** 明确显示远端结果未知，不因超时或单独的 404 自动重新提交

### Requirement: Evidence based recovery and redo

The platform SHALL 对重启前已领取的工作保留核对状态；只有原 Attempt 已确认结束或停止、未知副作用已处理且当前计划和授权允许时，才能经受控重做流程建立新 Attempt。

#### Scenario: Crash after claim
- **WHEN** 已领取任务的执行进程退出后重启
- **THEN** 原工作进入待核实，不直接重新领取并调用模型

#### Scenario: Cancel without stop evidence
- **WHEN** 用户已请求取消但已发 Job 尚未证明停止
- **THEN** 拒绝新动作，仍展示停止中或待核实，不把取消意图当作停止终态

### Requirement: Visible bounded recovery checks

The platform SHALL 提供经过当前主体鉴权、幂等且有并发和退避限制的恢复检查，并区分检查状态与原任务状态。

#### Scenario: Repeated check and unavailable source
- **WHEN** 用户重复发起核对且原服务持续不可达
- **THEN** 同一对象至多一个活动检查，查询有界退避，原任务不被改为成功或已停止

### Requirement: Separate submission verification and acceptance

The local verification consumer SHALL use stable original operation identities when reading submitted candidates and applying independent verification. A transient query failure SHALL preserve pending facts and retry with a bounded delay, without a new model, tool execution or Runner job. Owned execution services SHALL close before their storage is released.

The platform SHALL 分别展示 A2A 提交、成果验证和用户接受事实；已持久化成果应按原身份查回并进入原验证流程。

#### Scenario: Candidate response lost or report invalid
- **WHEN** 候选保存后响应丢失，或报告缺失／绑定其他代码版本
- **THEN** 前者返回原候选且不重复提交，后者不得被标记验证通过或已接受

#### Scenario: Terminal pipeline failure with skipped stages
- **WHEN** 本地可信检查流水线已明确失败或取消，后续阶段未运行且没有完整质量材料
- **THEN** 报告查询返回原流水线失败及实际阶段事实，不伪造跳过阶段的Job或报告；宿主配置的终止失败策略先持久化失败工具结果再结束角色，不继续轮询或追加模型请求

#### Scenario: Read-only collection in flight
- **WHEN** 质量收集由当前可信READ工具发起且原Job与材料均完整
- **THEN** 该读取不阻塞自身完成；其他尚未核实的写操作仍阻止质量完成
