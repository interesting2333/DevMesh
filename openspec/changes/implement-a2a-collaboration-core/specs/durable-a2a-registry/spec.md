## MODIFIED Requirements

### Requirement: Committed registry generations

The platform SHALL 将完整有效清单提交为不可变端点版本与代际，从数据库同一快照构建内存投影，并在执行前核对投影版本及端点有效健康和生命周期。v1 清单保留原重复角色限制、原始规范化 hash 和默认绑定语义；v2 清单允许同角色多个端点，以每角色唯一且匹配的显式默认绑定服务旧路径，以已确认选择约束及冻结快照服务专家池派发。

#### Scenario: Restart and conflicting manifest
- **WHEN** 重启使用相同清单、同 revision 不同内容或已被替换的旧 revision
- **THEN** 前者复用代际且保留维护停用；后两者拒绝生效，不使用旧内存放行执行

#### Scenario: Valid v2 pool and invalid default
- **WHEN** v2 配置同角色多个端点，或默认绑定指向其他角色／不存在／未启用的端点
- **THEN** 合法池可提交；不合法清单整批拒绝，不形成半份代际

#### Scenario: Selected endpoint differs from default
- **WHEN** 已确认策略选择当前代际内合法且可用的非默认专家
- **THEN** 可按冻结选择准入，仍复核投影、健康、权限和配置，不将默认绑定当成专家池唯一可选目标

## ADDED Requirements

### Requirement: Versioned local routes and historical ownership

The registry SHALL 为 v2 同角色本地专家提供互不冲突的稳定路由，保留 v1 路由及历史 Task 的原归属和查询能力；路由身份不得复用给其他端点。

#### Scenario: Two local experts and legacy task
- **WHEN** 注册两个同角色本地专家，同时查询旧端点的历史任务
- **THEN** 新端点各自可寻址，历史任务仍按原主体与端点读取，不重定向到另一个专家
