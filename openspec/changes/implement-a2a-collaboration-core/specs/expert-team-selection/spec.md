## Purpose

为已确认计划中的每项工作选择满足技能、输出、授权及执行资源要求的专家，并保留可解释的选择依据。选择过程不增加评判模型调用，不突破角色并发限制，任务一旦派发便保持原专家身份。

## ADDED Requirements

### Requirement: Confirmed selection requirements

The platform SHALL 将技能、输出和允许执行配置及策略版本纳入计划确认依据；旧计划没有选择要求时继续使用原默认绑定。

#### Scenario: Selection requirement changed
- **WHEN** 已确认计划的必要技能、工具配置范围或允许执行配置改变
- **THEN** 必须重新确认新的执行依据，旧确认不能自动授权变更

#### Scenario: Legacy confirmed plan
- **WHEN** 旧计划没有新的执行 profile
- **THEN** 按旧默认绑定执行，不静默使用专家池自动选择

### Requirement: Deterministic feasible expert selection

The platform SHALL 先按角色、技能、输出、当前授权、健康和资源可行性筛选，再按可信优先级、已提交排队事实和稳定端点标识排序；选择不调用评分模型。

#### Scenario: API and browser testing
- **WHEN** 两项 tester 工作分别要求接口和浏览器技能
- **THEN** 各自只选一个满足要求的专家，展示选择及排除原因，不增加评判模型调用

#### Scenario: No eligible expert
- **WHEN** 没有同时满足必要条件的专家
- **THEN** 保持排队并返回可理解的缺项原因，不降低技能、权限或交付要求

### Requirement: Atomic selection and resource admission

The platform SHALL 使选中专家、其可信执行配置、资源方案和 Attempt 准入保持一致，并原子保存选择快照；当前依据变化时必须整体重新检查。

#### Scenario: Registry or resource changed during admission
- **WHEN** 选择之后、准入之前代际、健康、计划或资源版本发生变化
- **THEN** 准入拒绝且不残留槽位或资源，不能用旧资源方案派给另一专家

### Requirement: Preserve role limits and dispatched identity

The platform SHALL 保持每个 Run 最多两个角色并发、每角色最多一个未结束 Attempt；已持久派发的目标不得因配置或健康变化自动替换。

#### Scenario: Multiple same role works
- **WHEN** 同一 Run 中多项 tester 工作同时满足依赖
- **THEN** 同时至多一个 tester Attempt，其他工作等待角色槽位

#### Scenario: Dispatched expert becomes unavailable
- **WHEN** 已派发专家不可达且备用专家可用
- **THEN** 原任务仍按原端点核对，未知副作用处理和原 Attempt 停止／结束前不得换人重发
