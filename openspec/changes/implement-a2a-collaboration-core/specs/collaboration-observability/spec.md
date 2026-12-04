## Purpose

使有权限的用户从研发任务查询专家选择、A2A 任务、模型步骤、工具、执行作业、代码和报告的真实关系，并在重连后继续查看进展；业务事实独立于可采样、可降级的诊断遥测保存和使用。

## ADDED Requirements

### Requirement: Runnable local collaboration composition

The local deployment SHALL connect its model, expert directory, scheduler, managed source, authenticated tools, isolated Runner and independent verification. Missing sandbox, hard quota, pinned check image or static check dependencies SHALL prevent execution readiness. A declared A2A workspace SHALL route development into the professional workflow, preserving ordinary discussion and plan confirmation.

#### Scenario: Confirm and execute an order change
- **WHEN** a user confirms an exact reviewed plan in the configured isolated order workspace
- **THEN** actual expert selections, A2A tasks, tool checks, original jobs, commits and verification records are readable from that run; generated text alone cannot mark checks passed

### Requirement: Visible collaboration progress in the workbench

The platform SHALL 在对话工作台右侧执行详情的协作页集中提供专家、协作过程、安全检查、恢复核对视图，不在主对话重复插入过程卡片，按当前 Run 的真实记录显示参与、计数和依据，区分普通助手、尚未派发、默认绑定与专家池选择。默认界面 SHALL 使用可理解的工作名称、动作和结果；原始操作、工作、执行尝试及端点标识仅在可展开诊断中显示。

#### Scenario: Actual participation and empty history
- **WHEN** 用户查看有真实 A2A 受理记录的任务，或查看尚未派发／仅主助手执行的任务
- **THEN** 前者可查看实际专家、Task、工具与成果关系；后者显示真实执行路径和缺少的记录，不展示模拟参与者或虚构调用次数

#### Scenario: Conversation remains available during collaboration
- **WHEN** 用户查看执行中的协作记录并继续输入补充信息
- **THEN** 协作过程只在右侧详情中展示，主对话保留消息和必要确认卡；切换详情不发送新消息或重做工作

#### Scenario: Failed output with downstream work waiting
- **WHEN** 原执行因结果格式校验失败而停止，后续工作尚未满足依赖
- **THEN** 协作页说明失败阶段、可理解的原因和后续等待关系；原 Git 提交不被当作成果核验通过，未知或缺失原因不被猜测，原始错误码留在诊断中

### Requirement: Evidence based collaboration relations

The platform SHALL 仅按可信业务身份和事件建立协作关系，区分原始事实与缺失关联，不按时间接近推断因果或补造节点。

#### Scenario: Trace failed test to source
- **WHEN** 用户查看一次失败测试
- **THEN** 可沿已有关系定位实际专家、目标代码版本、执行作业与报告；没有依据的关系明确提示不完整

### Requirement: Consistent paginated snapshot and continuation

The platform SHALL 提供有界分页协作快照和持久事件续读，游标绑定主体、范围及快照边界；客户端过期或积压时必须重同步。

#### Scenario: Concurrent writes and reconnect
- **WHEN** 分页查询期间继续产生事件，或连接断开后续读
- **THEN** 按快照序号和持久事件边界恢复，客户端可去重，过旧游标不得默默遗漏变化

### Requirement: Current authorization for collaboration data

The platform SHALL 对快照、关系、报告入口和事件订阅校验当前项目及对象权限，追踪标识不能成为访问凭证。

#### Scenario: Cross project or revoked subscriber
- **WHEN** 用户伪造其他项目的节点／游标／Trace ID，或订阅后失去权限
- **THEN** 不返回越权数据，并在重新鉴权窗口内停止新增订阅数据

### Requirement: Optional bounded telemetry

The platform SHALL 使业务记录与审计独立于遥测导出，并默认不导出凭据、提示词正文、工具参数正文或文件内容。

#### Scenario: Collector unavailable
- **WHEN** 遥测服务不可达或导出队列满
- **THEN** 有界降级且不阻塞任务及业务查询，显示诊断可能不完整，不丢弃权威业务审计
