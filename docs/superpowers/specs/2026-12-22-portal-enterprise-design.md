# 校园墙 Portal 企业级模块设计规格

- 日期：2026-12-22
- 状态：已与需求负责人分四节确认
- 开发分支：`feature/portal-enterprise`
- 技术约束：Node.js ≥22.5、原生 HTML/CSS/JS、SQLite、C++17 引擎、零第三方依赖、零前端构建链

## 1. 目标与边界

### 1.1 目标

在现有 `campus-circle` 模块化单体中交付独立的 Portal 领域模块，包含：

- 学号密码认证、账号中心、三类角色和服务端 RBAC。
- 学生、管理人员、学校领导登录后看到不同的角色化主页与可用导航。
- 完整的信息流发布、浏览、编辑、删除、点赞、评论、分享与举报闭环。
- 统一统计口径的话题榜、区块榜与热帖榜。
- 清透校园视觉风格与三栏响应式工作台。
- 可测试、可审计、可联调、可回滚的工程化交付。

### 1.2 非目标

- 不引入 React、Vue、Express、ORM、CSS 框架或前端构建工具。
- 不引入 Redis、消息队列、微服务、多实例部署或十万级并发承诺。
- 不重写伙伴负责的审核台、数字孪生、知识库和舆情看板。
- 不实现楼中楼评论、统一身份认证平台或不可篡改审计存储。

## 2. 已确认的产品决策

| 决策项 | 结论 |
|---|---|
| 技术路线 | 严格遵循仓库《技术栈定稿》 |
| 角色 | 学生、管理人员、学校领导 |
| 主页 | 独立的角色化综合主页，不与信息流合并 |
| 模块边界 | 独立 Portal 模块，由现有 Node 主服务挂载 |
| 热榜窗口 | `30m / 24h / 7d` |
| 功能范围 | 完整账号与内容业务闭环 |
| 视觉方向 | 清透校园工作台 |
| 页面布局 | 三栏角色工作台 |
| 实现方式 | 领域模块 + 适配器 |

## 3. 总体架构

### 3.1 入口

- 新页面入口：`/portal/`。
- 新 API 命名空间：`/api/portal/*`。
- 旧 `/#feed`、`/#admin`、`/#twin`、`/#kb` 等页面和原 `handleApi` 保留。
- `server.js` 只增加 Portal API 分发，不承载具体业务逻辑。

### 3.2 后端分层

`campus-circle/src/modules/portal/` 按以下职责拆分：

- `routes.js`：唯一 API 路由入口。
- `controllers/`：请求解析、边界校验、统一响应。
- `services/`：认证、主页、动态、互动、热榜、注销等业务用例。
- `policies/`：角色权限与资源归属判断。
- `repositories/`：参数化 SQL、事务与游标查询。
- `adapters/`：C++ 引擎、Python 语义和伙伴模块适配。
- `validators/`：输入类型、长度、枚举与游标校验。
- `jobs/`：过期会话清理、注销执行与审计清理。
- `schema.js`：增量迁移和 Portal 私有表。

Portal 核心不得 import 伙伴前端代码；跨模块能力只能经过适配器。

### 3.3 前端结构

`public/portal/` 使用原生 HTML/CSS/JS：

- 哈希路由：`#login`、`#home`、`#feed`、`#rankings`、`#account`。
- 视图按职责拆分，组件只处理展示，API 客户端统一处理会话和错误。
- 用户生成内容必须使用 `textContent` 渲染。
- 桌面为左侧角色导航、中间主内容、右侧热榜/待办的三栏布局。
- 900px 以下右栏下移，560px 以下折叠导航并转为单栏。

## 4. 角色与页面设计

### 4.1 权限矩阵

| 功能 | student | moderator | leader |
|---|---:|---:|---:|
| 个人角色主页 | ✓ | ✓ | ✓ |
| 信息流浏览与互动 | ✓ | ✓ | ✓ |
| 发布、编辑、删除自己的动态 | ✓ | ✓ | ✓ |
| 举报动态或评论 | ✓ | ✓ | ✓ |
| 热榜与话题下钻 | ✓ | ✓ | ✓ |
| 修改密码、会话管理、注销 | ✓ | ✓ | ✓ |
| 知识库 | ✓ | ✓ | ✓ |
| 审核台 | — | ✓ | ✓ |
| 舆情看板与数字孪生 | — | — | ✓ |

未登录用户只能访问登录页和静态资源。菜单由服务端权限结果生成，所有接口仍需独立鉴权。

### 4.2 登录页

- 学号、密码、显示/隐藏密码、加载与错误反馈。
- 不提供前端角色选择。
- 连续 5 次失败锁定 10 分钟，错误提示不泄露账号是否存在。
- 首次登录或密码过期时强制改密。
- 冷静期账号登录后仅提供注销状态、撤销注销和退出能力。

### 4.3 角色主页

公共区域包含用户信息、快捷入口、热榜 Top 5 和最新校园动态。

- 学生：我的动态、获赞、评论、审核中内容与审核结果。
- 管理人员：待审动态、待审评论、今日处理量、举报待办和审核台入口。
- 学校领导：今日动态、互动量、负面占比、风险预警、区块热度和看板/孪生入口。

`/api/portal/home` 在服务端按角色一次聚合，前端不得通过越权接口拼装主页。

### 4.4 信息流

- 发布框、匿名选项、固定区块、字数提示。
- 最新/最热排序、区块与话题筛选、游标分页。
- 动态卡片展示作者、区块、时间、正文、审核状态和互动数据。
- 作者可编辑、软删除；编辑后重新审核。
- 评论支持发布、审核状态和举报，不做楼中楼。
- 分享生成 `/portal/#feed?post=id` 深链。
- 举报包含原因和补充说明，同一用户对同一对象只能举报一次。
- 完整实现加载骨架、空态、错误重试、无更多数据与依赖降级提示。

### 4.5 热榜

- `30m / 24h / 7d` 三档窗口。
- 话题 Top 8、区块榜、热帖 Top 10。
- 展示热度、动态数、互动数、负面占比与生成时间。
- 话题、区块和热帖均可下钻到信息流。
- 缓存 60 秒；过期缓存必须标记 `stale`，不可伪装为实时结果。

### 4.6 账号中心

- 查看学号、姓名、角色和账号状态。
- 验证原密码后修改密码，新密码至少 8 位且包含字母和数字。
- 查看活跃会话，退出当前会话或撤销其他会话。
- 注销需密码验证与明确确认，进入 7 天冷静期。
- 冷静期可撤销；到期后清除个人标识、历史内容匿名化并撤销所有会话。

### 4.7 内容状态

```text
发布/编辑
  ├─ 命中 block → 422，不入库
  ├─ 需要人工审核 → pending
  └─ 自动通过 → published
                       ├─ 编辑 → pending
                       ├─ 删除 → deleted
                       └─ 举报 → 审核待办
```

公开查询仅返回 `published`。点赞、评论、分享和删除相关计数在 SQLite 事务中维护。

## 5. 数据模型

### 5.1 共享表扩展

不删除或重命名现有字段，采用可重复执行的增量迁移。

- `users`：增加 `role`、`password_hash`、`must_change_password`、`status`、`failed_count`、`locked_until`、`password_changed_at`、`created_at`、`updated_at`。
- `posts`：增加 `updated_at`、`deleted_at`，状态新增 `deleted`。

### 5.2 Portal 私有表

- `portal_sessions`：会话令牌哈希、CSRF 哈希、空闲/绝对有效期、撤销时间、设备与 IP 摘要。
- `portal_deletion_requests`：申请时间、执行时间、撤销时间、执行时间和状态。
- `portal_reports`：举报者、对象类型与 ID、原因、详情、处理状态和唯一约束。
- `portal_audit_logs`：操作者、角色、动作、对象、结果、requestId、时间和脱敏元数据。
- `portal_idempotency_keys`：用户、路由、幂等键、请求摘要、首次响应和过期时间。

首次部署通过初始化脚本创建三类账号并生成一次性随机密码，所有初始账号必须首登改密。生产环境不得写入固定默认密码。

## 6. API 契约

契约保存为 `docs/contracts/portal-openapi.yaml`。伙伴只依赖公开 API，不调用内部 service。

### 6.1 认证与账号

- `POST /api/portal/auth/login`
- `GET /api/portal/auth/session`
- `POST /api/portal/auth/logout`
- `POST /api/portal/auth/password`
- `GET /api/portal/auth/sessions`
- `DELETE /api/portal/auth/sessions/:id`
- `POST /api/portal/account/deletion`
- `DELETE /api/portal/account/deletion`

### 6.2 主页、信息流与热榜

- `GET /api/portal/home`
- `GET /api/portal/posts`
- `POST /api/portal/posts`
- `GET /api/portal/posts/:id`
- `PATCH /api/portal/posts/:id`
- `DELETE /api/portal/posts/:id`
- `PUT /api/portal/posts/:id/like`
- `DELETE /api/portal/posts/:id/like`
- `GET /api/portal/posts/:id/comments`
- `POST /api/portal/posts/:id/comments`
- `POST /api/portal/posts/:id/share`
- `POST /api/portal/reports`
- `GET /api/portal/rankings?window=30m|24h|7d`
- `GET /api/portal/topics/:word/posts`

发布、评论、分享和举报支持 `Idempotency-Key`。点赞使用 PUT/DELETE 表达目标状态，不使用切换式写接口。

### 6.3 响应与错误

成功响应统一为 `{ data, meta }`。失败响应结构：

```json
{
  "error": {
    "code": "POST_NOT_FOUND",
    "message": "动态不存在或无权查看",
    "requestId": "req_xxx",
    "details": []
  }
}
```

状态码约定：400 参数错误、401 未登录、403 越权、404 资源不可见、409 状态冲突、422 内容审核拦截、429 限流、503 依赖不可用。

## 7. 认证、安全与隐私

- 密码使用 Node `crypto.scrypt`，16 字节随机盐、恒定时间比较，支持登录后升级哈希参数。
- 会话使用 32 字节随机令牌，数据库仅保存 SHA-256 摘要。
- 会话 12 小时无操作过期、7 天绝对过期。
- Cookie 设置 `HttpOnly`、`SameSite=Lax`，HTTPS 下增加 `Secure`。
- 写请求校验同源 `Origin` 和 `X-CSRF-Token`。
- RBAC 集中定义，资源写操作同时校验作者或授权角色。
- SQL 全部参数化，用户内容不通过 `innerHTML` 注入。
- 设置 CSP、`frame-ancestors 'none'`、`nosniff` 和 Referrer Policy。
- 登录、发帖、评论、分享和举报分别限流，返回 `Retry-After`。
- 日志不记录密码、完整令牌、动态正文或学号，IP 仅存摘要。

## 8. 异常、审计与生命周期

- 审核引擎不可用时，新内容进入 `pending`，不放行未审核内容。
- 热榜优先返回过期缓存并标记 `stale: true`；没有缓存则返回 503。
- 主页热榜区域可独立失败，不影响个人数据与快捷入口。
- 500 响应不包含堆栈，详细日志通过 requestId 关联。
- 审计覆盖登录、锁定、退出、改密、会话撤销、注销、动态写操作、举报和越权拒绝。
- 审计日志保留 180 天，应用层不提供修改或删除接口。
- 幂等记录保留 24 小时；过期会话、审计和注销任务由单进程定时处理。
- 注销执行使用事务，撤销会话、清除个人标识并匿名化历史内容。

## 9. 测试与验收

### 9.1 测试层级

- 单元：密码、RBAC、校验、游标、窗口、注销状态机、幂等。
- 数据库集成：临时 SQLite、迁移、事务、归属、软删除、举报和注销。
- API 契约：状态码、响应结构、分页、CSRF、会话和权限。
- 回归：完整执行原有 `scripts/smoke.mjs`。
- Portal 冒烟：三类账号完整业务链路。
- 浏览器：角色界面、深链、键盘、加载/空/错状态和响应式。
- 安全：IDOR、SQL 注入、XSS、CSRF、会话过期、重复请求、限流和锁定。

### 9.2 性能基线

基准环境为 2C4G、SQLite WAL、10,000 条测试动态、50 并发和正常运行的 C++ 引擎。

| 指标 | 验收目标 |
|---|---|
| 主页与信息流读取 | P95 ≤500ms |
| 热榜缓存命中 | P95 ≤200ms |
| 发布、编辑与互动写入 | P95 ≤1000ms |
| 请求错误率 | <1% |
| 游标分页 | 不重复、不遗漏 |
| 学生访问管理接口 | 必须 403 |
| 浏览器 | 当前稳定版 Chrome、Edge |
| 360px 移动端 | 无横向溢出，主流程可完成 |
| 可访问性 | 键盘可达、焦点清晰、正文对比度 ≥4.5:1 |
| 工程质量 | 无未处理 Promise、无控制台错误、无密钥入库 |

## 10. 交付结构

```text
campus-circle/
├─ src/modules/portal/
│  ├─ routes.js
│  ├─ schema.js
│  ├─ controllers/
│  ├─ services/
│  ├─ repositories/
│  ├─ policies/
│  ├─ adapters/
│  ├─ validators/
│  └─ jobs/
├─ public/portal/
│  ├─ index.html
│  └─ assets/css/
│  └─ assets/js/{views,components,services}/
├─ tests/portal/{unit,integration,contract}/
├─ scripts/portal-bootstrap.mjs
├─ scripts/portal-smoke.mjs
├─ scripts/portal-benchmark.mjs
└─ docs/contracts/portal-openapi.yaml
```

现有 README 增加启动、账号初始化、API 和伙伴集成说明。

## 11. 伙伴联调与 Git 交付

- 主服务仅增加 Portal 分发和静态入口，伙伴页面保持原路由。
- Portal 写入共享 `posts` 后，伙伴热榜、看板和数字孪生直接读取相同数据。
- 复用 C++ 审核、情绪、热度和话题算法，并通过适配器失效相关缓存。
- 提供 `PartnerAuthAdapter`，允许伙伴接口识别 Portal 的 `moderator / leader` 会话。
- 旧 `X-Admin-Key` 分阶段保留，伙伴可逐步迁移。
- 固定五区块字典、审核状态、热度公式和统计窗口。
- 后续接口仅新增可选字段；删除或改义必须升级契约并通知伙伴。
- 本工作从最新 `origin/main` 的独立 `feature/portal-enterprise` 分支交付，不与 Java PR 混合。
- 最终通过 PR 评审后 Squash 合并，提供初始化说明、契约、联调清单、验收结果和可回滚提交。
