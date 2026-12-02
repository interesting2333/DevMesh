## Purpose

为受控研发工具提供可说明影响范围的无副作用预检，并将活动请求检查绑定到真实参数、目标和当前任务授权。实际工具执行仍重新验证安全条件，使预检通过、检查编号或模型说明都不能成为绕过权限的依据。

## ADDED Requirements

### Requirement: Side effect free scoped inspection

The platform SHALL 区分计划范围预检与活动请求预检；预检只做必要只读检查和审计，不调用工具 execute，不创建 Job、commit 或执行 grant。

#### Scenario: Preview a supported operation
- **WHEN** 有权限的用户或 Runtime 对结构化写文件或测试启动进行预检
- **THEN** 返回模式、允许／拒绝、影响范围和原因，实际文件、Job 和授权不发生执行性变化

#### Scenario: Arbitrary shell or unsupported tool
- **WHEN** 工具不能提供可靠的结构化预检
- **THEN** 返回 UNSUPPORTED；对要求预检的动作不得按“已通过”继续执行

### Requirement: Bind active inspection to authoritative request

The platform SHALL 从可信记录确定活动请求的主体、Attempt、operation、当前授权、计划、策略、参数和目标；计划范围结果及客户端编号不能授予执行权。

#### Scenario: Forged active request or preview reference
- **WHEN** 客户端伪造 grant、operation、preflightId 或把计划范围 ALLOW 用作执行凭证
- **THEN** 拒绝不匹配请求，不执行副作用

### Requirement: Recheck actual execution conditions

The tool executor SHALL 在实际执行前重新认证并检查当前授权、范围、参数和目标状态；预检过期或依据变化必须失效。

#### Scenario: File or policy changed after allow
- **WHEN** 预检后参数、文件 hash、计划、权限范围、epoch、策略发生变化或检查过期
- **THEN** 拒绝复用原 ALLOW，重新按当前依据检查，不覆盖未经验证的新目标

#### Scenario: Path escape or unavailable audit
- **WHEN** 请求越出已确认文件范围、利用路径／链接逃逸，或必需预检审计无法持久保存
- **THEN** 拒绝写操作，受保护文件保持不变

### Requirement: Revocation blocks new side effects

The platform SHALL 在取消、撤权或 epoch 失效后阻止新工具副作用；已发作业的停止状态必须以可信停止事实为依据。

#### Scenario: Revoke between inspection and execution
- **WHEN** 预检通过后用户撤权或取消任务
- **THEN** 新写操作被拒绝；在途作业未取得停止证明前不得显示已完全停止
